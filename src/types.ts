export type Activation = {
  eventId: string;
  scoreId: string;
  time: number;
  duration: number;
  pitch: number;
  velocity: number;
  staff: number;
  x: number;
  y: number;
  system: number;
  kind: 'attack' | 'sustain';
  /** A written landing sharing an existing audio onset, or a tie continuation. */
  visualOnly?: boolean;
};

export type ScoreProject = {
  title: string;
  subtitle: string;
  svg: string;
  width: number;
  height: number;
  duration: number;
  events: Activation[];
  midiCount: number;
  scoreCount?: number;
  scoreMatchedCount?: number;
  staffCoverage?: Array<{staff: number; label: string; total: number; matched: number}>;
  unmatched: number;
  pageCount: number;
  sample: boolean;
  partCount?: number;
  pianoPartName?: string;
  pianoTrackNames?: string[];
  pianoMatchedCount?: number;
  duplicateMidiCount?: number;
  midiTrackCount?: number;
  soundingTrackCount?: number;
  staffLabels?: string[];
  bassStaffs?: number[];
  /** Internal score-derived performance, persisted with examples for audio playback. */
  generatedMidiBase64?: string;
};

export type ScoreDirection = 'serpentine' | 'standard';

export type ScoreTheme = 'classic-ivory' | 'neon-inverted' | 'dark-obsidian' | 'original-vintage';
export type ScorePresentation = 'classic' | 'light-score' | 'green-screen' | 'transparent';
export type UITheme = 'gallery-light' | 'gallery-dark' | 'studio-dark' | 'classical-ink' | 'light-studio';
export type JumpStyle = 'elastic' | 'fluid' | 'staccato' | 'comet' | 'float';
export type CameraTurn = 'wide-arc' | 'cinematic' | 'constant-glide';

export type ParticleEffect =
  | 'all'        // 全部华丽
  | 'stardust'   // 璀璨星尘
  | 'ribbon'     // 流光彩带
  | 'notes'      // 乐符微尘
  | 'aurora'     // 极光幻彩
  | 'firefly'    // 萤火追踪
  | 'fireworks'  // 烟花绽放
  | 'inkwash'    // 水墨晕染
  | 'lightning'  // 电光脉冲
  | 'bubbles'    // 气泡升腾
  | 'minimal';   // 纯净流线

export type LightLineTransition = 'gentle-flight' | 'portal-transfer';

export type OutputResolution = 'preview' | '1080p' | '4k';

export type ViewSettings = {
  recordingFps?: number;
  outputResolution?: OutputResolution;
  recordingResolution?: OutputResolution; // Read legacy projects; new saves use outputResolution.
  visualOffsetMs?: number; // Positive: advance picture; negative: delay picture.
  scorePresentation?: ScorePresentation;
  transparentNotationColor?: 'black' | 'white';
  transparentExportFormat?: 'webm' | 'prores';
  lightBackgroundImage?: {dataUrl: string; name: string};
  lightBackgroundDim?: number;
  lightPaperColor?: 'lavender' | 'ivory' | 'white' | 'gray';
  lightBallSize?: number;
  lightStaffColors?: Record<string, string>;
  lightDepth?: boolean;
  lightBloom?: boolean;
  lightStrength?: number;
  lightMotion?: number;
  lightLongBounceSpeed?: number;
  lightLineTransition?: LightLineTransition;
  lightLineMotion?: number;
  lightCameraDistance?: number;
  lightCameraElevation?: number;
  lightCameraRotation?: number;
  direction: ScoreDirection;
  cameraDistance: number;
  glow: number;
  follow: number;
  speed: number;
  violet: string;
  amber: string;
  staffColors?: Record<string, string>;
  scoreTheme?: ScoreTheme;
  uiTheme?: UITheme;
  vignette?: boolean;
  jumpStyle?: JumpStyle;
  jumpHeight?: number;
  bounciness?: number;
  cameraTurn?: CameraTurn;
  particleEffect?: ParticleEffect;
  particleDensity?: number;
  ribbonWidth?: number;
  velocityResponse?: boolean;   // 力度响应
  pitchColor?: boolean;         // 音高色谱
  trailFork?: boolean;          // 尾迹分叉
  idleOrbit?: boolean;          // 待机光环
  landingRipple?: boolean;      // 落地涟漪
};
