"use client";

import { Suspense } from "react";
import { WeeklyExplorer } from "@/components/weekly/WeeklyExplorer";

export default function Page() {
  return (
    <Suspense fallback={null}>
      <WeeklyExplorer />
    </Suspense>
  );
}
