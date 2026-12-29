import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createElement, forwardRef, type ComponentType, type ReactNode } from 'react'

const { push, createPitch, updatePitch, generateUploadUrl } = vi.hoisted(() => ({
  push: vi.fn(),
  createPitch: vi.fn(async () => 'pitch1'),
  updatePitch: vi.fn<(args: { files?: { name: string }[] }) => Promise<void>>(async () => {}),
  generateUploadUrl: vi.fn(async () => 'https://upload.test'),
}))
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }))
vi.mock('convex/react', () => ({
  useMutation: (name: string) => ({ create: createPitch, update: updatePitch, upload: generateUploadUrl })[name],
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
      get: (_, tag: string) => (cache[tag] ??= forwardRef((props: Record<string, unknown>, ref) =>
        createElement(tag, { ...Object.fromEntries(Object.entries(props).filter(([k]) => !strip.includes(k))), ref }))),
    }),
    AnimatePresence: ({ children }: { children: ReactNode }) => children,
  }
})

const calls: string[] = []
let upload: (file: File) => Promise<Response>
const stored = async () => new Response(JSON.stringify({ storageId: 's1' }))

// Fill the form with the given files and press Generate.
async function submit(names: string[]) {
  const next = () => fireEvent.click(screen.getByRole('button', { name: 'Go to next step' }))
  const { default: IntakePage } = await import('@/app/intake/page') as { default: ComponentType }
  const { container } = render(<IntakePage />)
  fireEvent.change(container.querySelector('input')!, { target: { value: 'Acme' } })
  fireEvent.change(container.querySelector('textarea')!, { target: { value: 'Reporting' } })
  next()
  fireEvent.change(container.querySelector('input[type=file]')!, {
    target: { files: names.map((n) => new File(['x'], n, { type: 'application/pdf' })) },
  })
  await screen.findByText(names[0])
  next()
  next()
  fireEvent.change(container.querySelector('select')!, { target: { value: 'investors' } })
  next()
  fireEvent.click([...container.querySelectorAll('main button')].pop()!)
}

beforeEach(() => {
  vi.resetModules()
  vi.clearAllMocks()
  calls.length = 0
  // Node's own localStorage global shadows jsdom's and is undefined without a flag.
  vi.stubGlobal('localStorage', { setItem: vi.fn(), getItem: () => null })
  vi.stubGlobal('fetch', vi.fn(async (url: string, init: RequestInit) => {
    if (url === 'https://upload.test') return upload(init.body as File)
    const step = url.split('/').pop()!
    calls.push(step)
    return new Response(JSON.stringify(step === 'generate' ? { slides: [{ title: 't' }] } : { research: {} }))
  }))
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

// The first render of the page is slow on a loaded machine; the assertions themselves are counts.
describe('intake file uploads', { timeout: 60_000 }, () => {
  it('shows the finished pitch while an upload never resolves', async () => {
    upload = () => new Promise<Response>(() => {})
    await submit(['a.pdf'])
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
  })

  it('a failed upload is not a failed generation and repeats no LLM call', async () => {
    upload = async () => { throw new TypeError('Failed to fetch') }
    await submit(['a.pdf'])
    await waitFor(() => expect(push).toHaveBeenCalledWith('/pitch/pitch1'))
    expect(screen.queryByText('Generation failed')).toBeNull()
    expect(calls).toEqual(['research', 'generate'])
  })

  it('attaches the files to the new pitch once they are stored', async () => {
    upload = stored
    await submit(['a.pdf', 'b.pdf'])
    await waitFor(() => expect(updatePitch).toHaveBeenLastCalledWith({
      id: 'pitch1',
      files: ['a.pdf', 'b.pdf'].map((name) => expect.objectContaining({ name, type: 'application/pdf' })),
    }))
  })

  it('warns about a file that did not upload, and Retry upload sends only that file', async () => {
    const sent: string[] = []
    let broken = true
    upload = async (file) => {
      sent.push(file.name)
      if (file.name === 'b.pdf' && broken) return new Response('no', { status: 500 })
      return stored()
    }
    const { default: UploadStatus } = await import('@/components/UploadStatus')
    render(<UploadStatus />)
    await submit(['a.pdf', 'b.pdf'])
    await screen.findByText("1 of 2 attached files didn't upload.")
    expect(updatePitch).toHaveBeenLastCalledWith({ id: 'pitch1', files: [expect.objectContaining({ name: 'a.pdf' })] })
    expect(sent).toEqual(['a.pdf', 'b.pdf', 'b.pdf'])

    broken = false
    fireEvent.click(screen.getByRole('button', { name: 'Retry upload' }))
    await waitFor(() => expect(screen.queryByRole('status')).toBeNull())
    expect(sent).toEqual(['a.pdf', 'b.pdf', 'b.pdf', 'b.pdf'])
    expect(updatePitch.mock.lastCall![0].files!.map((f) => f.name)).toEqual(['a.pdf', 'b.pdf'])
    expect(calls).toEqual(['research', 'generate'])
  })

  it('does not upload again when generation is retried', async () => {
    let uploads = 0
    upload = async () => { uploads++; return stored() }
    const answer = vi.mocked(fetch).getMockImplementation()!
    let fail = true
    vi.mocked(fetch).mockImplementation(async (url, init) => {
      if (url === '/api/pitch/generate' && fail) { fail = false; throw new TypeError('offline') }
      return answer(url, init)
    })
    await submit(['a.pdf'])
    fireEvent.click(await screen.findByRole('button', { name: 'Go back and try again' }))
    fireEvent.click([...document.querySelectorAll('main button')].pop()!)
    await waitFor(() => expect(updatePitch).toHaveBeenLastCalledWith(expect.objectContaining({ files: expect.any(Array) })))
    expect(uploads).toBe(1)
  })
})
