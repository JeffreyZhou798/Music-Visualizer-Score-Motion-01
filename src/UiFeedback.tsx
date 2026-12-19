/** Interface feedback only. This SVG never enters the recorded canvas. */
export function UiFeedback({state, progress = 0}: {
  state: 'idle' | 'busy' | 'done' | 'recording'; progress?: number;
}) {
  const fraction = Number.isFinite(progress) ? Math.max(0, Math.min(1, progress)) : 0;
  return <span className="ui-feedback" data-state={state} aria-hidden="true">
    <svg viewBox="0 0 24 24" fill="none">
      {state === 'busy' ? <circle className="feedback-spinner" cx="12" cy="12" r="8" />
        : state === 'done' ? <path className="feedback-check" pathLength="1" d="m5 12 4.5 4.5L19 7" />
        : state === 'recording' ? <>
          <circle className="feedback-track" cx="12" cy="12" r="10" />
          <circle className="feedback-progress" cx="12" cy="12" r="10" pathLength="1" strokeDasharray="1" strokeDashoffset={1 - fraction} />
          <rect x="8" y="8" width="8" height="8" rx="1.5" fill="currentColor" stroke="none" />
        </> : <circle cx="12" cy="12" r="4" fill="currentColor" stroke="none" />}
    </svg>
  </span>;
}
