"use client";

import { Suspense } from "react";
import { HistoryExplorer } from "@/components/history/HistoryExplorer";

export default function Page() {
  // useSearchParams needs a Suspense boundary so the rest of the page can render statically.
  return (
    <Suspense fallback={null}>
      <HistoryExplorer />
    </Suspense>
  );
}
