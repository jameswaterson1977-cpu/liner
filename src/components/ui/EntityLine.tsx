import type { ReactNode } from "react";
import { Artwork } from "./Artwork";

/** A compact "artwork, title, subtitle, value" row used in several summary lists. */
export function EntityLine({ art, title, subtitle, right, size = 40 }: { art: string | null; title: string; subtitle?: ReactNode; right?: ReactNode; size?: number }) {
  return (
    <div className="flex items-center gap-3">
      <Artwork art={art} name={title} size={size} />
      <div className="min-w-0 flex-1">
        <p className="truncate font-medium">{title}</p>
        {subtitle && <p className="truncate text-sm text-muted">{subtitle}</p>}
      </div>
      {right && <div className="shrink-0 text-right text-sm">{right}</div>}
    </div>
  );
}

export function Card({ title, description, children, className = "" }: { title?: string; description?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={`panel p-5 ${className}`}>
      {title && <h2 className="section-title">{title}</h2>}
      {description && <p className="mt-1 text-sm text-muted">{description}</p>}
      <div className={title ? "mt-4" : ""}>{children}</div>
    </section>
  );
}
