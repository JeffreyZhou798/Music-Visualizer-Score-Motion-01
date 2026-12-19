import {useEffect, useId, useRef} from 'react';

/** The hint uses the browser top layer so file rows and accordion panels cannot clip it. */
export function RemoveButton({label, className, disabled = false, onClick}: {
  label: string; className: string; disabled?: boolean; onClick: () => void;
}) {
  const id = useId(), button = useRef<HTMLButtonElement>(null), hint = useRef<HTMLSpanElement>(null);
  const delay = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const hide = () => {
    clearTimeout(delay.current);
    if (hint.current?.matches(':popover-open')) hint.current.hidePopover();
  };
  const show = () => {
    clearTimeout(delay.current);
    const trigger = button.current, popup = hint.current;
    if (!trigger || trigger.disabled || !popup || trigger.closest('[inert]')) return;
    if (!popup.matches(':popover-open')) popup.showPopover();
    const box = trigger.getBoundingClientRect(), size = popup.getBoundingClientRect();
    // Prefer the left side of the right-aligned delete button; keep the entire hint on screen.
    popup.style.left = `${Math.max(8, Math.min(innerWidth - size.width - 8, box.left - size.width - 8))}px`;
    popup.style.top = `${Math.max(8, Math.min(innerHeight - size.height - 8, box.top + (box.height - size.height) / 2))}px`;
  };
  useEffect(() => {
    const escape = (event: KeyboardEvent) => {if (event.key === 'Escape') hide();};
    window.addEventListener('keydown', escape);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', hide);
    window.addEventListener('blur', hide);
    return () => {
      hide(); window.removeEventListener('keydown', escape); window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', hide); window.removeEventListener('blur', hide);
    };
  }, []);
  useEffect(() => {if (disabled) hide();}, [disabled]);
  return <>
    <button ref={button} type="button" className={className} disabled={disabled} aria-label={label} aria-describedby={id}
      onPointerEnter={() => {delay.current = setTimeout(show, 250);}} onPointerLeave={hide}
      onFocus={show} onBlur={hide} onPointerDown={hide} onClick={() => {hide(); onClick();}}>
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" aria-hidden="true"><path d="m4 4 8 8M12 4l-8 8" /></svg>
    </button>
    <span ref={hint} id={id} popover="manual" role="tooltip" className="remove-button-hint">{label}</span>
  </>;
}
