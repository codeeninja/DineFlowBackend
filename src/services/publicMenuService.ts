import { Category, MenuItem, MenuItemAddon, MenuItemVariant, Restaurant } from '../models';
import { ApiError } from '../utils/ApiError';
import { callGroqChatCompletion, parseJsonResponse } from './aiService';
import type { SuggestAddonInput } from '../validation/menuSchemas';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function findActiveRestaurant(slugOrId: string): Promise<Restaurant> {
  const restaurant = UUID_RE.test(slugOrId)
    ? await Restaurant.findByPk(slugOrId)
    : await Restaurant.findOne({ where: { slug: slugOrId } });

  if (!restaurant || !restaurant.isActive) {
    throw ApiError.notFound('Restaurant not found');
  }
  return restaurant;
}

/**
 * Public, unauthenticated, restaurant-scoped menu tree: only active
 * categories and available menu items are included. This is the endpoint the
 * future QR-ordering flow (customer-facing, no login) will read from.
 */
export async function getPublicMenu(slugOrId: string) {
  const restaurant = await findActiveRestaurant(slugOrId);

  const categories = await Category.findAll({
    where: { restaurantId: restaurant.id, isActive: true },
    order: [
      ['displayOrder', 'ASC'],
      ['createdAt', 'ASC'],
    ],
    include: [
      {
        model: MenuItem,
        as: 'menuItems',
        required: false,
        where: { isAvailable: true },
        include: [
          { model: MenuItemVariant, as: 'variants' },
          { model: MenuItemAddon, as: 'addons', required: false, where: { isAvailable: true } },
        ],
      },
    ],
  });

  return {
    restaurant: { id: restaurant.id, name: restaurant.name, slug: restaurant.slug },
    categories: categories.map((category) => {
      const items = (category.get('menuItems') as MenuItem[] | undefined) ?? [];
      return {
        id: category.id,
        name: category.name,
        description: category.description,
        displayOrder: category.displayOrder,
        items: items
          .slice()
          .sort((a, b) => a.displayOrder - b.displayOrder)
          .map((item) => {
            const variants = (item.get('variants') as MenuItemVariant[] | undefined) ?? [];
            const addons = (item.get('addons') as MenuItemAddon[] | undefined) ?? [];
            return {
              id: item.id,
              name: item.name,
              description: item.description,
              basePrice: item.basePrice,
              imageUrl: item.imageUrl,
              gstRate: item.gstRate,
              isVegetarian: item.isVegetarian,
              isVegan: item.isVegan,
              allergens: item.allergens,
              prepTimeMinutes: item.prepTimeMinutes,
              isBestseller: item.isBestseller,
              dineInAvailable: item.dineInAvailable,
              takeawayAvailable: item.takeawayAvailable,
              deliveryAvailable: item.deliveryAvailable,
              displayOrder: item.displayOrder,
              variants: variants.map((v) => ({
                id: v.id,
                name: v.name,
                priceDelta: v.priceDelta,
                isDefault: v.isDefault,
              })),
              addons: addons.map((a) => ({ id: a.id, name: a.name, price: a.price })),
            };
          }),
      };
    }),
  };
}

interface RealMenuItem {
  id: string;
  name: string;
  category: string | null;
  basePrice: number;
}

async function getRealMenuItemList(restaurantId: string): Promise<RealMenuItem[]> {
  const items = await MenuItem.findAll({
    where: { restaurantId, isAvailable: true },
    include: [{ model: Category, as: 'category', attributes: ['name'] }],
  });
  return items.map((item) => {
    const category = item.get('category') as Category | undefined;
    return { id: item.id, name: item.name, category: category?.name ?? null, basePrice: item.basePrice };
  });
}

export interface SuggestAddonResult {
  item: { id: string; name: string; basePrice: number } | null;
  reason: string | null;
}

/**
 * AI upsell suggestion for the customer-facing cart/review step: given the
 * cart's current items, asks the AI for ONE complementary item plus a short
 * reason - then validates the AI's pick against the restaurant's REAL,
 * currently-available menu before ever returning it. If the AI invents an
 * item, picks something already in the cart, or the call fails/times out for
 * any reason, this returns `{ item: null, reason: null }` rather than ever
 * fabricating a suggestion - it's a nice-to-have, not core functionality, so
 * silently showing nothing is the correct degraded behavior.
 */
