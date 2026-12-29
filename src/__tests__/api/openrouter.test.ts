import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { chatCompletion, MODELS } from '@/lib/openrouter'

// Mock global fetch
const mockFetch = vi.fn()
global.fetch = mockFetch

describe('chatCompletion', () => {
  const originalEnv = process.env

  beforeEach(() => {
    vi.clearAllMocks()
    process.env = { ...originalEnv, OPENROUTER_API_KEY: 'test-api-key-123' }
  })

  afterEach(() => {
    process.env = originalEnv
  })

  it('sends correct headers', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'response' } }],
      }),
    })

    await chatCompletion({
      model: MODELS.RESEARCH,
      messages: [{ role: 'user', content: 'Hello' }],
    })

    expect(mockFetch).toHaveBeenCalledWith(
      'https://openrouter.ai/api/v1/chat/completions',
      expect.objectContaining({
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: 'Bearer test-api-key-123',
          'HTTP-Referer': 'https://pitch99.vercel.app',
          'X-Title': 'Pitch99',
        },
      })
    )
  })

  it('uses correct model in request body', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'response' } }],
      }),
    })

    await chatCompletion({
      model: MODELS.AGENTIC,
      messages: [{ role: 'user', content: 'test' }],
    })

    const callArgs = mockFetch.mock.calls[0]
    const body = JSON.parse(callArgs[1].body)

    expect(body.model).toBe('x-ai/grok-4.20-multi-agent-beta')
    expect(body.temperature).toBe(0.7)
    expect(body.max_tokens).toBe(4096)
    expect(body.stream).toBe(false)
  })

  it('handles API errors gracefully', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: false,
      status: 429,
      text: async () => 'Rate limit exceeded',
    })

    await expect(
      chatCompletion({
        model: MODELS.RESEARCH,
        messages: [{ role: 'user', content: 'Hello' }],
      })
    ).rejects.toThrow('OpenRouter API error: 429 Rate limit exceeded')
  })

  it('returns message content from response', async () => {
    mockFetch.mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        choices: [{ message: { content: 'Generated pitch deck content' } }],
      }),
    })

    const result = await chatCompletion({
      model: MODELS.RESEARCH,
      messages: [{ role: 'user', content: 'Generate a pitch' }],
    })

    expect(result).toBe('Generated pitch deck content')
  })

  describe('streamed (with a text callback)', () => {
    const sse = (pieces: string[], type = 'text/event-stream') =>
      new Response(new ReadableStream({
        start(c) { pieces.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close() },
      }), { headers: { 'Content-Type': type } })
    const chunk = (content: string) => `data: ${JSON.stringify({ choices: [{ delta: { content } }] })}\n\n`
    const ask = (onText: (t: string) => void) =>
      chatCompletion({ model: MODELS.AGENTIC, messages: [{ role: 'user', content: 'x' }] }, onText)

    it('asks for a stream, passes text on as it arrives and returns the whole answer', async () => {
      const whole = ': OPENROUTER PROCESSING\n\n' + chunk('{"sli') + chunk('des":') + 'data: {"choices":[{"delta":{}}]}\n\n' + chunk('[]}') + 'data: [DONE]\n\n'
      // split in the middle of lines, as the network does
      mockFetch.mockResolvedValueOnce(sse(whole.match(/[\s\S]{1,9}/g)!))
      const seen: string[] = []
      expect(await ask((t) => seen.push(t))).toBe('{"slides":[]}')
      expect(seen).toEqual(['{"sli', 'des":', '[]}'])
      expect(JSON.parse(mockFetch.mock.calls[0][1].body).stream).toBe(true)
    })

    it('fails when the provider reports an error in the middle of the stream', async () => {
      mockFetch.mockResolvedValueOnce(sse([chunk('{"sli'), 'data: {"error":{"message":"overloaded"},"choices":[]}\n\n']))
      await expect(ask(() => {})).rejects.toThrow('overloaded')
    })

    it('reads a plain JSON answer when the provider does not stream', async () => {
      mockFetch.mockResolvedValueOnce(sse([JSON.stringify({ choices: [{ message: { content: 'whole' } }] })], 'application/json'))
      const seen: string[] = []
      expect(await ask((t) => seen.push(t))).toBe('whole')
      expect(seen).toEqual(['whole'])
    })

    it('fails when the stream carries no text', async () => {
      mockFetch.mockResolvedValueOnce(sse(['data: [DONE]\n\n']))
      await expect(ask(() => {})).rejects.toThrow('OpenRouter returned no content')
    })
  })
})
