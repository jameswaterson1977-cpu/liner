/** The Liner mark: a record seen from above, with the label hole replaced by one cobalt dot. */
export function LogoMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" aria-hidden="true">
      <circle cx="16" cy="16" r="15" fill="#1B1C20" />
      <circle cx="16" cy="16" r="11" fill="none" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="1" />
      <circle cx="16" cy="16" r="7" fill="none" stroke="#FFFFFF" strokeOpacity="0.25" strokeWidth="1" />
      <circle cx="16" cy="16" r="3.4" fill="#3342F0" />
    </svg>
  );
}

export function Wordmark() {
  return (
    <span className="inline-flex items-center gap-2">
      <LogoMark />
      <span className="font-display text-xl font-bold tracking-tight">Liner</span>
    </span>
  );
}
