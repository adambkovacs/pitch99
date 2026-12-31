import { describe, it, expect, vi } from 'vitest'
import { slideScanner, readDeck } from '@/lib/deckStream'

const slides = [
  { slide_number: 1, title: 'Braces } and "quotes" \\ in text', content_blocks: [{ type: 'stat_grid', stats: [{ value: '$8B', label: 'a ] b' }] }] },
  { slide_number: 2, title: 'Two', content_blocks: [] },
  { slide_number: 3, title: 'Three', content_blocks: [{ type: 'paragraph', text: 'x' }] },
]
const answer = '```json\n' + JSON.stringify({ slides }, null, 2) + '\n```'

// A Response whose body arrives in the given pieces.
const streamed = (pieces: string[], type = 'application/x-ndjson') =>
  new Response(new ReadableStream({
    start(c) { pieces.forEach((p) => c.enqueue(new TextEncoder().encode(p))); c.close() },
  }), { headers: { 'Content-Type': type } })
const lines = (...items: unknown[]) => items.map((i) => JSON.stringify(i) + '\n').join('')
const everyTwo = (text: string) => text.match(/[\s\S]{1,2}/g)!

describe('slideScanner', () => {
  it('yields each slide as soon as its last character arrives, however the text is split', () => {
    const scan = slideScanner()
    const seen: unknown[] = []
    const completeAt: number[] = []
    answer.split('').forEach((ch, i) => { for (const s of scan(ch)) { seen.push(s); completeAt.push(i) } })
    expect(seen).toEqual(slides)
    // slide 1 is out before any of slide 2 has arrived
    expect(answer.slice(0, completeAt[0] + 1)).not.toContain('"Two"')
    expect(answer.slice(completeAt[0] + 1)).toContain('"Two"')
  })

  it('stops quietly at malformed JSON and never yields a broken slide', () => {
    const scan = slideScanner()
    const out = [...scan('{"slides":[{"title":"One"},{"title": oops}'), ...scan(',{"title":"Three"}]}')]
    expect(out).toEqual([{ title: 'One' }])
  })

  it('yields nothing for an answer without a slides array', () => {
    expect(slideScanner()('{"deck":[{"title":"One"}]}')).toEqual([])
  })

  it('reads only the slides array of the answer itself, not one nested before it', () => {
    const nested = '{"example":{"slides":[{"title":"Example"}]},"notes":[{"slides":[{"title":"Also not"}]}],"slides":[{"title":"Actual"}]}'
    for (const size of [1, 7, nested.length]) {
      const scan = slideScanner()
      const seen = nested.match(new RegExp(`[\\s\\S]{1,${size}}`, 'g'))!.flatMap((piece) => scan(piece))
      expect(seen).toEqual([{ title: 'Actual' }])
    }
  })

  it('yields nothing when the only slides array is nested', () => {
    expect(slideScanner()('{"deck":{"slides":[{"title":"One"}]}}')).toEqual([])
  })
})

describe('readDeck', () => {
  it('reports slides as they arrive and returns the final deck line unchanged', async () => {
    const onSlides = vi.fn()
    const body = lines({ slide: slides[0] }, { slide: slides[1] }, { slides })
    const deck = await readDeck(streamed(everyTwo(body)), onSlides)
    expect(deck).toEqual({ slides })
    // an empty list first: the stream has begun, so the page can set up the preview before slide 1
    expect(onSlides.mock.calls.map(([s]) => s)).toEqual([[], [slides[0]], [slides[0], slides[1]]])
  })

  it('uses the final deck without waiting for a clean close or reading another frame', async () => {
    const cancel = vi.fn()
    const afterEnd = vi.fn(() => { throw new Error('connection reset after the deck') })
    const body = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode(lines({ slide: slides[0] })))
        controller.enqueue(new TextEncoder().encode(lines({ slides })))
      },
      pull: afterEnd,
      cancel,
    }, { highWaterMark: 0 })
    const res = new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } })
    const preview = vi.fn()
    await expect(readDeck(res, preview)).resolves.toEqual({ slides })
    expect(preview.mock.calls.map(([s]) => s)).toEqual([[], [slides[0]]])
    expect(afterEnd).not.toHaveBeenCalled()
    expect(cancel).toHaveBeenCalledOnce()
  })

  it('keeps a character whose bytes arrive in two pieces', async () => {
    const bytes = new TextEncoder().encode(lines({ slide: { title: 'Café ✓ 日本語 🚀' } }, { slides }))
    const pieces = Array.from({ length: Math.ceil(bytes.length / 3) }, (_, i) => bytes.slice(i * 3, i * 3 + 3))
    const res = new Response(new ReadableStream({ start(c) { pieces.forEach((p) => c.enqueue(p)); c.close() } }), { headers: { 'Content-Type': 'application/x-ndjson' } })
    const onSlides = vi.fn()
    await readDeck(res, onSlides)
    expect(onSlides.mock.calls.at(-1)![0]).toEqual([{ title: 'Café ✓ 日本語 🚀' }])
  })

  it('returns a plain JSON answer as before when the response is not a stream', async () => {
    const onSlides = vi.fn()
    expect(await readDeck(new Response(JSON.stringify({ slides }), { headers: { 'Content-Type': 'application/json' } }), onSlides)).toEqual({ slides })
    expect(onSlides).not.toHaveBeenCalled()
  })

  it.each(['null', '"incomplete"', '[]'])('reports an interrupted deck for a non-object frame %s', async (frame) => {
    await expect(readDeck(streamed([frame + '\n', lines({ slides })]), vi.fn())).rejects.toThrow('interrupted')
  })

  it('fails when the stream ends before the final deck, even after slides were shown', async () => {
    const onSlides = vi.fn()
    await expect(readDeck(streamed([lines({ slide: slides[0] })]), onSlides)).rejects.toThrow('interrupted')
    expect(onSlides).toHaveBeenLastCalledWith([slides[0]])
  })

  it('fails with the server error line', async () => {
    await expect(readDeck(streamed([lines({ slide: slides[0] }, { error: 'Internal server error' })]), vi.fn())).rejects.toThrow('Internal server error')
  })

  it('fails on a malformed line', async () => {
    await expect(readDeck(streamed(['{"slide": {"title"\n', lines({ slides })]), vi.fn())).rejects.toThrow('interrupted')
  })

  it('still returns the deck in a browser without a stream reader, and shows no slides on the way', async () => {
    const res = streamed([lines({ slide: slides[0] }, { slides })])
    Object.defineProperty(res, 'body', { value: null })
    res.text = async () => lines({ slide: slides[0] }, { slides })
    const onSlides = vi.fn()
    expect(await readDeck(res, onSlides)).toEqual({ slides })
    expect(onSlides).not.toHaveBeenCalled()
  })
})
