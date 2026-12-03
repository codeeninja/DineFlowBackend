import { Op } from 'sequelize';
import { TableSession, RestaurantTable } from '../models';
import { env } from '../config/env';
import { closeSession } from './tableService';

/**
 * A dine-in table session left open past `env.tableSessionAutoClose.maxHours`
 * (default 3.5h) is almost certainly stale - the party left and a staff
 * member forgot to close it out via the Tables page - rather than a
 * genuinely multi-hour sitting. Auto-closing it frees the table (flips it
 * to `awaiting_cleaning`, same as a manual close) instead of leaving it
 * stuck "occupied" indefinitely and blocking new customers/staff from
 * seating anyone there.
 *
 * Reuses `tableService.closeSession` directly - same transactional,
 * row-locked close path a staff member's own "Close session" button uses,
 * so this can never race with (or duplicate) a real close happening at the
 * same moment; the loser of that race just finds the session already
 * closed and is skipped.
 */
export async function autoCloseStaleTableSessions(): Promise<number> {
  const cutoff = new Date(Date.now() - env.tableSessionAutoClose.maxHours * 60 * 60 * 1000);

  const staleSessions = await TableSession.findAll({
    where: { status: 'active', openedAt: { [Op.lte]: cutoff } },
    include: [{ model: RestaurantTable, as: 'table', attributes: ['id', 'restaurantId', 'tableNumber'] }],
  });

  let closedCount = 0;
  for (const session of staleSessions) {
    const table = session.get('table') as RestaurantTable | undefined;
    if (!table) continue; // orphaned row - shouldn't happen, skip defensively

    try {
      await closeSession(table.restaurantId, table.id, session.id);
      closedCount += 1;
      // eslint-disable-next-line no-console
      console.log(
        `[tableSessionAutoClose] Closed stale session ${session.id} on table ${table.tableNumber} ` +
          `(open since ${session.openedAt.toISOString()}, past the ${env.tableSessionAutoClose.maxHours}h limit)`,
      );
    } catch (err) {
      // Most likely "already closed" from a genuine race with a manual
      // close happening at the same moment - not a real failure, just skip.
      // eslint-disable-next-line no-console
      console.warn(`[tableSessionAutoClose] Could not close session ${session.id}:`, (err as Error).message);
    }
  }

  return closedCount;
}

let intervalHandle: NodeJS.Timeout | undefined;

/** Starts the periodic background check. Call once at server boot. */
export function startTableSessionAutoCloseJob(): void {
  if (intervalHandle) return; // already running - don't double-schedule
  const intervalMs = env.tableSessionAutoClose.checkIntervalMinutes * 60 * 1000;
  intervalHandle = setInterval(() => {
    autoCloseStaleTableSessions().catch((err) => {
      // eslint-disable-next-line no-console
      console.error('[tableSessionAutoClose] Check run failed:', err);
    });
  }, intervalMs);
  // Don't let this timer alone keep the process alive (e.g. during tests).
  intervalHandle.unref();
}

export function stopTableSessionAutoCloseJob(): void {
  if (intervalHandle) {
    clearInterval(intervalHandle);
    intervalHandle = undefined;
  }
}
