import {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {ExampleLibrary} from './ExampleLibrary';
import {LightBackgroundControls, loadLastBackground, saveLastBackground} from './LightBackgroundControls';
import {ControlTabs} from './ControlTabs';
import {UiFeedback} from './UiFeedback';
import {RemoveButton} from './RemoveButton';
import {CollapsibleGroup, InkSwitch, Slider, VoiceColorPicker} from './MotionControls';
import type {ExampleSnapshot} from './exampleStorage';
import {processFiles} from './scoreProcessor';
import {generatedMidiFile} from './scorePlayback';
import {applyScoreDirection, withoutScorePaper} from './scoreLayout';
import {ScoreStage} from './ScoreStage';
import {LightScoreStage} from './LightScoreStage';
import {DEFAULT_ELEVATION, DEFAULT_ROTATION, normalizeElevation, normalizeRotation} from './lightScore/cameraAngles';
import {lineEntries} from './lightScore/lineTransition';
import {lightStaffColor,normalizeLongBounceSpeed,normalizeLineTransition,normalizeLineMotion} from './lightScore/settings';
import {staffColor} from './staffDisplay';
import {EnsembleAudio} from './ensembleAudio';
import {beginVideoRecording, recordingQuality} from './videoRecorder';
import {installProResUnloadCleanup, loadTransparentExportPlan, refreshTransparentExportPlan, type TransparentExportFormat, type TransparentExportPlan} from './transparentExport';
import {estimatedProResSize, outputSizeForSettings, validateTransparentRecording} from './recordingLimits';
import type {RecordingState} from './videoRecorder';
import type {ScoreProject, ViewSettings} from './types';

const defaults: ViewSettings = {
  recordingFps: 60,
  outputResolution: '4k',
  visualOffsetMs: 0,
  direction: 'serpentine',
  cameraDistance: .44,
  glow: .85,
  follow: .94,
  speed: 1,
  violet: '#bda0ff',
  amber: '#ffbc6d',
  scoreTheme: 'classic-ivory',
  scorePresentation: 'classic',
  transparentExportFormat: 'webm',
  lightBallSize: 66,
  lightDepth: true,
  lightBloom: true,
  lightStrength: .65,
  lightMotion: .55,
  lightLongBounceSpeed: 100,
  lightLineTransition: 'gentle-flight',
  lightLineMotion: 40,
  lightCameraDistance: 1,
  uiTheme: 'gallery-light',
  vignette: false,
  jumpStyle: 'elastic',
  jumpHeight: 1.0,
  bounciness: 1.0,
  cameraTurn: 'wide-arc',
  particleEffect: 'all',
  particleDensity: 1.0,
  ribbonWidth: 1.2,
  velocityResponse: true,
  pitchColor: false,
  trailFork: false,
  idleOrbit: true,
  landingRipple: true,
};

// Saved projects keep their musical settings while adopting the selected gallery style.
const galleryTheme = (value: unknown) => value === 'gallery-dark' ? 'gallery-dark' : 'gallery-light';

function restoreSettings(value: unknown): ViewSettings {
  const saved = (value && typeof value === 'object' ? value : {}) as Omit<Partial<ViewSettings>, 'scorePresentation'> & {scorePresentation?: string};
  const {recordingResolution: legacyResolution, ...rest} = saved;
  const requested = saved.outputResolution ?? (legacyResolution === 'preview' ? undefined : legacyResolution) ?? '4k';
  const outputResolution = requested === 'preview' || requested === '1080p' ? requested : '4k';
  const presentation = saved.scorePresentation;
  const lightBallSize=Number.isFinite(saved.lightBallSize)?Math.max(50,Math.min(170,saved.lightBallSize!)):defaults.lightBallSize;
  return {...defaults, ...rest, lightBallSize, lightLongBounceSpeed: normalizeLongBounceSpeed(saved.lightLongBounceSpeed), lightLineTransition: normalizeLineTransition(saved.lightLineTransition), lightLineMotion: normalizeLineMotion(saved.lightLineMotion), outputResolution, transparentExportFormat: saved.transparentExportFormat === 'prores' ? 'prores' : 'webm', uiTheme: galleryTheme(saved.uiTheme),
    scorePresentation: presentation === 'light-score' || presentation === 'green-screen' || presentation === 'transparent' ? presentation : 'classic'};
}


const fmt = (seconds: number) =>
  `${Math.floor(seconds / 60).toString().padStart(2, '0')}:${Math.floor(seconds % 60).toString().padStart(2, '0')}`;

function audioDuration(file: File | null) {
  if (!file) return Promise.resolve(0);
  return new Promise<number>(resolve => {
    const url = URL.createObjectURL(file);
    const audio = new Audio();
    const finish = (duration: number) => {
      audio.src = '';
      URL.revokeObjectURL(url);
      resolve(duration);
    };
    audio.onloadedmetadata = () => finish(Number.isFinite(audio.duration) ? audio.duration : 0);
    audio.onerror = () => finish(0);
    audio.preload = 'metadata';
    audio.src = url;
  });
}

function sanitizeProject(value: unknown): ScoreProject {
  const p = (value as {project?: ScoreProject})?.project || (value as Partial<ScoreProject>);
  if (
    !p ||
    typeof p.title !== 'string' ||
    typeof p.svg !== 'string' ||
    !Array.isArray(p.events) ||
    !p.events.length ||
    !Number.isFinite(p.width) ||
    !Number.isFinite(p.height) ||
    !Number.isFinite(p.duration)
  )
    throw new Error('项目 JSON 缺少曲谱或事件。');
  const xml = new DOMParser().parseFromString(p.svg, 'image/svg+xml');
  if (xml.querySelector('parsererror') || xml.documentElement.tagName.toLowerCase() !== 'svg')
    throw new Error('项目中的 SVG 无效。');
  xml.querySelectorAll('script,foreignObject,iframe,object').forEach(node => node.remove());
  xml.querySelectorAll('*').forEach(node => {
    for (const attr of [...node.attributes])
      if (/^on/i.test(attr.name) || (/href$/i.test(attr.name) && !attr.value.startsWith('#')))
        node.removeAttribute(attr.name);
  });
  return {...p, svg: new XMLSerializer().serializeToString(xml.documentElement)} as ScoreProject;
}

/* --- 精致矢量图标 --- */
function IconPlay() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M7 4.5v15l12-7.5-12-7.5z" />
    </svg>
  );
}

function IconPause() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor">
      <path d="M6 5h4v14H6V5zm8 0h4v14h-4V5z" />
    </svg>
  );
}

function IconRewind5() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4A8 8 0 1 0 20 12" />
      <path d="M12 1v6l-4-3 4-3z" fill="currentColor" stroke="none" />
      <text x="12" y="15" fontSize="7.5" fontFamily="system-ui, sans-serif" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">5</text>
    </svg>
  );
}

function IconForward5() {
  return (
    <svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M12 4a8 8 0 1 1-8 8" />
      <path d="M12 1v6l4-3-4-3z" fill="currentColor" stroke="none" />
      <text x="12" y="15" fontSize="7.5" fontFamily="system-ui, sans-serif" fontWeight="700" textAnchor="middle" fill="currentColor" stroke="none">5</text>
    </svg>
  );
}

function IconExpand() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
    </svg>
  );
}

function IconScore() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" />
      <path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z" />
      <path d="M8 7h8M8 11h6" />
    </svg>
  );
}

function IconMidi() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <path d="M7 8v4M12 8v4M17 8v4M7 16h.01M12 16h.01M17 16h.01" />
    </svg>
  );
}

function IconAudio() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M2 10v4M6 6v12M10 3v18M14 8v8M18 5v14M22 10v4" />
    </svg>
  );
}

function IconCheck() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round">
      <polyline pathLength="1" points="20 6 9 17 4 12" />
    </svg>
  );
}

