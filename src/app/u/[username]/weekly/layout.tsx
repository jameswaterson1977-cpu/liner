"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { useBase } from "@/components/weekly/shared";

const TABS = [
  { href: "", label: "Weekly chart" },
  { href: "/archive", label: "Archive" },
  { href: "/numberones", label: "Number ones" },
  { href: "/records", label: "Records" },
  { href: "/longevity", label: "Longevity" },
  { href: "/eras", label: "Eras" },
  { href: "/timeline", label: "Timeline" },
  { href: "/compare", label: "Compare songs" },
];

/** Sub-navigation for the whole chart system. The original Weekly chart stays the first tab. */
export default function WeeklyLayout({ children }: { children: ReactNode }) {
  const base = `${useBase()}/weekly`;
  const pathname = usePathname();
  return (
    <>
      <nav aria-label="Chart sections" className="-mt-4 mb-6 flex flex-wrap gap-1">
        {TABS.map((tab) => {
          const href = `${base}${tab.href}`;
          const active = tab.href === "" ? pathname === base : pathname.startsWith(href);
          return (
            <Link key={tab.label} href={href} aria-current={active ? "page" : undefined} className={`rounded px-3 py-1.5 text-sm font-medium ${active ? "bg-ink text-white" : "border border-line bg-surface text-muted hover:text-ink"}`}>
              {tab.label}
            </Link>
          );
        })}
      </nav>
      {children}
    </>
  );
}
