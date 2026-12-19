import {useEffect, useId, useRef, useState} from 'react';

/** Fluent InfoButton interaction, using the native top layer to escape panel clipping. */
export function BackgroundInfoButton() {
  const id = useId(), trigger = useRef<HTMLButtonElement>(null), surface = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const place = () => {
    const button = trigger.current, popup = surface.current;
    if (!button || !popup || !popup.matches(':popover-open')) return;
    const anchor = button.getBoundingClientRect(), box = popup.getBoundingClientRect();
    const scroller = button.closest('.inspector-scroll')?.getBoundingClientRect();
    if (button.closest('[inert]') || anchor.bottom < (scroller?.top ?? 0) || anchor.top > (scroller?.bottom ?? innerHeight)) {
      popup.hidePopover(); return;
    }
    const left = Math.max(12, Math.min(innerWidth - box.width - 12, anchor.left + anchor.width / 2 - box.width / 2));
    const below = anchor.bottom + 8;
    const top = below + box.height <= innerHeight - 12 ? below : Math.max(12, anchor.top - box.height - 8);
    popup.style.left = `${left}px`; popup.style.top = `${top}px`;
  };
  useEffect(() => {
    if (!open) return;
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    const observer = new ResizeObserver(place);
    if (surface.current) observer.observe(surface.current);
    return () => {
      window.removeEventListener('resize', place); window.removeEventListener('scroll', place, true); observer.disconnect();
    };
  }, [open]);
  return <>
    <button ref={trigger} type="button" className="background-info-button" aria-label="背景图片说明"
      aria-haspopup="dialog" aria-expanded={open} aria-controls={id} onClick={() => {
        const popup = surface.current!;
        if (popup.matches(':popover-open')) popup.hidePopover(); else {popup.showPopover(); place();}
      }}><svg width="17" height="17" viewBox="0 0 20 20" fill="none" stroke="currentColor" aria-hidden="true">
        <circle cx="10" cy="10" r="7.2" strokeWidth="1.3" /><path d="M10 9v5" strokeWidth="1.5" strokeLinecap="round" /><circle cx="10" cy="6" r=".8" fill="currentColor" stroke="none" />
      </svg></button>
    <div ref={surface} id={id} popover="auto" className="background-info-popover" role="dialog" aria-labelledby={`${id}-title`}
      onToggle={event => setOpen(event.newState === 'open')}>
      <div className="background-info-heading"><strong id={`${id}-title`}>背景图片</strong>
        <button type="button" aria-label="关闭背景图片说明" onClick={() => {surface.current?.hidePopover(); trigger.current?.focus();}}>×</button>
      </div>
      <p>支持 JPG、PNG、WebP。图片等比例铺满并居中裁切，保留谱纸；导出视频包含背景。</p>
    </div>
  </>;
}
