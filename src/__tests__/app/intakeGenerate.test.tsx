import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, forwardRef, type ComponentType, type ReactNode } from 'react'

const { push, createPitch, updatePitch } = vi.hoisted(() => ({
  push: vi.fn(),
  createPitch: vi.fn(async () => 'pitch1'),
  updatePitch: vi.fn<(args: { generatedSlides?: unknown }) => Promise<void>>(async () => {}),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('convex/react', () => ({
  useMutation: (name: string) => ({ create: createPitch, update: updatePitch, upload: vi.fn() })[name],
}))
vi.mock('../../../convex/_generated/api', () => ({
  api: { pitches: { create: 'create', update: 'update', generateUploadUrl: 'upload' } },
}))
vi.mock('@/components/SmoothScroll', () => ({ default: ({ children }: { children: ReactNode }) => children }))
// Render motion.* as plain elements so step changes are immediate in jsdom.
vi.mock('framer-motion', () => {
  const cache: Record<string, unknown> = {}
  const strip = ['initial', 'animate', 'exit', 'transition', 'variants', 'custom', 'whileHover', 'whileTap', 'layout']
  return {
    motion: new Proxy({}, {
      get: (_, tag: string) => (cache[tag] ??= forwardRef(function Motion(props: Record<string, unknown>, ref) {
        return createElement(tag, { ...Object.fromEntries(Object.entries(props).filter(([k]) => !strip.includes(k))), ref })
      })),
    }),
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
  }
})

type Answer = () => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const deck = { slides: [{ slide_number: 1, title: 'One' }, { slide_number: 2, title: 'Two' }] }
let calls: string[]
let answers: Record<string, Answer>

// Fill the form (with a GitHub link, so the enrich stage runs) and press Generate.
async function submit() {
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Go to next step' }))
  const { default: IntakePage } = await import('@/app/intake/page') as { default: ComponentType }
  const { container } = render(<IntakePage />)
  fireEvent.change(container.querySelector('input')!, { target: { value: 'Acme' } })
  fireEvent.change(container.querySelector('textarea')!, { target: { value: 'Reporting' } })
  next()
  fireEvent.change(container.querySelector('input:not([type=file])')!, { target: { value: 'https://github.com/a/b' } })
  next()
  next()
  fireEvent.change(container.querySelector('select')!, { target: { value: 'investors' } })
  next()
  fireEvent.click([...container.querySelectorAll('main button')].pop()!)
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  calls = []
  answers = {
    enrich: () => json({ enrichment: { stars: 1 } }),
    research: () => json({ research: { tam: 2 } }),
    generate: () => json(deck),
  }
  // Node's own localStorage global shadows jsdom's and is undefined without a flag.
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: () => null })
  vi.stubGlobal('fetch', vi.fn(async (url: string) => {
    const step = url.split('/').pop()!
    calls.push(step)
    return answers[step]()
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// The first render of the page is slow on a loaded machine; the assertions themselves are counts.
describe('intake generation stages', { timeout: 60_000 }, () => {
  it('starts research while enrichment is still running, and generates from both', async () => {
    let finishEnrich!: (r: Response) => void
    answers.enrich = () => new Promise<Response>((r) => { finishEnrich = r })
    await submit()
    await waitFor(() => expect([...calls].sort()).toEqual(['enrich', 'research']))
    finishEnrich(json({ enrichment: { stars: 1 } }))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
    expect(calls.slice(2)).toEqual(['generate'])
    const sent = JSON.parse(vi.mocked(fetch).mock.calls[2][1]!.body as string)
    expect(sent).toMatchObject({ enrichment: { stars: 1 }, research: { tam: 2 } })
  })

  it('shows the enrichment error when enrichment fails, and does not generate', async () => {
    answers.enrich = () => json({ error: 'Enrich broke' }, 500)
    await submit()
    await screen.findByText('Enrich broke')
    expect(calls).not.toContain('generate')
    expect(createPitch).not.toHaveBeenCalled()
  })

  it('shows the research error when research fails, and does not generate', async () => {
    answers.research = () => json({ error: 'Research broke' }, 500)
    await submit()
    await screen.findByText('Research broke')
    expect(calls).not.toContain('generate')
    expect(createPitch).not.toHaveBeenCalled()
  })

  it('shows the enrichment error when both fail, as before', async () => {
    answers.enrich = () => json({ error: 'Enrich broke' }, 500)
    answers.research = () => json({ error: 'Research broke' }, 500)
    await submit()
    await screen.findByText('Enrich broke')
  })

  it('starts enrichment without waiting for research to answer', async () => {
    answers.research = () => new Promise<Response>(() => {})
    await submit()
    await waitFor(() => expect(calls).toContain('enrich'))
  })

  it('leaves no unhandled rejection when research fails after enrichment already did', async () => {
    let failResearch!: (e: Error) => void
    answers.enrich = () => json({ error: 'Enrich broke' }, 500)
    answers.research = () => new Promise<Response>((_resolve, reject) => { failResearch = reject })
    // A plain function, not a spy: a spy attaches its own handlers to the promise it returns and would hide this.
    vi.stubGlobal('fetch', (url: string) => answers[url.split('/').pop()!]())
    const unhandled = vi.fn()
    process.on('unhandledRejection', unhandled)
    try {
      await submit()
      await screen.findByText('Enrich broke')
      failResearch(new Error('network down'))
      await new Promise((r) => setTimeout(r, 20))
      expect(unhandled).not.toHaveBeenCalled()
    } finally {
      process.off('unhandledRejection', unhandled)
    }
  })
})

// A generate answer that arrives line by line, when the test says so.
function ndjson() {
  let controller!: ReadableStreamDefaultController<Uint8Array>
  const body = new ReadableStream<Uint8Array>({ start(c) { controller = c } })
  return {
    response: new Response(body, { headers: { 'Content-Type': 'application/x-ndjson' } }),
    send: (line: unknown) => controller.enqueue(new TextEncoder().encode(JSON.stringify(line) + '\n')),
    end: () => controller.close(),
  }
}

describe('intake streamed generation', { timeout: 60_000 }, () => {
  it('shows the first slide while the rest is still being written, and saves only the complete deck', async () => {
    const stream = ndjson()
    answers.generate = () => stream.response
    await submit()
    await waitFor(() => expect(calls).toContain('generate'))
    const init = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/pitch/generate')![1]!
    expect(new Headers(init.headers).get('Accept')).toBe('application/x-ndjson')

    // The preview and its one announcement line are there before the first slide, and say nothing yet.
    const preview = await waitFor(() => {
      const el = document.querySelector('section[aria-label="Slides so far"]')
      expect(el).not.toBeNull()
      return el as HTMLElement
    })
    const status = preview.querySelectorAll('[role="status"], [aria-live]')
    expect(status).toHaveLength(1)
    expect(preview.hasAttribute('aria-live')).toBe(false) // the cards themselves are not read out as they change
    expect(status[0].getAttribute('role')).toBe('status')
    expect(status[0].textContent).toBe('')
    const focused = document.activeElement

    stream.send({ slide: { slide_number: 1, title: 'One', eyebrow: 'HOOK', content_blocks: [{ type: 'paragraph', text: 'First words' }] } })
    await screen.findByText('One')
    await screen.findByText('First words')
    expect(status[0].textContent).toBe('Slide 1 is ready: One')
    expect(document.activeElement).toBe(focused) // the preview never takes focus
    expect(preview.querySelector('[tabindex], a, button, input')).toBeNull()
    expect(preview.style.overflowWrap).toBe('anywhere') // a long unbroken title wraps (checked for real in a browser at 320 px)
    expect(createPitch).not.toHaveBeenCalled()
    expect(updatePitch).not.toHaveBeenCalled()

    stream.send({ slide: { slide_number: 2, title: 'Two' } })
    await screen.findByText('Two')
    expect(status[0].textContent).toBe('Slide 2 is ready: Two')
    stream.send(deck)
    stream.end()
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
    expect(createPitch).toHaveBeenCalledTimes(1)
    expect(updatePitch).toHaveBeenCalledTimes(1)
    // the same slides a plain answer saves: slide_number stripped, nothing else changed
    expect(updatePitch.mock.calls[0][0].generatedSlides).toEqual([{ title: 'One' }, { title: 'Two' }])
    expect(calls.filter((c) => c === 'generate')).toHaveLength(1)
  })

  it('saves nothing and shows the failure when the stream is cut after the first slide', async () => {
    const stream = ndjson()
    answers.generate = () => stream.response
    await submit()
    await waitFor(() => expect(calls).toContain('generate'))
    stream.send({ slide: { title: 'One' } })
    await screen.findByText('One')
    stream.end()
    await screen.findByText('Generation failed')
    expect(createPitch).not.toHaveBeenCalled()
    expect(push).not.toHaveBeenCalled()
    expect(calls.filter((c) => c === 'generate')).toHaveLength(1)
  })

  it('shows the same error text for a failure after slides as the plain answer shows for a failure', async () => {
    answers.generate = () => json({ error: 'Internal server error' }, 500)
    await submit()
    await screen.findByText('Generation failed')
    const plain = document.querySelector('[role="alert"]')!.textContent
    cleanup()

    const stream = ndjson()
    answers.generate = () => stream.response
    await submit()
    await waitFor(() => expect(calls.filter((c) => c === 'generate')).toHaveLength(2))
    stream.send({ slide: { title: 'One' } })
    await screen.findByText('One')
    stream.send({ error: 'Internal server error' }) // status 200: the stream had begun
    stream.end()
    await screen.findByText('Generation failed')
    expect(document.querySelector('[role="alert"]')!.textContent).toBe(plain)
    expect(plain).toContain('Internal server error')
    expect(document.querySelector('section[aria-label="Slides so far"]')).toBeNull() // no half deck left on the failure screen
    expect(createPitch).not.toHaveBeenCalled()
  })

  it('renders no preview at all while a plain answer is awaited, as before streaming existed', async () => {
    let finish!: (r: Response) => void
    answers.generate = () => new Promise<Response>((r) => { finish = r })
    await submit()
    await waitFor(() => expect(calls).toContain('generate'))
    expect(document.querySelector('section[aria-label="Slides so far"]')).toBeNull()
    expect(document.querySelector('[role="status"]')).toBeNull()
    finish(json(deck))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
    expect(document.querySelector('section[aria-label="Slides so far"]')).toBeNull()
  })

  it('asks for the plain answer in a browser that cannot read a stream', async () => {
    vi.stubGlobal('TextDecoder', undefined) // one of the pieces a stream reader needs is missing
    await submit()
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
    const init = vi.mocked(fetch).mock.calls.find(([url]) => url === '/api/pitch/generate')![1]!
    expect(init.headers).toEqual({ 'Content-Type': 'application/json' }) // the request as it was before streaming existed
  })
})