export async function suggestAddon(slugOrId: string, cartItems: SuggestAddonInput['cartItems']): Promise<SuggestAddonResult> {
  const restaurant = await findActiveRestaurant(slugOrId);
  const none: SuggestAddonResult = { item: null, reason: null };

  try {
    const menuList = await getRealMenuItemList(restaurant.id);
    if (menuList.length === 0) return none;

    const cartNames = new Set(cartItems.map((c) => c.name.trim().toLowerCase()));
    const candidates = menuList.filter((m) => !cartNames.has(m.name.toLowerCase()));
    if (candidates.length === 0) return none;

    const prompt = [
      'A customer at a restaurant currently has these items in their cart:',
      ...cartItems.map((c) => `- ${c.name}${c.category ? ` (${c.category})` : ''}`),
      '',
      "Here is the restaurant's FULL available menu (choose ONLY from this exact list - never invent an item):",
      ...candidates.map((m) => `- ${m.name}`),
      '',
      'Suggest exactly ONE item from the list above that pairs well with the cart as an upsell/add-on, plus a ' +
        'short one-line reason (under 12 words, e.g. "Pairs well with your order").',
      'Respond with ONLY a JSON object, no markdown, in exactly this shape:',
      '{"itemName": "<exact name from the list above>", "reason": "<short reason>"}',
      'If nothing pairs well, respond with {"itemName": null, "reason": null}.',
    ].join('\n');

    const raw = await callGroqChatCompletion([
      {
        role: 'system',
        content:
          'You are an upsell assistant for a restaurant ordering app. You only ever recommend items that are ' +
          'literally present in the provided menu list, copied verbatim. Respond with raw JSON only.',
      },
      { role: 'user', content: prompt },
    ]);

    const parsed = parseJsonResponse<{ itemName?: string | null; reason?: string | null }>(raw);
    if (!parsed || !parsed.itemName || typeof parsed.itemName !== 'string') return none;

    // Validate against the REAL menu - exact (case-insensitive) name match
    // only. A hallucinated or near-miss name is dropped entirely rather than
    // guessed into existence.
    const matched = candidates.find((m) => m.name.toLowerCase() === parsed.itemName!.trim().toLowerCase());
    if (!matched) {
      console.warn(`[publicMenuService] AI suggested addon "${parsed.itemName}" not found in real menu - dropping`);
      return none;
    }

    const reason =
      typeof parsed.reason === 'string' && parsed.reason.trim() ? parsed.reason.trim().slice(0, 140) : 'Pairs well with your order';

    return { item: { id: matched.id, name: matched.name, basePrice: matched.basePrice }, reason };
  } catch (error) {
    console.error('[publicMenuService] suggestAddon failed unexpectedly - degrading to no suggestion:', error);
    return none;
  }
}

export interface ParsedVoiceOrderItem {
  menuItemId: string;
  name: string;
  basePrice: number;
  quantity: number;
}

export interface ParseVoiceOrderResult {
  matched: ParsedVoiceOrderItem[];
  unmatched: string[];
}

/**
 * Parses a speech-to-text transcript of a spoken order (e.g. "I'll have two
 * bench... I mean two margherita pizzas and a coke") into structured
 * `{ menuItemId, quantity }` lines, matched strictly against the
 * restaurant's REAL, currently-available menu. Anything the AI names that
 * isn't an exact match for a real item, or flags as ambiguous, is returned in
 * `unmatched` instead of being guessed into existence - the customer
 * confirms everything in a review step before it ever reaches the cart.
 */
export async function parseVoiceOrder(slugOrId: string, transcript: string): Promise<ParseVoiceOrderResult> {
  const restaurant = await findActiveRestaurant(slugOrId);
  const trimmed = transcript.trim();
  const empty: ParseVoiceOrderResult = { matched: [], unmatched: trimmed ? [trimmed] : [] };
  if (!trimmed) return empty;

  try {
    const menuList = await getRealMenuItemList(restaurant.id);
    if (menuList.length === 0) return empty;

    const prompt = [
      'A customer at a restaurant spoke this order aloud (transcribed by speech-to-text - it may contain filler ' +
        'words, self-corrections, or mis-transcriptions):',
      `"${trimmed}"`,
      '',
      "Here is the restaurant's FULL available menu (match ONLY to items in this exact list - never invent an " +
        'item name):',
      ...menuList.map((m) => `- ${m.name}`),
      '',
      'Parse the transcript into the list of items actually being ordered. For each distinct item the customer ' +
        'clearly asked for, output its EXACT name copied verbatim from the menu list above, and the quantity ' +
        '(default 1 if unclear). If a phrase does not clearly match any real menu item, or is ambiguous between ' +
        'two items, put the ORIGINAL phrase in "unmatched" instead of guessing.',
      'Respond with ONLY a JSON object, no markdown, in exactly this shape:',
      '{"items": [{"name": "<exact menu name>", "quantity": <integer>}], "unmatched": ["<phrase that could not be matched>"]}',
    ].join('\n');

    const raw = await callGroqChatCompletion([
      {
        role: 'system',
        content:
          'You parse spoken restaurant orders into structured data. You only ever use exact item names copied ' +
          'verbatim from the provided menu list - never invent items. Respond with raw JSON only.',
      },
      { role: 'user', content: prompt },
    ]);

    const parsed = parseJsonResponse<{ items?: Array<{ name?: string; quantity?: number }>; unmatched?: unknown[] }>(raw);
    if (!parsed) return empty;

    const matched: ParsedVoiceOrderItem[] = [];
    const unmatched: string[] = Array.isArray(parsed.unmatched)
      ? parsed.unmatched.filter((u): u is string => typeof u === 'string' && u.trim().length > 0)
      : [];

    for (const entry of parsed.items ?? []) {
      if (!entry || typeof entry.name !== 'string' || !entry.name.trim()) continue;
      const found = menuList.find((m) => m.name.toLowerCase() === entry.name!.trim().toLowerCase());
      if (!found) {
        console.warn(`[publicMenuService] AI parsed voice order item "${entry.name}" not found in real menu - dropping to unmatched`);
        unmatched.push(entry.name);
        continue;
      }
      const rawQuantity = Number(entry.quantity);
      const quantity = Number.isFinite(rawQuantity) && rawQuantity > 0 ? Math.min(Math.round(rawQuantity), 50) : 1;
      matched.push({ menuItemId: found.id, name: found.name, basePrice: found.basePrice, quantity });
    }

    return { matched, unmatched };
  } catch (error) {
    console.error('[publicMenuService] parseVoiceOrder failed unexpectedly - degrading to fully unmatched:', error);
    return empty;
  }
}
