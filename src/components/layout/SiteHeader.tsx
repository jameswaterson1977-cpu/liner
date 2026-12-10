import Link from "next/link";
import { Wordmark } from "@/components/ui/Logo";

export function SiteHeader() {
  return (
    <header className="border-b border-line bg-surface">
      <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4 sm:px-6">
        <Link href="/" aria-label="Liner home">
          <Wordmark />
        </Link>
        <nav aria-label="Site" className="flex items-center gap-1 text-sm font-medium">
          <Link href="/" className="rounded px-3 py-1.5 text-muted hover:bg-wash hover:text-ink">
            Home
          </Link>
          <Link href="/archives" className="rounded px-3 py-1.5 text-muted hover:bg-wash hover:text-ink">
            Archives
          </Link>
        </nav>
      </div>
    </header>
  );
}
