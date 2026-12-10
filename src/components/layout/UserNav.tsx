"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

const SECTIONS = [
  { href: "", label: "Overview" },
  { href: "/tracks", label: "Tracks" },
  { href: "/artists", label: "Artists" },
  { href: "/albums", label: "Albums" },
  { href: "/weekly", label: "Weekly charts" },
  { href: "/history", label: "History" },
  { href: "/statistics", label: "Statistics" },
  { href: "/insights", label: "Insights" },
  { href: "/explore", label: "Explore" },
  { href: "/games", label: "Games" },
];

export function UserNav({ base }: { base: string }) {
  const pathname = usePathname();
  return (
    <nav aria-label="Sections" className="-mx-4 mb-8 overflow-x-auto border-b border-line px-4 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1">
        {SECTIONS.map((section) => {
          const href = `${base}${section.href}`;
          const active = section.href === "" ? pathname === base : pathname.startsWith(href);
          return (
            <li key={section.label}>
              <Link
                href={href}
                aria-current={active ? "page" : undefined}
                className={`block border-b-2 px-3 py-2.5 text-sm font-medium transition-colors ${
                  active ? "border-cobalt text-ink" : "border-transparent text-muted hover:text-ink"
                }`}
              >
                {section.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
