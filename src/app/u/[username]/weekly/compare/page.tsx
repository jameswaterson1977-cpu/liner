"use client";

import { Suspense } from "react";
import { SongCompare } from "@/components/weekly/SongCompare";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <SongCompare />
    </Suspense>
  );
}
