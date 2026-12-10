"use client";

import { useParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";
import { ArchiveStatusBar } from "@/components/layout/ArchiveStatusBar";
import { UserNav } from "@/components/layout/UserNav";
import { UsernameSearch } from "@/components/layout/UsernameSearch";
import { ErrorPanel } from "@/components/import/ErrorPanel";
import { ImportScreen } from "@/components/import/ImportScreen";
import { InterruptedPanel } from "@/components/import/InterruptedPanel";
import { useArchive } from "@/context/ArchiveContext";
import { Skeleton } from "@/components/ui/Controls";

/**
 * Wraps every /u/<username>/… page. It asks the ArchiveProvider to open that user, then shows
 * whichever screen matches the current state (loading, importing, error, or the real pages).
 */
export default function UserLayout({ children }: { children: ReactNode }) {
  const params = useParams<{ username: string }>();
  const name = decodeURIComponent(params.username);
  const archive = useArchive();
  const { open } = archive;
  const [switching, setSwitching] = useState(false);

  useEffect(() => {
    open(name);
  }, [name, open]);

  // The first render after navigating still holds the previous user's state; treat that as loading.
  const matches = archive.username?.toLowerCase() === name.toLowerCase();
  const phase = matches ? archive.phase : "loading";

  return (
    <div className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
      {phase === "ready" && archive.data && (
        <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            {archive.data.meta.profile?.avatar && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={archive.data.meta.profile.avatar} alt="" width={44} height={44} referrerPolicy="no-referrer" className="h-11 w-11 rounded-full bg-wash object-cover" />
            )}
            <div>
              <p className="font-display text-xl font-bold leading-tight">{archive.data.meta.username}</p>
              <a
                className="text-sm text-muted underline-offset-2 hover:underline"
                href={archive.data.meta.profile?.url ?? `https://www.last.fm/user/${encodeURIComponent(archive.data.meta.username)}`}
                target="_blank"
                rel="noreferrer"
              >
                View on Last.fm
              </a>
            </div>
          </div>
          <div>
            {switching ? (
              <div className="w-full min-w-[min(100vw-2rem,22rem)]">
                <UsernameSearch autoFocus placeholder="Switch to another username" />
                <button type="button" className="mt-2 text-sm text-muted underline" onClick={() => setSwitching(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <button type="button" className="btn" onClick={() => setSwitching(true)}>
                Switch user
              </button>
            )}
          </div>
        </div>
      )}

      {phase === "loading" && (
        <div className="mx-auto max-w-xl py-16 text-center" role="status" aria-live="polite">
          <p className="font-display text-2xl font-bold">{matches && archive.loadingText ? archive.loadingText : "Opening…"}</p>
          <Skeleton className="mx-auto mt-6 h-3 w-64" />
        </div>
      )}
      {phase === "importing" && <ImportScreen />}
      {phase === "interrupted" && <InterruptedPanel />}
      {phase === "error" && <ErrorPanel />}
      {phase === "ready" && archive.data && (
        <>
          <UserNav base={`/u/${encodeURIComponent(archive.data.meta.username)}`} />
          <ArchiveStatusBar />
          {children}
        </>
      )}
    </div>
  );
}
