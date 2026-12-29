/* Attached-file uploads. They run outside any component, so they carry on across the
   move from /intake to /pitch/[id].
   ponytail: files live in memory only, so closing the tab drops unfinished ones
   (UploadStatus warns first). Persist to IndexedDB if that ever matters. */

export type StoredFile = { name: string; url: string; type: string };
export type UploadJob = {
  id: number;
  total: number;
  /** Files that are not in storage after the attempts ended. 0 while still uploading. */
  missing: number;
  /** Files that are in storage but could not be saved to the pitch. */
  unlinked: number;
  retry: () => void;
};

/** An upload is given up when no progress is reported for this long. Not a cap on total time: slow uploads carry on.
 *  Progress events arrive in bursts on slow links, so 30 s aborted healthy uploads below about 120 kbit/s. */
export const STALL_MS = 120_000;
/** Once the whole file is handed over, progress stops while the last buffered part is still on its way: wait longer for the answer. */
export const ANSWER_MS = 120_000;

// XMLHttpRequest, not fetch: fetch cannot see upload progress, so it cannot tell slow from stuck.
function send(url: string, file: File) {
  return new Promise<string>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    let timer: ReturnType<typeof setTimeout>;
    let limit = STALL_MS;
    const alive = () => {
      clearTimeout(timer);
      timer = setTimeout(() => xhr.abort(), limit);
    };
    const fail = () => {
      clearTimeout(timer);
      reject(new Error(`Upload failed (${xhr.status})`));
    };
    xhr.upload.onprogress = alive;
    xhr.upload.onload = () => {
      limit = ANSWER_MS;
      alive();
    };
    xhr.onerror = xhr.onabort = fail;
    xhr.onload = () => {
      try {
        if (xhr.status < 200 || xhr.status >= 300) return fail();
        clearTimeout(timer);
        resolve((JSON.parse(xhr.responseText) as { storageId: string }).storageId);
      } catch {
        fail();
      }
    };
    xhr.open("POST", url);
    xhr.setRequestHeader("Content-Type", file.type);
    xhr.send(file);
    alive();
  });
}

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

/** Starts uploading at once. Pass `stored()` to the call that creates the pitch, then call `attach`. */
export function startFileUploads(files: File[], getUploadUrl: () => Promise<string>) {
  const done: StoredFile[] = new Array(files.length);
  const stored = () => done.filter(Boolean);
  let save: ((files: StoredFile[]) => Promise<unknown>) | undefined;
  let linked = 0; // how many files the pitch is known to hold

  // Saves the whole list so far, so repeating it (after a dropped connection, or twice) changes nothing.
  const link = async () => {
    const all = stored();
    if (!save || all.length <= linked) return;
    await save(all);
    linked = Math.max(linked, all.length);
  };

  // Uploads whatever is not stored yet, and links files as they land so a closed tab keeps them.
  const run = () =>
    Promise.allSettled(
      files.map(async (file, i) => {
        if (done[i]) return;
        const storageId = await send(await getUploadUrl(), file);
        done[i] = { name: file.name, url: `${process.env.NEXT_PUBLIC_CONVEX_URL}/api/storage/${storageId}`, type: file.type };
        if (stored().length < files.length) await link().catch(() => {}); // the last one is linked, with a retry, in finish()
      })
    );
  const first = run();

  return {
    stored,
    /** Call once the pitch exists. `saved` is how many files were already written with it. */
    attach(saved: number, attach: (files: StoredFile[]) => Promise<unknown>) {
      linked = saved;
      save = attach;
      if (linked === files.length) return; // everything went in with the pitch: nothing left to do or show
      const id = nextId++;
      const job = (missing: number, unlinked: number): UploadJob => ({ id, total: files.length, missing, unlinked, retry: () => void finish() });
      let running = false;
      const finish = async () => {
        if (running) return;
        running = true;
        publish(id, job(0, 0));
        link().catch(() => {}); // files that landed while the pitch was being saved
        await first;
        await run(); // one automatic retry of anything that failed or stalled
        await link().catch(link).catch(() => {}); // and one of the link
        running = false;
        const missing = files.length - stored().length;
        const unlinked = stored().length - linked;
        publish(id, missing || unlinked ? job(missing, unlinked) : undefined);
      };
      void finish();
    },
  };
}
