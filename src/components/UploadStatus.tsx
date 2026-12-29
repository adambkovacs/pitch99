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

  return (
    <div
      role="status"
      className="fixed top-3 right-3 z-[100] max-w-xs space-y-2 rounded-xl border px-4 py-3 text-sm shadow-lg"
      style={{ background: "var(--background)", color: "var(--foreground)", borderColor: "var(--border)" }}
    >
      {jobs.map(({ id, total, missing, retry }) =>
        missing ? (
          <div key={id}>
            <p>{`${missing} of ${total} attached files didn't upload.`}</p>
            <button onClick={retry} className="min-h-[44px] pr-4 font-semibold underline cursor-pointer">
              Retry upload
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
  );
}
