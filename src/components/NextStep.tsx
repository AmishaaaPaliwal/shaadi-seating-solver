interface Step {
  done: boolean;
  label: string;
  hint?: string;
  action?: string;
  onAction?: () => void;
}

/** A short "try this next" guide for first-time users: four steps, one suggestion at a time. */
export function NextStep({ steps, busy, onClose }: { steps: Step[]; busy: boolean; onClose: () => void }) {
  const next = steps.find((s) => !s.done);
  const doneCount = steps.filter((s) => s.done).length;
  return (
    <div className="card next-step-card">
      <div className="ns-head">
        <span className="ns-kicker">
          Quick tour · {doneCount} of {steps.length}
        </span>
        <button className="ns-close" onClick={onClose} aria-label="Hide the quick tour" title="Hide the quick tour">
          ✕
        </button>
      </div>
      <ol className="ns-steps">
        {steps.map((s, i) => (
          <li key={i} className={s.done ? 'done' : s === next ? 'now' : ''}>
            <span className="ns-dot">{s.done ? '✓' : i + 1}</span>
            {s.label}
          </li>
        ))}
      </ol>
      {next ? (
        <>
          {next.hint && <p className="ns-hint">{next.hint}</p>}
          {next.action && (
            <button className="btn primary block" disabled={busy} onClick={next.onAction}>
              {next.action}
            </button>
          )}
        </>
      ) : (
        <p className="ns-hint">You've seen it all. Try dragging a guest to another table, or Edit layout to move a heater.</p>
      )}
    </div>
  );
}
