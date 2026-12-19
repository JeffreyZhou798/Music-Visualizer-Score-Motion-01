// Adapted from UI Moments originals and Fluent UI interaction patterns.
// Source and MIT notices: public/notices/ui-moments.txt.
import {useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode} from 'react';
import {clamp, hexToHsv, hsvToHex, reelPositions, stepValue, type Hsv} from './controlValues';
import './motionControls.css';

const spring = 'cubic-bezier(.3,1.45,.5,1)';
function motionAllowed(element: Element) {
  return !matchMedia('(prefers-reduced-motion: reduce)').matches && !element.closest('.is-performance-active');
}

/** Fluent's synchronized height/fade collapse; retain mounted controls and their state. */
export function CollapsibleGroup({title, summary, defaultOpen = false, open: controlledOpen, onOpenChange, children}: {
  title: string; summary?: string; defaultOpen?: boolean; open?: boolean;
  onOpenChange?: (open: boolean) => void; children: ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const open = controlledOpen ?? internalOpen, id = useId();
  const initialOpen = useRef(open);
  const panel = useRef<HTMLDivElement>(null), animation = useRef<Animation | null>(null), previous = useRef(open);
  useLayoutEffect(() => {
    const element = panel.current;
    if (!element || previous.current === open) return;
    previous.current = open;
    const height = element.getBoundingClientRect().height, opacity = getComputedStyle(element).opacity;
    animation.current?.cancel();
    element.style.height = open ? 'auto' : '0px';
    element.style.opacity = open ? '1' : '0';
    if (motionAllowed(element)) animation.current = element.animate([
      {height: `${height}px`, opacity}, {height: open ? `${element.scrollHeight}px` : '0px', opacity: open ? 1 : 0},
    ], {duration: 200, easing: 'cubic-bezier(.8,0,.2,1)'});
  }, [open]);
  useEffect(() => () => animation.current?.cancel(), []);
  return <section className="inspector-group fluent-group">
    <button type="button" className="group-title-toggle" id={`${id}-title`} aria-expanded={open} aria-controls={id}
      onClick={() => {setInternalOpen(!open); onOpenChange?.(!open);}}>
      <span className="group-title">{title}</span>{summary && <span className="group-summary">{summary}</span>}
      <svg className="group-chevron" width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>
    </button>
    <div ref={panel} id={id} role="region" aria-labelledby={`${id}-title`} className="fluent-collapse" inert={!open} aria-hidden={!open}
      style={{height: initialOpen.current ? 'auto' : 0, opacity: initialOpen.current ? 1 : 0}}><div className="group-body">{children}</div></div>
  </section>;
}

export function InkSwitch({label, checked, disabled = false, onChange}: {
  label: string; checked: boolean; disabled?: boolean; onChange: (value: boolean) => void;
}) {
  const root = useRef<HTMLButtonElement>(null), motions = useRef<Animation[]>([]);
  const cancel = () => {motions.current.forEach(a => a.cancel()); motions.current = [];};
  useEffect(() => {
    const query = matchMedia('(prefers-reduced-motion: reduce)');
    query.addEventListener('change', cancel);
    return () => {cancel(); query.removeEventListener('change', cancel);};
  }, []);
  return <div className="effect-toggle ink-control"><span>{label}</span>
    <button ref={root} type="button" className="ink-switch" role="switch" aria-label={label} aria-checked={checked} disabled={disabled}
      onClick={() => {
        const element = root.current!; cancel(); onChange(!checked);
        if (!motionAllowed(element)) return;
        const fill = element.querySelector('.ink-fill')!, knob = element.querySelector('.ink-knob')!;
        motions.current.push(knob.animate([{scale: '1 1'}, {scale: '1.3 .84', offset: .32}, {scale: '.94 1.06', offset: .68}, {scale: '1 1'}], {duration: 520, easing: 'cubic-bezier(.3,.7,.4,1)'}));
        motions.current.push(fill.animate(checked ? [
          {clipPath: 'circle(40px at 30px 50%)'}, {clipPath: 'circle(9px at 30px 50%)', offset: .7}, {clipPath: 'circle(0px at 30px 50%)'},
        ] : [{clipPath: 'circle(0px at 12px 50%)'}, {clipPath: 'circle(7px at 12px 50%)', offset: .18}, {clipPath: 'circle(40px at 12px 50%)'}],
        {duration: checked ? 460 : 640, easing: checked ? 'cubic-bezier(.5,0,.3,1)' : 'cubic-bezier(.2,.75,.25,1)'}));
        if (!checked) element.querySelectorAll('.ink-splash i').forEach((drop, i) => {
          const angle = (-60 + i * 60) * Math.PI / 180, x = Math.cos(angle) * (11 + i * 2), y = Math.sin(angle) * 7;
          motions.current.push(drop.animate([{opacity: 1, transform: 'translate(0,0) scale(1)'}, {opacity: 1, transform: `translate(${x}px,${y}px) scale(.9)`, offset: .55}, {opacity: 0, transform: `translate(${x * 1.25}px,${y * 1.25}px) scale(0)`}], {duration: 460, delay: 40 + i * 30, easing: 'cubic-bezier(.2,.8,.3,1)'}));
        });
      }}><span className="ink-fill" /><span className="ink-splash"><i /><i /><i /></span><span className="ink-knob" /></button>
  </div>;
}

function Reel({digit, rising}: {digit: number; rising: boolean}) {
  const initial = useRef(digit);
  const strip = useRef<HTMLSpanElement>(null), animation = useRef<Animation | null>(null), previous = useRef(digit);
  useLayoutEffect(() => {
    const element = strip.current!;
    if (previous.current === digit) return;
    const position = -new DOMMatrixReadOnly(getComputedStyle(element).transform).m42 / 22;
    animation.current?.cancel(); previous.current = digit;
    const {from, to} = reelPositions(position, digit, rising);
    element.style.transform = `translateY(${-22 * (digit + 10)}px)`;
    if (motionAllowed(element)) animation.current = element.animate([
      {transform: `translateY(${-from * 22}px)`}, {transform: `translateY(${-to * 22}px)`},
    ], {duration: 420, easing: 'cubic-bezier(.25,1.35,.45,1)'});
  }, [digit, rising]);
  useEffect(() => () => animation.current?.cancel(), []);
  return <span className="odometer-reel"><span ref={strip} className="odometer-strip" style={{transform: `translateY(${-22 * (initial.current + 10)}px)`}}>
    {Array.from({length: 30}, (_, i) => <span key={i}>{i % 10}</span>)}
  </span></span>;
}

export function Slider({label, value, min, max, step, display, disabled = false, onChange}: {
  label: string; value: number; min: number; max: number; step: number; display: string;
  disabled?: boolean; onChange: (value: number) => void;
}) {
  const id = useId(), previous = useRef(value), rising = Math.abs(value) >= Math.abs(previous.current);
  useLayoutEffect(() => {previous.current = value;}, [value]);
  const latest = useRef({value, disabled, onChange}); latest.current = {value, disabled, onChange};
  const repeat = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const stop = () => {clearTimeout(repeat.current); repeat.current = undefined;};
  useEffect(() => {
    window.addEventListener('blur', stop);
    return () => {stop(); window.removeEventListener('blur', stop);};
  }, []);
  useEffect(() => {if (disabled) stop();}, [disabled]);
  const change = (delta: number) => {
    const current = latest.current;
    if (!current.disabled) {
      const next = stepValue(current.value, delta, min, max, step);
      if (next === current.value) return false;
      latest.current = {...current, value: next}; current.onChange(next); return true;
    }
    return false;
  };
  const button = (delta: number) => <button type="button" className="odometer-step" aria-label={`${delta < 0 ? '减少' : '增加'}${label}`}
    disabled={disabled || (delta < 0 ? value <= min : value >= max)}
    onPointerDown={event => {
      if (event.button !== 0) return;
      stop(); event.currentTarget.setPointerCapture(event.pointerId); change(delta);
      let interval = 140;
      const tick = () => {if(!change(delta)){stop();return;} interval = Math.max(45, interval * .86); repeat.current = setTimeout(tick, interval);};
      repeat.current = setTimeout(tick, 420);
    }} onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop}
    onClick={event => {if (event.detail === 0) change(delta);}} onContextMenu={e => e.preventDefault()}>{delta < 0 ? '−' : '+'}</button>;
  return <div className={`slider-control motion-slider ${disabled ? 'is-disabled' : ''}`}>
    <label className="slider-label" htmlFor={id}>{label}</label>
    <div className="odometer" role="group" aria-label={`${label}微调`}>
      {button(-1)}<span className="odometer-value" aria-hidden="true">{[...display].map((char, i) => /\d/.test(char) ? <Reel key={i} digit={Number(char)} rising={rising} /> : <span key={i}>{char === ' ' ? '\u00a0' : char}</span>)}</span>
      <output className="motion-sr-only" htmlFor={id}>{display}</output>{button(1)}
    </div>
    <input id={id} aria-label={label} type="range" disabled={disabled} min={min} max={max} step={step} value={value}
      style={{'--progress': `${(value - min) / (max - min) * 100}%`} as CSSProperties} onChange={e => onChange(Number(e.target.value))} />
  </div>;
}

