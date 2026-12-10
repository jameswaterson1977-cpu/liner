/**
 * Decorative only: a weekday-by-hour grid drawn from a fixed formula (NOT anyone's real data).
 * It is labelled as an illustration so nobody mistakes it for statistics.
 */
export function HeroIllustration() {
  const days = 7;
  const hours = 24;
  const cells: { d: number; h: number; v: number }[] = [];
  for (let d = 0; d < days; d++) {
    for (let h = 0; h < hours; h++) {
      const evening = Math.exp(-((h - 21) ** 2) / 14);
      const commute = 0.55 * Math.exp(-((h - 8.5) ** 2) / 5);
      const weekend = d >= 5 ? 0.25 : 0;
      const wobble = 0.12 * Math.sin(d * 2.1 + h * 1.3);
      cells.push({ d, h, v: Math.max(0, Math.min(1, evening * 0.9 + commute + weekend * Math.exp(-((h - 14) ** 2) / 30) + wobble)) });
    }
  }
  return (
    <figure className="panel p-4">
      <svg viewBox="0 0 360 150" className="w-full" role="img" aria-label="Illustration of a weekday and hour listening heat map">
        {cells.map(({ d, h, v }) => (
          <rect key={`${d}-${h}`} x={h * 15} y={d * 21} width={13} height={19} rx={2} fill={v < 0.08 ? "#EDEEF2" : `rgba(51,66,240,${0.15 + v * 0.85})`} />
        ))}
      </svg>
      <figcaption className="mt-2 text-xs text-muted">Illustration of a weekday and hour heat map. Yours is calculated from your own scrobbles.</figcaption>
    </figure>
  );
}