function IconReset() {
  return (
    <svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round">
      <path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
    </svg>
  );
}

type ImportKind = 'score' | 'midi' | 'audio';
type FileSelection = {score: File | null; midi: File | null; audio: File | null};

function importKind(file: File): ImportKind | null {
  const extension = file.name.split('.').pop()?.toLowerCase();
  if (extension && ['mxl', 'musicxml', 'xml'].includes(extension)) return 'score';
  if (extension && ['mid', 'midi'].includes(extension)) return 'midi';
  if (/^(audio\/(x-)?midi|application\/x-midi)$/i.test(file.type)) return 'midi';
  if ((extension && ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'aif', 'aiff', 'opus', 'weba'].includes(extension)) || file.type.startsWith('audio/')) return 'audio';
  return null;
}

function FileSlot({label, kind, hint, accept, file, icon, onChange, removable = false, disabled = false}: {
  label: string;
  kind: string;
  hint: string;
  accept: string;
  file: File | null;
  icon: React.ReactNode;
  onChange: (file: File | null) => void;
  removable?: boolean;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [selectionRevision, setSelectionRevision] = useState(0);
  const selectionKey = file ? `${file.name}-${file.size}-${file.lastModified}-${selectionRevision}` : 'empty';
  return <div className={`file-slot compact-file-slot ${file ? 'has-file' : ''} ${disabled ? 'is-disabled' : ''}`}>
    <span className="file-selection-flash" key={`flash-${selectionKey}`} aria-hidden="true" />
    <button type="button" className="file-select" disabled={disabled} aria-label={`${file ? '替换' : '选择'}${label}`}
      title={file ? file.name : hint} onClick={() => input.current?.click()}>
      <span className="file-icon-box" key={selectionKey} aria-hidden="true">{file ? <IconCheck /> : icon}</span>
      <span className="file-copy" key={`copy-${selectionKey}`}>
        <small>{kind}</small><strong>{file ? file.name : label}</strong>
      </span>
      <span className="file-action-label">{file ? '替换' : '选择'}</span>
    </button>
    {file && removable && <RemoveButton className="file-remove" disabled={disabled}
      label={`移除${kind}`} onClick={() => onChange(null)} />}
    <input ref={input} type="file" hidden accept={accept} aria-label={label} disabled={disabled}
      onChange={event => {const selected = event.currentTarget.files?.[0]; event.currentTarget.value = ''; if(selected){setSelectionRevision(value => value + 1); onChange(selected);}}} />
  </div>;
}


export default function App() {
  const [project, setProject] = useState<ScoreProject | null>(null);
  const [scoreFile, setScoreFile] = useState<File | null>(null);
  const [midiFile, setMidiFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [settings, setSettings] = useState<ViewSettings>(() => {
    try {
      const saved = JSON.parse(localStorage.getItem('score-motion-settings-v3') || '{}');
      return restoreSettings(saved);
    } catch {
      return defaults;
    }
  });
  const [backgroundRestored, setBackgroundRestored] = useState(false);
  useEffect(() => {
    let active = true;
    const initialSettings = settingsRef.current;
    loadLastBackground().then(image => {
      if (active) setSettings(previous => previous === initialSettings ? {...previous, lightBackgroundImage: image} : previous);
    }).catch(() => {}).finally(() => { if (active) setBackgroundRestored(true); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    void loadTransparentExportPlan().then(plan => { if (active) setExportPlan(plan); });
    return () => { active = false; };
  }, []);
  useEffect(() => installProResUnloadCleanup(), []);
  useEffect(() => {
    if (backgroundRestored) void saveLastBackground(settings.lightBackgroundImage).catch(() => {
      setError('背景可继续使用，但未能记住图片；可保存到示例库保留。');
    });
  }, [backgroundRestored, settings.lightBackgroundImage]);
  const [time, setTime] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [status, setStatus] = useState('等待载入乐谱');
  const [working, setWorking] = useState(false);
  const [generationStep, setGenerationStep] = useState(0);
  const [error, setError] = useState('');
  const [expanded, setExpanded] = useState(false);
  const [panelOpen, setPanelOpen] = useState(true);
  const [fileGroupOpen, setFileGroupOpen] = useState(true);
  const [dragOver, setDragOver] = useState(false);
  const [dropNotice, setDropNotice] = useState<{message: string; error?: boolean} | null>(null);
  const dragDepth = useRef(0);
  const processingRef = useRef(false);
  const pendingSelectionRef = useRef<{score: File; midi: File | null; audio: File | null} | null>(null);
  const selectedFilesRef = useRef<FileSelection>({score: scoreFile, midi: midiFile, audio: audioFile});
  selectedFilesRef.current = {score: scoreFile, midi: midiFile, audio: audioFile};
  const [canvasReady, setCanvasReady] = useState(false);
  const [recordingState, setRecordingState] = useState<RecordingState>('idle');
  const [recordingMessage, setRecordingMessage] = useState('整首实时录制 · MP4 / WebM');
  const [exportPlan, setExportPlan] = useState<TransparentExportPlan | null>(null);
  const timeRef = useRef(0);
  const playingRef = useRef(false);
  const recordingRef = useRef(false);
  const recorderRef = useRef<ReturnType<typeof beginVideoRecording> | null>(null);
  const recordingTailRef = useRef<number | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);
  const expandButtonRef = useRef<HTMLButtonElement>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastUiUpdate = useRef(0);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const audioUrlRef = useRef<string | null>(null);
  const synthRef = useRef<EnsembleAudio | null>(null);
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const projectRef = useRef(project);
  projectRef.current = project;
  const playbackMidi = useMemo(() => project?.generatedMidiBase64
    ? generatedMidiFile(project.generatedMidiBase64, project.title) : midiFile,
  [project, midiFile]);

  useEffect(() => {
    // Keep drag feedback immediate; save once the adjustment has settled.
    const task = window.setTimeout(() => {
      localStorage.setItem('score-motion-settings-v3', JSON.stringify({...settings, lightBackgroundImage: undefined}));
    }, 180);
    return () => window.clearTimeout(task);
  }, [settings]);

  useEffect(() => {
    const flush = () => localStorage.setItem('score-motion-settings-v3', JSON.stringify({...settingsRef.current, lightBackgroundImage: undefined}));
    const onVisibility = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onVisibility);
      flush();
    };
  }, []);

  useEffect(() => {
    const clearDrag = () => { dragDepth.current = 0; setDragOver(false); };
    const cancelDrag = (event: KeyboardEvent) => { if (event.key === 'Escape') clearDrag(); };
    window.addEventListener('keydown', cancelDrag);
    window.addEventListener('dragend', clearDrag);
    window.addEventListener('blur', clearDrag);
    return () => {
      window.removeEventListener('keydown', cancelDrag);
      window.removeEventListener('dragend', clearDrag);
      window.removeEventListener('blur', clearDrag);
    };
  }, []);


  useEffect(() => {
    playingRef.current = false;
    recordingRef.current = false;
    synthRef.current?.pause();
    recorderRef.current?.cancel();
    recorderRef.current = null;
    setRecordingState('idle');
    setPlaying(false);
    timeRef.current = 0;
    setTime(0);
    synthRef.current?.seek(0);
  }, [project]);

  useEffect(() => {
    if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    synthRef.current?.detachMediaElement();
    if (audioFile) {
      audioUrlRef.current = URL.createObjectURL(audioFile);
      audioRef.current = new Audio(audioUrlRef.current);
      synthRef.current?.attachMediaElement(audioRef.current);
    } else {
      audioUrlRef.current = null;
      audioRef.current = null;
    }
    return () => {
      audioRef.current?.pause();
      if (audioUrlRef.current) URL.revokeObjectURL(audioUrlRef.current);
    };
  }, [audioFile]);

  const seek = useCallback((next: number) => {
    if (recordingRef.current) return;
    const bounded = Math.max(0, Math.min((projectRef.current?.duration || 0), next));
    timeRef.current = bounded;
    setTime(bounded);
    synthRef.current?.seek(bounded);
    if (audioRef.current && !synthRef.current) audioRef.current.currentTime = bounded;
  }, []);

  const readPlaybackTime = () => {
    if(!playingRef.current)return timeRef.current;
    return synthRef.current?.visualTime(recordingRef.current)??timeRef.current;
  };

  const tone = useCallback((pitch: number, velocity: number, duration: number) => {
    const bus = synthRef.current;
    if (!bus || bus.context.state !== 'running') return;
    const ctx = bus.context;
    const start = ctx.currentTime;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'triangle';
    osc.frequency.value = 440 * Math.pow(2, (pitch - 69) / 12);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime((.07 * velocity) / 127, start + .014);
    gain.gain.exponentialRampToValueAtTime(.001, start + Math.min(Math.max(duration, .12), 1.5));
    osc.connect(gain).connect(bus.output);
    osc.start(start);
    osc.stop(start + Math.min(Math.max(duration, .12), 1.5) + .02);
  }, []);

  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const current = projectRef.current;
      if (!playingRef.current || !current) {
        last = now;
        return;
      }
      const before = timeRef.current;
      const audioTime = synthRef.current?.currentTime;
      const after = Math.min(
        current.duration,
        synthRef.current?.ended ? current.duration : audioTime !== null && audioTime !== undefined
          ? audioTime
          : before + Math.min((now - last) / 1000, .1) * settingsRef.current.speed
      );
      last = now;
      timeRef.current = after;
      if (!audioRef.current && !synthRef.current?.hasSequencer)
        for (const event of current.events)
          if (!event.visualOnly && event.time > before && event.time <= after) tone(event.pitch, event.velocity, event.duration);
      if (now - lastUiUpdate.current > 55) {
        setTime(after);
        lastUiUpdate.current = now;
      }
      if (after >= current.duration) {
        playingRef.current = false;
        setPlaying(false);
        if (recordingRef.current) {
          if (recordingTailRef.current) window.clearTimeout(recordingTailRef.current);
          recordingTailRef.current = window.setTimeout(() => recorderRef.current?.stop(), 2000);
        } else synthRef.current?.pause();
        setTime(after);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [tone]);

  const getAudioBus = () => {
    if(!synthRef.current||Object.getPrototypeOf(synthRef.current)!==EnsembleAudio.prototype){
      synthRef.current?.close();
      synthRef.current=new EnsembleAudio();
      // A media element can only belong to one Web Audio source, even after
      // the old context closes during a live update.
      if(audioRef.current){
        audioRef.current.pause();
        audioRef.current=new Audio(audioRef.current.src);
      }
    }
    if (audioRef.current) {
      try{synthRef.current.attachMediaElement(audioRef.current);}
      catch(cause){
        if(!(cause instanceof DOMException)||cause.name!=='InvalidStateError')throw cause;
        audioRef.current.pause();
        audioRef.current=new Audio(audioRef.current.src);
        synthRef.current.attachMediaElement(audioRef.current);
      }
    }
    return synthRef.current;
  };

  const prepareAudio = async (bus: EnsembleAudio) => {
    const useFullMidi = !!project && !!playbackMidi && !audioFile;
    await bus.resume();
    if (useFullMidi) await bus.loadMidi(playbackMidi!);
    if (audioRef.current) bus.attachMediaElement(audioRef.current);
    return useFullMidi;
  };

  const togglePlay = async () => {
    if (!project || working || recordingRef.current || recordingState === 'preparing' || recordingState === 'finalizing') return;
    if (playingRef.current) {
      playingRef.current = false;
      setPlaying(false);
      synthRef.current?.pause();
      return;
    }
    if (timeRef.current >= project.duration) seek(0);
    try {
      const bus = getAudioBus();
      const ensemble = await prepareAudio(bus);
      await bus.play(timeRef.current, settings.speed);
      playingRef.current = true;
      setPlaying(true);
      if (!audioRef.current && !ensemble)
        project.events
          .filter(event => !event.visualOnly && Math.abs(event.time - timeRef.current) < .02)
          .forEach(event => tone(event.pitch, event.velocity, event.duration));
      setError('');
    } catch (cause) {
      playingRef.current = false;
      setPlaying(false);
      synthRef.current?.pause();
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const exitExpanded = useCallback(() => {
    setExpanded(false);
    requestAnimationFrame(() => expandButtonRef.current?.focus({preventScroll: true}));
  }, []);

  const togglePlayRef = useRef(togglePlay);
  togglePlayRef.current = togglePlay;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      // Esc 键：退出全屏放大模式
      if (event.key === 'Escape' && expanded) {
        exitExpanded();
        return;
      }

      // 空格键：控制播放开关（全屏或常规视图下均可按空格键暂停/播放）
      if (event.code === 'Space' || event.key === ' ') {
        if (event.target instanceof Element && event.target.closest('button, input, textarea, select, a[href], [contenteditable="true"]')) return;
        event.preventDefault();
        void togglePlayRef.current();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [expanded, exitExpanded]);

  useEffect(() => {
    if (expanded) viewportRef.current?.focus();
  }, [expanded]);

  const exportTransparentPng = () => {
    const canvas = canvasRef.current;
    if (!canvas || settingsRef.current.scorePresentation !== 'transparent') return;
    // Capture on the next rendered frame, with no checkerboard or UI overlays.
    requestAnimationFrame(() => canvas.toBlob(blob => {
      if (!blob) { setError('透明图片生成失败，请重试。'); return; }
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `${(projectRef.current?.title || '乐谱').replace(/[<>:"/\\|?*\u0000-\u001f]/g, '-')}-透明图层.png`;
      link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    }, 'image/png'));
  };

  const startRecording = async () => {
    const recordingProject = projectRef.current;
    if (!recordingProject || working) return;
    if (recordingRef.current) {
      setError('已有录制任务尚未结束。请先取消当前录制。');
      return;
    }
    if (!canvasRef.current) {
      setError('三维曲谱画布尚未就绪。请稍候再录制。');
      return;
    }
    const transparentFormat: TransparentExportFormat = settingsRef.current.transparentExportFormat === 'prores' ? 'prores' : 'webm';
    if (settingsRef.current.scorePresentation === 'transparent') {
      const plan = await loadTransparentExportPlan();
      setExportPlan(plan);
      if (transparentFormat === 'prores') {
        const size = outputSizeForSettings(settingsRef.current.outputResolution, canvasRef.current);
        const preflight = validateTransparentRecording({
          plan,
          format: 'prores',
          fps: recordingQuality(settingsRef.current.recordingFps).fps,
          width: size.width,
          height: size.height,
          seconds: recordingProject.duration,
        });
        if (!preflight.ok) {
          setRecordingState('error');
          setRecordingMessage('录制未开始');
          setError(preflight.message);
          return;
        }
      }
    }
    setError('');
    setRecordingState('preparing');
    setRecordingMessage(`准备采样音源、音频轨和 ${recordingQuality(settingsRef.current.recordingFps).fps} fps 画面…`);
    playingRef.current = false;
    setPlaying(false);
    synthRef.current?.pause();
    let recordingStarted = false;
    try {
      const bus = getAudioBus();
      await prepareAudio(bus);
      const frozenSettings = {...settingsRef.current, speed: 1};
      settingsRef.current = frozenSettings;
      setSettings(frozenSettings);
      timeRef.current = 0;
      setTime(0);
      bus.seek(0);
      // Let the recording-sized drawing buffer settle before captureStream reads it.
      await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
      const session = beginVideoRecording(
        canvasRef.current,
        bus.audioStream,
        {
          onState: (state, message) => {
            setRecordingState(state);
            if (message) setRecordingMessage(message);
          },
        },
        recordingProject.title,
        frozenSettings.recordingFps,
        frozenSettings.scorePresentation === 'transparent',
        frozenSettings.transparentExportFormat === 'prores' ? 'prores' : 'webm',
        frozenSettings.scorePresentation === 'light-score',
        recordingProject.duration
      );
      recorderRef.current = session;
      recordingRef.current = true;
      recordingStarted = true;
      void session.completion
        .catch(cause => {
          setRecordingState('error');
          setError(cause instanceof Error ? cause.message : String(cause));
        })
        .finally(() => {
          if (recordingTailRef.current) window.clearTimeout(recordingTailRef.current);
          recordingTailRef.current = null;
          recordingRef.current = false;
          recorderRef.current = null;
          playingRef.current = false;
          setPlaying(false);
          bus.pause();
        });
      await bus.play(0, 1);
      if (!recordingRef.current) {
        bus.pause();
        return;
      }
      playingRef.current = true;
      setPlaying(true);
    } catch (cause) {
      if (recordingStarted && !recordingRef.current) {
        synthRef.current?.pause();
        return;
      }
      recordingRef.current = false;
      recorderRef.current?.cancel();
      recorderRef.current = null;
      setRecordingState('error');
      setRecordingMessage('录制未开始');
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const stopRecording = () => {
    if (!recordingRef.current || !recorderRef.current) return;
    recordingRef.current = false;
    if (recordingTailRef.current) window.clearTimeout(recordingTailRef.current);
    recordingTailRef.current = null;
    playingRef.current = false;
    setPlaying(false);
    recorderRef.current.stop();
    synthRef.current?.pause();
  };

  const cancelRecording = () => {
    if (!recorderRef.current) return;
    recordingRef.current = false;
    playingRef.current = false;
    setPlaying(false);
    synthRef.current?.pause();
    recorderRef.current?.cancel();
  };

  const processSelection = async (score: File, midi: File | null, audio: File | null) => {
    if (recordingRef.current) return;
    if (processingRef.current) {
      pendingSelectionRef.current = {score, midi, audio};
      return;
    }
    processingRef.current = true;
    synthRef.current?.pause();
    audioRef.current?.pause();
    playingRef.current = false;
    setPlaying(false);
    setWorking(true);
    setGenerationStep(0);
    setError('');
    setScoreFile(score);
    setMidiFile(midi);
    setAudioFile(audio);
    try {
      const result = await processFiles(score, midi, async message => {
        if (pendingSelectionRef.current) return;
        const step = message.includes('匹配') ? 2 : message.includes('排版') || message.includes('坐标') ? 1 : 0;
        setGenerationStep(step);
        setStatus(['正在读取曲谱', '正在排版乐谱', '正在匹配音符'][step]);
        // Give React and the browser a paint before synchronous WASM work.
        await new Promise<void>(resolve => window.setTimeout(resolve, 16));
      });
      const soundDuration = await audioDuration(audio);
      if (pendingSelectionRef.current) return;
      setProject({...result, duration: soundDuration || result.duration});
      setFileGroupOpen(false);
      const duplicateHint = result.duplicateMidiCount
        ? ` · 已合并 ${result.duplicateMidiCount} 个同音同时重复起音`
        : '';
      setStatus(
        (result.unmatched || (result.scoreCount ?? 0) > (result.scoreMatchedCount ?? 0))
          ? `声部映射 ${result.pianoMatchedCount || 0}/${result.midiCount} · MIDI ${result.unmatched} 音未匹配 · 谱面 ${(result.scoreCount ?? 0) - (result.scoreMatchedCount ?? 0)} 音未匹配${duplicateHint}`
          : `${midi ? '声部映射完成' : '曲谱演奏已生成'} · ${audio ? '使用演奏音频' : '使用内置音源'}${duplicateHint}`
      );
      setDropNotice(previous => previous ? {...previous, message: previous.message.replace('正在生成动画', '动画已就绪')} : null);
    } catch (cause) {
      if (!pendingSelectionRef.current) {
        setError(cause instanceof Error ? cause.message : String(cause));
        setStatus('处理失败');
        setDropNotice(previous => previous ? {message: '文件已载入，但动画生成失败；请查看错误提示。', error: true} : null);
      }
    } finally {
      processingRef.current = false;
      const pending = pendingSelectionRef.current;
      pendingSelectionRef.current = null;
      if (pending) void processSelection(pending.score, pending.midi, pending.audio);
      else setWorking(false);
    }
  };

  const load = () => {
    setDropNotice(null);
    if (scoreFile) void processSelection(scoreFile, midiFile, audioFile);
  };

  const readExample = async (file: File): Promise<ExampleSnapshot> => {
    const saved = JSON.parse(await file.text());
    return {
      project: sanitizeProject(saved),
      settings: restoreSettings(saved.settings),
      scoreFile: null, midiFile: null, audioFile: null,
    };
  };

  const applyExample = (snapshot: ExampleSnapshot) => {
    if (recordingRef.current) return;
    try {
      const result = sanitizeProject(snapshot.project);
      playingRef.current = false;
      setPlaying(false);
      synthRef.current?.close();
      synthRef.current = null;
      audioRef.current?.pause();
      setProject(result);
      setSettings(restoreSettings(snapshot.settings));
      setScoreFile(snapshot.scoreFile);
      setMidiFile(snapshot.midiFile);
      // A fresh media element can attach to the new audio session when reloading a saved example.
      const audio = snapshot.audioFile;
      setAudioFile(audio ? new File([audio], audio.name, {type: audio.type, lastModified: audio.lastModified}) : null);
      timeRef.current = 0;
      setTime(0);
      setStatus('作品已载入');
      setDropNotice(null);
      setError('');
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  const update = (key: keyof ViewSettings, value: string | number | boolean) => {
    if (recordingRef.current) return;
    setSettings(previous => ({...previous, [key]: value}));
  };

  const clearWorkspace = () => {
    if (recordingRef.current) return;
    playingRef.current = false;
    setPlaying(false);
    synthRef.current?.close();
    synthRef.current = null;
    audioRef.current?.pause();
    setProject(null);
    setScoreFile(null);
    setMidiFile(null);
    setAudioFile(null);
    seek(0);
    setStatus('等待载入乐谱');
    setDropNotice(null);
    setError('');
  };

  const duration = project?.duration || 0;
  const resolutionLabel = settings.outputResolution === '1080p' ? '1080p' : settings.outputResolution === 'preview' ? '随窗口' : '4K';
  const matched = project?.scoreMatchedCount ?? project?.events.length ?? 0;
  const scoreCount = project?.scoreCount ?? project?.midiCount ?? 0;
  const percent = scoreCount ? Math.round((matched / scoreCount) * 100) : 0;
  const greenScreen = settings.scorePresentation === 'green-screen';
  const transparentBackground = settings.scorePresentation === 'transparent';
  const lightScore = settings.scorePresentation === 'light-score';
  const Stage = lightScore ? LightScoreStage : ScoreStage;
  const transparentPaper = transparentBackground || greenScreen;
  const recordingLocked =
    recordingState === 'preparing' || recordingState === 'recording' || recordingState === 'finalizing';
  const normalizedTransparentFormat: TransparentExportFormat = settings.transparentExportFormat === 'prores' ? 'prores' : 'webm';
  const proresAvailable = exportPlan?.formats.prores === true;
  const transparentSize = outputSizeForSettings(settings.outputResolution, canvasRef.current);
  const transparentPreflight = transparentBackground && exportPlan
    ? validateTransparentRecording({
      plan: exportPlan,
      format: normalizedTransparentFormat,
      fps: recordingQuality(settings.recordingFps).fps,
      width: transparentSize.width,
      height: transparentSize.height,
      seconds: duration,
    })
    : null;
  const apply1080p30 = () => {
    if (recordingLocked) return;
    setSettings(previous => ({...previous, outputResolution: '1080p', recordingFps: 30}));
  };
  const retryExportPlan = () => {
    if (recordingLocked) return;
    void refreshTransparentExportPlan().then(setExportPlan);
  };
  const receiveDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    dragDepth.current = 0;
    setDragOver(false);
    if (recordingLocked) {
      setDropNotice({message: '录制结束后再拖入文件。'});
      return;
    }
    const incoming: Partial<Record<ImportKind, File>> = {};
    const unsupported: string[] = [];
    const labels = {score: '曲谱', midi: 'MIDI', audio: '演奏音频'};
    for (const file of Array.from(event.dataTransfer.files)) {
      const kind = importKind(file);
      if (!kind) { unsupported.push(file.name); continue; }
      if (incoming[kind]) {
        setDropNotice({message: `一次请只拖入一份${labels[kind]}，本次文件尚未载入。`, error: true});
        return;
      }
      incoming[kind] = file;
    }
    const kinds = Object.keys(incoming) as ImportKind[];
    if (!kinds.length) {
      if (unsupported.length) setDropNotice({message: '支持 MusicXML / XML / MXL、MID / MIDI 和 MP3 等音频文件。', error: true});
      return;
    }
    const selected = selectedFilesRef.current;
    const nextScore = incoming.score || selected.score;
    const replacingScore = !!incoming.score && !!selected.score && incoming.score !== selected.score;
    const nextMidi = incoming.midi || (replacingScore ? null : selected.midi);
    const nextAudio = incoming.audio || (replacingScore ? null : selected.audio);
    selectedFilesRef.current = {score: nextScore, midi: nextMidi, audio: nextAudio};
    setScoreFile(nextScore);
    setMidiFile(nextMidi);
    setAudioFile(nextAudio);
    setPanelOpen(true);
    setFileGroupOpen(true);
    setError('');
    const missing = [!nextScore && '曲谱'].filter(Boolean);
    const message = `已载入${kinds.map(kind => labels[kind]).join('、')}${missing.length ? `，再拖入${missing.join('和')}即可生成动画` : '，正在生成动画'}`;
    setDropNotice({message: message + (unsupported.length ? `；已忽略不支持的文件：${unsupported.join('、')}` : '')});
    if (nextScore) void processSelection(nextScore, nextMidi, nextAudio);
    else setStatus('文件已载入 · 等待补齐');
  };

  const displayProject = useMemo(() => {
    if (!project) return null;
    const arranged = applyScoreDirection(project, settings.direction);
    return transparentPaper ? withoutScorePaper(arranged) : arranged;
  }, [project, settings.direction, transparentPaper]);

  const linePreviewTimes=useMemo(()=>project?lineEntries(project.events).slice(1).map(entry=>entry.time):[],[project]);

  return (
    <div className={`app-shell theme-${settings.uiTheme || 'gallery-light'}${panelOpen ? '' : ' is-panel-hidden'}${playing || recordingLocked ? ' is-performance-active' : ''}`}>
      <main className="workspace">
        <header className="topbar">
          <div className="topbar-left">
            <div className="gallery-brand">
              <div className="gallery-monogram" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="32" height="32" fill="none">
                  <path d="M3 4h11v24H3z" fill="currentColor" />
                  <path d="M18 4h11v24H18z" stroke="currentColor" strokeWidth="1.3" />
                  <path d="M6 24h5M21 24h5" stroke="var(--bg-surface)" />
                </svg>
              </div>
              <div className="gallery-wordmark">
                <h1>音乐可视化</h1>
                <span>music visualization</span>
              </div>
            </div>
            <div className="workspace-actions">
              <ExampleLibrary
                current={project ? {project, settings, scoreFile, midiFile, audioFile} : null}
                disabled={recordingLocked || working}
                onLoad={applyExample}
                onImport={readExample}
              />
              <button type="button" className="workspace-clear" aria-label="清空工作台" title="清空工作台"
                disabled={(!project && !scoreFile && !midiFile && !audioFile) || working || recordingLocked}
                onClick={clearWorkspace}>
                <IconReset />
                <span>清空</span>
              </button>
            </div>
          </div>
          <div className="topbar-right">
            <span className="status-indicator" role="status" title={status}>
              <i className="status-dot" aria-hidden="true" />
              <span>{status}</span>
            </span>
            <button type="button" className="panel-toggle" aria-expanded={panelOpen} aria-controls="workbench-controls" disabled={recordingLocked} onClick={() => setPanelOpen(value => !value)}>
              <svg viewBox="0 0 20 20" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.4" aria-hidden="true">
                <rect x="2.5" y="3.5" width="15" height="13" rx="2" />
                <path d="M12 4v12" />
              </svg>
              <span>{panelOpen ? '收起面板' : '控制面板'}</span>
            </button>
          </div>
        </header>

        <div className="workspace-body">
          {error && (
            <div className="error-banner" role="alert">
              <span className="error-icon">!</span>
              <span className="error-text">{error}</span>
              <button type="button" className="error-dismiss" onClick={() => setError('')}>
                关闭
              </button>
            </div>
          )}

          {/* 3D 乐谱画布 */}
          <div ref={viewportRef} tabIndex={-1} className={`stage-viewport ${expanded ? 'is-expanded' : ''}${project ? '' : ' is-empty'}${dragOver ? ' is-drag-over' : ''}${transparentBackground ? ` is-transparent${settings.transparentNotationColor === 'white' ? ' has-white-notation' : ''}` : ''}`}
            role="region" aria-label="乐谱预览与文件拖放区" aria-busy={working}
            onDragEnter={event => {
              if (!Array.from(event.dataTransfer.types).includes('Files')) return;
              event.preventDefault();
              dragDepth.current += 1;
              setDragOver(true);
            }}
            onDragOver={event => {
              if (!Array.from(event.dataTransfer.types).includes('Files')) return;
              event.preventDefault();
              event.dataTransfer.dropEffect = recordingLocked ? 'none' : 'copy';
            }}
            onDragLeave={() => {
              dragDepth.current = Math.max(0, dragDepth.current - 1);
              if (!dragDepth.current) setDragOver(false);
            }}
            onDrop={receiveDrop}>

            {displayProject ? <Stage
              project={displayProject}
              timeRef={timeRef}
              readPlaybackTime={readPlaybackTime}
              settings={settings}
              recordingCapture={recordingLocked}
              resolution={settings.outputResolution}
              onRenderFps={fps => {
                if (recordingRef.current) setRecordingMessage(`目标 ${recordingQuality(settingsRef.current.recordingFps).fps} fps · 预览渲染约 ${fps} fps`);
              }}
              onCanvasReady={canvas => {
                canvasRef.current = canvas;
                setCanvasReady(!!canvas);
              }}
            /> : (
              <div className="stage-empty" role="status">
                <svg viewBox="0 0 44 44" width="44" height="44" fill="none" stroke="currentColor" aria-hidden="true">
                  <path d="M7 6h12v32H7zM25 6h12v32H25z" strokeWidth=".8" />
                  <path d="M7 32h12M25 32h12" strokeWidth=".8" />
                </svg>
                <p>将文件拖到这里</p>
                <span>上传 XML 即可生成动画和声音</span>
                <small>可同时添加 MP3，使用指定演奏音频</small>
              </div>
            )}
            {dragOver && (
              <div className="stage-drop-overlay" aria-hidden="true">
                <svg viewBox="0 0 32 32" width="32" height="32" fill="none" stroke="currentColor" strokeWidth="1.2"><path d="M16 3v18m-6-6 6 6 6-6M5 22v6h22v-6" /></svg>
                <strong>{recordingLocked ? '录制结束后再添加文件' : working ? '松开以更新文件' : '松开以载入文件'}</strong>
                <span>自动识别曲谱、MIDI 与演奏音频</span>
              </div>
            )}
            {dropNotice && !dragOver && <div className={`stage-drop-notice${dropNotice.error ? ' is-error' : ''}`} role={dropNotice.error ? 'alert' : 'status'}>{dropNotice.message}</div>}
            {project && <div className="stage-project-label" title={project.title}>{project.title}<span>{project.pageCount || 1} 页 · {resolutionLabel}</span></div>}
              {project && !expanded && <button
                type="button"
                className="expand-button"
                ref={expandButtonRef}
                disabled={!project || working || recordingLocked}
                onClick={() => setExpanded(true)}
                title="全屏放大模式（空格播放/暂停 · Esc退出）"
                aria-label="全屏放大模式（空格播放/暂停 · Esc退出）"
              >
                <IconExpand />
              </button>}
            {project && settings.vignette && !greenScreen && !transparentBackground ? <div className="stage-vignette" /> : null}
            {expanded && <button type="button" className="expanded-close" onClick={exitExpanded}>退出全屏</button>}
          </div>

          <div className="console-dock">
            <div className="transport-row">
              <div className="transport-actions">
                <button
                  type="button"
                  className="play-button"
                  disabled={!project || working || recordingLocked}
                  onClick={() => void togglePlay()}
                  title={playing ? '暂停（空格键）' : '播放（空格键）'}
                  aria-label={playing ? '暂停（空格键）' : '播放（空格键）'}
                >
                  {playing ? <IconPause /> : <IconPlay />}
                </button>
                <button
                  type="button"
                  className="skip-button"
                  disabled={!project || working || recordingLocked}
                  onClick={() => seek(Math.max(0, time - 5))}
                  title="后退 5 秒"
                  aria-label="后退 5 秒"
                >
                  <IconRewind5 />
                </button>
                <button
                  type="button"
                  className="skip-button"
                  disabled={!project || working || recordingLocked}
                  onClick={() => seek(Math.min(duration, time + 5))}
                  title="前进 5 秒"
                  aria-label="前进 5 秒"
                >
                  <IconForward5 />
                </button>
              </div>

              <div className="scrub-container">
                <input
                  className="timeline-slider"
                  type="range"
                  min="0"
                  max={duration || 1}
                  step="0.01"
                  value={time}
                  disabled={!project || working || recordingLocked}
                  style={{'--progress': `${(time / (duration || 1)) * 100}%`} as React.CSSProperties}
                  onChange={event => seek(Number(event.target.value))}
                  aria-label="播放进度"
                />
              </div>

              <div className="timecode-display">
                <span className="time-curr">{fmt(time)}</span>
                <span className="time-sep">/</span>
                <span className="time-total">{fmt(duration)}</span>
              </div>

              <label className="playback-speed" title="只影响预览；录制按正常速度从头开始">
                <span>速度</span>
                <select aria-label="预览速度" value={settings.speed} disabled={!project || working || recordingLocked} onChange={e => update('speed', Number(e.target.value))}>
                  {[.5, .75, 1, 1.25, 1.5].map(speed => <option key={speed} value={speed}>{speed}×</option>)}
                  {![.5, .75, 1, 1.25, 1.5].includes(settings.speed) && <option value={settings.speed}>{settings.speed}×</option>}
                </select>
              </label>
            </div>
            <div className="record-toolbar" role="group" aria-label="视频录制">
              <span className="record-toolbar-label">录制</span>
              <div className="record-specs">
            <label className="record-spec">
              <span>清晰度</span>
              <select className="preset-select" aria-label="生成分辨率" disabled={working || recordingLocked}
                value={settings.outputResolution || '4k'} onChange={event => update('outputResolution', event.target.value)}
                title="生成、预览和录制使用同一清晰度。4K 为 3840×2160。">
                <option value="4k">4K · 3840 × 2160</option>
                <option value="1080p">1080p · 1920 × 1080</option>
                <option value="preview">随窗口 · 轻量预览</option>
              </select>
            </label>

            <label className="record-spec">帧率
              <select className="preset-select" aria-label="录制目标帧率" disabled={recordingLocked || working}
                value={recordingQuality(settings.recordingFps).fps} onChange={e => update('recordingFps', Number(e.target.value))}>
                <option value={30}>30 fps</option><option value={60}>60 fps</option><option value={120}>120 fps</option>
              </select>
            </label>
              </div>
              <div className="record-actions">
                <button
                  type="button"
                  className={`record-button ${recordingLocked ? 'is-recording' : ''}`}
                  disabled={!project || working || recordingState === 'preparing' || recordingState === 'finalizing' || !canvasReady}
                  onClick={() => recordingState === 'recording' ? stopRecording() : void startRecording()}
                  aria-label={recordingState === 'recording' ? '停止录制并保存视频' : '开始录制'}
                >
                  <UiFeedback state={recordingState === 'recording' ? 'recording'
                    : recordingState === 'preparing' || recordingState === 'finalizing' ? 'busy'
                    : recordingState === 'downloaded' ? 'done' : 'idle'} progress={time / (duration || 1)} />
                  <span className="button-state-label" key={recordingState}>
                    {recordingState === 'downloaded'
                      ? '再次录制'
                      : recordingState === 'preparing'
                      ? '准备中…'
                      : recordingState === 'recording'
                      ? '停止并保存'
                      : recordingState === 'finalizing'
                      ? '正在保存…'
                      : '开始录制'}
                  </span>
                </button>

                {(recordingState === 'recording' || recordingState === 'finalizing') && (
                  <button type="button" className="cancel-record" onClick={cancelRecording}>
                    取消
                  </button>
                )}
              </div>
            </div>
            {recordingState !== 'idle' && (
              <div className="record-status-wrap" role="status">
                <span className="record-message" title={recordingMessage}>{recordingState === 'downloaded' ? '视频已生成 · ' : ''}{recordingMessage}</span>
                {recordingLocked && (
                  <div className="record-track-bar">
                    <div style={{width: `${(time / (duration || 1)) * 100}%`}} />
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </main>

      <aside id="workbench-controls" className="inspector" aria-labelledby="control-panel-title" hidden={!panelOpen}>
        <div className="inspector-header">
          <h2 className="inspector-title" id="control-panel-title">控制面板</h2>
          <button
            type="button"
            className="appearance-toggle"
            disabled={recordingLocked}
            onClick={() => update('uiTheme', settings.uiTheme === 'gallery-light' ? 'gallery-dark' : 'gallery-light')}
          >
            {settings.uiTheme === 'gallery-light' ? '深色界面' : '浅色界面'}
          </button>
        </div>

        <div className="inspector-scroll">
          <CollapsibleGroup title="导入" summary={scoreFile ? '曲谱已选' : '选择一份曲谱'} open={fileGroupOpen} onOpenChange={setFileGroupOpen}>
            <div className="file-stack">
              <FileSlot
                label="MusicXML 曲谱"
                kind="曲谱"
                removable
                hint="XML / MXL · 自动生成演奏声音"
                accept=".mxl,.musicxml,.xml"
                file={scoreFile}
                icon={<IconScore />}
                onChange={file => {
                  if (!file) {
                    synthRef.current?.pause(); audioRef.current?.pause(); playingRef.current = false; setPlaying(false);
                    timeRef.current = 0; setTime(0); setScoreFile(null); setProject(null);
                    setStatus('等待载入乐谱'); setDropNotice(null); setError(''); return;
                  }
                  if (scoreFile) {setMidiFile(null); setAudioFile(null);}
                  setProject(null); setScoreFile(file); setDropNotice(null);
                }}
                disabled={recordingLocked || working}
              />
              <FileSlot
                label="演奏音频 · 可选"
                kind="音频"
                removable
                hint="MP3 / WAV · 不上传则自动演奏"
                accept="audio/*,.ogg,.wav,.mp3"
                file={audioFile}
                icon={<IconAudio />}
                onChange={file => { setAudioFile(file); setDropNotice(null); if (project && scoreFile) void processSelection(scoreFile, midiFile, file); }}
                disabled={recordingLocked || working}
              />
              <FileSlot
                label="MIDI 音轨 · 可选"
                kind="MIDI"
                removable
                hint="MID / MIDI · 替换曲谱演奏时间"
                accept=".mid,.midi"
                file={midiFile}
                icon={<IconMidi />}
                onChange={file => { setMidiFile(file); setDropNotice(null); if (project && scoreFile) void processSelection(scoreFile, file, audioFile); }}
                disabled={recordingLocked || working}
              />
            </div>


            <button
              type="button"
              className="process-button"
              aria-busy={working}
              disabled={!scoreFile || working || recordingLocked}
              onClick={load}
            >
              {(working || (!!project && !error)) && <UiFeedback state={working ? 'busy' : 'done'} />}
              <span className="button-state-label" key={working ? generationStep : project && !error ? 'ready' : 'idle'}>{working ? ['读取曲谱…', '排版乐谱…', '匹配音符…'][generationStep] : project && !error ? '重新生成' : '生成动画'}</span>
            </button>
            {working && <ol className="generation-steps" aria-label="生成进度">
              {['读取', '排版', '匹配'].map((label, index) => <li key={label} className={index < generationStep ? 'is-done' : index === generationStep ? 'is-current' : ''} aria-current={index === generationStep ? 'step' : undefined}><span aria-hidden="true">{index < generationStep ? <IconCheck /> : index + 1}</span>{label}</li>)}
            </ol>}
            {project && <p className="compact-match" role="status">{project.staffLabels?.length || 2} 行谱表 · {matched} / {scoreCount} 音符 · {percent}% 匹配</p>}
          </CollapsibleGroup>

          <CollapsibleGroup title="画面" defaultOpen>
            <div className="segmented-tabs quad-tabs presentation-options" role="group" aria-label="谱面背景" style={{'--tab-count': 4, '--tab-index': transparentBackground ? 3 : greenScreen ? 2 : lightScore ? 1 : 0} as React.CSSProperties}>
              <button type="button" className={(settings.scorePresentation || 'classic') === 'classic' ? 'is-active' : ''} aria-pressed={(settings.scorePresentation || 'classic') === 'classic'} disabled={recordingLocked} onClick={() => update('scorePresentation', 'classic')}>原版画面</button>
              <button type="button" className={lightScore ? 'is-active' : ''} aria-pressed={lightScore} disabled={recordingLocked} onClick={() => update('scorePresentation', 'light-score')}>微光琴谱</button>
              <button type="button" className={greenScreen ? 'is-active' : ''} aria-pressed={greenScreen} disabled={recordingLocked} onClick={() => update('scorePresentation', 'green-screen')}>绿幕</button>
              <button type="button" className={transparentBackground ? 'is-active' : ''} aria-pressed={transparentBackground} disabled={recordingLocked} onClick={() => update('scorePresentation', 'transparent')}>无背景</button>
            </div>
            {transparentBackground && <div className="transparent-background-help">
              <p>{normalizedTransparentFormat === 'webm'
                ? '导出透明 WebM（VP9 Alpha），录制结束后立即下载，可叠加到其他画面。'
                : '导出 ProRes 4444 透明 MOV，由云端生成；生成期间请保持页面开启，录制文件会临时上传到云端转码环境。'}</p>
              <label className="field-row">
                <span>谱线与音符颜色</span>
                <select className="preset-select" aria-label="透明谱线与音符颜色" value={settings.transparentNotationColor || 'black'} disabled={recordingLocked} onChange={event => update('transparentNotationColor', event.target.value)}>
                  <option value="black">黑色 · 适合浅色背景</option>
                  <option value="white">白色 · 适合深色背景</option>
                </select>
              </label>
              <label className="field-row">
                <span>透明视频格式</span>
                <select className="preset-select" aria-label="透明视频格式" value={normalizedTransparentFormat} disabled={recordingLocked} onChange={event => update('transparentExportFormat', event.target.value)}>
                  <option value="webm">WebM（VP9 Alpha）· 浏览器直接导出（默认，无时长限制）</option>
                  <option value="prores" disabled={!proresAvailable}>ProRes 4444 MOV · 云端生成（1080p · 30fps ≤ 5 分钟 / 60fps ≤ 3 分钟）</option>
                </select>
              </label>
              {!exportPlan && <p className="transparent-cloud-note">正在读取云端转码配置…</p>}
              {exportPlan && !proresAvailable && <div className="transparent-cloud-note" role="status">
                <span>云端 ProRes 暂不可用：{exportPlan.reason || '未开启'}。仍可导出透明 WebM。</span>
                <button type="button" className="inline-link-button" disabled={recordingLocked} onClick={retryExportPlan}>重试</button>
              </div>}
              {exportPlan && proresAvailable && normalizedTransparentFormat === 'prores' && duration > 0 && transparentPreflight && !transparentPreflight.ok && <div className="transparent-preflight-note" role="alert">
                <span>{transparentPreflight.message}（预计输出约 {(estimatedProResSize(recordingQuality(settings.recordingFps).fps, duration, exportPlan) / 1024 ** 3).toFixed(2)} GB）</span>
                {transparentPreflight.canAdjustTo1080p30 && <button type="button" className="inline-link-button" disabled={recordingLocked} onClick={apply1080p30}>改为 1080p / 30 fps</button>}
              </div>}
              <p className="transparent-cloud-note">HEVC 透明 MOV 与 4K ProRes 仅本地版支持。云端 ProRes 为限量功能（1080p30 约 1.24 GB/分钟），长曲建议使用透明 WebM。</p>
              <button type="button" className="secondary-button" disabled={!project || working || !canvasReady || recordingLocked} onClick={exportTransparentPng}>保存透明 PNG</button>
            </div>}
            {lightScore && <label className="field-row">
              <span>谱纸颜色</span>
              <select className="preset-select" aria-label="微光琴谱谱纸颜色" value={settings.lightPaperColor || 'lavender'} disabled={recordingLocked}
                onChange={event => update('lightPaperColor', event.target.value)}>
                <option value="lavender">灰紫色 · 原有效果</option>
                <option value="ivory">象牙白 · 柔和暖色</option>
                <option value="white">自然白 · 干净明亮</option>
                <option value="gray">浅灰色 · 中性柔和</option>
              </select>
            </label>}
            {lightScore && <LightBackgroundControls image={settings.lightBackgroundImage} dim={settings.lightBackgroundDim ?? 25}
              disabled={recordingLocked || !backgroundRestored} onChange={image => { if (!recordingRef.current) setSettings(previous => ({...previous, lightBackgroundImage: image})); }}
              onDimChange={value => update('lightBackgroundDim', value)} />}
            {lightScore && <ControlTabs items={[
              {key:'appearance',label:'光球外观',content:<>
                <Slider label="小球大小" value={settings.lightBallSize ?? 100} min={50} max={170} step={1} display={`${settings.lightBallSize ?? 100}%`} onChange={value => update('lightBallSize', value)} disabled={recordingLocked} />
                <Slider label="光的强度" value={settings.lightStrength ?? .65} min={0} max={1} step={.01} display={`${Math.round((settings.lightStrength ?? .65) * 100)}%`} onChange={value => update('lightStrength', value)} disabled={recordingLocked} />
                <div className="effect-toggles">
                  <InkSwitch label="远近虚化" checked={settings.lightDepth !== false} disabled={recordingLocked} onChange={value => update('lightDepth', value)} />
                  <InkSwitch label="柔和光晕" checked={settings.lightBloom !== false} disabled={recordingLocked} onChange={value => update('lightBloom', value)} />
                </div>
              </>},
              {key:'motion',label:'运动与镜头',content:<>
                <Slider label="弹跳力度" value={settings.lightMotion ?? .55} min={0} max={1} step={.01} display={`${Math.round((settings.lightMotion ?? .55) * 100)}%`} onChange={value => update('lightMotion', value)} disabled={recordingLocked} />
                <Slider label="长音回弹速度" value={settings.lightLongBounceSpeed ?? 100} min={50} max={200} step={5} display={`${settings.lightLongBounceSpeed ?? 100}%`} onChange={value => update('lightLongBounceSpeed', value)} disabled={recordingLocked} />
                <Slider label="镜头远近" value={settings.lightCameraDistance ?? 1} min={.6} max={1.8} step={.01} display={`${Math.round((settings.lightCameraDistance ?? 1) * 100)}%`} onChange={value => update('lightCameraDistance', value)} disabled={recordingLocked} />
                <Slider label="俯视角度" value={normalizeElevation(settings.lightCameraElevation)} min={15} max={80} step={1} display={`${Math.round(normalizeElevation(settings.lightCameraElevation))}°`} onChange={value => update('lightCameraElevation', value)} disabled={recordingLocked} />
                <Slider label="画面旋转" value={normalizeRotation(settings.lightCameraRotation)} min={-25} max={25} step={1} display={`${Math.round(normalizeRotation(settings.lightCameraRotation))}°`} onChange={value => update('lightCameraRotation', value)} disabled={recordingLocked} />
                <button type="button" className="secondary-button" disabled={recordingLocked} onClick={() => setSettings(previous => ({...previous, lightCameraElevation: DEFAULT_ELEVATION, lightCameraRotation: DEFAULT_ROTATION}))}>恢复默认角度</button>
                <label className="field-row"><span>换行方式</span><select className="preset-select" aria-label="换行方式" value={normalizeLineTransition(settings.lightLineTransition)} disabled={recordingLocked} onChange={event => update('lightLineTransition', event.target.value)}>
                <option value="gentle-flight">轻缓跨行</option><option value="portal-transfer">穿梭换行</option>
                </select></label>
                {normalizeLineTransition(settings.lightLineTransition) !== 'portal-transfer' && <Slider label="换行镜头幅度" value={settings.lightLineMotion ?? 40} min={20} max={100} step={5} display={`${settings.lightLineMotion ?? 40}%`} onChange={value => update('lightLineMotion', value)} disabled={recordingLocked} />}
              <button type="button" className="line-preview-button" disabled={recordingLocked || !linePreviewTimes.length} onClick={()=>{
                const target=[...linePreviewTimes].reverse().find(time=>time<=timeRef.current+.5)??linePreviewTimes[0];
                if(target===undefined)return;
                seek(Math.max(0,target-1.2));if(!playingRef.current)void togglePlay();
              }}><span aria-hidden="true">↻</span> 重看当前换行</button>
              </>},
            ]} />}
            <div className="score-layout-control">
              <span className="control-caption">谱面排列</span>
            <div className="segmented-tabs" role="group" aria-label="曲谱排列方式" style={{'--tab-count': 2, '--tab-index': settings.direction === 'standard' ? 1 : 0} as React.CSSProperties}>
              <button type="button" className={settings.direction === 'serpentine' ? 'is-active' : ''} disabled={recordingLocked} onClick={() => update('direction', 'serpentine')}>蛇形折返</button>
              <button type="button" className={settings.direction === 'standard' ? 'is-active' : ''} disabled={recordingLocked} onClick={() => update('direction', 'standard')}>传统单向</button>
            </div>
            </div>
            {!transparentPaper && !lightScore && (
              <label className="field-row">
                <span>谱纸风格</span>
                <select className="preset-select" value={settings.scoreTheme || 'classic-ivory'} disabled={recordingLocked} onChange={event => update('scoreTheme', event.target.value)}>
                  <option value="classic-ivory">象牙白</option>
                  <option value="neon-inverted">极夜反色</option>
                  <option value="dark-obsidian">乌木暗雕</option>
                  <option value="original-vintage">原版暖墨</option>
                </select>
              </label>
            )}
          </CollapsibleGroup>

          <CollapsibleGroup title="声部颜色" defaultOpen>
            <div className="staff-color-list">
              {(project?.staffLabels || ['高音声部', '低音声部']).map((label, index, labels) => {
                const staff = index + 1;
                const color = lightScore ? lightStaffColor(staff, labels.length, settings) : staffColor(staff, labels.length, settings);
                return <div className="staff-color-card" key={staff}>
                  <div className="staff-color-heading">
                    <div className="staff-color-label"><span title={label}>{label}</span></div>
                  </div>
                  <VoiceColorPicker label={label} color={color} disabled={recordingLocked} onChange={value => {
                    setSettings(previous => lightScore ? {...previous, lightStaffColors: {...previous.lightStaffColors, [staff]: value}}
                      : {...previous, pitchColor: false, staffColors: {...previous.staffColors, [staff]: value}});
                  }} />
                </div>;
              })}
            </div>
          </CollapsibleGroup>

          {!lightScore && <CollapsibleGroup title="动效设置">
            <label className="field-row">动效
              <select className="preset-select" aria-label="动效" value={settings.particleEffect || 'all'} disabled={recordingLocked}
                onChange={e => update('particleEffect', e.target.value)}>
                <option value="minimal">简洁</option><option value="ribbon">流光</option><option value="stardust">星光</option>
                <option value="firefly">萤火</option><option value="all">丰富</option>
                {!['minimal','ribbon','stardust','firefly','all'].includes(settings.particleEffect || 'all') && <option value={settings.particleEffect}>已存动效</option>}
              </select>
            </label>
            <label className="field-row">跳跃
              <select className="preset-select" aria-label="跳跃" value={settings.jumpStyle || 'elastic'} disabled={recordingLocked} onChange={e => update('jumpStyle', e.target.value)}>
                <option value="elastic">弹跳</option><option value="fluid">流畅</option><option value="staccato">轻快</option><option value="comet">脉冲</option><option value="float">漂浮</option>
              </select>
            </label>
            <Slider label="辉光" value={settings.glow} min={0} max={1.5} step={.05} display={`${Math.round(settings.glow * 100)}%`} onChange={v => update('glow', v)} disabled={recordingLocked} />
            <Slider label="镜头远近" value={settings.cameraDistance} min={.22} max={1.1} step={.01} display={`${Math.round(settings.cameraDistance * 100)}%`} onChange={v => update('cameraDistance', v)} disabled={recordingLocked} />
            <InkSwitch label="随音高变色" checked={!!settings.pitchColor} disabled={recordingLocked} onChange={value => update('pitchColor', value)} />
          </CollapsibleGroup>}

          <CollapsibleGroup title="同步校准">
              <Slider label="画面时间偏移" value={settings.visualOffsetMs || 0} min={-500} max={500} step={10} display={`${settings.visualOffsetMs || 0} ms`} onChange={v => update('visualOffsetMs', v)} disabled={recordingLocked} />
              <div className="sync-adjust-buttons"><button type="button" disabled={recordingLocked || !settings.visualOffsetMs} onClick={() => update('visualOffsetMs', 0)}>归零</button></div>

              <p className="sync-adjust-hint">声音先到，偏移调正；小球先到，调负。</p>
          </CollapsibleGroup>

        </div>
      </aside>
    </div>
  );
}
