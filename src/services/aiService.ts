import axios from 'axios';
import { env } from '../config/env';

// ---------------------------------------------------------------------------
// Shared Groq integration used by every AI-assisted feature (menu
// description drafting, upsell suggestions, voice-order parsing). This is
// the ONLY place that talks to Groq's HTTP API - every feature-specific
// service builds its own prompt and calls `callGroqChatCompletion`, so the
// model-fallback list, timeout, and <think>-block stripping logic lives in
// exactly one place.
//
// Hard rule for every caller: a Groq failure of any kind (missing key,
// timeout, all models exhausted, malformed response) must degrade to `null`
// and log clearly - this module NEVER throws. Every feature built on top of
// it is a nice-to-have ("AI drafts, human approves" / "validate against real
// data, never invent") - it must never be able to break the request it's
// attached to.
// ---------------------------------------------------------------------------

const GROQ_CHAT_COMPLETIONS_URL = 'https://api.groq.com/openai/v1/chat/completions';

// Tried in order - the first model that 404s/400s on a given key is skipped
// and the next is tried. `qwen/qwen3.6-27b` is the one confirmed working on
// this project's key.
const GROQ_MODELS = ['qwen/qwen3.6-27b', 'openai/gpt-oss-20b', 'openai/gpt-oss-120b'] as const;

export interface ChatMessage {
  role: 'system' | 'user';
  content: string;
}

/**
 * Calls Groq's OpenAI-compatible chat completions endpoint, trying each
 * model in `GROQ_MODELS` in turn. Returns the model's reply with any
 * `<think>...</think>` block (qwen is a reasoning model and emits one before
 * its real answer) stripped out, or `null` if the key isn't configured, every
 * model failed, or every reply came back empty/malformed.
 *
 * Exported as a standalone function (not inlined into the feature helpers)
 * specifically so tests can mock/stub it via `vi.mock('../services/aiService')`
 * instead of hitting the real network - see server/tests/ai.*.test.ts.
 */
export async function callGroqChatCompletion(messages: ChatMessage[]): Promise<string | null> {
  const apiKey = env.groq.apiKey;
  if (!apiKey) {
    console.warn('[aiService] GROQ_API_KEY not configured - AI feature degraded to no-op');
    return null;
  }

  for (const model of GROQ_MODELS) {
    try {
      const response = await axios.post(
        GROQ_CHAT_COMPLETIONS_URL,
        {
          model,
          messages,
          max_tokens: 500,
          temperature: 0.4,
        },
        {
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          timeout: 8000,
        },
      );

      let content: unknown = response.data?.choices?.[0]?.message?.content;
      if (typeof content !== 'string' || !content.trim()) {
        console.warn(`[aiService] Groq model ${model} returned an empty/malformed response body`);
        continue;
      }

      // Strip a hidden reasoning block (with or without a closing tag) -
      // 500 max_tokens leaves room for both the <think> block and the real
      // answer, but downstream code must only ever see the real answer.
      content = content.replace(/<think>[\s\S]*?<\/think>/gi, '');
      content = (content as string).replace(/<think>[\s\S]*/gi, '');
      content = (content as string).trim();

      if (!content) {
        console.warn(`[aiService] Groq model ${model} returned only a <think> block, no real answer`);
        continue;
      }

      return content as string;
    } catch (error) {
      const err = error as {
        response?: { status?: number; data?: { error?: { message?: string } } };
        message?: string;
      };
      const status = err?.response?.status;
      const message = err?.response?.data?.error?.message ?? err?.message ?? 'Unknown error';
      console.warn(`[aiService] Groq model ${model} failed (status ${status ?? 'n/a'}): ${message}`);
      // Whatever the failure - this model 404ing/400ing on this key, a
      // timeout, or anything else - fall through and try the next model
      // rather than ever throwing out of this function.
    }
  }

  console.error('[aiService] All Groq models exhausted/unavailable - AI feature degraded to no-op');
  return null;
}

/**
 * Best-effort JSON extraction from a model reply: the prompt always asks for
 * a bare JSON object, but this defensively strips a ```json fenced block if
 * the model added one anyway. Returns `null` (never throws) on anything that
 * doesn't parse, so callers can fall back to an empty/safe result.
 */
export function parseJsonResponse<T>(raw: string | null): T | null {
  if (!raw) return null;
  let text = raw.trim();
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenced) text = fenced[1].trim();
  try {
    return JSON.parse(text) as T;
  } catch {
    console.warn('[aiService] Failed to parse AI response as JSON:', text.slice(0, 200));
    return null;
  }
}
