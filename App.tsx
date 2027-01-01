import { useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Compass,
  EyeOff,
  Flame,
  Footprints,
  Hand,
  Monitor,
  Pause,
  Play,
  RotateCcw,
  Settings,
  Shield,
  Smartphone,
  Swords,
  Trophy,
  User,
  Volume2,
  VolumeX,
  Wind,
  X,
  Zap,
} from 'lucide-react';
import { AsciiCinematicIntro, AsciiCinematicIntroHandle } from './AsciiCinematicIntro';
import { Minimap } from './Minimap';
import { MemeAudioEngine } from './audio';
import { BunkpurGameEngine, LoadProgress } from './engine';
import {
  clampHudOffset,
  DEFAULT_HUD_LAYOUT,
  HudControlGroup,
  HudLayout,
  HudOffset,
  parseHudLayout,
} from './hud-layout';
import { FIGHT_OPPONENT_IDS, FIGHT_OPPONENTS } from './map';
import {
  CharacterGender,
  FightOpponentId,
  GameMode,
  GraphicsQuality,
  HudSnapshot,
} from './types';

type AppStage = 'intro' | 'loading' | 'active';


const STORAGE_BEST_TIME = 'bunkpur_best_time_v1';
const STORAGE_BEST_SCORE = 'bunkpur_best_score_v1';
const STORAGE_QUALITY = 'bunkpur_graphics_quality_v1';
const STORAGE_STUDENT_NAME = 'bunkpur_student_name_v1';
const STORAGE_GENDER = 'bunkpur_player_gender_v1';
const STORAGE_MOVE_SENSITIVITY = 'bunkpur_move_sensitivity_v1';
const STORAGE_LOOK_SENSITIVITY = 'bunkpur_look_sensitivity_v1';
const STORAGE_GYRO_ENABLED = 'bunkpur_gyro_enabled_v1';
const STORAGE_HUD_LAYOUT = 'bunkpur_hud_layout_v1';
const MAX_JOY_RADIUS = 36;

export function getJoystickInput(
  centerX: number,
  centerY: number,
  pointerX: number,
  pointerY: number,
  radius: number,
): { knobX: number; knobY: number; x: number; z: number } {
  const maxRadius = Number.isFinite(radius) && radius > 0 ? radius : 1;
  const rawX = pointerX - centerX;
  const rawY = pointerY - centerY;
  const distance = Math.hypot(rawX, rawY);
  const scale = distance > maxRadius ? maxRadius / distance : 1;
  const knobX = rawX * scale;
  const knobY = rawY * scale;
  return { knobX, knobY, x: knobX / maxRadius, z: knobY / maxRadius };
}

export function trackPointerId(
  activePointerId: number | null,
  eventPointerId: number,
  action: 'start' | 'move' | 'end',
): number | null {
  if (action === 'start') return activePointerId === null ? eventPointerId : activePointerId;
  if (activePointerId !== eventPointerId) return activePointerId;
  return action === 'end' ? null : activePointerId;
}

export function getGyroscopeAxes(
  beta: number,
  gamma: number,
  screenAngle: number,
): { yaw: number; pitch: number } {
  const angle = ((Math.round(screenAngle / 90) * 90) % 360 + 360) % 360;
  if (angle === 90) return { yaw: beta, pitch: -gamma };
  if (angle === 180) return { yaw: -gamma, pitch: -beta };
  if (angle === 270) return { yaw: -beta, pitch: gamma };
  return { yaw: gamma, pitch: beta };
}

const GRAPHICS_OPTIONS: Array<{
  id: GraphicsQuality;
  title: string;
  subtitle: string;
  details: string;
}> = [
  {
    id: 'low',
    title: 'Low · Smooth',
    subtitle: 'Best FPS / No Lag',
    details: '0.75× resolution · Shadows off · No mirror pass · Light particles',
  },
  {
    id: 'medium',
    title: 'Medium · Balanced',
    subtitle: 'Sharp & Fast',
    details: '1.0× resolution · 1K soft shadows · Glossy floor · Balanced VFX',
  },
  {
    id: 'max',
    title: 'Max · Ultra',
    subtitle: 'Current Full Quality',
    details: 'Full DPR · 2K shadows · Live courtyard mirror · Full volumetric VFX',
  },
];

function loadSavedQuality(): GraphicsQuality {
  try {
    const raw = localStorage.getItem(STORAGE_QUALITY);
    if (raw === 'low' || raw === 'medium' || raw === 'max') return raw;
  } catch {
    // ignore storage errors
  }
  return detectMobileDevice() ? 'medium' : 'max';
}

function loadSavedStudentName(): string {
  try {
    return (localStorage.getItem(STORAGE_STUDENT_NAME) ?? '').trim().slice(0, 18);
  } catch {
    return '';
  }
}

function loadSavedGender(): CharacterGender {
  try {
    const raw = localStorage.getItem(STORAGE_GENDER);
    if (raw === 'male' || raw === 'female') return raw;
  } catch {
    // ignore storage errors
  }
  return 'male';
}

function loadSavedSensitivity(key: string): number {
  try {
    const saved = Number(localStorage.getItem(key));
    if (Number.isFinite(saved) && saved >= 0.5 && saved <= 2) return saved;
  } catch {
    // ignore storage errors
  }
  return 1;
}

function loadSavedGyroscope(): boolean {
  try {
    return localStorage.getItem(STORAGE_GYRO_ENABLED) === 'true';
  } catch {
    return false;
  }
}

function detectMobileDevice(): boolean {
  if (typeof window === 'undefined') return false;
  const coarse = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const hasTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
  const narrow = window.innerWidth < 900;
  const uaMobile = /Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent);
  return uaMobile || (hasTouch && (coarse || narrow));
}

function detectPortrait(): boolean {
  if (typeof window === 'undefined') return false;
  return window.innerHeight > window.innerWidth;
}

function isAndroidDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  return /Android/i.test(navigator.userAgent);
}

async function requestLandscapeFullscreen(): Promise<boolean> {
  if (typeof document === 'undefined') return false;
  try {
    const el = document.documentElement as HTMLElement & {
      webkitRequestFullscreen?: () => Promise<void> | void;
    };
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        await el.requestFullscreen();
      } else if (el.webkitRequestFullscreen) {
        await el.webkitRequestFullscreen();
      }
    }
  } catch {
    // fullscreen might be blocked by browser policy
  }
  try {
    const orientation = screen.orientation as ScreenOrientation & {
      lock?: (o: string) => Promise<void>;
    };
    if (orientation?.lock) {
      await orientation.lock('landscape');
      return true;
    }
  } catch {
    // orientation.lock requires fullscreen / supported mobile browser
  }
  return false;
}

