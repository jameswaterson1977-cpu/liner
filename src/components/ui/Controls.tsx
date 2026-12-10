"use client";

import type { ReactNode } from "react";
import { PERIOD_OPTIONS, type Period } from "@/lib/calc/periods";

/** A row of mutually exclusive buttons. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
}: {
  value: T;
  options: { id: T; label: string }[];
  onChange: (value: T) => void;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="inline-flex max-w-full flex-wrap gap-1 rounded border border-line bg-surface p-1">
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          aria-pressed={value === option.id}
          onClick={() => onChange(option.id)}
          className={`rounded-[4px] px-3 py-1.5 text-sm font-medium transition-colors ${
            value === option.id ? "bg-ink text-white" : "text-muted hover:bg-wash hover:text-ink"
          }`}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function PeriodSelector({ value, onChange }: { value: Period; onChange: (period: Period) => void }) {
  return <Segmented label="Time period" value={value} onChange={onChange} options={PERIOD_OPTIONS.map((p) => ({ id: p.id, label: p.label }))} />;
}

export function Pagination({
  page,
  pageCount,
  onChange,
}: {
  page: number;
  pageCount: number;
  onChange: (page: number) => void;
}) {
  if (pageCount <= 1) return null;
  return (
    <nav aria-label="Pagination" className="flex items-center justify-between gap-3 pt-4">
      <button type="button" className="btn" disabled={page <= 1} onClick={() => onChange(page - 1)}>
        Previous
      </button>
      <span className="text-sm text-muted">
        Page{" "}
        <input
          aria-label="Page number"
          type="number"
          min={1}
          max={pageCount}
          value={page}
          onChange={(e) => {
            const next = Number(e.target.value);
            if (Number.isInteger(next)) onChange(Math.min(pageCount, Math.max(1, next)));
          }}
          className="mx-1 w-16 rounded border border-line bg-surface px-2 py-1 text-center text-ink"
        />{" "}
        of {pageCount.toLocaleString("en-GB")}
      </span>
      <button type="button" className="btn" disabled={page >= pageCount} onClick={() => onChange(page + 1)}>
        Next
      </button>
    </nav>
  );
}

export function PageSizeSelect({ value, onChange, options = [10, 25, 50, 100, 250] }: { value: number; onChange: (n: number) => void; options?: number[] }) {
  return (
    <label className="inline-flex items-center gap-2 text-sm text-muted">
      Show
      <select className="input !w-auto !py-1.5" value={value} onChange={(e) => onChange(Number(e.target.value))}>
        {options.map((n) => (
          <option key={n} value={n}>
            {n} per page
          </option>
        ))}
      </select>
    </label>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-3xl font-bold sm:text-4xl">{title}</h1>
        {description && <p className="mt-2 max-w-2xl text-muted">{description}</p>}
      </div>
      {actions}
    </div>
  );
}

export function EmptyState({ title, children }: { title: string; children?: ReactNode }) {
  return (
    <div className="panel px-6 py-12 text-center">
      <p className="font-display text-lg font-semibold">{title}</p>
      {children && <div className="mx-auto mt-2 max-w-md text-sm text-muted">{children}</div>}
    </div>
  );
}

export function StatBlock({ label, value, detail }: { label: string; value: ReactNode; detail?: ReactNode }) {
  return (
    <div className="panel p-4">
      <p className="text-sm text-muted">{label}</p>
      <p className="mt-1 font-display text-2xl font-bold sm:text-3xl">{value}</p>
      {detail && <p className="mt-1 truncate text-sm text-muted">{detail}</p>}
    </div>
  );
}

export function Skeleton({ className = "" }: { className?: string }) {
  return <div className={`skeleton ${className}`} aria-hidden="true" />;
}
