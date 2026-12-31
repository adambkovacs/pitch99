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

type Answer = (init?: RequestInit) => Response | Promise<Response>
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status })
const deck = { slides: [{ slide_number: 1, title: 'One' }, { slide_number: 2, title: 'Two' }] }
const flag = 'NEXT_PUBLIC_PITCH_PARALLEL_RESEARCH'
let calls: string[]
let answers: Record<string, Answer>

const pressGenerate = () => fireEvent.click(screen.getByRole('button', { name: /generate.*pitch/i }))

async function submit(githubUrl = 'https://github.com/a/b') {
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Go to next step' }))
  const { default: IntakePage } = await import('@/app/intake/page') as { default: ComponentType }
  const { container } = render(<IntakePage />)
  fireEvent.change(container.querySelector('input')!, { target: { value: 'Acme' } })
  fireEvent.change(container.querySelector('textarea')!, { target: { value: 'Reporting' } })
  next()
  fireEvent.change(container.querySelector('input:not([type=file])')!, { target: { value: githubUrl } })
  next()
  next()
  fireEvent.change(container.querySelector('select')!, { target: { value: 'investors' } })
  next()
  pressGenerate()
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  vi.stubEnv(flag, undefined)
  calls = []
  answers = {
    enrich: () => json({ enrichment: { stars: 1 } }),
    research: () => json({ research: { tam: 2 } }),
    generate: () => json(deck),
  }
  // Node's own localStorage global shadows jsdom's and is undefined without a flag.
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: () => null })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init?: RequestInit) => {
    const step = url.split('/').pop()!
    calls.push(step)
    return answers[step](init)
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

// The first render of the page is slow on a loaded machine; the assertions themselves are counts.
describe('intake generation stages', { timeout: 60_000 }, () => {
  it('starts research while enrichment is still running, and generates from both', async () => {
    vi.stubEnv(flag, 'on')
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

  it.each([undefined, '', 'off', 'true', '1', 'ON', ' on '])('admits no research on enrichment failure with flag %s', async (value) => {
    vi.stubEnv(flag, value)
    answers.enrich = () => json({ error: 'Rate limited' }, 429)
    await submit()
    await screen.findByText('Rate limited')
    expect(calls).toEqual(['enrich'])
    expect(createPitch).not.toHaveBeenCalled()
  })

  it('waits for enrichment and starts one research call on a successful retry', async () => {
    answers.enrich = () => json({ error: 'Enrich broke' }, 500)
    await submit()
    await screen.findByText('Enrich broke')
    expect(calls).toEqual(['enrich'])

    let finishEnrich!: (response: Response) => void
    let finishResearch!: (response: Response) => void
    let finishGenerate!: (response: Response) => void
    answers.enrich = () => new Promise((resolve) => { finishEnrich = resolve })
    answers.research = () => new Promise((resolve) => { finishResearch = resolve })
    answers.generate = () => new Promise((resolve) => { finishGenerate = resolve })
    fireEvent.click(screen.getByRole('button', { name: /go back and try again/i }))
    pressGenerate()

    expect(calls).toEqual(['enrich', 'enrich'])
    screen.getByRole('progressbar', { name: /stage 1 of 3/i })
    finishEnrich(json({ enrichment: { stars: 1 } }))
    await screen.findByRole('progressbar', { name: /stage 2 of 3/i })
    expect(calls).toEqual(['enrich', 'enrich', 'research'])
    finishResearch(json({ research: { tam: 2 } }))
    await screen.findByRole('progressbar', { name: /stage 3 of 3/i })
    expect(calls).toEqual(['enrich', 'enrich', 'research', 'generate'])
    finishGenerate(json(deck))
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
    expect(createPitch).toHaveBeenCalledTimes(1)
    expect(updatePitch).toHaveBeenCalledTimes(1)
  })

  it('shows validation failure without researching when a link is malformed', async () => {
    const { POST } = await import('@/app/api/pitch/enrich/route')
    answers.enrich = (init) => POST(new Request('http://localhost/api/pitch/enrich', {
      method: init?.method,
      headers: init?.headers,
      body: init?.body,
    }))
    await submit('https://example.invalid/a/b')
    await screen.findByText(/^At least one URL must be provided/)
    expect(calls).toEqual(['enrich'])
    expect(createPitch).not.toHaveBeenCalled()
  })

  it.each(['', '   '])('researches once and skips enrichment for a blank link %j', async (value) => {
    await submit(value)
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
    expect(calls).toEqual(['research', 'generate'])
  })

  it('shows the research error when research fails, and does not generate', async () => {
    answers.research = () => json({ error: 'Research broke' }, 500)
    await submit()
    await screen.findByText('Research broke')
    expect(calls).not.toContain('generate')
    expect(createPitch).not.toHaveBeenCalled()
  })

  it('shows the enrichment error when both fail, as before', async () => {
    vi.stubEnv(flag, 'on')
    answers.enrich = () => json({ error: 'Enrich broke' }, 500)
    answers.research = () => json({ error: 'Research broke' }, 500)
    await submit()
    await waitFor(() => expect(calls).toEqual(['research', 'enrich']))
    expect(createPitch).not.toHaveBeenCalled()
    await screen.findByText('Enrich broke')
  })
})