export function VoiceColorPicker({label, color, disabled = false, onChange}: {
  label: string; color: string; disabled?: boolean; onChange: (color: string) => void;
}) {
  const id = useId(), [open, setOpen] = useState(false), [mode, setMode] = useState<'orbit' | 'precise'>('orbit');
  const [hsv, setHsv] = useState(() => hexToHsv(color)), [hex, setHex] = useState(color);
  const emitted = useRef(color), core = useRef<HTMLSpanElement>(null), pulse = useRef<Animation | null>(null);
  useEffect(() => {
    if (color.toLowerCase() !== emitted.current.toLowerCase()) {setHsv(previous => hexToHsv(color, previous.h)); emitted.current = color;}
    setHex(color);
  }, [color]);
  useEffect(() => () => pulse.current?.cancel(), []);
  const set = (next: Hsv, animate = false) => {
    if (disabled) return;
    const value = hsvToHex(next); emitted.current = value; setHsv(next); setHex(value); onChange(value);
    if (animate && core.current && motionAllowed(core.current)) {
      pulse.current?.cancel(); pulse.current = core.current.animate([{scale: '1'}, {scale: '1.12'}, {scale: '1'}], {duration: 320, easing: spring});
    }
  };
  const chooseHue = (h: number) => set({...hsv, h: (h + 360) % 360, s: hsv.s || .75, v: hsv.v || .95}, true);
  const pointerHue = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    chooseHue(Math.round(Math.atan2(event.clientX - box.left - box.width / 2, -(event.clientY - box.top - box.height / 2)) * 180 / Math.PI / 30) * 30);
  };
  const pointerArea = (event: PointerEvent<HTMLDivElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    set({...hsv, s: clamp((event.clientX - box.left) / box.width, 0, 1), v: 1 - clamp((event.clientY - box.top) / box.height, 0, 1)});
  };
  const bindPointer = (move: (event: PointerEvent<HTMLDivElement>) => void) => ({
    onPointerDown: (event: PointerEvent<HTMLDivElement>) => {if(disabled || event.button !== 0)return; event.preventDefault(); event.currentTarget.setPointerCapture(event.pointerId); move(event);},
    onPointerMove: (event: PointerEvent<HTMLDivElement>) => {if (!disabled && event.currentTarget.hasPointerCapture(event.pointerId)) move(event);},
    onPointerUp: (event: PointerEvent<HTMLDivElement>) => {if(event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId);},
  });
  const validHex = /^#[0-9a-f]{6}$/i.test(hex);
  const commitHex = () => {if(validHex) set(hexToHsv(hex, hsv.h));};
  return <div className="voice-color-picker">
    <button type="button" className="voice-color-trigger" disabled={disabled} aria-label={`${label}颜色`} aria-expanded={open} aria-controls={id}
      onClick={() => setOpen(!open)}><span style={{background: color}} /><span>{open ? '收起选色' : '选择颜色'}</span></button>
    {open && <div id={id} className="voice-color-panel" aria-label={`${label}选色面板`}>
      <div className="color-mode-tabs" role="group" aria-label="选色方式">
        <button type="button" aria-pressed={mode === 'orbit'} onClick={() => setMode('orbit')}>色环</button>
        <button type="button" aria-pressed={mode === 'precise'} onClick={() => setMode('precise')}>精细选色</button>
      </div>
      {mode === 'orbit' ? <div className="hue-orbit" role="slider" aria-label={`${label}色环`} aria-valuemin={0} aria-valuemax={359} aria-valuenow={Math.round(hsv.h)} aria-disabled={disabled} tabIndex={disabled ? -1 : 0}
        {...bindPointer(pointerHue)} onKeyDown={event => {
          const delta = {ArrowRight: 30, ArrowUp: 30, ArrowLeft: -30, ArrowDown: -30}[event.key];
          if(delta !== undefined){event.preventDefault(); chooseHue(hsv.h + delta);}
          if(event.key === 'Home'){event.preventDefault(); chooseHue(0);}
        }}>
        {Array.from({length: 12}, (_, i) => <i key={i} aria-hidden="true" data-on={Math.round(hsv.h / 30) % 12 === i || undefined}
          style={{'--h': `${i * 30}deg`, background: hsvToHex({h: i * 30, s: hsv.s || .75, v: hsv.v || .95})} as CSSProperties} />)}
        <span ref={core} className="hue-core" aria-hidden="true" style={{background: color, boxShadow: `0 8px 22px -6px ${color}88`}} />
      </div> : <div className="precise-color" style={{'--hue-color': hsvToHex({h: hsv.h, s: 1, v: 1})} as CSSProperties}>
        <div className="color-area" {...bindPointer(pointerArea)} aria-label="饱和度与明度色板" role="group">
          <span className="color-area-thumb" style={{left: `${hsv.s * 100}%`, top: `${(1 - hsv.v) * 100}%`, background: color}} />
          <input className="motion-sr-only" type="range" aria-label={`${label}饱和度`} min={0} max={100} value={Math.round(hsv.s * 100)} disabled={disabled} onChange={e => set({...hsv, s: Number(e.target.value) / 100})} />
          <input className="motion-sr-only" type="range" aria-label={`${label}明度`} min={0} max={100} value={Math.round(hsv.v * 100)} disabled={disabled} onChange={e => set({...hsv, v: Number(e.target.value) / 100})} />
        </div>
        <input className="color-hue-slider" type="range" aria-label={`${label}色相`} min={0} max={359} value={Math.round(hsv.h)} disabled={disabled} onChange={e => set({...hsv, h: Number(e.target.value)})} />
      </div>}
      {mode === 'precise' && <><label className="color-hex-row"><span>HEX</span><input aria-label={`${label}十六进制颜色`} value={hex.toUpperCase()} maxLength={7} disabled={disabled} aria-invalid={!validHex}
        onChange={e => setHex(e.target.value)} onBlur={commitHex} onKeyDown={e => {if(e.key === 'Enter')commitHex(); if(e.key === 'Escape')setHex(color);}} /></label>
      {!validHex && <small role="status">请输入 # 加六位十六进制颜色。</small>}</>}
    </div>}
  </div>;
}
