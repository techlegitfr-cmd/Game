export type GamePhase = 'title' | 'playing' | 'interrogation' | 'paused' | 'victory' | 'caught';

export type GameMode = 'escape' | 'fight';

export type CameraMode = 'first' | 'third';

export type GraphicsQuality = 'low' | 'medium' | 'max';

export type CharacterGender = 'male' | 'female';
export type SpawnRoomId = '10a' | '10b' | '10c' | '12d' | '12c' | '12a1' | '12b' | '12b1' | '12a';

export interface SpawnRoomDef {
  id: SpawnRoomId;
  label: string;
  shortLabel: string;
  wing: string;
  x: number;
  z: number;
  yaw: number;
}

export type TeacherRole =
  | 'coordinator'
  | 'principal'
  | 'sports'
  | 'maths'
  | 'hindi'
  | 'canteen'
  | 'durgesh';

export type FightOpponentId = 'sports' | 'maths' | 'principal';

export type AlertState = 'patrol' | 'suspicious' | 'chase' | 'investigate';

export type AnimAction =
  | 'idle'
  | 'walk'
  | 'run'
  | 'crouch'
  | 'sit'
  | 'jab'
  | 'cross'
  | 'kick'
  | 'special'
  | 'block'
  | 'dodge'
  | 'hit'
  | 'ko'
  | 'victory';

export interface WallBox {
  id: string;
  x: number; // center X
  z: number; // center Z
  w: number; // width along X
  d: number; // depth along Z
  h: number; // height
  y?: number; // base Y (default 0)
  kind: 'solid' | 'bars' | 'glass_wall' | 'open_window_wall' | 'low_desk' | 'counter' | 'fence' | 'pillar' | 'gate' | 'pc_desk';
  blocksVision: boolean;
  blocksMove: boolean;
  shutterDir?: -1 | 1; // for open_window_wall: direction open wooden shutters swing (-1 = -X/-Z, +1 = +X/+Z)
}

export interface BenchDef {
  id: string;
  x: number;
  z: number;
  rotY: number; // 0 = faces -Z (North), +PI/2 = faces -X (West), -PI/2 = faces +X (East)
  room: string;
  rowType: 'girls' | 'boys' | 'general';
  seatCount: number; // 3 seats per long school bench
  width: number;
  depth: number;
}

export interface SeatDef {
  id: string;
  benchId: string;
  x: number;
  z: number;
  seatY: number;
  faceYaw: number; // direction seated student faces (radians, 0 = +Z)
  rowType: 'girls' | 'boys' | 'general';
  label: string;
}

export interface LockerDef {
  id: string;
  x: number;
  z: number;
  rotY: number;
  label: string;
}

export interface InteractiveDoorDef {
  id: string;
  label: string;
  x: number;
  z: number;
  width: number;
  height: number;
  axis: 'x' | 'z';
  kind: 'wood' | 'campus_gate';
  swingDir: -1 | 1;
  defaultOpen?: boolean;
  classroomDoor?: boolean;
  inwardX?: -1 | 1;
  hingeSide?: -1 | 1;
}

export interface PickupDef {
  id: string;
  kind: 'key' | 'samosa' | 'tiffin';
  name: string;
  hint: string;
  x: number;
  z: number;
  y: number;
}

export interface TeacherConfig {
  id: string;
  role: TeacherRole;
  name: string;
  title: string;
  color: string;
  duty: 'round' | 'teach';
  teachYaw?: number;
  patrolSpeed: number;
  chaseSpeed: number;
  visionRange: number;
  visionAngleDeg: number;
  hearingRange: number;
  catchRadius: number;
  waypoints: Array<[number, number]>;
  spotLines: string[];
  spotLinesHi: string[];
  chaseLines: string[];
  investigateLines: string[];
  investigateLinesHi: string[];
  catchLine: string;
  catchLineHi: string;
}

export interface MemeCaption {
  id: number;
  speaker: string;
  text: string;
  tone: 'alert' | 'meme' | 'pickup' | 'info' | 'win' | 'loss';
}

export interface MinimapEntity {
  x: number;
  z: number;
  yaw?: number;
  color: string;
  state?: AlertState;
  label?: string;
}

export interface DamagePopup {
  id: number;
  text: string;
  sx: number; // 0..1 screen X
  sy: number; // 0..1 screen Y
  color: string;
  alpha: number;
  scale: number;
}

export interface FightHudState {
  studentName: string;
  opponentId: FightOpponentId;
  opponentName: string;
  opponentTitle: string;
  playerHp: number;
  playerMaxHp: number;
  playerStamina: number;
  teacherHp: number;
  teacherMaxHp: number;
  roundTimer: number;
  comboCount: number;
  playerBlocking: boolean;
  teacherWindup: boolean;
  result: 'fighting' | 'intro' | 'win' | 'lose' | 'timeout';
  bannerText: string | null;
  damagePopups: DamagePopup[];
}

export interface ExcuseOption {
  id: string;
  text: string;
  isValid: boolean;
  reply: string;
  replyHi: string;
}

export interface InterrogationState {
  teacherRole: TeacherRole;
  teacherName: string;
  question: string;
  questionHi: string;
  options: ExcuseOption[];
}

export interface HudSnapshot {
  mode: GameMode;
  cameraMode: CameraMode;
  phase: GamePhase;
  keysCollected: number;
  totalKeys: number;
  samosasCollected: number;
  tiffinsHeld: number;
  score: number;
  stamina: number; // 0..100
  noiseLevel: number; // 0..100
  elapsedSec: number;
  crouching: boolean;
  sprinting: boolean;
  seated: boolean;
  hiddenInLocker: boolean;
  pointerLocked: boolean;
  muted: boolean;
  voicesEnabled: boolean;
  hindiVoiceName: string;
  closestTeacherDist: number;
  dangerState: 'safe' | 'caution' | 'chase';
  interactPrompt: string | null;
  caption: MemeCaption | null;
  caughtBy: TeacherRole | null;
  caughtByName: string;
  caughtLine: string;
  interrogation: InterrogationState | null;
  exploredCount: number;
  totalExploreZones: number;
  discoveredZones: string[];
  excusesPassed: number;
  strikes: number;
  maxStrikes: number;
  allZonesExplored: boolean;
  bestTimeSec: number | null;
  bestScore: number;
  zoneLabel: string;
  player: { x: number; z: number; yaw: number };
  teachers: MinimapEntity[];
  pickups: Array<{ x: number; z: number; kind: 'key' | 'samosa' | 'tiffin' }>;
  lockers: Array<{ x: number; z: number }>;
  gateOpen: boolean;
  teacherLabels: Array<{
    id: string;
    name: string;
    state: AlertState;
    color: string;
    sx: number; // 0..1 screen X
    sy: number; // 0..1 screen Y
    visible: boolean;
  }>;
  damageFlash: number; // 0..1
  fight: FightHudState | null;
}
