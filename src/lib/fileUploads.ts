/* Attached-file uploads. They run outside any component, so they carry on across the
   move from /intake to /pitch/[id].
   ponytail: files live in memory only, so closing the tab drops unfinished ones
   (UploadStatus warns first). Persist to IndexedDB if that ever matters. */

export type StoredFile = { name: string; url: string; type: string };
export type UploadJob = {
  id: number;
  total: number;
  /** 0 while still uploading; the number of files not attached once it has failed. */
  missing: number;
  retry: () => void;
};

let jobs: readonly UploadJob[] = [];
let nextId = 0;
const listeners = new Set<() => void>();

function publish(id: number, job?: UploadJob) {
  jobs = [...jobs.filter((j) => j.id !== id), ...(job ? [job] : [])];
  listeners.forEach((listener) => listener());
}

export const getUploadJobs = () => jobs;
export const dismissUploadJob = (id: number) => publish(id);
export function subscribeUploadJobs(listener: () => void) {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}

/** Starts uploading at once. Call the returned function when there is a pitch to attach the files to. */
export function startFileUploads(files: File[], getUploadUrl: () => Promise<string>) {
  const done: StoredFile[] = new Array(files.length);
  const stored = () => done.filter(Boolean);
  let save: ((files: StoredFile[]) => Promise<unknown>) | undefined;

  // Uploads whatever is not stored yet, and attaches files as they land so a closed tab keeps them.
  const run = () =>
    Promise.allSettled(
      files.map(async (file, i) => {
        if (done[i]) return;
        const result = await fetch(await getUploadUrl(), {
          method: "POST",
          headers: { "Content-Type": file.type },
          body: file,
        });
        if (!result.ok) throw new Error(`Upload failed (${result.status})`);
        const { storageId } = (await result.json()) as { storageId: string };
        done[i] = { name: file.name, url: `${process.env.NEXT_PUBLIC_CONVEX_URL}/api/storage/${storageId}`, type: file.type };
        if (stored().length < files.length) await save?.(stored());
      })
    );
  const first = run();

  return (attach: (files: StoredFile[]) => Promise<unknown>) => {
    save = attach;
    const id = nextId++;
    const job = (missing: number): UploadJob => ({ id, total: files.length, missing, retry: () => void finish() });
    const finish = async () => {
      publish(id, job(0));
      await first;
      await run(); // one automatic retry of anything that failed
      let missing = files.length - stored().length;
      try {
        if (stored().length) await attach(stored());
      } catch {
        missing = files.length;
      }
      publish(id, missing ? job(missing) : undefined);
    };
    if (stored().length) attach(stored()).catch(() => {}); // finish() attaches again and reports errors
    void finish();
  };
}
