"use client";

import Link from "next/link";
import { useArchive } from "@/context/ArchiveContext";
import { describeError } from "@/lib/errors";
import { deleteArchive } from "@/lib/storage/archives";

export function ErrorPanel() {
  const { error, retry, username, forget } = useArchive();
  if (!error) return null;
  const copy = describeError(error);

  return (
    <section className="mx-auto max-w-2xl py-10" role="alert">
      <h1 className="text-3xl font-bold sm:text-4xl">{copy.title}</h1>
      <p className="mt-3 text-muted">{copy.message}</p>
      {copy.hint && <p className="mt-2 text-muted">{copy.hint}</p>}
      <div className="mt-6 flex flex-wrap gap-3">
        {error.kind !== "invalid_username" && error.kind !== "user_not_found" && error.kind !== "config" && (
          <button type="button" className="btn btn-primary" onClick={retry}>
            {error.kind === "cancelled" ? "Start again" : "Try again"}
          </button>
        )}
        {error.kind === "corrupted_archive" && username && (
          <button
            type="button"
            className="btn btn-danger"
            onClick={async () => {
              await deleteArchive(username).catch(() => undefined);
              forget(username);
              retry();
            }}
          >
            Delete this archive and re-import
          </button>
        )}
        <Link href="/" className="btn">
          Try another username
        </Link>
        <Link href="/archives" className="btn btn-quiet">
          Manage saved archives
        </Link>
      </div>
    </section>
  );
}
