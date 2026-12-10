"use client";

import { Suspense } from "react";
import { SongHistory } from "@/components/weekly/SongHistory";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SongHistory />
    </Suspense>
  );
}
