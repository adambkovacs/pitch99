import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ANSWER_MS, getUploadJobs, startFileUploads, STALL_MS } from '@/lib/fileUploads'

// A storage server that accepts the request and then goes quiet, unless told to move bytes or answer.
const sent: FakeXHR[] = []
class FakeXHR {
  upload: { onprogress?: () => void; onload?: () => void } = {}
  status = 0
  responseText = ''
  aborted = false
  onload?: () => void
  onerror?: () => void
  onabort?: () => void
  open() {}
  setRequestHeader() {}
  send() { sent.push(this) }
  abort() { this.aborted = true; this.onabort?.() }
  answer() { this.status = 200; this.responseText = JSON.stringify({ storageId: 's1' }); this.onload?.() }
}

const file = () => new File(['x'], 'a.pdf', { type: 'application/pdf' })
const begin = () => {
  const save = vi.fn(async () => {})
  startFileUploads([file()], async () => 'https://upload.test').attach(0, save)
  return save
}

beforeEach(() => {
  sent.length = 0
  vi.useFakeTimers()
  vi.stubGlobal('XMLHttpRequest', FakeXHR)
})
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals() })

describe('a stalled upload', () => {
  it('is given up after two silent periods and offers Retry, which then attaches the file', async () => {
    const save = begin()
    await vi.advanceTimersByTimeAsync(STALL_MS - 1)
    expect(sent.map((x) => x.aborted)).toEqual([false])
    expect(getUploadJobs().at(-1)!.missing).toBe(0) // still "Uploading"

    await vi.advanceTimersByTimeAsync(1) // first attempt stalls, the automatic retry starts
    expect(sent.map((x) => x.aborted)).toEqual([true, false])
    await vi.advanceTimersByTimeAsync(STALL_MS)
    expect(sent.map((x) => x.aborted)).toEqual([true, true])
    const job = getUploadJobs().at(-1)!
    expect(job.missing).toBe(1) // the banner now shows Retry upload
    expect(save).not.toHaveBeenCalled()

    job.retry()
    await vi.advanceTimersByTimeAsync(0)
    sent.at(-1)!.answer()
    await vi.advanceTimersByTimeAsync(0)
    expect(save).toHaveBeenCalledWith([expect.objectContaining({ name: 'a.pdf' })])
    expect(getUploadJobs().some((j) => j.id === job.id)).toBe(false)
  })

  it('is not given up while bytes keep moving, however long it takes', async () => {
    begin()
    for (let i = 0; i < 20; i++) {
      await vi.advanceTimersByTimeAsync(STALL_MS - 1)
      sent[0].upload.onprogress!()
    }
    expect(sent.map((x) => x.aborted)).toEqual([false])
    expect(getUploadJobs().at(-1)!.missing).toBe(0)
  })
  // Progress stops once the browser has handed the whole file over, but on a slow link the last
  // buffered part is still on its way, so the answer gets a longer wait.
  it('waits longer for the answer once the whole file has been handed over', async () => {
    begin()
    await vi.advanceTimersByTimeAsync(STALL_MS - 1)
    sent[0].upload.onload!()
    await vi.advanceTimersByTimeAsync(ANSWER_MS - 1)
    expect(sent.map((x) => x.aborted)).toEqual([false])
    await vi.advanceTimersByTimeAsync(1)
    expect(sent.map((x) => x.aborted)).toEqual([true, false])
  })
})
