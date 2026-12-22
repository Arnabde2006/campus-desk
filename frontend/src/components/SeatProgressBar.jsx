export default function SeatProgressBar({ taken, total, showLabel = true }) {
  const safeTotal = Math.max(Number(total) || 0, 1);
  const safeTaken = Math.min(Math.max(Number(taken) || 0, 0), safeTotal);
  const pct = Math.round((safeTaken / safeTotal) * 100);
  const left = Math.max(safeTotal - safeTaken, 0);

  const tone = left === 0 ? 'full' : pct >= 80 ? 'near' : 'open';

  return (
    <div className="seat-meter">
      <div
        className="seat-bar-track"
        role="progressbar"
        aria-valuenow={safeTaken}
        aria-valuemin={0}
        aria-valuemax={safeTotal}
        aria-label={`${safeTaken} of ${safeTotal} seats taken`}
      >
        <div
          className={`seat-bar-fill seat-bar-${tone}`}
          style={{ width: `${pct}%` }}
        />
      </div>
      {showLabel ? (
        <span className="seat-meter-label mono">
          {safeTaken}/{safeTotal} taken ({left === 0 ? 'full' : `${left} left`})
        </span>
      ) : null}
    </div>
  );
}
