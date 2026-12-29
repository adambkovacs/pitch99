"use client";

import { useEffect, useSyncExternalStore } from "react";
import { dismissUploadJob, getUploadJobs, subscribeUploadJobs, type UploadJob } from "@/lib/fileUploads";

const none: readonly UploadJob[] = [];

export default function UploadStatus() {
  const jobs = useSyncExternalStore(subscribeUploadJobs, getUploadJobs, () => none);
  const atRisk = jobs.length > 0;

  useEffect(() => {
    if (!atRisk) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [atRisk]);

  if (!atRisk) return null;
  const failed = jobs.some((job) => job.missing || job.unlinked);

  return (
    // One row under the pages' top bars and corner badges, above their content. While uploading it is a
    // single line that takes no clicks; only the box with the Retry and Dismiss buttons does.
    <div className="pointer-events-none fixed inset-x-0 top-14 z-[100] flex justify-center px-2">
    <div
      role="status"
      className={`space-y-1 rounded-xl border px-3 py-2 text-center text-xs shadow-lg ${failed ? "pointer-events-auto max-w-[60vw] sm:max-w-sm" : "min-[360px]:whitespace-nowrap"}`}
      style={{ background: "var(--background)", color: "var(--foreground)", borderColor: "var(--border)" }}
    >
      {jobs.map(({ id, total, missing, unlinked, retry }) =>
        missing || unlinked ? (
          <div key={id}>
            <p>
              {missing
                ? `${missing} of ${total} attached files didn't upload.`
                : `${unlinked} uploaded ${unlinked === 1 ? "file" : "files"} couldn't be saved to the pitch.`}
            </p>
            <button onClick={retry} className="min-h-[44px] pr-4 font-semibold underline cursor-pointer">
              {missing ? "Retry upload" : "Retry saving"}
            </button>
            <button onClick={() => dismissUploadJob(id)} className="min-h-[44px] underline cursor-pointer">
              Dismiss
            </button>
          </div>
        ) : (
          <p key={id}>{`Uploading ${total} attached ${total === 1 ? "file" : "files"}. Keep this tab open.`}</p>
        )
      )}
    </div>
    </div>
  );
}
