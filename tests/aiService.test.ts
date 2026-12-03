import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest';

// Unit tests for the shared Groq integration itself (model fallback list,
// <think>-block stripping, timeout/failure degradation) - mocked at the
// `axios` boundary (not at `aiService` itself, unlike tests/ai.test.ts) so
// this is a real exercise of callGroqChatCompletion's own logic, without
// ever touching the network.
vi.mock('axios');

import axios from 'axios';
import { callGroqChatCompletion, parseJsonResponse } from '../src/services/aiService';
import { env } from '../src/config/env';

const mockedPost = vi.mocked(axios.post);

function chatCompletionResponse(content: string) {
  return { data: { choices: [{ message: { content } }] } };
}

describe('aiService.callGroqChatCompletion', () => {
  const originalApiKey = env.groq.apiKey;

  beforeEach(() => {
    vi.clearAllMocks();
    env.groq.apiKey = 'test-groq-key';
  });

  afterAll(() => {
    env.groq.apiKey = originalApiKey;
  });

  it('strips a <think>...</think> reasoning block before returning the real answer', async () => {
    mockedPost.mockResolvedValueOnce(
      chatCompletionResponse('<think>the customer wants pizza copy</think>A classic wood-fired margherita.'),
    );

    const result = await callGroqChatCompletion([{ role: 'user', content: 'describe a pizza' }]);

    expect(result).toBe('A classic wood-fired margherita.');
    expect(mockedPost).toHaveBeenCalledTimes(1);
  });

  it('strips an UNCLOSED <think> block (no closing tag) too', async () => {
    mockedPost.mockResolvedValueOnce(chatCompletionResponse('<think>still reasoning and never stops'));

    const result = await callGroqChatCompletion([{ role: 'user', content: 'x' }]);

    expect(result).toBeNull();
  });

  it('tries the next model when one 404s/400s on this key, in the documented order', async () => {
    mockedPost
      .mockRejectedValueOnce({ response: { status: 404, data: { error: { message: 'model not found' } } } })
      .mockResolvedValueOnce(chatCompletionResponse('Second model answered.'));

    const result = await callGroqChatCompletion([{ role: 'user', content: 'x' }]);

    expect(result).toBe('Second model answered.');
    expect(mockedPost).toHaveBeenCalledTimes(2);
    expect(mockedPost.mock.calls[0][1]).toMatchObject({ model: 'qwen/qwen3.6-27b' });
    expect(mockedPost.mock.calls[1][1]).toMatchObject({ model: 'openai/gpt-oss-20b' });
  });

  it('sends max_tokens: 500 and an 8000ms timeout on every call', async () => {
    mockedPost.mockResolvedValueOnce(chatCompletionResponse('ok'));

    await callGroqChatCompletion([{ role: 'user', content: 'x' }]);

    expect(mockedPost.mock.calls[0][1]).toMatchObject({ max_tokens: 500 });
    expect(mockedPost.mock.calls[0][2]).toMatchObject({ timeout: 8000 });
  });

  it('degrades to null (never throws) once every model is exhausted', async () => {
    mockedPost.mockRejectedValue({ code: 'ECONNABORTED', message: 'timeout of 8000ms exceeded' });

    const result = await callGroqChatCompletion([{ role: 'user', content: 'x' }]);

    expect(result).toBeNull();
    expect(mockedPost).toHaveBeenCalledTimes(3); // all 3 models tried
  });

  it('degrades to null on a malformed response body (no choices[0].message.content)', async () => {
    mockedPost.mockResolvedValue({ data: {} });

    const result = await callGroqChatCompletion([{ role: 'user', content: 'x' }]);

    expect(result).toBeNull();
  });

  it('degrades to null without calling the network at all when no API key is configured', async () => {
    env.groq.apiKey = '';

    const result = await callGroqChatCompletion([{ role: 'user', content: 'x' }]);

    expect(result).toBeNull();
    expect(mockedPost).not.toHaveBeenCalled();
  });
});

describe('aiService.parseJsonResponse', () => {
  it('parses a bare JSON object', () => {
    expect(parseJsonResponse<{ a: number }>('{"a": 1}')).toEqual({ a: 1 });
  });

  it('parses a ```json fenced block the model added despite instructions', () => {
    expect(parseJsonResponse<{ a: number }>('```json\n{"a": 2}\n```')).toEqual({ a: 2 });
  });

  it('returns null (never throws) for non-JSON garbage', () => {
    expect(parseJsonResponse('sure, here you go: garlic bread')).toBeNull();
  });

  it('returns null for a null input', () => {
    expect(parseJsonResponse(null)).toBeNull();
  });
});