function formatTime(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

export default function App() {
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const introRef = useRef<AsciiCinematicIntroHandle | null>(null);
  const engineRef = useRef<BunkpurGameEngine | null>(null);
  const previewAudioRef = useRef<MemeAudioEngine | null>(null);
  const loadAbortRef = useRef(0);

  const [stage, setStage] = useState<AppStage>('intro');
  const [bootSplash, setBootSplash] = useState(true);
  const [loadingBackdrop, setLoadingBackdrop] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadProgress, setLoadProgress] = useState<LoadProgress>({
    percent: 0,
    stage: 'Preparing Campus',
    detail: 'Waiting to initialize WebGL2...',
  });
  const [hud, setHud] = useState<HudSnapshot | null>(null);
  const [dockOpen, setDockOpen] = useState(true);
  const [isMobile, setIsMobile] = useState<boolean>(() => detectMobileDevice());
  const [isPortrait, setIsPortrait] = useState<boolean>(() => detectPortrait());
  const [joyKnob, setJoyKnob] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [mobileSprintHeld, setMobileSprintHeld] = useState(false);
  const [introMuted, setIntroMuted] = useState(false);
  const [voiceLabel, setVoiceLabel] = useState('Hindi');
  const [quality, setQuality] = useState<GraphicsQuality>(() => loadSavedQuality());
  const [moveSensitivity, setMoveSensitivity] = useState(() =>
    loadSavedSensitivity(STORAGE_MOVE_SENSITIVITY),
  );
  const [lookSensitivity, setLookSensitivity] = useState(() =>
    loadSavedSensitivity(STORAGE_LOOK_SENSITIVITY),
  );
  const [gyroEnabled, setGyroEnabled] = useState(() => loadSavedGyroscope());
  const [gyroStatus, setGyroStatus] = useState('');
  const [playerGender, setPlayerGender] = useState<CharacterGender>(() => loadSavedGender());
  const [selectedMode, setSelectedMode] = useState<GameMode>('escape');
  const [selectedOpponent, setSelectedOpponent] = useState<FightOpponentId>('sports');
  const [studentName, setStudentName] = useState<string>(() => loadSavedStudentName());
  const [nameError, setNameError] = useState<string>('');
  const [nameModalOpen, setNameModalOpen] = useState(false);
  const [modalNameDraft, setModalNameDraft] = useState('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [hudArrangeMode, setHudArrangeMode] = useState(false);
  const [hudLayout, setHudLayout] = useState<HudLayout>(() => {
    try {
      return parseHudLayout(localStorage.getItem(STORAGE_HUD_LAYOUT));
    } catch {
      return DEFAULT_HUD_LAYOUT;
    }
  });
  const [menuPanel, setMenuPanel] = useState<'none' | 'fight' | 'character' | 'records'>('none');
  const [savedBest, setSavedBest] = useState<{ time: number | null; score: number }>({
    time: null,
    score: 0,
  });
  const introNameInputRef = useRef<HTMLInputElement | null>(null);
  const modalNameInputRef = useRef<HTMLInputElement | null>(null);
  const hudDragRef = useRef<{
    group: HudControlGroup;
    pointerId: number;
    startX: number;
    startY: number;
    origin: HudOffset;
    minX: number;
    maxX: number;
    minY: number;
    maxY: number;
  } | null>(null);

  useEffect(() => {
    const timer = window.setTimeout(() => setBootSplash(false), 2800);
    return () => window.clearTimeout(timer);
  }, []);

  // Virtual joystick touch tracking
  const joyRef = useRef<{ id: number | null; ox: number; oy: number }>({
    id: null,
    ox: 0,
    oy: 0,
  });
  const lookTouchRef = useRef<{ id: number | null; lx: number; ly: number }>({
    id: null,
    lx: 0,
    ly: 0,
  });
  const gyroBaselineRef = useRef<{ yaw: number; pitch: number } | null>(null);
  const gyroOffsetRef = useRef({ yaw: 0, pitch: 0 });

  // Reactive PC vs Phone & Portrait vs Landscape auto-detection
  useEffect(() => {
    const updateDevice = () => {
      setIsMobile(detectMobileDevice());
      setIsPortrait(detectPortrait());
    };
    updateDevice();
    window.addEventListener('resize', updateDevice);
    window.addEventListener('orientationchange', updateDevice);
    const mq = window.matchMedia?.('(pointer: coarse)');
    mq?.addEventListener?.('change', updateDevice);
    screen.orientation?.addEventListener?.('change', updateDevice);

    // Attempt native landscape lock on first Android gesture (required by Chrome policy)
    const onFirstAndroidGesture = () => {
      if (isAndroidDevice()) {
        void requestLandscapeFullscreen();
      }
    };
    if (isAndroidDevice()) {
      window.addEventListener('pointerdown', onFirstAndroidGesture, { once: true });
    }

    return () => {
      window.removeEventListener('resize', updateDevice);
      window.removeEventListener('orientationchange', updateDevice);
      mq?.removeEventListener?.('change', updateDevice);
      screen.orientation?.removeEventListener?.('change', updateDevice);
      window.removeEventListener('pointerdown', onFirstAndroidGesture);
    };
  }, []);

  useEffect(() => {
    try {
      const bt = localStorage.getItem(STORAGE_BEST_TIME);
      const bs = localStorage.getItem(STORAGE_BEST_SCORE);
      setSavedBest({ time: bt ? Number(bt) : null, score: bs ? Number(bs) : 0 });
    } catch {
      // ignore storage errors
    }

    const preview = new MemeAudioEngine();
    previewAudioRef.current = preview;
    setVoiceLabel(preview.getVoiceLabel());

    return () => {
      loadAbortRef.current += 1;
      preview.dispose();
      previewAudioRef.current = null;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (hud?.phase === 'playing') return;
    joyRef.current.id = null;
    lookTouchRef.current.id = null;
    setJoyKnob({ x: 0, y: 0 });
    setMobileSprintHeld(false);
    engineRef.current?.setVirtualMove(0, 0);
    engineRef.current?.triggerVirtualAction('sprint', false);
  }, [hud?.phase]);

  useEffect(() => {
    const engine = engineRef.current;
    if (!gyroEnabled || stage !== 'active' || settingsOpen || !engine) {
      engine?.stopGyroscopeLook();
      gyroBaselineRef.current = null;
      gyroOffsetRef.current = { yaw: 0, pitch: 0 };
      return;
    }

    engine.startGyroscopeLook();
    const resetBaseline = () => {
      gyroBaselineRef.current = null;
      gyroOffsetRef.current = { yaw: 0, pitch: 0 };
      engine.recenterGyroscopeLook();
    };
    const handleOrientation = (event: DeviceOrientationEvent) => {
      if (
        typeof event.beta !== 'number' ||
        typeof event.gamma !== 'number' ||
        !Number.isFinite(event.beta) ||
        !Number.isFinite(event.gamma)
      ) {
        return;
      }
      const screenAngle = window.screen.orientation?.angle ?? 0;
      const axes = getGyroscopeAxes(event.beta, event.gamma, screenAngle);
      if (!gyroBaselineRef.current) {
        gyroBaselineRef.current = axes;
        setGyroStatus('Gyroscope active · tilt to look');
        return;
      }

      const baseline = gyroBaselineRef.current;
      const targetYaw =
        Math.max(-60, Math.min(60, axes.yaw - baseline.yaw)) * (Math.PI / 180);
      const targetPitch =
        Math.max(-60, Math.min(60, axes.pitch - baseline.pitch)) * (Math.PI / 180);
      const previous = gyroOffsetRef.current;
      const smoothed = {
        yaw: previous.yaw + (targetYaw - previous.yaw) * 0.22,
        pitch: previous.pitch + (targetPitch - previous.pitch) * 0.22,
      };
      gyroOffsetRef.current = smoothed;
      engine.setGyroscopeLookAngles(smoothed.yaw, smoothed.pitch);
    };

    window.addEventListener('deviceorientation', handleOrientation);
    window.addEventListener('orientationchange', resetBaseline);
    window.screen.orientation?.addEventListener?.('change', resetBaseline);
    return () => {
      window.removeEventListener('deviceorientation', handleOrientation);
      window.removeEventListener('orientationchange', resetBaseline);
      window.screen.orientation?.removeEventListener?.('change', resetBaseline);
      engine.stopGyroscopeLook();
      gyroBaselineRef.current = null;
    };
  }, [gyroEnabled, settingsOpen, stage]);



  const handleChangeQuality = (next: GraphicsQuality) => {
    if (stage !== 'intro') return;
    setQuality(next);
    try {
      localStorage.setItem(STORAGE_QUALITY, next);
    } catch {
      // ignore storage errors
    }
  };

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_HUD_LAYOUT, JSON.stringify(hudLayout));
    } catch {
      // Keep the current arrangement in memory when browser storage is unavailable.
    }
  }, [hudLayout]);

  const beginHudDrag = (group: HudControlGroup, event: React.PointerEvent<HTMLDivElement>) => {
    if (!hudArrangeMode) return;
    event.preventDefault();
    event.stopPropagation();
    const rect = event.currentTarget.getBoundingClientRect();
    const origin = hudLayout[group];
    hudDragRef.current = {
      group,
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin,
      minX: origin.x + 8 - rect.left,
      maxX: origin.x + window.innerWidth - 8 - rect.right,
      minY: origin.y + 8 - rect.top,
      maxY: origin.y + window.innerHeight - 8 - rect.bottom,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const moveHudGroup = (group: HudControlGroup, event: React.PointerEvent<HTMLDivElement>) => {
    const drag = hudDragRef.current;
    if (!hudArrangeMode || !drag || drag.group !== group || drag.pointerId !== event.pointerId) return;
    const clamped = clampHudOffset(
      {
        x: drag.origin.x + event.clientX - drag.startX,
        y: drag.origin.y + event.clientY - drag.startY,
      },
      window.innerWidth,
      window.innerHeight,
    );
    setHudLayout((current) => ({
      ...current,
      [group]: {
        x: Math.max(drag.minX, Math.min(drag.maxX, clamped.x)),
        y: Math.max(drag.minY, Math.min(drag.maxY, clamped.y)),
      },
    }));
  };

  const endHudDrag = (group: HudControlGroup, event: React.PointerEvent<HTMLDivElement>) => {
    if (hudDragRef.current?.group !== group || hudDragRef.current.pointerId !== event.pointerId) return;
    hudDragRef.current = null;
  };

  const getHudGroupProps = (group: HudControlGroup) => ({
    style: { translate: `${hudLayout[group].x}px ${hudLayout[group].y}px` },
    className: hudArrangeMode
      ? 'cursor-grab touch-none ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none'
      : '',
    onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => beginHudDrag(group, event),
    onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => moveHudGroup(group, event),
    onPointerUp: (event: React.PointerEvent<HTMLDivElement>) => endHudDrag(group, event),
    onPointerCancel: (event: React.PointerEvent<HTMLDivElement>) => endHudDrag(group, event),
    onLostPointerCapture: (event: React.PointerEvent<HTMLDivElement>) => endHudDrag(group, event),
  });

  const resetHudLayout = () => setHudLayout({
    joystick: { ...DEFAULT_HUD_LAYOUT.joystick },
    actions: { ...DEFAULT_HUD_LAYOUT.actions },
    utilities: { ...DEFAULT_HUD_LAYOUT.utilities },
  });

  const handleChangeSensitivity = (kind: 'move' | 'look', value: number) => {
    const next = Number.isFinite(value) ? Math.min(2, Math.max(0.5, value)) : 1;
    const key = kind === 'move' ? STORAGE_MOVE_SENSITIVITY : STORAGE_LOOK_SENSITIVITY;
    if (kind === 'move') {
      setMoveSensitivity(next);
      engineRef.current?.setMovementSensitivity(next);
    } else {
      setLookSensitivity(next);
      engineRef.current?.setLookSensitivity(next);
    }
    try {
      localStorage.setItem(key, String(next));
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleGyroscope = async () => {
    if (gyroEnabled) {
      setGyroEnabled(false);
      setGyroStatus('Gyroscope off');
      try {
        localStorage.setItem(STORAGE_GYRO_ENABLED, 'false');
      } catch {
        // ignore storage errors
      }
      return;
    }

    if (typeof DeviceOrientationEvent === 'undefined') {
      setGyroStatus('This browser does not support device motion.');
      return;
    }
    if (!window.isSecureContext) {
      setGyroStatus('Gyroscope needs HTTPS or localhost.');
      return;
    }

    const orientationApi = DeviceOrientationEvent as typeof DeviceOrientationEvent & {
      requestPermission?: () => Promise<'granted' | 'denied'>;
    };
    try {
      if (typeof orientationApi.requestPermission === 'function') {
        const permission = await orientationApi.requestPermission();
        if (permission !== 'granted') {
          setGyroStatus('Motion permission was not granted.');
          return;
        }
      }
      setGyroEnabled(true);
      setGyroStatus('Gyroscope enabled · tilt to look');
      try {
        localStorage.setItem(STORAGE_GYRO_ENABLED, 'true');
      } catch {
        // ignore storage errors
      }
    } catch (error: unknown) {
      console.warn('Unable to request gyroscope permission.', error);
      setGyroStatus('Could not access motion sensor. Check browser permissions.');
    }
  };

  const handleCycleQuality = () => {
    const order: GraphicsQuality[] = ['max', 'medium', 'low'];
    const idx = order.indexOf(quality);
    handleChangeQuality(order[(idx + 1) % order.length]);
  };

  const handleChangeGender = (next: CharacterGender) => {
    setPlayerGender(next);
    try {
      localStorage.setItem(STORAGE_GENDER, next);
    } catch {
      // ignore storage errors
    }
    engineRef.current?.setPlayerGender(next);
  };

  const handleOpenSettings = () => {
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    setSettingsOpen(true);
  };

  const handleToggleIntroAudio = () => {
    const nextMuted = !introMuted;
    setIntroMuted(nextMuted);
    previewAudioRef.current?.unlock();
    previewAudioRef.current?.setMuted(nextMuted);
    engineRef.current?.setMuted(nextMuted);
  };

  const handleTestIntroAudio = () => {
    const a = previewAudioRef.current;
    if (!a) return;
    a.unlock();
    if (a.isMuted()) {
      a.setMuted(false);
      setIntroMuted(false);
    }
    setVoiceLabel(a.getVoiceLabel());
    const r = Math.random();
    if (r < 0.34) {
      a.playVineBoom();
      a.speakHindi('ओए रुक जाओ! क्लास बंक कर रहे हो क्या?', 'Oye ruk jao! Class bunk kar rahe ho?', 'coordinator', true);
    } else if (r < 0.67) {
      a.playWhistle();
      a.speakHindi('ओए भागो मत! ग्राउंड के दस चक्कर लगाओ!', 'Oye bhago mat! Ground ke das chakkar lagao!', 'sports', true);
    } else {
      a.playMetalPipe();
      a.speakHindi('कैंटीन के अंदर बर्तन किसने गिरा दिया?', 'Canteen ke andar bartan kisne gira diya?', 'canteen', true);
    }
  };

  const persistStudentName = (raw: string): string => {
    const clean = raw.trim().slice(0, 18);
    setStudentName(clean);
    try {
      if (clean) localStorage.setItem(STORAGE_STUDENT_NAME, clean);
      else localStorage.removeItem(STORAGE_STUDENT_NAME);
    } catch {
      // ignore storage errors
    }
    return clean;
  };

  const handleRequestFightMode = () => {
    const clean = studentName.trim();
    if (!clean) {
      if (document.pointerLockElement) document.exitPointerLock();
      setModalNameDraft('');
      setNameError('1v1 fight start karne ke liye student name dalna zaroori hai');
      setNameModalOpen(true);
      engineRef.current?.pauseGame();
      window.setTimeout(() => modalNameInputRef.current?.focus(), 40);
      return;
    }
    setNameError('');
    setSelectedMode('fight');
    engineRef.current?.setMode('fight', selectedOpponent, clean);
  };

  const handleConfirmNameModal = () => {
    const clean = persistStudentName(modalNameDraft);
    if (!clean) {
      setNameError('Pehle apna student name likho!');
      modalNameInputRef.current?.focus();
      return;
    }
    setNameError('');
    setNameModalOpen(false);
    setSelectedMode('fight');
    engineRef.current?.setStudentName(clean);
    engineRef.current?.setMode('fight', selectedOpponent, clean);
    engineRef.current?.resumeGame();
  };

  const handleStartFromIntro = async (modeOverride?: GameMode) => {
    setBootSplash(false);
    const mount = canvasMountRef.current;
    if (!mount || stage === 'loading') return;

    const launchMode = modeOverride ?? selectedMode;
    if (modeOverride && modeOverride !== selectedMode) {
      setSelectedMode(modeOverride);
    }

    const cleanName = studentName.trim().slice(0, 18);
    if (launchMode === 'fight' && !cleanName) {
      setMenuPanel('fight');
      setNameError('1v1 fight start karne ke liye student name dalna zaroori hai');
      window.setTimeout(() => introNameInputRef.current?.focus(), 40);
      return;
    }
    if (cleanName) {
      persistStudentName(cleanName);
    }
    setNameError('');
    setMenuPanel('none');

    const runId = ++loadAbortRef.current;
    setLoadError(null);
    previewAudioRef.current?.unlock();

    // Capture last crisp 3D cinematic frame before unmounting intro WebGL context so only 1 WebGL context runs at a time
    const snap = introRef.current?.captureSnapshot() ?? null;
    setLoadingBackdrop(snap);

    // Respect current intro audio preference when launching engine
    const startMuted = introMuted;
    setLoadProgress({
      percent: 2,
      stage: 'Starting Engine',
      detail: 'Preparing WebGL2 canvas & GPU pipeline...',
    });
    setStage('loading');

    // Allow React to cleanly unmount & dispose the intro WebGL context before booting main game engine
    await new Promise((r) => window.setTimeout(r, 32));
    if (loadAbortRef.current !== runId) return;

    // Clean any old engine instance
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }

    const engine = new BunkpurGameEngine(
      mount,
      (snapshot) => {
        setHud(snapshot);
      },
      {
        deferInit: true,
        muted: startMuted,
        quality,
        movementSensitivity: moveSensitivity,
        lookSensitivity,
        mode: launchMode,
        fightOpponent: selectedOpponent,
        studentName: cleanName || 'Student',
        playerGender,
      },
    );
    engineRef.current = engine;

    let ok: boolean;
    try {
      ok = await engine.initAsync((progress) => {
        if (loadAbortRef.current !== runId) return;
        setLoadProgress(progress);
      });
    } catch (error: unknown) {
      if (loadAbortRef.current !== runId) return;
      console.error('Unable to prepare the bundled game characters.', error);
      setLoadError(error instanceof Error ? error.message : String(error));
      setLoadProgress({
        percent: 0,
        stage: 'Character assets unavailable',
        detail: 'The bundled 3D Kit models could not be loaded.',
      });
      return;
    }

    if (!ok || loadAbortRef.current !== runId) return;

    // Brief beat at 100% so the user sees the completed real-time progress bar
    await new Promise((r) => window.setTimeout(r, 260));
    if (loadAbortRef.current !== runId) return;

    setStage('active');
    engine.startGame(false);
  };

  const handleBackToIntro = () => {
    loadAbortRef.current += 1;
    if (document.pointerLockElement) {
      document.exitPointerLock();
    }
    if (engineRef.current) {
      engineRef.current.dispose();
      engineRef.current = null;
    }
    try {
      const bt = localStorage.getItem(STORAGE_BEST_TIME);
      const bs = localStorage.getItem(STORAGE_BEST_SCORE);
      setSavedBest({ time: bt ? Number(bt) : null, score: bs ? Number(bs) : 0 });
    } catch {
      // ignore storage errors
    }
    setHud(null);
    setLoadingBackdrop(null);
    setStage('intro');
  };

  const handlePointerDownJoy = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hudArrangeMode) {
      beginHudDrag('joystick', e);
      return;
    }
    if (joyRef.current.id !== null) return;
    const id = trackPointerId(joyRef.current.id, e.pointerId, 'start');
    if (id === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const rect = e.currentTarget.getBoundingClientRect();
    const ox = rect.left + rect.width / 2;
    const oy = rect.top + rect.height / 2;
    joyRef.current = { id, ox, oy };
    const input = getJoystickInput(ox, oy, e.clientX, e.clientY, MAX_JOY_RADIUS);
    setJoyKnob({ x: input.knobX, y: input.knobY });
    engineRef.current?.setVirtualMove(input.x, input.z);
  };

  const handlePointerMoveJoy = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hudArrangeMode) {
      moveHudGroup('joystick', e);
      return;
    }
    if (trackPointerId(joyRef.current.id, e.pointerId, 'move') !== e.pointerId) return;
    const input = getJoystickInput(
      joyRef.current.ox,
      joyRef.current.oy,
      e.clientX,
      e.clientY,
      MAX_JOY_RADIUS,
    );
    setJoyKnob({ x: input.knobX, y: input.knobY });
    engineRef.current?.setVirtualMove(input.x, input.z);
  };

  const handlePointerEndJoy = (e: React.PointerEvent<HTMLDivElement>) => {
    if (hudArrangeMode) {
      endHudDrag('joystick', e);
      return;
    }
    const id = trackPointerId(joyRef.current.id, e.pointerId, 'end');
    if (id === joyRef.current.id) return;
    joyRef.current.id = id;
    setJoyKnob({ x: 0, y: 0 });
    engineRef.current?.setVirtualMove(0, 0);
  };

  const handlePointerDownLook = (e: React.PointerEvent<HTMLDivElement>) => {
    if (lookTouchRef.current.id !== null) return;
    const id = trackPointerId(lookTouchRef.current.id, e.pointerId, 'start');
    if (id === null) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lookTouchRef.current = { id, lx: e.clientX, ly: e.clientY };
  };

  const handlePointerMoveLook = (e: React.PointerEvent<HTMLDivElement>) => {
    if (trackPointerId(lookTouchRef.current.id, e.pointerId, 'move') !== e.pointerId) return;
    engineRef.current?.setVirtualLookDelta(
      e.clientX - lookTouchRef.current.lx,
      e.clientY - lookTouchRef.current.ly,
    );
    lookTouchRef.current.lx = e.clientX;
    lookTouchRef.current.ly = e.clientY;
  };

  const handlePointerEndLook = (e: React.PointerEvent<HTMLDivElement>) => {
    const id = trackPointerId(lookTouchRef.current.id, e.pointerId, 'end');
    if (id === lookTouchRef.current.id) return;
    lookTouchRef.current.id = id;
  };

  const displayBestTime = hud?.bestTimeSec ?? savedBest.time;
  const displayBestScore = hud?.bestScore ?? savedBest.score;

  return (
    <div
      className={`relative h-[100dvh] w-screen overflow-hidden bg-[#070b12] text-slate-100 select-none ${
        stage === 'intro' || settingsOpen ? 'menu-touch-scroll' : 'game-touch-lock'
      }`}
      onContextMenu={(e) => e.preventDefault()}
    >
      {/* Dedicated isolated WebGL canvas container (initialized on Start Game) */}
      <div
        ref={canvasMountRef}
        className={`absolute inset-0 h-full w-full transition-opacity duration-500 ${
          stage === 'active' ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />



      {/* === STATIC CRAZY PARODY POSTER BACKGROUND (zero intro animation / WebGL) === */}
      {stage === 'intro' && (
        <AsciiCinematicIntro ref={introRef} active quality={quality} />
      )}

      {stage === 'intro' && bootSplash && (
        <button
          type="button"
          onClick={() => setBootSplash(false)}
          aria-label="Skip LEGIT ENGINE startup animation"
          className="absolute inset-0 z-50 flex cursor-pointer flex-col items-center justify-center overflow-hidden bg-[#050813] text-white"
        >
          <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(217,30,42,0.2),transparent_58%)]" />
          <div className="relative flex h-24 w-24 items-center justify-center">
            <div className="absolute inset-0 animate-spin rounded-full border border-[#f3c868]/65 border-t-transparent" />
            <div className="absolute inset-3 animate-pulse rounded-full border border-[#d91e2a]/75" />
            <span className="font-display text-3xl font-black tracking-tighter text-[#f3c868]">L</span>
          </div>
          <div className="relative mt-7 font-display text-3xl font-black tracking-[0.32em] sm:text-5xl">
            LEGIT <span className="text-[#d91e2a]">ENGINE</span>
          </div>
          <div className="relative mt-3 text-[10px] font-semibold tracking-[0.34em] text-slate-400 uppercase">
            Building the school world
          </div>
          <div className="relative mt-7 h-1 w-40 overflow-hidden rounded-full bg-white/10">
            <div className="h-full w-1/2 animate-pulse rounded-full bg-gradient-to-r from-[#d91e2a] to-[#f3c868]" />
          </div>
          <span className="relative mt-5 text-[9px] tracking-[0.2em] text-slate-500 uppercase">Tap to continue</span>
        </button>
      )}

      {/* Frozen poster backdrop behind the loading bar */}
      {stage === 'loading' && loadingBackdrop && (
        <img
          src={loadingBackdrop}
          alt=""
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 z-10 h-full w-full object-cover brightness-45 scale-105"
        />
      )}

      {/* === LEFT-ALIGNED TACTICAL MODERN MAIN MENU (over static parody poster) === */}
      {stage === 'intro' && (() => {
        const genderLabel = playerGender === 'male' ? 'Boy' : 'Girl';
        const qualityShort = quality === 'low' ? 'Low' : quality === 'medium' ? 'Med' : 'Max';
        const oppShort = FIGHT_OPPONENTS[selectedOpponent].name;

        const renderMenuBtn = (
          label: string,
          onClick: () => void,
          icon: React.ReactNode,
          opts?: { subtitle?: string; value?: string; active?: boolean; primary?: boolean },
        ) => {
          if (opts?.primary) {
            return (
              <button
                type="button"
                onClick={onClick}
                className="menu-chamfer group relative flex w-full cursor-pointer items-center justify-between overflow-hidden bg-gradient-to-r from-[#d91e2a] via-[#b81622] to-[#8f1422] px-5 py-4 text-left text-white shadow-[0_14px_40px_rgba(217,30,42,0.34)] transition-all duration-200 hover:brightness-110 hover:translate-x-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f6d27a]"
              >
                <span
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 bg-gradient-to-r from-white/0 via-white/18 to-white/0 opacity-0 -translate-x-full transition-all duration-500 group-hover:translate-x-full group-hover:opacity-100"
                />
                <span className="relative flex items-center gap-3.5">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center bg-black/22 text-[#fef0c7]">
                    {icon}
                  </span>
                  <span className="flex flex-col">
                    <span className="font-display text-xl font-extrabold leading-none tracking-[0.12em] uppercase">
                      {label}
                    </span>
                    {opts.subtitle && (
                      <span className="mt-1 text-[11px] font-medium tracking-[0.06em] text-amber-100/90">
                        {opts.subtitle}
                      </span>
                    )}
                  </span>
                </span>
                <ChevronRight className="relative h-5 w-5 shrink-0 text-[#fef0c7] transition-transform duration-200 group-hover:translate-x-1" />
              </button>
            );
          }

          return (
            <button
              type="button"
              onClick={onClick}
              className={`menu-chamfer group relative flex w-full cursor-pointer items-center justify-between overflow-hidden px-4 py-3 text-left transition-all duration-200 hover:translate-x-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f6d27a] ${
                opts?.active
                  ? 'bg-[#e5a93c]/22 text-white ring-1 ring-inset ring-[#f3c868]/75'
                  : 'bg-[#0b101b]/76 text-slate-200 ring-1 ring-inset ring-white/12 hover:bg-[#141c2d]/88 hover:text-white hover:ring-[#e5a93c]/55'
              }`}
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#e5a93c]/16 via-transparent to-transparent opacity-0 transition-opacity duration-200 group-hover:opacity-100"
              />
              <span className="relative flex min-w-0 items-center gap-3">
                <span
                  className={`shrink-0 transition-colors duration-200 ${
                    opts?.active ? 'text-[#f6d27a]' : 'text-slate-400 group-hover:text-[#f6d27a]'
                  }`}
                >
                  {icon}
                </span>
                <span className="truncate text-[12px] font-bold tracking-[0.16em] uppercase">
                  {label}
                </span>
              </span>
              <span className="relative ml-3 flex shrink-0 items-center gap-1.5">
                {opts?.value && (
                  <span
                    className={`font-mono-num text-[11px] font-semibold tracking-[0.04em] ${
                      opts?.active ? 'text-[#f6d27a]' : 'text-slate-400 group-hover:text-amber-200'
                    }`}
                  >
                    {opts.value}
                  </span>
                )}
                <ChevronRight
                  className={`h-3.5 w-3.5 transition-transform duration-200 ${
                    opts?.active
                      ? 'translate-x-0.5 text-[#f6d27a]'
                      : 'text-slate-500 group-hover:translate-x-0.5 group-hover:text-[#f6d27a]'
                  }`}
                />
              </span>
            </button>
          );
        };

        return (
          <div className="menu-scroll pointer-events-auto absolute inset-0 z-20 flex flex-col justify-between overflow-y-auto overflow-x-hidden md:flex-row md:items-stretch">
            {/* Light clean atmospheric scrim for crystal clear menu text readability */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0 bg-[linear-gradient(90deg,rgba(4,6,11,0.55)_0%,rgba(6,9,16,0.32)_30%,rgba(6,9,16,0.08)_55%,transparent_100%)] max-md:bg-[linear-gradient(180deg,rgba(4,6,11,0.5)_0%,rgba(6,9,16,0.3)_60%,rgba(4,6,11,0.45)_100%)]"
            />

            {/* LEFT-ALIGNED MODERN GAME MENU RAIL */}
            <div className="relative z-10 flex w-full shrink-0 flex-col items-start justify-center px-6 py-8 text-left sm:px-10 md:w-[360px] md:justify-between md:py-12 md:pl-12 md:pr-6 lg:w-[400px] lg:pl-14">
              {/* Top-left brand lockup */}
              <div className="w-full">
                <div className="flex items-center gap-2.5 text-[10px] font-bold tracking-[0.32em] text-[#f3c868] uppercase">
                  <span>3D School Parody</span>
                </div>
                <h1 className="font-display mt-1.5 bg-gradient-to-b from-white via-[#fde047] to-[#d91e2a] bg-clip-text text-5xl font-extrabold leading-[0.9] tracking-[0.06em] text-transparent drop-shadow-[0_8px_28px_rgba(0,0,0,0.85)] sm:text-[56px]">
                  Hus Hus Hus !
                </h1>
                <div className="mt-3 flex items-center gap-2">
                  <span className="h-[2px] w-14 bg-[#d91e2a]" />
                  <span className="h-[1px] flex-1 bg-gradient-to-r from-[#f3c868]/60 to-transparent" />
                </div>
                <p className="mt-2.5 max-w-[280px] text-[12px] leading-relaxed text-slate-300/85">
                  Principal, Umakant Sir &amp; Coordinator round pe hain. Apni class bunk karo aur poora school explore karo!
                </p>
              </div>

              {/* Left-aligned Main Menu OR integrated Sub-Menu (replaces main stack cleanly inside the rail!) */}
              {menuPanel === 'none' ? (
                <nav aria-label="Main Menu" className="mt-6 flex w-full max-w-[300px] flex-col gap-2 md:mt-0">
                  {renderMenuBtn(
                    'Start Game',
                    () => setMenuPanel('character'),
                    <Play className="h-4 w-4 fill-current" />,
                    { primary: true, subtitle: `Select Gender · ${genderLabel}` },
                  )}

                  <div className="mt-1.5 flex flex-col gap-1.5">
                    {renderMenuBtn(
                      '1v1 Teacher',
                      () => setMenuPanel('fight'),
                      <Swords className="h-4 w-4" />,
                      { value: oppShort },
                    )}
                    {renderMenuBtn(
                      'Character',
                      () => setMenuPanel('character'),
                      <User className="h-4 w-4" />,
                      { value: genderLabel },
                    )}
                    {renderMenuBtn(
                      'Hindi Audio',
                      handleTestIntroAudio,
                      <Volume2 className="h-4 w-4" />,
                      { value: 'Test' },
                    )}
                    {renderMenuBtn(
                      'Settings',
                      handleOpenSettings,
                      <Settings className="h-4 w-4" />,
                      { value: qualityShort },
                    )}
                    {renderMenuBtn(
                      'Records',
                      () => setMenuPanel('records'),
                      <Trophy className="h-4 w-4" />,
                    )}
                  </div>
                </nav>
              ) : (
                <div
                  id="menu-side-panel"
                  className="menu-scroll mt-5 flex max-h-[62vh] w-full max-w-[320px] flex-col overflow-y-auto pr-1 md:my-4 md:max-h-[calc(100dvh-290px)]"
                >
                  <div className="flex items-center justify-between gap-2 pb-3 border-b border-white/12">
                    <button
                      type="button"
                      onClick={() => setMenuPanel('none')}
                      className="group flex cursor-pointer items-center gap-1.5 text-[11px] font-bold tracking-[0.18em] text-[#f3c868] uppercase transition-colors hover:text-white"
                    >
                      <ChevronLeft className="h-4 w-4 transition-transform group-hover:-translate-x-0.5" />
                      <span>Back</span>
                    </button>
                    <h2 className="font-display text-xl font-bold tracking-[0.08em] text-white uppercase">
                      {menuPanel === 'fight'
                        ? '1v1 Arena'
                        : menuPanel === 'character'
                          ? 'Select Gender'
                          : 'Records'}
                    </h2>
                  </div>

                  <div className="mt-4">

                {menuPanel === 'fight' && (
                  <div className="flex flex-col gap-4">
                    <div>
                      <div className="mb-2 text-[11px] font-semibold tracking-[0.18em] text-slate-300 uppercase">
                        Select Opponent
                      </div>
                      <div className="flex flex-col gap-1.5">
                        {FIGHT_OPPONENT_IDS.map((id) => {
                          const opp = FIGHT_OPPONENTS[id];
                          const active = selectedOpponent === id;
                          return (
                            <button
                              key={id}
                              type="button"
                              onClick={() => setSelectedOpponent(id)}
                              className={`flex cursor-pointer items-center justify-between border px-3.5 py-2.5 text-left transition-colors ${
                                active
                                  ? 'border-[#e5a93c]/80 bg-[#e5a93c]/15 text-white'
                                  : 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/30 hover:text-white'
                              }`}
                            >
                              <span className="text-xs font-bold tracking-[0.1em] uppercase">{opp.name}</span>
                              <span className="text-[11px] text-[#f3d185]/90">{opp.title}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="student-name-input"
                        className="mb-1.5 flex items-center justify-between text-[11px] font-semibold tracking-[0.16em] text-slate-300 uppercase"
                      >
                        <span>Student Name</span>
                        <span className="font-mono-num text-[10px] text-slate-400">
                          {studentName.trim().length}/18
                        </span>
                      </label>
                      <input
                        ref={introNameInputRef}
                        id="student-name-input"
                        type="text"
                        maxLength={18}
                        value={studentName}
                        onChange={(e) => {
                          setStudentName(e.target.value);
                          if (e.target.value.trim()) setNameError('');
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            handleStartFromIntro('fight');
                          }
                        }}
                        placeholder="Apna Naam Likho (e.g. Rahul)"
                        className={`w-full border bg-[#05070c]/95 px-3.5 py-2.5 text-sm font-medium text-white placeholder-slate-500 outline-none transition-colors ${
                          nameError
                            ? 'border-rose-500'
                            : studentName.trim()
                              ? 'border-[#e5a93c]/70 focus:border-[#f6d27a]'
                              : 'border-white/20 focus:border-[#e5a93c]/70'
                        }`}
                      />
                      {nameError ? (
                        <p className="mt-1.5 text-[11px] font-medium text-rose-300">{nameError}</p>
                      ) : !studentName.trim() ? (
                        <p className="mt-1.5 text-[11px] text-slate-400">
                          Bina student name ke 1v1 fight start nahi hogi.
                        </p>
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => handleStartFromIntro('fight')}
                      disabled={!studentName.trim()}
                      className={`mt-1 flex w-full items-center justify-center gap-2 border py-3 text-xs font-bold tracking-[0.22em] uppercase transition-colors ${
                        studentName.trim()
                          ? 'cursor-pointer border-[#e5a93c] bg-[#e5a93c]/20 text-[#fef0c7] hover:bg-[#e5a93c] hover:text-slate-950'
                          : 'cursor-not-allowed border-white/12 bg-white/5 text-slate-500'
                      }`}
                    >
                      <Swords className="h-4 w-4" />
                      {studentName.trim()
                        ? `${studentName.trim()} vs ${FIGHT_OPPONENTS[selectedOpponent].name}`
                        : 'Enter Name to Fight'}
                    </button>
                  </div>
                )}

                {menuPanel === 'character' && (
                  <div className="flex flex-col gap-5">
                    <div>
                      <div className="mb-2 text-[11px] font-semibold tracking-[0.18em] text-slate-300 uppercase">
                        Student Character
                      </div>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          onClick={() => handleChangeGender('male')}
                          className={`flex cursor-pointer items-center justify-center gap-2 border px-3 py-2.5 text-xs font-semibold tracking-[0.12em] uppercase transition-colors ${
                            playerGender === 'male'
                              ? 'border-[#e5a93c]/80 bg-[#e5a93c]/15 text-white'
                              : 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/30 hover:text-white'
                          }`}
                        >
                          <User className="h-3.5 w-3.5 text-sky-300" />
                          Boy
                        </button>
                        <button
                          type="button"
                          onClick={() => handleChangeGender('female')}
                          className={`flex cursor-pointer items-center justify-center gap-2 border px-3 py-2.5 text-xs font-semibold tracking-[0.12em] uppercase transition-colors ${
                            playerGender === 'female'
                              ? 'border-[#e5a93c]/80 bg-[#e5a93c]/15 text-white'
                              : 'border-white/12 bg-white/[0.03] text-slate-300 hover:border-white/30 hover:text-white'
                          }`}
                        >
                          <User className="h-3.5 w-3.5 text-rose-300" />
                          Girl
                        </button>
                      </div>
                    </div>

                  </div>
                )}

                {menuPanel === 'records' && (
                  <div className="flex flex-col gap-4 text-xs text-slate-300">
                    <div className="flex items-center justify-between border-b border-white/10 pb-3">
                      <span className="flex items-center gap-2 text-slate-200">
                        {isMobile ? (
                          <Smartphone className="h-4 w-4 text-[#e5a93c]" />
                        ) : (
                          <Monitor className="h-4 w-4 text-[#e5a93c]" />
                        )}
                        {isMobile ? 'Phone Controls' : 'PC Controls'}
                      </span>
                      <span className="text-[11px] text-slate-400">Hindi Voice · {voiceLabel}</span>
                    </div>

                    <div className="space-y-1.5 leading-relaxed text-slate-300/95">
                      <div className="text-[10px] font-semibold tracking-[0.2em] text-[#e5a93c] uppercase">
                        Bunk &amp; Explore
                      </div>
                      <p>
                        {isMobile
                          ? 'Left joystick move · right drag look · action icons move, interact, sit, hide, sprint & crouch.'
                          : 'WASD move · V 3rd/1st view · E talk / open / sit / hide · Shift sprint · C crouch.'}
                      </p>
                    </div>

                    <div className="space-y-1.5 leading-relaxed text-slate-300/95">
                      <div className="text-[10px] font-semibold tracking-[0.2em] text-[#e5a93c] uppercase">
                        1v1 Arena
                      </div>
                      <p>
                        {isMobile
                          ? 'Joystick move · Auto follow camera · Jab / Kick / Slam / Block / Dodge icon pad.'
                          : 'WASD move · J / LMB jab · K / RMB kick · L / Q special slam · H / Shift block · Space dodge.'}
                      </p>
                    </div>

                    <div className="border-t border-white/10 pt-3">
                      <div className="text-[10px] font-semibold tracking-[0.2em] text-[#e5a93c] uppercase">
                        Best Records
                      </div>
                      <div className="font-mono-num mt-2 flex items-center justify-between text-xs">
                        <span>Best Bunk Run Time</span>
                        <span className="text-white">
                          {displayBestTime !== null ? formatTime(displayBestTime) : '—'}
                        </span>
                      </div>
                      <div className="font-mono-num mt-1.5 flex items-center justify-between text-xs">
                        <span>Best Score</span>
                        <span className="text-white">{displayBestScore > 0 ? displayBestScore : '—'}</span>
                      </div>
                    </div>
                  </div>
                )}
                  </div>
                </div>
              )}

              {/* Left-aligned compact quick toggles row */}
              <div className="mt-6 flex w-full max-w-[300px] items-center gap-2 border-t border-white/12 pt-4 md:mt-0">
                <button
                  type="button"
                  onClick={handleToggleIntroAudio}
                  className="menu-chamfer flex flex-1 cursor-pointer items-center justify-center gap-2 bg-[#0b101b]/76 px-3 py-2 text-[11px] font-semibold tracking-[0.12em] text-slate-200 uppercase ring-1 ring-inset ring-white/12 transition-colors hover:bg-[#161f32] hover:text-white"
                >
                  {introMuted ? (
                    <VolumeX className="h-3.5 w-3.5 text-rose-400" />
                  ) : (
                    <Volume2 className="h-3.5 w-3.5 text-[#f3c868]" />
                  )}
                  <span>{introMuted ? 'Muted' : 'Audio On'}</span>
                </button>
                <button
                  type="button"
                  onClick={handleCycleQuality}
                  className="menu-chamfer flex flex-1 cursor-pointer items-center justify-center gap-2 bg-[#0b101b]/76 px-3 py-2 text-[11px] font-semibold tracking-[0.12em] text-slate-200 uppercase ring-1 ring-inset ring-white/12 transition-colors hover:bg-[#161f32] hover:text-white"
                >
                  <Zap className="h-3.5 w-3.5 text-[#f3c868]" />
                  <span>{qualityShort} GFX</span>
                </button>
              </div>
            </div>

            {/* BOTTOM-RIGHT QUIET UTILITY CLUSTER (matches Frostpunk 2 corner icons + subtle edition line) */}
            <div className="pointer-events-auto relative z-10 mt-auto flex items-center justify-between px-6 pb-4 pt-2 md:fixed md:right-6 md:bottom-5 md:mt-0 md:flex-col md:items-end md:gap-1.5 md:p-0">
              <div className="flex items-center gap-3 text-slate-300/80">
                <button
                  type="button"
                  onClick={handleToggleIntroAudio}
                  aria-label={introMuted ? 'Unmute Audio' : 'Mute Audio'}
                  title={introMuted ? 'Sound On' : 'Sound Off'}
                  className="cursor-pointer transition-colors hover:text-white"
                >
                  {introMuted ? <VolumeX className="h-4 w-4 text-rose-400" /> : <Volume2 className="h-4 w-4" />}
                </button>
                <button
                  type="button"
                  onClick={handleOpenSettings}
                  aria-label="Settings"
                  title="Settings"
                  className="cursor-pointer transition-colors hover:text-white"
                >
                  <Settings className="h-4 w-4" />
                </button>
              </div>
              <div className="text-[10px] font-medium tracking-[0.2em] text-slate-400/85 uppercase">
                Hus Hus Hus ! · Parody Edition
              </div>
            </div>
          </div>
        );
      })()}

      {stage === 'intro' && menuPanel === 'character' && selectedMode === 'escape' && (
        <button
          type="button"
          onClick={() => handleStartFromIntro('escape')}
          className="menu-chamfer fixed right-4 bottom-20 z-30 flex w-48 cursor-pointer items-center justify-center gap-2 bg-gradient-to-r from-[#d91e2a] to-[#a31420] px-4 py-4 text-xs font-extrabold tracking-[0.2em] text-white uppercase shadow-[0_12px_30px_rgba(217,30,42,0.42)] transition-all hover:brightness-110 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f6d27a] md:right-10 md:bottom-16 md:w-56"
        >
          <Play className="h-4 w-4 fill-current" />
          Start Game
        </button>
      )}

      {/* === REAL-TIME LOADING SCREEN (live staged WebGL/3D asset progress) === */}
      {stage === 'loading' && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex flex-col items-center justify-center bg-[#060911]/72 px-6">
          <div className="w-full max-w-lg rounded border border-[#d91e2a]/55 bg-[#0c121e]/92 p-7 shadow-[0_24px_70px_rgba(0,0,0,0.75)]">
            <div className="text-xs font-semibold tracking-[0.22em] text-[#fde047]">
              LOADING CAMPUS
            </div>
            <h2 className="font-display mt-1.5 text-3xl font-extrabold text-white sm:text-4xl">
              Hus Hus Hus !
            </h2>

            <div className="mt-6 flex items-end justify-between gap-4">
              <div>
                <div className={`text-sm font-bold ${loadError ? 'text-rose-300' : 'text-white'}`}>
                  {loadProgress.stage}
                </div>
                <div className="mt-0.5 text-xs text-slate-300">{loadProgress.detail}</div>
              </div>
              <div className="font-mono-num text-2xl font-extrabold text-[#fde047]">
                {Math.round(loadProgress.percent)}%
              </div>
            </div>

            {/* Real-time progress bar */}
            <div className="mt-3 h-3 w-full overflow-hidden rounded-sm border border-white/15 bg-white/10">
              <div
                className="h-full bg-gradient-to-r from-[#d91e2a] via-[#f97316] to-[#fde047] transition-[width] duration-200 ease-out"
                style={{ width: `${Math.min(100, Math.max(0, loadProgress.percent))}%` }}
              />
            </div>

            <div className="mt-4 flex items-center justify-between text-[11px] text-slate-400">
              <span>Enclosed School · Left &amp; Right Galis · 6 Teachers</span>
              <span className="font-mono-num">
                {loadProgress.percent >= 100 ? 'Launching...' : 'Building 3D World'}
              </span>
            </div>
            {loadError && (
              <>
                <div className="mt-3 break-words text-xs text-rose-200">{loadError}</div>
                <button
                  type="button"
                  onClick={handleBackToIntro}
                  className="mt-4 w-full cursor-pointer rounded bg-rose-500/90 px-4 py-2 text-sm font-bold text-white hover:bg-rose-400"
                >
                  Return to menu
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Red alert flash vignette when spotted/caught */}
      {stage === 'active' && hud && hud.damageFlash > 0.02 && (
        <div
          className="pointer-events-none absolute inset-0 z-10"
          style={{
            boxShadow: `inset 0 0 110px rgba(220, 38, 38, ${Math.min(0.85, hud.damageFlash)})`,
          }}
        />
      )}

      {/* Subtle locker louver vignette when hiding inside a Steel Almirah */}
      {stage === 'active' && hud?.phase === 'playing' && hud.hiddenInLocker && (
        <div
          className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between"
          style={{
            background:
              'repeating-linear-gradient(to bottom, rgba(10,14,20,0.92) 0px, rgba(10,14,20,0.92) 34px, rgba(10,14,20,0.12) 34px, rgba(10,14,20,0.12) 72px)',
          }}
        />
      )}

      {/* Projected 2D teacher nameplates when in direct line-of-sight (Escape Mode) */}
      {stage === 'active' && hud?.phase === 'playing' && hud.mode === 'escape' && (
        <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden">
          {hud.teacherLabels
            .filter((lbl) => lbl.visible)
            .map((lbl) => (
              <div
                key={lbl.id}
                className="absolute -translate-x-1/2 -translate-y-full px-1.5 py-0.5 text-[11px] font-bold tracking-wide"
                style={{
                  left: `${lbl.sx * 100}%`,
                  top: `${lbl.sy * 100}%`,
                  color: lbl.color,
                  backgroundColor: 'rgba(12, 16, 23, 0.72)',
                  borderRadius: 3,
                }}
              >
                {lbl.name}
                {lbl.state === 'chase' ? ' !' : lbl.state === 'investigate' ? ' ?' : ''}
              </div>
            ))}
        </div>
      )}

      {/* === 1v1 WITH TEACHER FIGHT HUD === */}
      {stage === 'active' && hud?.phase === 'playing' && hud.mode === 'fight' && hud.fight && (
        <>
          {/* Floating world-projected Damage Popups */}
          <div className="pointer-events-none absolute inset-0 z-20 overflow-hidden">
            {hud.fight.damagePopups.map((p) => (
              <div
                key={p.id}
                className="font-display absolute -translate-x-1/2 -translate-y-1/2 font-extrabold tracking-tight drop-shadow-[0_3px_10px_rgba(0,0,0,0.9)] whitespace-nowrap"
                style={{
                  left: `${p.sx * 100}%`,
                  top: `${p.sy * 100}%`,
                  color: p.color,
                  opacity: p.alpha,
                  fontSize: `${Math.round(22 * p.scale)}px`,
                }}
              >
                {p.text}
              </div>
            ))}
          </div>

          {/* Top Arcade Fight Health & Timer Bar */}
          <div className="pointer-events-none absolute top-3 right-3 left-3 z-20 mx-auto flex max-w-4xl items-start justify-between gap-2 sm:top-4 sm:right-4 sm:left-4 sm:gap-3">
            {/* Student HP + Stamina */}
            <div className="flex-1 rounded border border-sky-400/45 bg-[#0e1624]/90 px-2.5 py-1.5 sm:px-3.5 sm:py-2">
              <div className="flex items-baseline justify-between gap-1 text-[10px] font-bold sm:text-xs">
                <span className="truncate text-sky-300">
                  {(hud.fight.studentName || studentName || 'Student').toUpperCase()}
                </span>
                <span className="font-mono-num shrink-0 text-white">
                  {hud.fight.playerHp}/{hud.fight.playerMaxHp}
                </span>
              </div>
              <div className="mt-1.5 h-3.5 w-full overflow-hidden rounded-sm bg-white/10">
                <div
                  className="h-full bg-gradient-to-r from-emerald-500 to-lime-400 transition-[width] duration-100"
                  style={{ width: `${(hud.fight.playerHp / hud.fight.playerMaxHp) * 100}%` }}
                />
              </div>
              <div className="mt-1.5 flex items-center gap-2">
                <div className="h-1.5 flex-1 overflow-hidden rounded-sm bg-white/10">
                  <div
                    className="h-full bg-amber-300 transition-[width] duration-75"
                    style={{ width: `${hud.fight.playerStamina}%` }}
                  />
                </div>
                <span className="text-[10px] font-semibold text-amber-200">
                  {hud.fight.playerBlocking ? 'GUARD' : hud.fight.playerStamina >= 34 ? 'SLAM READY' : 'STAMINA'}
                </span>
              </div>
            </div>

            {/* Center Round Timer */}
            <div className="flex min-w-[74px] flex-col items-center rounded border border-[#fde047]/55 bg-[#0f1623]/92 px-3 py-1.5">
              <span className="text-[10px] font-semibold tracking-[0.16em] text-amber-300">1V1</span>
              <span className="font-mono-num text-2xl font-extrabold text-white">
                {String(hud.fight.roundTimer).padStart(2, '0')}
              </span>
            </div>

            {/* Teacher HP */}
            <div className="flex-1 rounded border border-rose-500/50 bg-[#1a1016]/90 px-3.5 py-2">
              <div className="flex items-baseline justify-between text-xs font-bold">
                <span className="font-mono-num text-white">
                  {hud.fight.teacherHp}/{hud.fight.teacherMaxHp}
                </span>
                <span className="text-rose-300">{hud.fight.opponentName.toUpperCase()}</span>
              </div>
              <div className="mt-1.5 h-3.5 w-full overflow-hidden rounded-sm bg-white/10">
                <div
                  className="ml-auto h-full bg-gradient-to-l from-[#d91e2a] to-orange-400 transition-[width] duration-100"
                  style={{ width: `${(hud.fight.teacherHp / hud.fight.teacherMaxHp) * 100}%` }}
                />
              </div>
              <div className="mt-1 flex items-center justify-between text-[10px] font-semibold">
                <span className={hud.fight.teacherWindup ? 'text-rose-300' : 'text-slate-400'}>
                  {hud.fight.teacherWindup ? 'INCOMING ATTACK — DODGE!' : hud.fight.opponentTitle}
                </span>
              </div>
            </div>
          </div>

          {/* Combo Counter */}
          {hud.fight.comboCount >= 2 && (
            <div className="pointer-events-none absolute top-28 left-6 z-20">
              <div className="font-display text-4xl font-extrabold text-[#fde047] drop-shadow-[0_3px_14px_rgba(0,0,0,0.9)]">
                {hud.fight.comboCount}×
              </div>
              <div className="text-xs font-bold tracking-[0.2em] text-orange-300">COMBO</div>
            </div>
          )}

          {/* Intro / FIGHT / K.O. Banner */}
          {hud.fight.bannerText && (hud.fight.result === 'intro' || hud.fight.result === 'fighting') && (
            <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center">
              <div className="font-display text-6xl font-extrabold tracking-tight text-[#fde047] drop-shadow-[0_6px_28px_rgba(0,0,0,0.95)] sm:text-7xl">
                {hud.fight.bannerText}
              </div>
            </div>
          )}

          {/* Meme Dialogue Caption */}
          {hud.caption && (
            <div className="pointer-events-none absolute bottom-20 left-1/2 z-20 max-w-[90vw] -translate-x-1/2 rounded border border-amber-400/55 bg-[#0c1018]/90 px-4 py-2 text-center">
              <span className="font-display mr-2 text-sm font-extrabold tracking-wide text-amber-300">
                {hud.caption.speaker}:
              </span>
              <span className="text-sm font-medium text-white">{hud.caption.text}</span>
            </div>
          )}

          {/* Mobile 1v1 Fight Controls (Analog Joystick + Circular Icon Buttons) */}
          {isMobile && hud.fight.result === 'fighting' && (
            <>
              {/* Compact top-center utility icons below timer */}
              <div
                {...getHudGroupProps('utilities')}
                className={`pointer-events-auto absolute top-[76px] left-1/2 z-30 flex -translate-x-1/2 items-center gap-2 ${
                  hudArrangeMode ? 'cursor-grab touch-none ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
                }`}
              >
                <button
                  onClick={handleOpenSettings}
                  aria-label="Settings"
                  className="flex h-8 w-8 items-center justify-center rounded-full border border-white/25 bg-[#121923]/88 text-white active:scale-95"
                >
                  <Settings className="h-3.5 w-3.5 text-[#fde047]" />
                </button>
              </div>

              {/* Left Analog Virtual Joystick */}
              <div
                {...getHudGroupProps('joystick')}
                className={`pointer-events-auto absolute bottom-6 left-5 z-30 flex h-28 w-28 touch-none select-none items-center justify-center rounded-full border-2 border-amber-300/40 bg-[#0b111c]/65 ${
                  hudArrangeMode ? 'cursor-grab ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
                }`}
                onPointerDown={handlePointerDownJoy}
                onPointerMove={handlePointerMoveJoy}
                onPointerUp={handlePointerEndJoy}
                onPointerCancel={handlePointerEndJoy}
                onLostPointerCapture={handlePointerEndJoy}
              >
                <div
                  className="pointer-events-none h-11 w-11 rounded-full border border-white/50 bg-amber-400/85 shadow-[0_0_16px_rgba(251,191,36,0.45)]"
                  style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
                />
              </div>

              {/* Right Circular Fight Icon Pad */}
              <div
                {...getHudGroupProps('actions')}
                className={`pointer-events-auto absolute right-5 bottom-5 z-30 grid touch-none select-none grid-cols-3 items-center gap-2.5 ${
                  hudArrangeMode ? 'cursor-grab ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
                }`}
              >
                <button
                  onTouchStart={() => engineRef.current?.triggerFightAction('special', true)}
                  aria-label="Slam"
                  className={`flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 active:scale-90 ${
                    hud.fight.playerStamina >= 34
                      ? 'border-amber-200 bg-amber-400 text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.55)]'
                      : 'border-white/15 bg-[#121923]/75 text-slate-400'
                  }`}
                >
                  <Zap className="h-6 w-6" />
                  <span className="text-[9px] font-extrabold leading-none">SLAM</span>
                </button>
                <button
                  onTouchStart={() => engineRef.current?.triggerFightAction('block', true)}
                  onTouchEnd={() => engineRef.current?.triggerFightAction('block', false)}
                  onTouchCancel={() => engineRef.current?.triggerFightAction('block', false)}
                  aria-label="Block"
                  className={`flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 active:scale-95 ${
                    hud.fight.playerBlocking
                      ? 'border-sky-200 bg-sky-400 text-slate-950'
                      : 'border-sky-400/45 bg-[#0f1726]/85 text-sky-200'
                  }`}
                >
                  <Shield className="h-6 w-6" />
                  <span className="text-[9px] font-extrabold leading-none">BLOCK</span>
                </button>
                <button
                  onTouchStart={() => engineRef.current?.triggerFightAction('dodge', true)}
                  aria-label="Dodge"
                  className="flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 border-emerald-400/60 bg-emerald-500/30 text-emerald-100 active:scale-90"
                >
                  <Wind className="h-6 w-6" />
                  <span className="text-[9px] font-extrabold leading-none">DODGE</span>
                </button>

                <div />
                <button
                  onTouchStart={() => engineRef.current?.triggerFightAction('heavy', true)}
                  aria-label="Kick"
                  className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-orange-300/75 bg-orange-500/35 text-orange-100 active:scale-90"
                >
                  <Flame className="h-7 w-7" />
                  <span className="text-[9px] font-extrabold leading-none">KICK</span>
                </button>
                <button
                  onTouchStart={() => engineRef.current?.triggerFightAction('jab', true)}
                  aria-label="Jab"
                  className="flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 border-white/65 bg-[#d91e2a]/85 text-white shadow-[0_0_16px_rgba(217,30,42,0.5)] active:scale-90"
                >
                  <Hand className="h-7 w-7" />
                  <span className="text-[9px] font-extrabold leading-none">JAB</span>
                </button>
              </div>
            </>
          )}

          {/* Desktop Compact Bottom Fight Action Dock */}
          {!isMobile && hud.fight.result === 'fighting' && (
            <div
              {...getHudGroupProps('actions')}
              className={`pointer-events-auto absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded border border-amber-400/50 bg-[#101622]/92 px-3 py-1.5 text-xs ${
                hudArrangeMode ? 'cursor-grab ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
              }`}
            >
              <button
                onMouseDown={() => engineRef.current?.triggerFightAction('jab', true)}
                className="cursor-pointer rounded bg-white/12 px-3 py-1.5 font-bold text-white hover:bg-white/22 whitespace-nowrap shrink-0"
              >
                Jab (J)
              </button>
              <button
                onMouseDown={() => engineRef.current?.triggerFightAction('heavy', true)}
                className="cursor-pointer rounded bg-sky-500/30 px-3 py-1.5 font-bold text-sky-200 hover:bg-sky-500/45 whitespace-nowrap shrink-0"
              >
                Kick (K)
              </button>
              <button
                onMouseDown={() => engineRef.current?.triggerFightAction('special', true)}
                className={`cursor-pointer rounded px-3 py-1.5 font-bold whitespace-nowrap shrink-0 ${
                  hud.fight.playerStamina >= 34
                    ? 'bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'bg-white/5 text-slate-400'
                }`}
              >
                <Zap className="mr-1 inline h-3.5 w-3.5" />
                Slam (L)
              </button>
              <button
                onMouseDown={() => engineRef.current?.triggerFightAction('block', true)}
                onMouseUp={() => engineRef.current?.triggerFightAction('block', false)}
                onMouseLeave={() => engineRef.current?.triggerFightAction('block', false)}
                className={`cursor-pointer rounded px-3 py-1.5 font-bold whitespace-nowrap shrink-0 ${
                  hud.fight.playerBlocking
                    ? 'bg-sky-400 text-slate-950'
                    : 'bg-white/12 text-slate-100 hover:bg-white/22'
                }`}
              >
                <Shield className="mr-1 inline h-3.5 w-3.5" />
                Block (H)
              </button>
              <button
                onMouseDown={() => engineRef.current?.triggerFightAction('dodge', true)}
                className="cursor-pointer rounded bg-emerald-500/25 px-3 py-1.5 font-bold text-emerald-200 hover:bg-emerald-500/40 whitespace-nowrap shrink-0"
              >
                Dodge (Space)
              </button>
            </div>
          )}

          {/* Fight Outcome Overlay (Win / Lose / Timeout) */}
          {(hud.fight.result === 'win' || hud.fight.result === 'lose' || hud.fight.result === 'timeout') && (
            <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#070b14]/72 px-4">
              <div
                className={`w-full max-w-md rounded border p-7 text-center ${
                  hud.fight.playerHp >= hud.fight.teacherHp
                    ? 'border-amber-300/60 bg-[#17190e]'
                    : 'border-rose-500/55 bg-[#201012]'
                }`}
              >
                <div className="text-xs font-semibold tracking-[0.22em] text-amber-300">
                  {hud.fight.bannerText ?? 'MATCH OVER'}
                </div>
                <h2 className="font-display mt-1 text-5xl font-extrabold text-white">
                  {hud.fight.playerHp >= hud.fight.teacherHp ? 'Victory!' : 'Defeated!'}
                </h2>
                <p className="mt-2 text-sm text-slate-200">
                  {hud.caption?.text ??
                    `Final HP: ${hud.fight.studentName || studentName || 'Student'} ${hud.fight.playerHp} vs ${hud.fight.opponentName} ${hud.fight.teacherHp}`}
                </p>

                <div className="mt-4 flex justify-center gap-2">
                  {FIGHT_OPPONENT_IDS.map((id) => (
                    <button
                      key={id}
                      onClick={() => {
                        setSelectedOpponent(id);
                        engineRef.current?.setFightOpponent(id);
                      }}
                      className={`cursor-pointer rounded border px-3 py-1.5 text-xs font-semibold ${
                        hud.fight?.opponentId === id
                          ? 'border-amber-300 bg-amber-400/20 text-amber-200'
                          : 'border-white/20 bg-white/5 text-slate-300 hover:bg-white/15'
                      }`}
                    >
                      {FIGHT_OPPONENTS[id].name}
                    </button>
                  ))}
                </div>

                <div className="mt-5 flex flex-col gap-2.5">
                  <button
                    onClick={() => engineRef.current?.restartGame()}
                    className="flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-amber-400 py-3 text-sm font-bold text-slate-950 hover:bg-amber-300"
                  >
                    <RotateCcw className="h-4 w-4" />
                    Rematch {hud.fight.opponentName}
                  </button>
                  <button
                    onClick={() => {
                      setSelectedMode('escape');
                      engineRef.current?.setMode('escape');
                    }}
                    className="cursor-pointer rounded border border-white/25 bg-white/10 py-2.5 text-xs font-semibold text-white hover:bg-white/20"
                  >
                    Switch to Explore Mode
                  </button>
                  <button
                    onClick={handleBackToIntro}
                    className="cursor-pointer rounded border border-white/15 py-2 text-xs font-semibold text-slate-300 hover:bg-white/10"
                  >
                    Back to Start Page
                  </button>
                </div>
              </div>
            </div>
          )}
        </>
      )}

      {/* === ACTIVE ESCAPE GAMEPLAY HUD === */}
      {stage === 'active' && hud?.phase === 'playing' && hud.mode === 'escape' && (
        <>
          {/* Top-Left minimal HUD cluster */}
          <div className="pointer-events-none absolute top-4 left-4 z-20 flex flex-col gap-1.5 rounded border border-[#d91e2a]/55 bg-[#121923]/88 px-3.5 py-2.5">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm font-semibold">
              <span className="flex items-center gap-1.5 text-emerald-300 font-mono-num">
                <Compass className="h-4 w-4" />
                {hud.exploredCount}/{hud.totalExploreZones}
              </span>
              <span aria-hidden="true" className="text-white/25">|</span>
              <span
                className="font-mono-num text-xs"
                style={{
                  color: hud.strikes >= 2 ? '#f87171' : hud.strikes === 1 ? '#fbbf24' : '#cbd5e1',
                }}
              >
                Warn {hud.strikes}/{hud.maxStrikes}
              </span>
              <span aria-hidden="true" className="text-white/25">|</span>
              <span className="text-slate-100 font-mono-num">{formatTime(hud.elapsedSec)}</span>
            </div>

            {hud.activeTask && (
              <div className="max-w-64 truncate text-[11px] font-semibold text-amber-200">
                TASK · {hud.activeTask.title} — {hud.activeTask.targetZone}
              </div>
            )}

            {/* Stamina + state readout */}
            <div className="flex items-center gap-3 text-xs">
              <div className="h-1.5 w-28 overflow-hidden rounded-sm bg-white/15">
                <div
                  className="h-full transition-all duration-75"
                  style={{
                    width: `${hud.stamina}%`,
                    backgroundColor: hud.stamina > 30 ? '#fbbf24' : '#ef4444',
                  }}
                />
              </div>
              <span
                className="font-semibold"
                style={{
                  color:
                    hud.dangerState === 'chase'
                      ? '#f87171'
                      : hud.dangerState === 'caution'
                        ? '#fbbf24'
                        : '#86efac',
                }}
              >
                {hud.hiddenInLocker
                  ? 'Hidden'
                  : hud.seated
                    ? 'Seated (Stealth)'
                    : hud.dangerState === 'chase'
                      ? 'Spotted!'
                      : hud.dangerState === 'caution'
                        ? 'Nearby'
                        : hud.crouching
                          ? 'Sneaking'
                          : 'Clear'}
              </span>
            </div>
          </div>

          {/* Top-Right Minimap */}
          <div className="pointer-events-none absolute top-4 right-4 z-20">
            <Minimap hud={hud} />
          </div>

          {/* Center Crosshair (1st-person only) */}
          {!hud.hiddenInLocker && hud.cameraMode === 'first' && (
            <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
              <div className="h-1.5 w-1.5 rounded-full bg-white/80" />
            </div>
          )}

          {/* Contextual Interact Prompt */}
          {hud.interactPrompt && (
            <div className="pointer-events-none absolute top-[58%] left-1/2 z-20 -translate-x-1/2 rounded border border-amber-300/40 bg-[#0f151d]/90 px-4 py-1.5 text-sm font-semibold text-amber-200 whitespace-nowrap">
              {hud.interactPrompt}
            </div>
          )}

          {/* Comic Meme Caption Banner (above bottom dock) */}
          {hud.caption && (
            <div
              className="pointer-events-none absolute bottom-24 left-1/2 z-20 max-w-[90vw] -translate-x-1/2 rounded border px-4 py-2 text-center"
              style={{
                backgroundColor: 'rgba(12, 16, 24, 0.9)',
                borderColor:
                  hud.caption.tone === 'alert'
                    ? 'rgba(239, 68, 68, 0.7)'
                    : hud.caption.tone === 'win'
                      ? 'rgba(34, 197, 94, 0.7)'
                      : 'rgba(251, 191, 36, 0.55)',
              }}
            >
              <span className="font-display mr-2 text-sm font-extrabold tracking-wide text-amber-300">
                {hud.caption.speaker}:
              </span>
              <span className="text-sm font-medium text-white">{hud.caption.text}</span>
            </div>
          )}

          {/* Phone Auto-Detected Virtual Controls (Analog Joystick + Crisp Icon Action Pad) */}
          {isMobile && (
            <>
              {/* Compact top utility icons under top-left HUD */}
              <div
                {...getHudGroupProps('utilities')}
                className={`pointer-events-auto absolute top-[76px] left-4 z-30 flex items-center gap-2 ${
                  hudArrangeMode ? 'cursor-grab touch-none ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
                }`}
              >
                <button
                  onClick={handleOpenSettings}
                  aria-label="Settings"
                  className="flex h-9 w-9 items-center justify-center rounded-full border border-white/25 bg-[#121923]/88 text-white active:scale-95"
                >
                  <Settings className="h-4 w-4 text-[#fde047]" />
                </button>
              </div>

              {/* Right-half touch drag area to look around */}
              <div
                className="pointer-events-auto absolute top-28 right-0 bottom-0 left-1/2 z-10 touch-none"
                onPointerDown={handlePointerDownLook}
                onPointerMove={handlePointerMoveLook}
                onPointerUp={handlePointerEndLook}
                onPointerCancel={handlePointerEndLook}
                onLostPointerCapture={handlePointerEndLook}
              />

              {/* Left Analog Virtual Joystick */}
              <div
                {...getHudGroupProps('joystick')}
                className={`pointer-events-auto absolute bottom-6 left-5 z-30 flex h-28 w-28 touch-none select-none items-center justify-center rounded-full border-2 border-white/30 bg-[#0b111c]/65 ${
                  hudArrangeMode ? 'cursor-grab ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
                }`}
                onPointerDown={handlePointerDownJoy}
                onPointerMove={handlePointerMoveJoy}
                onPointerUp={handlePointerEndJoy}
                onPointerCancel={handlePointerEndJoy}
                onLostPointerCapture={handlePointerEndJoy}
              >
                <div
                  className="pointer-events-none h-11 w-11 rounded-full border border-white/50 bg-amber-400/85 shadow-[0_0_16px_rgba(251,191,36,0.45)]"
                  style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
                />
              </div>

              {/* Right Circular Escape Icon Pad */}
              <div
                {...getHudGroupProps('actions')}
                className={`pointer-events-auto absolute right-5 bottom-5 z-30 grid touch-none select-none grid-cols-3 items-center gap-2.5 ${
                  hudArrangeMode ? 'cursor-grab ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
                }`}
              >
                <button
                  onTouchStart={() => engineRef.current?.toggleCameraMode()}
                  aria-label="Toggle Camera"
                  className={`flex h-12 w-12 items-center justify-center rounded-full border active:scale-90 ${
                    hud.cameraMode === 'third'
                      ? 'border-sky-300/70 bg-sky-500/35 text-sky-100'
                      : 'border-white/30 bg-[#0f151d]/85 text-slate-200'
                  }`}
                >
                  <Camera className="h-5 w-5" />
                </button>
                <button
                  onTouchStart={() => engineRef.current?.triggerVirtualAction('crouch', true)}
                  aria-label="Crouch"
                  className={`flex h-12 w-12 items-center justify-center rounded-full border active:scale-90 ${
                    hud.crouching
                      ? 'border-rose-300 bg-[#d91e2a] text-white'
                      : 'border-white/30 bg-[#0f151d]/85 text-slate-200'
                  }`}
                >
                  <EyeOff className="h-5 w-5" />
                </button>

                <div />
                <button
                  onTouchStart={() => {
                    setMobileSprintHeld(true);
                    engineRef.current?.triggerVirtualAction('sprint', true);
                  }}
                  onTouchEnd={() => {
                    setMobileSprintHeld(false);
                    engineRef.current?.triggerVirtualAction('sprint', false);
                  }}
                  onTouchCancel={() => {
                    setMobileSprintHeld(false);
                    engineRef.current?.triggerVirtualAction('sprint', false);
                  }}
                  aria-label="Sprint"
                  className={`flex h-14 w-14 flex-col items-center justify-center rounded-full border-2 active:scale-95 ${
                    mobileSprintHeld
                      ? 'border-amber-200 bg-amber-400 text-slate-950'
                      : 'border-white/35 bg-[#0f151d]/85 text-slate-100'
                  }`}
                >
                  <Footprints className="h-6 w-6" />
                </button>
                <button
                  onTouchStart={() => engineRef.current?.triggerVirtualAction('interact', true)}
                  aria-label="Use / Sit / Hide / Unlock"
                  className={`flex h-16 w-16 flex-col items-center justify-center rounded-full border-2 active:scale-90 ${
                    hud.interactPrompt
                      ? 'border-amber-200 bg-amber-400 text-slate-950 shadow-[0_0_20px_rgba(251,191,36,0.55)]'
                      : 'border-amber-300/60 bg-[#0f151d]/90 text-amber-200'
                  }`}
                >
                  <Hand className="h-7 w-7" />
                </button>
              </div>
            </>
          )}

          {/* Desktop Collapsible Unified Bottom Control Dock */}
          {!isMobile && (
            <div
              {...getHudGroupProps('actions')}
              className={`pointer-events-auto absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 flex-col items-center ${
                hudArrangeMode ? 'cursor-grab ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
              }`}
            >
              <button
                onClick={() => setDockOpen((o) => !o)}
                className="flex cursor-pointer items-center gap-1 rounded-t border border-b-0 border-[#d91e2a]/50 bg-[#121923]/90 px-3 py-0.5 text-[11px] font-medium text-slate-200 hover:text-white whitespace-nowrap"
              >
                {dockOpen ? <ChevronDown className="h-3.5 w-3.5" /> : <ChevronUp className="h-3.5 w-3.5" />}
                {dockOpen ? 'Hide Controls' : 'Show Controls'}
              </button>
              {dockOpen && (
                <div className="flex flex-wrap items-center justify-center gap-2 rounded border border-[#d91e2a]/50 bg-[#121923]/92 px-3 py-1.5 text-xs">
                  <button
                    onClick={() => engineRef.current?.toggleCameraMode()}
                    className="cursor-pointer rounded bg-white/10 px-2.5 py-1 font-medium text-sky-200 transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    <Camera className="mr-1 inline h-3.5 w-3.5" />
                    {hud.cameraMode === 'third' ? '3rd Person (V)' : '1st Person (V)'}
                  </button>
                  <button
                    onClick={() => engineRef.current?.triggerVirtualAction('crouch', true)}
                    className={`cursor-pointer rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
                      hud.crouching ? 'bg-[#d91e2a] text-white' : 'bg-white/10 text-slate-100 hover:bg-white/20'
                    }`}
                  >
                    <EyeOff className="mr-1 inline h-3.5 w-3.5" />
                    Crouch (C)
                  </button>
                  <button
                    onClick={() => engineRef.current?.toggleMute()}
                    className="cursor-pointer rounded bg-white/10 px-2.5 py-1 font-medium text-slate-200 transition-colors hover:bg-white/20 whitespace-nowrap shrink-0"
                  >
                    {hud.muted ? (
                      <VolumeX className="mr-1 inline h-3.5 w-3.5 text-rose-400" />
                    ) : (
                      <Volume2 className="mr-1 inline h-3.5 w-3.5 text-amber-300" />
                    )}
                    {hud.muted ? 'Muted' : 'Sound'}
                  </button>
                  <button
                    onClick={() => engineRef.current?.toggleVoices()}
                    className={`cursor-pointer rounded px-2.5 py-1 font-medium transition-colors whitespace-nowrap shrink-0 ${
                      hud.voicesEnabled ? 'bg-white/10 text-slate-200 hover:bg-white/20' : 'bg-white/5 text-slate-400'
                    }`}
                  >
                    Voice {hud.voicesEnabled ? 'On' : 'Off'}
                  </button>
                </div>
              )}
            </div>
          )}
        </>
      )}

      {/* === MANDATORY STUDENT NAME MODAL (when switching to 1v1 Fight from Escape Mode) === */}
      {nameModalOpen && (
        <div
          className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-[#060911]/82 px-4"
          onClick={() => {
            setNameModalOpen(false);
            setNameError('');
            engineRef.current?.resumeGame();
          }}
        >
          <div
            className="w-full max-w-sm rounded border border-amber-400/60 bg-[#101724] p-6 shadow-[0_24px_70px_rgba(0,0,0,0.85)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Swords className="h-5 w-5 text-amber-300" />
                <h2 className="font-display text-2xl font-extrabold text-white">Student Name</h2>
              </div>
              <button
                onClick={() => {
                  setNameModalOpen(false);
                  setNameError('');
                  engineRef.current?.resumeGame();
                }}
                aria-label="Close"
                className="cursor-pointer rounded p-1 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <p className="mt-1.5 text-xs text-slate-300">
              1v1 with Teacher start karne se pehle apna student name enter karo.
            </p>
            <input
              ref={modalNameInputRef}
              type="text"
              maxLength={18}
              value={modalNameDraft}
              onChange={(e) => {
                setModalNameDraft(e.target.value);
                if (e.target.value.trim()) setNameError('');
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleConfirmNameModal();
                }
              }}
              placeholder="Apna Naam Likho (e.g. Rahul)"
              className="mt-4 w-full rounded border border-amber-400/60 bg-[#0b111d] px-3.5 py-2.5 text-sm font-semibold text-white placeholder-slate-400 outline-none focus:border-amber-300"
            />
            {nameError && (
              <div className="mt-1.5 text-xs font-semibold text-rose-300">{nameError}</div>
            )}
            <div className="mt-5 flex items-center gap-2">
              <button
                onClick={() => {
                  setNameModalOpen(false);
                  setNameError('');
                  engineRef.current?.resumeGame();
                }}
                className="flex-1 cursor-pointer rounded border border-white/20 py-2.5 text-xs font-semibold text-slate-200 hover:bg-white/10"
              >
                Cancel
              </button>
              <button
                onClick={handleConfirmNameModal}
                disabled={!modalNameDraft.trim()}
                className={`flex-1 rounded py-2.5 text-xs font-bold ${
                  modalNameDraft.trim()
                    ? 'cursor-pointer bg-amber-400 text-slate-950 hover:bg-amber-300'
                    : 'cursor-not-allowed bg-slate-700 text-slate-300 opacity-70'
                }`}
              >
                Start 1v1 Fight
              </button>
            </div>
          </div>
        </div>
      )}

      {stage === 'active' && hud?.phase === 'playing' && hud.teacherConversation && (
        <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-[#08111c]/75 px-4 backdrop-blur-sm">
          <section className="w-full max-w-md rounded-xl border border-amber-300/35 bg-[#111b28] p-5 shadow-2xl">
            <div className="flex items-start justify-between gap-4">
              <div>
                <div className="text-[10px] font-bold tracking-[0.2em] text-amber-300 uppercase">
                  Teacher Conversation
                </div>
                <h2 className="mt-1 text-2xl font-extrabold text-white">
                  {hud.teacherConversation.teacherName}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close conversation"
                onClick={() => engineRef.current?.closeTeacherConversation()}
                className="rounded border border-white/15 p-2 text-slate-300 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-4 rounded-lg border border-white/10 bg-black/20 p-3 text-sm leading-relaxed text-slate-100">
              “{hud.teacherConversation.dialogue}”
            </p>
            <div className="mt-3 rounded-lg bg-white/[0.04] p-3">
              <div className="text-xs font-bold text-amber-200">{hud.teacherConversation.task.title}</div>
              <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {hud.teacherConversation.task.description}
              </p>
              {hud.teacherConversation.taskState !== 'available' && (
                <div className="mt-2 text-[11px] font-semibold text-slate-400">
                  {hud.teacherConversation.taskState === 'active'
                    ? 'This optional task is active.'
                    : hud.teacherConversation.taskState === 'busy'
                      ? 'Finish your current optional task first.'
                      : 'You have already completed this task.'}
                </div>
              )}
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => engineRef.current?.talkToConversationTeacher()}
                className="rounded border border-white/20 bg-white/5 px-3 py-2.5 text-sm font-semibold text-white hover:bg-white/10"
              >
                Talk
              </button>
              <button
                type="button"
                disabled={hud.teacherConversation.taskState !== 'available'}
                onClick={() => engineRef.current?.acceptTeacherTask()}
                className="rounded bg-amber-300 px-3 py-2.5 text-sm font-bold text-slate-950 hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
              >
                Accept Optional Task
              </button>
              <button
                type="button"
                onClick={() => engineRef.current?.challengeConversationTeacher()}
                className="col-span-2 flex items-center justify-center gap-2 rounded border border-rose-300/35 bg-rose-500/10 px-3 py-2.5 text-sm font-bold text-rose-100 hover:bg-rose-500/20"
              >
                <Swords className="h-4 w-4" />
                Challenge to Fight
              </button>
            </div>
          </section>
        </div>
      )}

      {/* === PAUSED OVERLAY === */}
      {stage === 'active' && hud?.phase === 'paused' && !settingsOpen && !nameModalOpen && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#0f172a]/82 px-4">
          <div className="w-full max-w-sm rounded border border-[#d91e2a]/55 bg-[#151e2b] p-6 text-center">
            <h2 className="font-display text-4xl font-extrabold text-white">Paused</h2>
            <p className="mt-1 text-xs text-slate-200">
              {hud.mode === 'fight' && hud.fight
                ? `1v1 vs ${hud.fight.opponentName} · ${hud.zoneLabel}`
                : `${hud.exploredCount}/${hud.totalExploreZones} Zones · Warn ${hud.strikes}/${hud.maxStrikes} · ${hud.zoneLabel} · ${formatTime(hud.elapsedSec)}`}
            </p>
            <div className="mt-5 flex flex-col gap-2.5">
              <button
                onClick={() => engineRef.current?.resumeGame()}
                className="flex cursor-pointer items-center justify-center gap-2 rounded bg-[#d91e2a] py-2.5 text-sm font-bold text-white hover:bg-[#b91520]"
              >
                <Play className="h-4 w-4 fill-current" />
                Resume Game
              </button>
              <button
                onClick={handleOpenSettings}
                className="flex cursor-pointer items-center justify-center gap-2 rounded border border-white/25 bg-white/10 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
              >
                <Settings className="h-4 w-4 text-[#fde047]" />
                Game Settings
              </button>
              <button
                onClick={() => engineRef.current?.restartGame()}
                className="flex cursor-pointer items-center justify-center gap-2 rounded border border-white/25 bg-white/10 py-2.5 text-sm font-semibold text-white hover:bg-white/20"
              >
                <RotateCcw className="h-4 w-4" />
                Restart
              </button>
              <button
                onClick={handleBackToIntro}
                className="cursor-pointer rounded border border-white/15 bg-transparent py-2 text-xs font-semibold text-slate-300 hover:bg-white/10 hover:text-white"
              >
                Back to Start Page
              </button>
            </div>
          </div>
        </div>
      )}

      {stage === 'active' && !isMobile && (
        <div
          {...getHudGroupProps('utilities')}
          className={`pointer-events-auto absolute right-4 bottom-20 z-30 ${
            hudArrangeMode ? 'cursor-grab touch-none ring-2 ring-dashed ring-amber-300/80 [&_*]:pointer-events-none' : ''
          }`}
        >
          <button
            type="button"
            onClick={handleOpenSettings}
            aria-label="Settings"
            title="Settings"
            className="flex h-11 w-11 items-center justify-center rounded-full border border-white/25 bg-[#121923]/92 text-white shadow-lg hover:border-[#fde047]/70 hover:text-[#fde047]"
          >
            <Settings className="h-5 w-5 text-[#fde047]" />
          </button>
        </div>
      )}

      {stage === 'active' && hudArrangeMode && (
        <button
          type="button"
          onClick={() => setHudArrangeMode(false)}
          className="pointer-events-auto absolute bottom-4 left-1/2 z-50 -translate-x-1/2 rounded border border-amber-300 bg-[#101724]/95 px-4 py-2 text-xs font-bold text-amber-100 shadow-xl"
        >
          Finish arranging
        </button>
      )}

      {/* === GRAPHICS & AUDIO SETTINGS MODAL === */}
      {settingsOpen && (
        <div
          className="menu-scroll pointer-events-auto absolute inset-0 z-40 flex items-start justify-center overflow-y-auto overflow-x-hidden bg-[#060911]/78 px-4 py-4 sm:items-center"
          onClick={() => setSettingsOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Game settings"
            className="menu-scroll my-auto max-h-[calc(100dvh-2rem)] w-full max-w-md overflow-y-auto overflow-x-hidden rounded border border-[#d91e2a]/60 bg-[#101724] p-5 shadow-[0_24px_70px_rgba(0,0,0,0.8)] sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <div className="flex items-center gap-2">
                <Settings className="h-5 w-5 text-[#fde047]" />
                <h2 className="font-display text-2xl font-extrabold text-white">Settings</h2>
              </div>
              <button
                onClick={() => setSettingsOpen(false)}
                aria-label="Close Settings"
                className="cursor-pointer rounded p-1 text-slate-400 transition-colors hover:bg-white/10 hover:text-white"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {stage === 'intro' ? (
            <div className="mt-4">
              <div className="text-xs font-semibold tracking-[0.18em] text-[#fde047]">
                GRAPHICS QUALITY
              </div>
              <div className="mt-2.5 flex flex-col gap-2">
                {GRAPHICS_OPTIONS.map((opt) => {
                  const selected = quality === opt.id;
                  return (
                    <button
                      key={opt.id}
                      onClick={() => handleChangeQuality(opt.id)}
                      className={`cursor-pointer rounded border px-4 py-3 text-left transition-colors ${
                        selected
                          ? 'border-[#d91e2a] bg-[#d91e2a]/20 text-white'
                          : 'border-white/15 bg-white/5 text-slate-200 hover:border-white/30 hover:bg-white/10'
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-sm font-bold">{opt.title}</span>
                        <span
                          className={`text-[11px] font-semibold ${
                            selected ? 'text-[#fde047]' : 'text-slate-400'
                          }`}
                        >
                          {selected ? 'Active' : opt.subtitle}
                        </span>
                      </div>
                      <div className="mt-1 text-xs text-slate-300/90">{opt.details}</div>
                    </button>
                  );
                })}
              </div>
            </div>
            ) : (
              <>
                <div className="mt-4">
                  <div className="text-xs font-semibold tracking-[0.18em] text-[#fde047]">
                    GAME MENU
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    {hud?.mode === 'escape' ? (
                      <button
                        type="button"
                        onClick={() => {
                          setSettingsOpen(false);
                          handleRequestFightMode();
                        }}
                        className="rounded border border-amber-300/50 bg-amber-400/15 px-3 py-2 text-xs font-semibold text-amber-100 hover:bg-amber-400/25"
                      >
                        <Swords className="mr-1 inline h-3.5 w-3.5" />
                        Start 1v1 Fight
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedMode('escape');
                          engineRef.current?.setMode('escape');
                          setSettingsOpen(false);
                        }}
                        className="rounded border border-emerald-300/50 bg-emerald-400/15 px-3 py-2 text-xs font-semibold text-emerald-100 hover:bg-emerald-400/25"
                      >
                        <Compass className="mr-1 inline h-3.5 w-3.5" />
                        Explore Mode
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        if (hud?.phase === 'paused') engineRef.current?.resumeGame();
                        else engineRef.current?.pauseGame();
                        setSettingsOpen(false);
                      }}
                      className="rounded border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      {hud?.phase === 'paused' ? <Play className="mr-1 inline h-3.5 w-3.5" /> : <Pause className="mr-1 inline h-3.5 w-3.5" />}
                      {hud?.phase === 'paused' ? 'Resume' : 'Pause'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        engineRef.current?.restartGame();
                        setSettingsOpen(false);
                      }}
                      className="rounded border border-white/20 bg-white/10 px-3 py-2 text-xs font-semibold text-white hover:bg-white/20"
                    >
                      <RotateCcw className="mr-1 inline h-3.5 w-3.5" />
                      Restart
                    </button>
                    <button
                      type="button"
                      onClick={handleBackToIntro}
                      className="col-span-2 rounded border border-rose-300/35 bg-rose-500/10 px-3 py-2 text-xs font-semibold text-rose-100 hover:bg-rose-500/20"
                    >
                      Back to Main Menu
                    </button>
                  </div>
                  {hud?.mode === 'fight' && (
                    <div className="mt-3 flex flex-wrap gap-2">
                      {FIGHT_OPPONENT_IDS.map((id) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => {
                            setSelectedOpponent(id);
                            engineRef.current?.setFightOpponent(id);
                          }}
                          className={`rounded border px-3 py-1.5 text-xs font-semibold ${
                            hud.fight?.opponentId === id
                              ? 'border-amber-300 bg-amber-400/20 text-amber-200'
                              : 'border-white/20 bg-white/5 text-slate-300'
                          }`}
                        >
                          {FIGHT_OPPONENTS[id].name}
                        </button>
                      ))}
                    </div>
                  )}
                  <p className="mt-2 text-[11px] text-slate-400">
                    Graphics presets are chosen before starting a game and stay locked during play.
                  </p>
                </div>
                <div className="mt-4 border-t border-white/10 pt-4">
                  <div className="text-xs font-semibold tracking-[0.18em] text-[#fde047]">
                    CUSTOM HUD
                  </div>
                  <div className="mt-2 flex gap-2">
                    <button
                      type="button"
                      onClick={() => setHudArrangeMode((current) => !current)}
                      aria-pressed={hudArrangeMode}
                      className={`flex-1 rounded border px-3 py-2 text-xs font-semibold ${
                        hudArrangeMode
                          ? 'border-amber-300 bg-amber-400/20 text-amber-100'
                          : 'border-white/20 bg-white/5 text-slate-200'
                      }`}
                    >
                      {hudArrangeMode ? 'Finish arranging' : 'Arrange buttons'}
                    </button>
                    <button
                      type="button"
                      onClick={resetHudLayout}
                      className="rounded border border-white/20 bg-white/5 px-3 py-2 text-xs font-semibold text-slate-200"
                    >
                      Reset
                    </button>
                  </div>
                  <p className="mt-1.5 text-[11px] text-slate-400">
                    {hudArrangeMode
                      ? 'Drag the highlighted joystick, action buttons, or settings icon. Tap Finish arranging when done.'
                      : 'Move the joystick, action buttons, and settings icon to comfortable positions.'}
                  </p>
                </div>
              </>
            )}

            <div className="mt-4 border-t border-white/10 pt-4">
              <div className="text-xs font-semibold tracking-[0.18em] text-[#fde047]">
                TOUCH CONTROLS
              </div>
              <button
                type="button"
                onClick={() => void handleToggleGyroscope()}
                aria-pressed={gyroEnabled}
                className={`mt-3 flex w-full items-center justify-between rounded border px-3 py-2.5 text-left text-xs font-semibold transition-colors ${
                  gyroEnabled
                    ? 'border-[#fde047]/70 bg-[#fde047]/10 text-white'
                    : 'border-white/15 bg-white/5 text-slate-200 hover:border-white/30 hover:bg-white/10'
                }`}
              >
                <span className="flex items-center gap-2">
                  <Smartphone className="h-4 w-4 text-[#fde047]" />
                  Gyroscope look
                </span>
                <span className="text-[11px] font-bold text-[#fde047]">
                  {gyroEnabled ? 'ON' : 'OFF'}
                </span>
              </button>
              <p role="status" className="mt-1 text-[11px] text-slate-400">
                {gyroStatus || 'Tilt your phone to look around; motion permission may be required.'}
              </p>
              <label className="mt-3 block">
                <span className="flex items-center justify-between gap-3 text-xs font-medium text-slate-200">
                  <span>Joystick movement</span>
                  <span className="font-mono-num text-[#fde047]">
                    {Math.round(moveSensitivity * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.1"
                  value={moveSensitivity}
                  onChange={(event) =>
                    handleChangeSensitivity('move', Number(event.currentTarget.value))
                  }
                  aria-label="Joystick movement sensitivity"
                  className="mt-2 h-5 w-full cursor-pointer accent-[#fde047]"
                />
              </label>
              <label className="mt-3 block">
                <span className="flex items-center justify-between gap-3 text-xs font-medium text-slate-200">
                  <span>Camera look</span>
                  <span className="font-mono-num text-[#fde047]">
                    {Math.round(lookSensitivity * 100)}%
                  </span>
                </span>
                <input
                  type="range"
                  min="0.5"
                  max="2"
                  step="0.1"
                  value={lookSensitivity}
                  onChange={(event) =>
                    handleChangeSensitivity('look', Number(event.currentTarget.value))
                  }
                  aria-label="Camera look sensitivity"
                  className="mt-2 h-5 w-full cursor-pointer accent-[#fde047]"
                />
              </label>
              <p className="mt-1 text-[11px] text-slate-400">Adjust from 50% to 200%.</p>
            </div>

            <div className="mt-4 border-t border-white/10 pt-4">
              <div className="text-xs font-semibold tracking-[0.18em] text-[#fde047]">
                STUDENT CHARACTER
              </div>
              <div className="mt-2 grid grid-cols-2 gap-2">
                <button
                  onClick={() => handleChangeGender('male')}
                  className={`flex cursor-pointer items-center justify-center gap-2 rounded border px-3 py-2.5 text-xs font-bold transition-colors ${
                    playerGender === 'male'
                      ? 'border-sky-300 bg-sky-500/20 text-white'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/30 hover:bg-white/10'
                  }`}
                >
                  <User className="h-4 w-4 text-sky-300" />
                  Boy · Male
                </button>
                <button
                  onClick={() => handleChangeGender('female')}
                  className={`flex cursor-pointer items-center justify-center gap-2 rounded border px-3 py-2.5 text-xs font-bold transition-colors ${
                    playerGender === 'female'
                      ? 'border-rose-300 bg-rose-500/20 text-white'
                      : 'border-white/15 bg-white/5 text-slate-300 hover:border-white/30 hover:bg-white/10'
                  }`}
                >
                  <User className="h-4 w-4 text-rose-300" />
                  Girl · Female
                </button>
              </div>
            </div>

            <div className="mt-5 flex items-center gap-2 border-t border-white/10 pt-4">
              <button
                onClick={stage === 'active' ? () => engineRef.current?.toggleMute() : handleToggleIntroAudio}
                className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded border border-white/20 bg-white/10 py-2 text-xs font-semibold text-white hover:bg-white/20"
              >
                {(stage === 'active' ? hud?.muted : introMuted) ? (
                  <VolumeX className="h-4 w-4 text-rose-400" />
                ) : (
                  <Volume2 className="h-4 w-4 text-[#fde047]" />
                )}
                {(stage === 'active' ? hud?.muted : introMuted) ? 'Sound Off' : 'Sound On'}
              </button>
              {stage === 'active' && hud && (
                <button
                  onClick={() => engineRef.current?.toggleVoices()}
                  className="flex flex-1 cursor-pointer items-center justify-center gap-2 rounded border border-white/20 bg-white/10 py-2 text-xs font-semibold text-white hover:bg-white/20"
                >
                  Hindi Voice: {hud.voicesEnabled ? 'On' : 'Off'}
                </button>
              )}
              <button
                onClick={() => setSettingsOpen(false)}
                className="cursor-pointer rounded bg-[#d91e2a] px-5 py-2 text-xs font-bold text-white hover:bg-[#b91520]"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === TEACHER INTERROGATION / EXCUSE MODAL === */}
      {stage === 'active' && hud?.phase === 'interrogation' && hud.interrogation && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Teacher Interrogation"
          className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#090d16]/78 px-4"
        >
          <div className="w-full max-w-lg rounded border border-[#f3c868]/65 bg-[#111827] p-6 shadow-[0_24px_70px_rgba(0,0,0,0.85)]">
            <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-3">
              <div>
                <div className="text-[11px] font-bold tracking-[0.22em] text-amber-300 uppercase">
                  Stopped by {hud.interrogation.teacherName}
                </div>
                <h2 className="font-display mt-0.5 text-2xl font-extrabold text-white">
                  Sahi Reason Batao!
                </h2>
              </div>
              <div className="flex flex-col items-end gap-1">
                <span className="text-[10px] font-semibold tracking-[0.18em] text-slate-400 uppercase">
                  Warnings
                </span>
                <div className="flex items-center gap-1.5">
                  {Array.from({ length: hud.maxStrikes }).map((_, idx) => (
                    <span
                      key={idx}
                      className={`h-2.5 w-6 rounded-sm border ${
                        idx < hud.strikes
                          ? 'border-rose-400 bg-rose-500'
                          : 'border-white/20 bg-white/10'
                      }`}
                    />
                  ))}
                </div>
              </div>
            </div>

            <p className="mt-4 rounded border border-amber-300/25 bg-black/30 px-4 py-3 text-sm font-semibold leading-relaxed text-amber-100">
              “{hud.interrogation.question}”
            </p>

            <div className="mt-4 text-[11px] font-semibold tracking-[0.16em] text-slate-400 uppercase">
              Choose your excuse (sahi reason = bach jaoge!)
            </div>
            <div className="mt-2.5 flex flex-col gap-2">
              {hud.interrogation.options.map((opt, idx) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => engineRef.current?.submitExcuse(opt.id)}
                  className="group flex w-full cursor-pointer items-center gap-3 rounded border border-white/15 bg-white/6 px-4 py-3 text-left text-sm font-semibold text-slate-100 transition-colors hover:border-[#f3c868]/75 hover:bg-[#f3c868]/15 hover:text-white active:scale-[0.99]"
                >
                  <span className="font-mono-num flex h-6 w-6 shrink-0 items-center justify-center rounded-sm bg-white/10 text-xs font-bold text-[#f3c868] group-hover:bg-[#f3c868] group-hover:text-slate-950">
                    {idx + 1}
                  </span>
                  <span className="leading-snug">{opt.text}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* === CAUGHT / DETENTION SCREEN (after 3 wrong excuses) === */}
      {stage === 'active' && hud?.phase === 'caught' && (
        <div className="pointer-events-auto absolute inset-0 z-30 flex items-center justify-center bg-[#1c0a0a]/84 px-4">
          <div className="w-full max-w-md rounded border border-rose-500/45 bg-[#201012] p-7 text-center">
            <div className="text-xs font-semibold tracking-[0.2em] text-rose-400 uppercase">
              3 Wrong Excuses · {hud.caughtByName}
            </div>
            <h2 className="font-display mt-1 text-5xl font-extrabold text-white">Detention!</h2>
            <p className="mt-2 text-sm text-rose-100">{hud.caughtLine}</p>
            <div className="font-mono-num mt-5 grid grid-cols-3 gap-2 border-y border-white/10 py-3 text-sm">
              <div>
                <div className="text-[11px] text-slate-400">Zones</div>
                <div className="font-bold text-amber-300">
                  {hud.exploredCount}/{hud.totalExploreZones}
                </div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Excuses</div>
                <div className="font-bold text-white">{hud.excusesPassed}</div>
              </div>
              <div>
                <div className="text-[11px] text-slate-400">Score</div>
                <div className="font-bold text-rose-300">{hud.score}</div>
              </div>
            </div>
            <div className="mt-6 flex flex-col gap-2.5">
              <button
                onClick={() => engineRef.current?.restartGame()}
                className="flex w-full cursor-pointer items-center justify-center gap-2 rounded bg-rose-500 py-3 text-sm font-bold text-white hover:bg-rose-400"
              >
                <RotateCcw className="h-4 w-4" />
                Try Bunking Again
              </button>
              <button
                onClick={handleBackToIntro}
                className="cursor-pointer rounded border border-white/15 py-2 text-xs font-semibold text-rose-100/80 hover:bg-white/10"
              >
                Back to Start Page
              </button>
            </div>
          </div>
        </div>
      )}

      {/* === FORCE LANDSCAPE ROTATE GATE (Android / Mobile Portrait Mode) === */}
      {isMobile && isPortrait && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Rotate device to landscape"
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#06080f] px-6 text-center"
        >
          <div className="mb-7 flex h-24 w-24 items-center justify-center">
            <div className="animate-rotate-phone flex h-20 w-11 flex-col items-center justify-between rounded-lg border-2 border-[#f3c868] bg-[#101624] py-1.5 shadow-[0_0_28px_rgba(243,200,104,0.28)]">
              <span className="h-1 w-4 rounded-full bg-white/30" />
              <span className="h-2.5 w-2.5 rounded-full bg-[#d91e2a]" />
            </div>
          </div>

          <div className="text-[10px] font-bold tracking-[0.3em] text-[#f3c868] uppercase">
            Landscape Mode Required
          </div>
          <h2 className="font-display mt-2 text-4xl font-extrabold tracking-[0.06em] text-white uppercase">
            Rotate Your Phone
          </h2>
          <p className="mt-2.5 max-w-xs text-sm leading-relaxed text-slate-300">
            Hus Hus Hus ! landscape mode mein chalta hai. Phone ko horizontal ghumayein ya neeche button dabayein.
          </p>

          <button
            type="button"
            onClick={() => void requestLandscapeFullscreen()}
            className="menu-chamfer mt-7 flex cursor-pointer items-center justify-center gap-2 bg-gradient-to-r from-[#d91e2a] to-[#a31420] px-7 py-3.5 text-xs font-extrabold tracking-[0.2em] text-white uppercase shadow-[0_12px_32px_rgba(217,30,42,0.38)] transition-all hover:brightness-110"
          >
            <Smartphone className="h-4 w-4 -rotate-90" />
            <span>Turn Landscape Now</span>
          </button>

          <p className="mt-4 max-w-xs text-[11px] text-slate-400">
            Auto-rotate ON rakhna zaroori ho sakta hai agar browser lock block kare.
          </p>
        </div>
      )}
    </div>
  );
}
