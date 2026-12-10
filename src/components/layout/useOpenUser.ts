"use client";

import { useRouter } from "next/navigation";
import { useCallback } from "react";
import { useArchive } from "@/context/ArchiveContext";
import { isValidUsername } from "@/lib/format";

/**
 * Navigates to a user's pages. If the archive currently open hasn't been saved and you are about to
 * leave it for someone else, asks first, because unsaved archives only live in this tab.
 */
export function useOpenUser() {
  const router = useRouter();
  const { data } = useArchive();
  return useCallback(
    (username: string, section = ""): boolean => {
      const name = username.trim();
      if (!isValidUsername(name)) return false;
      const leavingUnsaved = data && !data.saved && data.meta.key !== name.toLowerCase();
      if (leavingUnsaved && !window.confirm(`${data.meta.username}'s archive isn't saved to this device. If you switch now, you'll have to import it again. Switch anyway?`)) {
        return true; // valid, but the person chose to stay
      }
      router.push(`/u/${encodeURIComponent(name)}${section}`);
      return true;
    },
    [data, router],
  );
}
