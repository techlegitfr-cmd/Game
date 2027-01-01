import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { KitCharacterAvatar } from './KitCharacterAvatar';
import type { KitAvatarId, KitAvatarMotion } from './KitCharacterAvatar';
import { updateHumanoidAnimation } from './animator';
import { MemeAudioEngine } from './audio';
import { ClothSim } from './cloth';
import {
  CLASS_BENCHES,
  CLASSROOMS,
  CLASSROOM_FLOOR_LEVELS,
  FIGHT_ARENA,
  FIGHT_OPPONENTS,
  EXPLORE_ZONES,
  FLOOR_STAIRS,
  GATE_POS,
  INTERACTIVE_DOORS,
  LOCKERS,
  MAP_WALLS,
  OPEN_WORLD_BUILDINGS,
  OPEN_WORLD_ROADS,
  PLAYER_SPAWN,
  SEATS,
  TEACHER_CONFIGS,
  TEACHER_TASKS,
  UPPER_FLOOR_Y,
  WALL_HEIGHT,
  getSpawnPoint,
  getFloorChangeAtStairs,
  getTeacherInterrogation,
  getZoneLabel,
  hasLineOfSight,
  normalizeExploreZone,
  resolveCircleCollisions,
} from './map';
import {
  StudentRig,
  TeacherRig,
  createBasketballHoop,
  createBenchModel,
  createCeilingFanModel,
  createClassroomDoorFrame,
  createClassroomGlassWall,
  createOpenWindowWall,
  createComputerDeskModel,
  createGateModel,
  createInteractiveDoorModel,
  createLockerModel,
  createReceptionSofa,
  createSchoolBus,
  createSchoolTowerPortico,
  createSlashArc,
  createSingleLeafDoorModel,
  createSteelWaitingBench,
  createStudentModel,
  createTeacherModel,
} from './models';
import { TextureLibrary, createTextureLibrary } from './textures';
import {
  AlertState,
  AnimAction,
  CameraMode,
  CharacterGender,
  DamagePopup,
  FightHudState,
  FightOpponentId,
  FloorLevel,
  GameMode,
  GamePhase,
  GraphicsQuality,
  HudSnapshot,
  InteractiveDoorDef,
  InterrogationState,
  LockerDef,
  MemeCaption,
  SeatDef,
  SpawnRoomId,
  TeacherConfig,
  TeacherConversation,
  TeacherRole,
  TeacherTaskDef,
} from './types';
import {
  CampusParticleSystem,
  NightEnvResult,
  createNightHDRIEnvironment,
  createVolumetricBeam,
} from './vfx';

interface RuntimeTeacher {
  cfg: TeacherConfig;
  rig: TeacherRig;
  avatar: KitCharacterAvatar | null;
  x: number;
  z: number;
  yaw: number;
  waypointIdx: number;
  state: AlertState;
  targetX: number;
  targetZ: number;
  stateTimer: number;
  animationAccumulator: number;
  walkCycle: number;
  lastLineAt: number;
  stuckTimer: number;
  lastCheckX: number;
  lastCheckZ: number;
}

interface RuntimeDoor {
  def: InteractiveDoorDef;
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
  isOpen: boolean;
  openAmount: number;
  floorLevel: FloorLevel;
}

interface SoundRing {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  maxRadius: number;
}

interface SlashVfx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  age: number;
  maxAge: number;
  spinZ: number;
}

interface WorldDamagePopup {
  id: number;
  text: string;
  x: number;
  y: number;
  z: number;
  vy: number;
  color: string;
  age: number;
  maxAge: number;
  scale: number;
}

interface SeatedClassmate {
  seatId: string;
  roomId: string;
  gender: CharacterGender;
  floorLevel: FloorLevel;
  homeFloorLevel: FloorLevel;
  rig: StudentRig;
  phase: number;
  avatar: KitCharacterAvatar | null;
  animationAccumulator: number;
  lunchState: 'class' | 'to-restroom' | 'restroom' | 'returning' | 'lunch';
  lunchPath: Array<{ x: number; z: number }>;
  lunchWaypoint: number;
  lunchDelay: number;
  lunchWait: number;
  activity: 'write' | 'read' | 'chat' | 'raiseHand';
}

const SCHOOL_BELL_INTERVAL = 5 * 60;

function kitMotionFor(action: AnimAction): KitAvatarMotion {
  return action === 'walk' || action === 'run' || action === 'sit' ? action : 'idle';
}

const STORAGE_BEST_TIME = 'bunkpur_best_time_v1';
const STORAGE_BEST_SCORE = 'bunkpur_best_score_v1';

// Pre-allocated scratch helpers (zero GC inside render loop)
const _vec3 = new THREE.Vector3();
const _vec3b = new THREE.Vector3();
const _dummy = new THREE.Object3D();
const _color = new THREE.Color();
const _viewProjection = new THREE.Matrix4();
const _cameraFrustum = new THREE.Frustum();
const _classmateBounds = new THREE.Sphere();

function detectSoftwareWebGL(): boolean {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

export interface LoadProgress {
  percent: number;
  stage: string;
  detail: string;
}

export const PLAYER_COLLISION_RADIUS = 0.26;

export function normalizeVirtualMove(
  x: number,
  z: number,
  sensitivity = 1,
): { x: number; z: number } {
  const inputX = Number.isFinite(x) ? x : 0;
  const inputZ = Number.isFinite(z) ? z : 0;
  const movementGain = Number.isFinite(sensitivity) ? Math.min(2, Math.max(0.5, sensitivity)) : 1;
  const scaledX = inputX * movementGain;
  const scaledZ = inputZ * movementGain;
  const magnitude = Math.hypot(scaledX, scaledZ);
  const clampScale = magnitude > 1 ? 1 / magnitude : 1;
  return {
    x: Math.max(-1, Math.min(1, scaledX * clampScale)),
    z: Math.max(-1, Math.min(1, scaledZ * clampScale)),
  };
}

export function movePlayerWithCollisions(
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  resolvePosition: (x: number, z: number) => { x: number; z: number },
): { x: number; z: number } {
  if (!Number.isFinite(dx) || !Number.isFinite(dz) || (dx === 0 && dz === 0)) return { x, z };
  const maxStep = Math.max(radius * 0.5, 0.05);
  const steps = Math.max(1, Math.ceil(Math.max(Math.abs(dx), Math.abs(dz)) / maxStep));
  const stepX = dx / steps;
  const stepZ = dz / steps;
  let nextX = x;
  let nextZ = z;

  for (let i = 0; i < steps; i++) {
    if (stepX !== 0) {
      const next = resolvePosition(nextX + stepX, nextZ);
      nextX = next.x;
      nextZ = next.z;
    }
    if (stepZ !== 0) {
      const next = resolvePosition(nextX, nextZ + stepZ);
      nextX = next.x;
      nextZ = next.z;
    }
  }

  return { x: nextX, z: nextZ };
}

export class BunkpurGameEngine {
  private container: HTMLElement;
  private onHudUpdate: (snapshot: HudSnapshot) => void;
  private audio = new MemeAudioEngine();
  private renderer!: THREE.WebGLRenderer;
  private scene!: THREE.Scene;
  private camera!: THREE.PerspectiveCamera;
  private textures!: TextureLibrary;
  private nightEnv!: NightEnvResult;
  private particles!: CampusParticleSystem;
  private volumetricMats: THREE.ShaderMaterial[] = [];
  private volumetricMeshes: THREE.Object3D[] = [];
  private secondaryLights: THREE.PointLight[] = [];
  private moonLight: THREE.DirectionalLight | null = null;
  private hemiLight: THREE.HemisphereLight | null = null;
  private reflector: Reflector | null = null;
  private mirrorFallback: THREE.Mesh | null = null;
  private quality: GraphicsQuality = 'max';
  private isSoftwareGl: boolean;
  private initialized = false;
  private listenersBound = false;
  private frameId = 0;
  private disposed = false;
  private clock = new THREE.Clock();
  private totalTime = 0;
  private readonly grassTimeUniform = { value: 0 };
  private lastHudPush = 0;

  // Dynamic environment objects
  private fans: THREE.Group[] = [];
  private flagMesh: THREE.Mesh | null = null;
  private flagCloth: ClothSim | null = null;
  private curtainCloths: Array<{ sim: ClothSim; windDirX: number; windDirZ: number }> = [];
  private gateLeft!: THREE.Group;
  private gateRight!: THREE.Group;
  private gateLockGlow!: THREE.Mesh;
  private gateOpenAmount = 0;
  private gateOpen = false;

  // Entities
  private teachers: RuntimeTeacher[] = [];
  private playerRig!: StudentRig;
  private playerAvatar: KitCharacterAvatar | null = null;
  private playerAvatarMotion: KitAvatarMotion = 'idle';
  private avatarRequestId = 0;
  private avatarLoadWarnings = new Set<KitAvatarId>();
  private seatedClassmates: SeatedClassmate[] = [];
  private soundRings: SoundRing[] = [];
  private slashEffects: SlashVfx[] = [];
  private lockers: LockerDef[] = LOCKERS;
  private seats: SeatDef[] = SEATS;
  private doors: RuntimeDoor[] = [];

  // Game & player state
  private mode: GameMode = 'escape';
  private cameraMode: CameraMode = 'third';
  private phase: GamePhase = 'title';
  private px = PLAYER_SPAWN.x;
  private pz = PLAYER_SPAWN.z;
  private floorLevel: FloorLevel = 0;
  private pyaw = PLAYER_SPAWN.yaw;
  private playerMeshYaw = PLAYER_SPAWN.yaw + Math.PI; // rig local +Z forward
  private ppitch = 0;
  private camHeight = 1.65;
  private camSmoothPos = new THREE.Vector3(PLAYER_SPAWN.x, 2.3, PLAYER_SPAWN.z + 3.4);
  private camLookTarget = new THREE.Vector3(PLAYER_SPAWN.x, 1.35, PLAYER_SPAWN.z);
  private stamina = 100;
  private noiseLevel = 0;
  private elapsedSec = 0;
  private score = 0;
  private teacherConversation: TeacherConversation | null = null;
  private activeTask: (TeacherTaskDef & { teacherName: string; teacherRole: TeacherRole }) | null = null;
  private completedTeacherTasks = new Set<TeacherRole>();
  private crouching = false;
  private sprinting = false;
  private seatedOn: SeatDef | null = null;
  private preSitPos = { x: PLAYER_SPAWN.x, z: PLAYER_SPAWN.z };
  private hiddenLocker: LockerDef | null = null;
  private preHidePos = { x: PLAYER_SPAWN.x, z: PLAYER_SPAWN.z };
  private stepTimer = 0;
  private heartbeatTimer = 0;
  private bellTimer = SCHOOL_BELL_INTERVAL;
  private schoolBellCount = 0;
  private bobPhase = 0;
  private walkAnimCycle = 0;
  private shakeAmp = 0;
  private damageFlash = 0;
  private hitstopTimer = 0;

  // === 1v1 WITH TEACHER FIGHT STATE ===
  private studentName = 'Student';
  private playerGender: CharacterGender = 'male';
  private spawnRoom: SpawnRoomId | null = null;
  private fightArenaGroup: THREE.Group | null = null;
  private fightOpponentId: FightOpponentId = 'sports';
  private fightTeacherRig: TeacherRig | null = null;
  private fightTeacherAvatar: KitCharacterAvatar | null = null;
  private fightAvatarRequestId = 0;
  private fightResult: FightHudState['result'] = 'intro';
  private fightBanner: string | null = null;
  private fightIntroTimer = 0;
  private fightRoundTimer = 99;
  private fightPlayerHp = 100;
  private fightPlayerMaxHp = 100;
  private fightTeacherHp = 110;
  private fightTeacherMaxHp = 110;
  private fightPlayerAction: AnimAction = 'idle';
  private fightPlayerActionTime = 0;
  private fightPlayerActionDur = 0;
  private fightPlayerHitApplied = false;
  private fightComboStep = 0;
  private fightComboCount = 0;
  private fightComboResetTimer = 0;
  private fightBlocking = false;
  private fightInvulnTimer = 0;
  private fightDodgeVelX = 0;
  private fightDodgeVelZ = 0;
  private fightPlayerKnockX = 0;
  private fightPlayerKnockZ = 0;

  private fightTeacherX = FIGHT_ARENA.teacherSpawn.x;
  private fightTeacherZ = FIGHT_ARENA.teacherSpawn.z;
  private fightTeacherYaw = 0;
  private fightTeacherAction: AnimAction = 'idle';
  private fightTeacherActionTime = 0;
  private fightTeacherActionDur = 0;
  private fightTeacherHitApplied = false;
  private fightTeacherAiState: 'circle' | 'approach' | 'windup' | 'attack' | 'recover' | 'block' | 'stagger' | 'ko' = 'circle';
  private fightTeacherAiTimer = 1.0;
  private fightTeacherStrafeDir = 1;
  private fightTeacherWalkCycle = 0;
  private fightTeacherAttackKind: 'light' | 'heavy' | 'special' = 'light';
  private fightTeacherKnockX = 0;
  private fightTeacherKnockZ = 0;
  private fightPopups: WorldDamagePopup[] = [];
  private fightPopupSeq = 1;

  private caption: MemeCaption | null = null;
  private captionSeq = 1;
  private captionTimer = 0;
  private caughtBy: TeacherRole | null = null;
  private caughtByName = '';
  private caughtLine = '';
  private interrogation: InterrogationState | null = null;
  private caughtTeacherRef: RuntimeTeacher | null = null;
  private catchGraceTimer = 0;
  private excusesPassed = 0;
  private strikes = 0;
  private readonly maxStrikes = 3;
  private discoveredZones = new Set<string>();
  private bestTimeSec: number | null = null;
  private bestScore = 0;

  // Input state
  private keys = new Set<string>();
  private pointerLocked = false;
  private isDraggingLook = false;
  private lastDragX = 0;
  private lastDragY = 0;
  private virtualMove = { x: 0, z: 0 };
  private rawVirtualMove = { x: 0, z: 0 };
  private virtualSprint = false;
  private movementSensitivity = 1;
  private lookSensitivity = 1;
  private gyroLookActive = false;
  private gyroBaseYaw = 0;
  private gyroBasePitch = 0;
  private lastManualLookAt = -10;

  // Bound event listeners
  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onMouseMoveBound: (e: MouseEvent) => void;
  private onMouseDownBound: (e: MouseEvent) => void;
  private onMouseUpBound: () => void;
  private onPointerLockChangeBound: () => void;
  private onContextLostBound: (e: Event) => void;
  private onContextRestoredBound: () => void;

  constructor(
    container: HTMLElement,
    onHudUpdate: (snapshot: HudSnapshot) => void,
    options?: {
      deferInit?: boolean;
      muted?: boolean;
      quality?: GraphicsQuality;
      movementSensitivity?: number;
      lookSensitivity?: number;
      mode?: GameMode;
      fightOpponent?: FightOpponentId;
      studentName?: string;
      playerGender?: CharacterGender;
      spawnRoom?: SpawnRoomId;
    },
  ) {
    this.container = container;
    this.onHudUpdate = onHudUpdate;
    this.isSoftwareGl = detectSoftwareWebGL();
    this.quality = options?.quality ?? 'max';
    this.movementSensitivity = this.clampSensitivity(options?.movementSensitivity ?? 1);
    this.lookSensitivity = this.clampSensitivity(options?.lookSensitivity ?? 1);
    this.mode = options?.mode ?? 'escape';
    this.fightOpponentId = options?.fightOpponent ?? 'sports';
    this.playerGender = options?.playerGender ?? 'male';
    this.spawnRoom = options?.spawnRoom ?? null;
    const cleanName = options?.studentName?.trim();
    if (cleanName) this.studentName = cleanName.slice(0, 18);
    this.loadBestRecords();
    if (options?.muted !== undefined) {
      this.audio.setMuted(options.muted);
    }

    // Bind events once (attached after renderer creation)
    this.onResizeBound = this.handleResize.bind(this);
    this.onKeyDownBound = this.handleKeyDown.bind(this);
    this.onKeyUpBound = this.handleKeyUp.bind(this);
    this.onMouseMoveBound = this.handleMouseMove.bind(this);
    this.onMouseDownBound = this.handleMouseDown.bind(this);
    this.onMouseUpBound = this.handleMouseUp.bind(this);
    this.onPointerLockChangeBound = this.handlePointerLockChange.bind(this);
    this.onContextLostBound = (e: Event) => e.preventDefault();
    this.onContextRestoredBound = () => this.renderer?.render(this.scene, this.camera);

    if (!options?.deferInit) {
      this.initSync();
    }
  }

  private yieldFrame(): Promise<void> {
    return new Promise((resolve) => {
      requestAnimationFrame(() => window.setTimeout(resolve, 16));
    });
  }

  private setupRendererAndScene(): void {
    const lowMode = this.quality === 'low' || this.isSoftwareGl;
    this.renderer = new THREE.WebGLRenderer({
      antialias: !lowMode,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    this.renderer.setPixelRatio(this.getTargetPixelRatio(this.quality));
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && this.quality !== 'low';
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.setSize(
      this.container.clientWidth || window.innerWidth,
      this.container.clientHeight || window.innerHeight,
    );

    this.container.innerHTML = '';
    this.container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x8ec5f8);
    this.scene.fog = new THREE.FogExp2(0xd9ecff, 0.0042);

    const aspect =
      (this.container.clientWidth || window.innerWidth) /
      Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera = new THREE.PerspectiveCamera(68, aspect, 0.1, 185);
  }

  private attachEventListeners(): void {
    if (this.listenersBound || !this.renderer) return;
    this.listenersBound = true;
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('mousemove', this.onMouseMoveBound);
    window.addEventListener('mouseup', this.onMouseUpBound);
    document.addEventListener('pointerlockchange', this.onPointerLockChangeBound);
    this.renderer.domElement.addEventListener('mousedown', this.onMouseDownBound);
    this.renderer.domElement.addEventListener('webglcontextlost', this.onContextLostBound);
    this.renderer.domElement.addEventListener('webglcontextrestored', this.onContextRestoredBound);
  }

  private initSync(): void {
    this.setupRendererAndScene();
    this.nightEnv = createNightHDRIEnvironment(this.renderer);
    this.scene.environment = this.nightEnv.envMap;
    this.nightEnv.starPoints.visible = false;
    this.scene.add(this.nightEnv.skyDome, this.nightEnv.moonGroup, this.nightEnv.starPoints);

    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createTextureLibrary(maxAniso);
    this.particles = new CampusParticleSystem(this.textures.particleGlow, this.textures.particleSteam);
    this.scene.add(this.particles.group);

    this.setupLighting();
    this.buildCampus();
    this.buildTeachers();
    this.buildPlayerRig();
    this.buildSeatedClassmates();
    this.buildFightArena();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }

    this.attachEventListeners();
    this.initialized = true;
    this.pushHudSnapshot(true);
    this.clock.start();
    this.scheduleNextTick();
  }

  /**
   * Staged async 3D initialization that yields frames between genuine build steps
   * so the loading bar reflects real-time progress.
   */
  public async initAsync(onProgress: (progress: LoadProgress) => void): Promise<boolean> {
    if (this.initialized) {
      onProgress({ percent: 100, stage: 'Ready', detail: 'Launching Hus Hus Hus !...' });
      return true;
    }

    const report = async (percent: number, stage: string, detail: string) => {
      if (this.disposed) return false;
      onProgress({ percent, stage, detail });
      await this.yieldFrame();
      return !this.disposed;
    };

    this.audio.unlock();
    if (!(await report(8, 'Initializing WebGL2 Engine', 'ACES tone mapping & shadow pipeline'))) return false;
    this.setupRendererAndScene();

    if (!(await report(20, 'Generating Daylight Sky', 'Sunny sky dome, clouds & realistic sunlight'))) return false;
    this.nightEnv = createNightHDRIEnvironment(this.renderer);
    this.scene.environment = this.nightEnv.envMap;
    this.nightEnv.starPoints.visible = false;
    this.scene.add(this.nightEnv.skyDome, this.nightEnv.moonGroup, this.nightEnv.starPoints);

    if (!(await report(36, 'Synthesizing PBR Textures', 'Albedo, normal, roughness & signs'))) return false;
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.textures = createTextureLibrary(maxAniso);

    if (!(await report(46, 'Booting GPU Particles', 'Ambient dust & schoolyard atmosphere'))) return false;
    this.particles = new CampusParticleSystem(this.textures.particleGlow, this.textures.particleSteam);
    this.scene.add(this.particles.group);

    if (!(await report(56, 'Configuring Lighting', 'Natural daylight sun shadows & indoor bounce light'))) return false;
    this.setupLighting();

    if (!(await report(70, 'Constructing School Building', 'Enclosed wings, Left & Right galis & planar mirror'))) return false;
    this.buildCampus();

    if (!(await report(80, 'Building Open World', 'Road grid, neighborhood blocks & school grounds'))) return false;
    onProgress({ percent: 84, stage: 'Loading 3D Kit Characters', detail: 'Preparing all six textured characters and animations' });
    await KitCharacterAvatar.preload(['arjun', 'ananya']);
    if (this.disposed) return false;

    if (!(await report(88, 'Deploying Faculty & Students', 'Classroom teachers, students & player rig'))) return false;
    this.buildTeachers();
    this.buildPlayerRig();
    this.buildSeatedClassmates();
    this.buildFightArena();

    if (!(await report(97, 'Compiling GPU Shaders', 'Warming volumetric cones & first frame'))) return false;
    this.applyGraphicsQuality(this.quality);
    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.attachEventListeners();
    this.initialized = true;
    this.updateTitleCamera();
    this.renderer.render(this.scene, this.camera);

    if (!(await report(100, 'Campus Ready', 'Opening Class 6-A & 1v1 Atrium Arena...'))) return false;
    this.pushHudSnapshot(true);
    this.clock.start();
    this.scheduleNextTick();
    return true;
  }

  private getTargetPixelRatio(q: GraphicsQuality): number {
    if (this.isSoftwareGl) return 1;
    const dpr = window.devicePixelRatio || 1;
    if (q === 'low') return 0.75;
    if (q === 'medium') return Math.min(dpr, 1.0);
    return Math.min(dpr, 2.0);
  }

  /** Switches graphics quality live with zero page reload or progress loss */
  public setGraphicsQuality(q: GraphicsQuality): void {
    this.quality = q;
    if (!this.initialized) return;
    this.applyGraphicsQuality(q);
  }

  private applyGraphicsQuality(q: GraphicsQuality): void {
    if (!this.renderer || !this.scene || !this.camera) return;

    this.renderer.setPixelRatio(this.getTargetPixelRatio(q));
    this.renderer.setSize(
      this.container.clientWidth || window.innerWidth,
      Math.max(1, this.container.clientHeight || window.innerHeight),
      false,
    );

    // Shadows: Off (Low) | 1024 (Medium) | 2048 (Max)
    const enableShadows = !this.isSoftwareGl && q !== 'low';
    this.renderer.shadowMap.enabled = enableShadows;
    this.playerAvatar?.setCastShadows(enableShadows);
    this.fightTeacherAvatar?.setCastShadows(enableShadows);
    this.teachers.forEach((teacher) => teacher.avatar?.setCastShadows(enableShadows));
    if (this.moonLight) {
      this.moonLight.castShadow = enableShadows;
      const targetSize = q === 'max' ? 2048 : 1024;
      if (this.moonLight.shadow.mapSize.width !== targetSize) {
        this.moonLight.shadow.mapSize.set(targetSize, targetSize);
        this.moonLight.shadow.map?.dispose();
        this.moonLight.shadow.map = null;
      }
    }
    this.renderer.shadowMap.needsUpdate = true;

    // Keep the full planar reflection in Max; use the fallback on lower quality settings.
    const useReflector = !this.isSoftwareGl && q === 'max';
    if (this.reflector) this.reflector.visible = useReflector;
    if (this.mirrorFallback) this.mirrorFallback.visible = !useReflector;

    // Volumetric light cones: Off on Low
    const showVolumetrics = q !== 'low';
    for (let i = 0; i < this.volumetricMeshes.length; i++) {
      this.volumetricMeshes[i].visible = showVolumetrics;
    }

    // Secondary point lights: trimmed on Low, boosted ambient fill so corridors stay crisp & bright!
    const showSecondary = q !== 'low';
    for (let i = 0; i < this.secondaryLights.length; i++) {
      this.secondaryLights[i].visible = showSecondary;
    }
    if (this.hemiLight) {
      this.hemiLight.intensity = q === 'low' ? 1.55 : 1.38;
    }

    // Fog & camera far plane distance tuning for faster culling on Low/Medium
    if (this.scene.fog instanceof THREE.FogExp2) {
      this.scene.fog.density = q === 'low' ? 0.0055 : q === 'medium' ? 0.0046 : 0.0042;
    }
    this.camera.far = q === 'low' ? 120 : q === 'medium' ? 155 : 185;
    this.camera.updateProjectionMatrix();

    // Particle detail level
    this.particles?.setQuality(q);
  }

  public setMuted(muted: boolean): void {
    this.audio.setMuted(muted);
    if (this.initialized) {
      this.pushHudSnapshot(true);
    }
  }

  private loadBestRecords(): void {
    try {
      const bt = localStorage.getItem(STORAGE_BEST_TIME);
      const bs = localStorage.getItem(STORAGE_BEST_SCORE);
      this.bestTimeSec = bt ? Number(bt) : null;
      this.bestScore = bs ? Number(bs) : 0;
    } catch {
      // ignore storage errors
    }
  }

  private saveBestRecords(timeSec: number, score: number): void {
    try {
      if (this.bestTimeSec === null || timeSec < this.bestTimeSec) {
        this.bestTimeSec = timeSec;
        localStorage.setItem(STORAGE_BEST_TIME, String(Math.round(timeSec * 10) / 10));
      }
      if (score > this.bestScore) {
        this.bestScore = score;
        localStorage.setItem(STORAGE_BEST_SCORE, String(score));
      }
    } catch {
      // ignore storage errors
    }
  }

  private setupLighting(): void {
    // Bright sunny sky / warm courtyard bounce hemisphere fill
    const hemi = new THREE.HemisphereLight(0xaad5ff, 0x8f8270, 1.38);
    hemi.position.set(0, 42, 0);
    this.hemiLight = hemi;
    this.scene.add(hemi);

    // Primary Sun directional key light (casts crisp soft natural daytime shadows across campus!)
    const moon = new THREE.DirectionalLight(0xfff4df, 2.55);
    moon.position.set(-26, 42, -28);
    moon.castShadow = !this.isSoftwareGl && this.quality !== 'low';
    const smSize = this.quality === 'max' ? 2048 : 1024;
    moon.shadow.mapSize.width = smSize;
    moon.shadow.mapSize.height = smSize;
    moon.shadow.camera.near = 2;
    moon.shadow.camera.far = 115;
    moon.shadow.camera.left = -36;
    moon.shadow.camera.right = 36;
    moon.shadow.camera.top = 36;
    moon.shadow.camera.bottom = -36;
    moon.shadow.bias = -0.00045;
    moon.shadow.normalBias = 0.03;
    this.moonLight = moon;
    this.scene.add(moon);

    // Soft cool blue sky counter-fill from the south side
    const warmRim = new THREE.DirectionalLight(0xd9ecff, 0.72);
    warmRim.position.set(22, 22, 36);
    this.scene.add(warmRim);

    // Balanced daylight-white indoor bounce lights (essential=always on; secondary=off in Low mode)
    const addRoomLight = (
      x: number,
      y: number,
      z: number,
      color: number,
      intensity: number,
      dist: number,
      essential = false,
    ) => {
      const l = new THREE.PointLight(color, intensity, dist, 1.45);
      l.position.set(x, y, z);
      this.scene.add(l);
      if (!essential) this.secondaryLights.push(l);
    };
    // Entrance Block (School Entrance, Principal Office, Fees Counter)
    addRoomLight(-14.2, 4.1, -23.0, 0xfff8ed, 14, 16, true); // Principal Office
    addRoomLight(-1.0, 4.1, -23.0, 0xf2f7ff, 15, 18, true); // School Entrance Foyer
    addRoomLight(12.2, 4.1, -23.0, 0xfff8ed, 14, 16, true); // Fees Counter

    // Main North Horizontal Corridor
    addRoomLight(-14.0, 4.1, -16.5, 0xf2f7ff, 13, 18, false);
    addRoomLight(0.0, 4.1, -16.5, 0xf2f7ff, 14, 18, false);
    addRoomLight(18.0, 4.1, -16.5, 0xf2f7ff, 13, 18, false);

    // Left Wing: Class 10 Corridor & Class 10-A / 10-B / 10-C
    addRoomLight(-30.5, 4.1, -8.5, 0xfff8ed, 14, 16, false); // Class 10-A
    addRoomLight(-30.5, 4.1, 2.5, 0xfff8ed, 18, 18, true); // Class 10-B (spawn!)
    addRoomLight(-30.5, 4.1, 13.5, 0xfff8ed, 14, 16, false); // Class 10-C
    addRoomLight(-23.0, 4.1, 2.5, 0xf2f7ff, 12, 18, true); // Class 10 Corridor

    // Right Wing: East Central Corridor & ALL 6 Class 12 Classrooms
    addRoomLight(24.2, 4.1, -8.5, 0xf2f7ff, 12, 18, false);
    addRoomLight(24.2, 4.1, 2.5, 0xf2f7ff, 14, 18, true);
    addRoomLight(24.2, 4.1, 13.5, 0xf2f7ff, 12, 18, false);
    addRoomLight(16.5, 4.1, -8.5, 0xfff8ed, 14, 16, false); // Class 12-D
    addRoomLight(16.5, 4.1, 2.5, 0xfff8ed, 16, 17, true); // Class 12-C
    addRoomLight(16.5, 4.1, 13.5, 0xfff8ed, 14, 16, false); // Class 12-A1
    addRoomLight(32.0, 4.1, -8.5, 0xfff8ed, 14, 16, false); // Class 12-B
    addRoomLight(32.0, 4.1, 2.5, 0xfff8ed, 14, 16, false); // Class 12-B1
    addRoomLight(32.0, 4.1, 13.5, 0xfff8ed, 14, 16, false); // Class 12-A

    // Central Open-Air Campus Courtyard (bright sunny bounce!)
    addRoomLight(-5.0, 6.2, 2.5, 0xfff8e6, 20, 30, true);

    // Bottom-Left Wing: Washroom Hallway + Boys Washroom + Girls Washroom
    addRoomLight(-22.5, 4.1, 21.5, 0xfff6e5, 13, 16, true);
    addRoomLight(-30.5, 4.1, 29.0, 0xe8f6ff, 13, 14, false); // Boys Washroom daylight-cool
    addRoomLight(-14.5, 4.1, 29.0, 0xfff0f5, 13, 14, false); // Girls Washroom soft daylight

    // North School Entrance Portico & Main Gate ambient daylight fill
    addRoomLight(0, 4.8, -28.0, 0xfff8ed, 14, 20, true);
    addRoomLight(0, 6.2, -40.0, 0xfff8ed, 14, 28, true);
  }

  private buildCampus(): void {
    // Extended sunlit green lawn surrounding the entire school campus (clean cutouts so ZERO green ever appears under indoor tiles or courtyard!)
    const lawnShape = new THREE.Shape();
    lawnShape.moveTo(-220, -220);
    lawnShape.lineTo(220, -220);
    lawnShape.lineTo(220, 220);
    lawnShape.lineTo(-220, 220);
    lawnShape.closePath();

    // Hole for main campus & building block (world x ∈ [-38.0, 38.0], z ∈ [-41.0, 34.4] -> shape y = -z)
    const campusHole = new THREE.Path();
    campusHole.moveTo(-38.0, -34.4);
    campusHole.lineTo(38.0, -34.4);
    campusHole.lineTo(38.0, 41.0);
    campusHole.lineTo(-38.0, 41.0);
    campusHole.closePath();
    lawnShape.holes.push(campusHole);

    const outerGround = new THREE.Mesh(
      new THREE.ShapeGeometry(lawnShape),
      new THREE.MeshStandardMaterial({ color: 0x3e7d3b, roughness: 0.9, metalness: 0.02 }),
    );
    outerGround.rotation.x = -Math.PI / 2;
    outerGround.position.y = -0.05;
    outerGround.receiveShadow = true;
    this.scene.add(outerGround);

    this.buildOpenWorldDistrict();

    // Polished Indoor Marble Checkerboard Floor Material (used strictly on indoor wings & corridors!)
    const indoorFloorMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.floorTile,
      normalMap: this.textures.floorTileNormal,
      normalScale: new THREE.Vector2(0.85, 0.85),
      roughnessMap: this.textures.floorTileRough,
      roughness: 0.72,
      metalness: 0.12,
      clearcoat: 0.55,
      clearcoatRoughness: 0.18,
    });
    const addFloorSlab = (x1: number, z1: number, x2: number, z2: number, mat: THREE.Material, y = 0.0) => {
      const m = new THREE.Mesh(new THREE.PlaneGeometry(x2 - x1, z2 - z1), mat);
      m.rotation.x = -Math.PI / 2;
      m.position.set((x1 + x2) * 0.5, y, (z1 + z2) * 0.5);
      m.receiveShadow = true;
      this.scene.add(m);
    };

    // Exact indoor floor slabs matching the user's floor plan
    addFloorSlab(-21.2, -27.2, 19.2, -19.0, indoorFloorMat); // School Entrance + Principal Office + Fees Counter
    addFloorSlab(-36.2, -19.0, 37.7, -14.0, indoorFloorMat); // Main North Horizontal Corridor
    addFloorSlab(-36.2, -14.0, -21.0, 19.0, indoorFloorMat); // Left Wing (Class 10-A/B/C + Left Corridor)
    addFloorSlab(11.0, -14.0, 37.7, 19.0, indoorFloorMat);   // Right Wing (Class 12-D/C/A1 + Corridor + 12-B/B1/A)
    addFloorSlab(-36.2, 19.0, -9.0, 24.0, indoorFloorMat);   // South-West Side Entrance Hallway

    // Tiled Washroom Floors (cool light-blue for Boys, soft rose-ceramic for Girls)
    addFloorSlab(-36.2, 24.0, -25.0, 34.2, new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.08 }));
    addFloorSlab(-20.0, 24.0, -9.0, 34.2, new THREE.MeshStandardMaterial({ color: 0xfce7f3, roughness: 0.35, metalness: 0.08 }));

    // The second storey follows the same classroom wings and corridor footprint.
    addFloorSlab(-21.2, -27.2, 19.2, -19.0, indoorFloorMat, UPPER_FLOOR_Y);
    addFloorSlab(-36.2, -19.0, 37.7, -14.0, indoorFloorMat, UPPER_FLOOR_Y);
    addFloorSlab(-36.2, -14.0, -21.0, 19.0, indoorFloorMat, UPPER_FLOOR_Y);
    addFloorSlab(11.0, -14.0, 37.7, 19.0, indoorFloorMat, UPPER_FLOOR_Y);
    addFloorSlab(-36.2, 19.0, -9.0, 24.0, indoorFloorMat, UPPER_FLOOR_Y);
    addFloorSlab(-36.2, 24.0, -25.0, 34.2, new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.35, metalness: 0.08 }), UPPER_FLOOR_Y);
    addFloorSlab(-20.0, 24.0, -9.0, 34.2, new THREE.MeshStandardMaterial({ color: 0xfce7f3, roughness: 0.35, metalness: 0.08 }), UPPER_FLOOR_Y);

    // Solid side ground apron for non-floor corners inside outer perimeter
    const courtyardMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.courtyard,
      normalMap: this.textures.courtyardNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: this.textures.courtyardRough,
      roughness: 0.8,
      metalness: 0.1,
      clearcoat: 0.65,
      clearcoatRoughness: 0.18,
    });
    // Outer South-East side open ground & side strips
    addFloorSlab(-9.0, 19.0, 38.0, 34.4, courtyardMat, -0.02);
    addFloorSlab(-38.0, -41.0, 38.0, -27.0, courtyardMat, -0.02);
    addFloorSlab(-38.0, -27.0, -36.0, 34.4, courtyardMat, -0.02);
    addFloorSlab(-25.0, 24.0, -20.0, 34.4, courtyardMat, -0.02);

    // Central Open-Air CAMPUS Courtyard (x: -21..11, z: -14..19) — crisp paved quadrangle!
    addFloorSlab(-21.0, -14.0, 11.0, 19.0, courtyardMat, 0.005);

    // Subtle planar mirror reflection in front of the North School Entrance (Max mode)
    const reflectGeo = new THREE.PlaneGeometry(24.0, 12.0);
    if (!this.isSoftwareGl) {
      this.reflector = new Reflector(reflectGeo, {
        clipBias: 0.003,
        textureWidth: 512,
        textureHeight: 512,
        color: 0x8ea4c2,
      });
      this.reflector.rotation.x = -Math.PI / 2;
      this.reflector.position.set(0, 0.004, -34.0);
      this.reflector.visible = this.quality === 'max';
      this.scene.add(this.reflector);
    }

    this.mirrorFallback = new THREE.Mesh(
      reflectGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x20324c,
        roughness: 0.08,
        metalness: 0.88,
        clearcoat: 1.0,
        envMapIntensity: 2.2,
      }),
    );
    this.mirrorFallback.rotation.x = -Math.PI / 2;
    this.mirrorFallback.position.set(0, 0.004, -34.0);
    this.mirrorFallback.visible = this.isSoftwareGl || this.quality !== 'max';
    this.scene.add(this.mirrorFallback);

    const courtFloor = new THREE.Mesh(
      new THREE.PlaneGeometry(24.4, 12.4),
      new THREE.MeshPhysicalMaterial({
        map: this.textures.courtyard,
        normalMap: this.textures.courtyardNormal,
        roughnessMap: this.textures.courtyardRough,
        roughness: 0.82,
        metalness: 0.14,
        transparent: true,
        opacity: 0.54,
        clearcoat: 0.85,
        clearcoatRoughness: 0.12,
      }),
    );
    courtFloor.rotation.x = -Math.PI / 2;
    courtFloor.position.set(0, 0.012, -34.0);
    courtFloor.receiveShadow = true;
    this.scene.add(courtFloor);

    // Subtle emissive markings inside Central CAMPUS Courtyard
    const lineMat = new THREE.MeshBasicMaterial({
      color: 0xff3b4d,
      transparent: true,
      opacity: 0.55,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    const courtBorder = new THREE.Mesh(new THREE.RingGeometry(11.6, 11.95, 64), lineMat);
    courtBorder.rotation.x = -Math.PI / 2;
    courtBorder.position.set(-5.0, 0.022, 2.5);
    this.scene.add(courtBorder);

    // Yellow escape guide arrows from School Entrance (z = -27) North to Main Gate (z = -41)
    const arrowMat = new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.72 });
    for (let z = -29.0; z >= -39.5; z -= 2.1) {
      const strip = new THREE.Mesh(new THREE.PlaneGeometry(0.45, 1.05), arrowMat);
      strip.rotation.x = -Math.PI / 2;
      strip.position.set(0, 0.026, z);
      this.scene.add(strip);
    }
    // Corridor floor guide strips
    const galiGuideMat = new THREE.MeshBasicMaterial({ color: 0xfacc15, transparent: true, opacity: 0.42 });
    [-16.0, -9.0, 9.0, 16.0].forEach((gx) => {
      const gStrip = new THREE.Mesh(new THREE.PlaneGeometry(1.1, 0.34), galiGuideMat);
      gStrip.rotation.x = -Math.PI / 2;
      gStrip.position.set(gx, 0.024, -16.5);
      this.scene.add(gStrip);
    });

    // === PAIRED PBR WALL MATERIALS ===
    const schoolWallMat = new THREE.MeshStandardMaterial({
      map: this.textures.schoolWall,
      normalMap: this.textures.schoolWallNormal,
      normalScale: new THREE.Vector2(1.0, 1.0),
      roughnessMap: this.textures.schoolWallRough,
      roughness: 1.0,
      metalness: 0.02,
    });
    const outerWallMat = new THREE.MeshStandardMaterial({
      map: this.textures.outerWall,
      normalMap: this.textures.outerWallNormal,
      roughnessMap: this.textures.outerWallRough,
      roughness: 1.0,
      metalness: 0.02,
    });
    const pillarMat = new THREE.MeshPhysicalMaterial({
      color: 0xd91e2a,
      roughness: 0.42,
      metalness: 0.08,
      clearcoat: 0.35,
    });
    const ironBarMat = new THREE.MeshPhysicalMaterial({
      color: 0x202731,
      roughness: 0.28,
      metalness: 0.9,
      clearcoat: 0.3,
    });
    const woodMat = new THREE.MeshPhysicalMaterial({
      map: this.textures.woodDesk,
      normalMap: this.textures.woodDeskNormal,
      roughnessMap: this.textures.woodDeskRough,
      roughness: 0.88,
      metalness: 0.04,
      clearcoat: 0.22,
    });

    // Collect vertical bar/spike transforms for GPU INSTANCING!
    const barMatrices: THREE.Matrix4[] = [];
    const spikeMatrices: THREE.Matrix4[] = [];

    MAP_WALLS.forEach((w) => {
      if (w.id.startsWith('city:')) return;
      if (w.kind === 'solid' || w.kind === 'pillar') {
        const isOuter = w.id.startsWith('outer-') || w.id.startsWith('south-');
        const mat = w.kind === 'pillar' ? pillarMat : isOuter ? outerWallMat : schoolWallMat;
        const mesh = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), mat);
        mesh.position.set(w.x, (w.y ?? 0) + w.h * 0.5, w.z);
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        this.scene.add(mesh);

        if (isOuter) {
          const cap = new THREE.Mesh(new THREE.BoxGeometry(w.w + 0.16, 0.22, w.d + 0.16), pillarMat);
          cap.position.set(w.x, w.h + 0.11, w.z);
          this.scene.add(cap);
        }
      } else if (w.kind === 'glass_wall') {
        const glassWall = createClassroomGlassWall(w.w, w.d, w.h);
        glassWall.position.set(w.x, w.y ?? 0, w.z);
        this.scene.add(glassWall);
      } else if (w.kind === 'open_window_wall') {
        const openWall = createOpenWindowWall(w.w, w.d, w.h, 3, w.shutterDir ?? -1);
        openWall.position.set(w.x, w.y ?? 0, w.z);
        this.scene.add(openWall);

        // Hang lightweight Verlet breeze curtains along the 3 open classroom windows!
        const curtainMat = new THREE.MeshPhysicalMaterial({
          color: 0xfef9ef,
          roughness: 0.78,
          sheen: 0.42,
          transparent: true,
          opacity: 0.88,
          side: THREE.DoubleSide,
        });
        const winLen = Math.max(w.w, w.d);
        const margin = 0.85;
        const pierW = 0.85;
        const bayW = Math.max(2.0, winLen - margin * 2 - pierW * 2) / 3;
        const dirIn = -(w.shutterDir ?? -1); // push curtain gently inward toward classroom
        for (let ci = 0; ci < 3; ci++) {
          const bayStart = -winLen * 0.5 + margin + ci * (bayW + pierW);
          const bayCenter = bayStart + bayW * 0.5;
          const curtain = new ClothSim({
            segX: 2,
            segY: 5,
            width: 0.52,
            height: 1.92,
            pinEdge: 'top',
            gravity: -7.8,
            damping: 0.96,
            iterations: 3,
            phase: ci * 1.4 + w.z * 0.25,
            windScale: 0.85,
            material: curtainMat,
          });
          // Offset along wall to side edge of window so outdoor view stays wide open
          curtain.mesh.position.set(
            w.x + dirIn * 0.42,
            3.35,
            w.z + bayCenter - bayW * 0.34,
          );
          curtain.mesh.rotation.y = Math.PI / 2;
          this.scene.add(curtain.mesh);
          this.curtainCloths.push({ sim: curtain, windDirX: 0.45, windDirZ: 1.15 * dirIn });
        }
      } else if (w.kind === 'bars' || w.kind === 'fence') {
        const isX = w.w >= w.d;
        const len = isX ? w.w : w.d;
        const count = Math.max(2, Math.floor(len / 0.36));

        [0.14, 1.5, w.h - 0.16].forEach((ry) => {
          const rail = new THREE.Mesh(
            new THREE.BoxGeometry(isX ? len : 0.1, 0.1, isX ? 0.1 : len),
            ironBarMat,
          );
          rail.position.set(w.x, ry, w.z);
          this.scene.add(rail);
        });

        for (let i = 0; i <= count; i++) {
          const t = -len * 0.5 + (i * len) / count;
          const bx = isX ? w.x + t : w.x;
          const bz = isX ? w.z : w.z + t;

          _dummy.position.set(bx, w.h * 0.5, bz);
          _dummy.rotation.set(0, 0, 0);
          _dummy.scale.set(1, w.h, 1);
          _dummy.updateMatrix();
          barMatrices.push(_dummy.matrix.clone());

          if (w.kind === 'fence') {
            _dummy.position.set(bx, w.h + 0.14, bz);
            _dummy.scale.set(1, 1, 1);
            _dummy.updateMatrix();
            spikeMatrices.push(_dummy.matrix.clone());
          }
        }
      } else if (w.kind === 'low_desk') {
        if (
          w.id.startsWith('bench-') ||
          w.id.startsWith('prin-bench-') ||
          w.id === 'campus-gate-sofa'
        ) {
          // Rendered explicitly with custom detailed 3D models
        } else {
          const desk = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), woodMat);
          desk.position.set(w.x, w.h * 0.5, w.z);
          desk.castShadow = true;
          desk.receiveShadow = true;
          this.scene.add(desk);

          const topLip = new THREE.Mesh(
            new THREE.BoxGeometry(w.w + 0.1, 0.09, w.d + 0.1),
            new THREE.MeshPhysicalMaterial({ color: 0x3b2314, roughness: 0.36, clearcoat: 0.4 }),
          );
          topLip.position.set(w.x, w.h + 0.02, w.z);
          this.scene.add(topLip);
        }
      } else if (w.kind === 'pc_desk') {
        const pc = createComputerDeskModel(this.textures);
        pc.position.set(w.x, 0, w.z);
        pc.rotation.y = -Math.PI / 2;
        this.scene.add(pc);
      } else if (w.kind === 'counter') {
        // Indoor Samosa Canteen glossy crimson & stainless steel counter
        const base = new THREE.Mesh(
          new THREE.BoxGeometry(w.w, w.h - 0.1, w.d),
          new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.48, clearcoat: 0.4 }),
        );
        base.position.set(w.x, (w.h - 0.1) * 0.5, w.z);
        base.castShadow = true;
        base.receiveShadow = true;
        this.scene.add(base);

        const steelTop = new THREE.Mesh(
          new THREE.BoxGeometry(w.w + 0.14, 0.1, w.d + 0.12),
          new THREE.MeshPhysicalMaterial({
            color: 0xe6ecf5,
            metalness: 0.94,
            roughness: 0.16,
            clearcoat: 0.7,
          }),
        );
        steelTop.position.set(w.x, w.h - 0.04, w.z);
        this.scene.add(steelTop);
      }
    });

    MAP_WALLS.forEach((w) => {
      if (
        w.id.startsWith('city:') ||
        w.kind === 'bars' ||
        w.kind === 'fence' ||
        w.kind === 'low_desk' ||
        w.kind === 'counter' ||
        w.kind === 'pc_desk' ||
        Math.abs(w.x) > 40 ||
        Math.abs(w.z) > 38
      ) return;

      const baseY = (w.y ?? 0) + UPPER_FLOOR_Y;
      if (w.kind === 'solid' || w.kind === 'pillar') {
        const isOuter = w.id.startsWith('outer-') || w.id.startsWith('south-');
        const mat = w.kind === 'pillar' ? pillarMat : isOuter ? outerWallMat : schoolWallMat;
        const upperWall = new THREE.Mesh(new THREE.BoxGeometry(w.w, w.h, w.d), mat);
        upperWall.position.set(w.x, baseY + w.h * 0.5, w.z);
        upperWall.castShadow = true;
        upperWall.receiveShadow = true;
        this.scene.add(upperWall);
      } else if (w.kind === 'glass_wall') {
        const upperGlass = createClassroomGlassWall(w.w, w.d, w.h);
        upperGlass.position.set(w.x, baseY, w.z);
        this.scene.add(upperGlass);
      } else if (w.kind === 'open_window_wall') {
        const upperWindow = createOpenWindowWall(w.w, w.d, w.h, 3, w.shutterDir ?? -1);
        upperWindow.position.set(w.x, baseY, w.z);
        this.scene.add(upperWindow);
      }
    });

    // Render all rotated 3-seater wooden school benches across every expanded classroom!
    CLASS_BENCHES.forEach((b) => {
      const bench = createBenchModel(this.textures, b.width);
      bench.position.set(b.x, 0, b.z);
      bench.rotation.y = b.rotY;
      this.scene.add(bench);

      const upperBench = createBenchModel(this.textures, b.width);
      upperBench.position.set(b.x, UPPER_FLOOR_Y, b.z);
      upperBench.rotation.y = b.rotY;
      this.scene.add(upperBench);
    });

    // === GPU INSTANCED IRON BARS & SPIKES ===
    if (barMatrices.length > 0) {
      const barGeo = new THREE.CylinderGeometry(0.032, 0.032, 1.0, 14);
      const barInst = new THREE.InstancedMesh(barGeo, ironBarMat, barMatrices.length);
      barMatrices.forEach((m, i) => barInst.setMatrixAt(i, m));
      barInst.instanceMatrix.needsUpdate = true;
      barInst.castShadow = true;
      barInst.computeBoundingSphere();
      this.scene.add(barInst);
    }
    if (spikeMatrices.length > 0) {
      const spikeGeo = new THREE.ConeGeometry(0.056, 0.28, 12);
      const spikeInst = new THREE.InstancedMesh(spikeGeo, ironBarMat, spikeMatrices.length);
      spikeMatrices.forEach((m, i) => spikeInst.setMatrixAt(i, m));
      spikeInst.instanceMatrix.needsUpdate = true;
      spikeInst.computeBoundingSphere();
      this.scene.add(spikeInst);
    }

    // === WING-BY-WING ROOF SLABS (leaving Central CAMPUS Courtyard OPEN-AIR under the moonlit sky!) ===
    const roofMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.84, side: THREE.DoubleSide });
    const addRoof = (x1: number, z1: number, x2: number, z2: number) => {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(x2 - x1, 0.28, z2 - z1), roofMat);
      slab.position.set((x1 + x2) * 0.5, WALL_HEIGHT + 0.14, (z1 + z2) * 0.5);
      slab.receiveShadow = true;
      this.scene.add(slab);
    };
    addRoof(-21.3, -27.3, 19.3, -19.0); // Entrance + Principal Office + Fees Counter
    addRoof(-36.4, -19.3, 37.9, -14.0); // Main North Horizontal Corridor
    addRoof(-36.4, -14.0, -21.0, 19.2); // Left Wing (Class 10-A/B/C + Left Corridor)
    addRoof(11.0, -14.0, 37.9, 19.3);   // Right Wing (Class 12 double wing + East Corridor)
    addRoof(-36.4, 19.0, -8.8, 34.3);   // South-West Wing (Side Entrance Hall + Boys & Girls Washrooms)
    const addUpperRoof = (x1: number, z1: number, x2: number, z2: number) => {
      const slab = new THREE.Mesh(new THREE.BoxGeometry(x2 - x1, 0.28, z2 - z1), roofMat);
      slab.position.set((x1 + x2) * 0.5, UPPER_FLOOR_Y + WALL_HEIGHT + 0.14, (z1 + z2) * 0.5);
      slab.receiveShadow = true;
      this.scene.add(slab);
    };
    addUpperRoof(-21.3, -27.3, 19.3, -19.0);
    addUpperRoof(-36.4, -19.3, 37.9, -14.0);
    addUpperRoof(-36.4, -14.0, -21.0, 19.2);
    addUpperRoof(11.0, -14.0, 37.9, 19.3);
    addUpperRoof(-36.4, 19.0, -8.8, 34.3);

    // Warm crisp classroom ceiling lights so every human face & Girls/Boys row is brightly lit!
    const roomLights: Array<[number, number, number]> = [
      [-30.5, -8.5, 18], [-30.5, 2.5, 22], [-30.5, 13.5, 18],
      [16.5, -8.5, 18], [16.5, 2.5, 20], [16.5, 13.5, 18],
      [32.0, -8.5, 18], [32.0, 2.5, 18], [32.0, 13.5, 18],
      [-14.2, -23.0, 16], [12.2, -23.0, 16],
    ];
    roomLights.forEach(([lx, lz, intensity]) => {
      const pl = new THREE.PointLight(0xfff5e4, intensity, 22, 1.4);
      pl.position.set(lx, WALL_HEIGHT - 0.5, lz);
      this.scene.add(pl);
      this.secondaryLights.push(pl);

      const upperLight = new THREE.PointLight(0xfff5e4, intensity * 0.72, 22, 1.4);
      upperLight.position.set(lx, UPPER_FLOOR_Y + WALL_HEIGHT - 0.5, lz);
      this.scene.add(upperLight);
      this.secondaryLights.push(upperLight);
    });

    // High-poly spinning ceiling fans in every classroom, office, corridor & washroom hall
    const fanPositions: Array<[number, number]> = [
      [-30.5, -8.5], [-30.5, 2.5], [-30.5, 13.5], // Class 10-A/B/C
      [16.5, -8.5], [16.5, 2.5], [16.5, 13.5],    // Class 12-D/C/A1
      [32.0, -8.5], [32.0, 2.5], [32.0, 13.5],    // Class 12-B/B1/A
      [-14.2, -23.0], [-1.0, -23.0], [12.2, -23.0], // Principal, Entrance Foyer, Fees Counter
      [-23.0, -16.5], [0.0, -16.5], [24.2, -16.5],  // North Corridor
      [-23.0, 2.5], [24.2, 2.5], [-22.5, 21.5],     // West, East & SW Hallway
    ];
    fanPositions.forEach(([fx, fz]) => {
      const fan = createCeilingFanModel();
      fan.group.position.set(fx, WALL_HEIGHT, fz);
      this.scene.add(fan.group);
      this.fans.push(fan.blades);

      const upperFan = createCeilingFanModel();
      upperFan.group.position.set(fx, UPPER_FLOOR_Y + WALL_HEIGHT, fz);
      this.scene.add(upperFan.group);
      this.fans.push(upperFan.blades);
    });

    const stairMat = new THREE.MeshPhysicalMaterial({ color: 0xb9c2cf, roughness: 0.38, metalness: 0.62 });
    const stairRailMat = new THREE.MeshPhysicalMaterial({ color: 0x374151, roughness: 0.28, metalness: 0.88 });
    FLOOR_STAIRS.forEach(({ x, z }) => {
      const stepCount = 16;
      const rise = UPPER_FLOOR_Y / stepCount;
      const tread = 0.55;
      for (let i = 0; i < stepCount; i++) {
        const step = new THREE.Mesh(new THREE.BoxGeometry(2.2, rise, tread), stairMat);
        step.position.set(x, (i + 0.5) * rise, z - ((stepCount - 1) * tread) / 2 + i * tread);
        step.castShadow = true;
        step.receiveShadow = true;
        this.scene.add(step);
      }
      for (const side of [-1, 1]) {
        for (let i = 0; i <= stepCount; i += 4) {
          const post = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.82, 0.075), stairRailMat);
          post.position.set(x + side * 1.08, i * rise + 0.48, z - ((stepCount - 1) * tread) / 2 + i * tread);
          this.scene.add(post);
        }
        const rail = new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.075, stepCount * tread), stairRailMat);
        rail.position.set(x + side * 1.08, UPPER_FLOOR_Y * 0.55 + 0.75, z);
        rail.rotation.x = -Math.atan2(UPPER_FLOOR_Y, stepCount * tread);
        this.scene.add(rail);
      }
    });

    // Washroom Sink Counters & Wall Mirrors (Boys & Girls Washrooms)
    const porcelainMat = new THREE.MeshPhysicalMaterial({ color: 0xf8fafc, roughness: 0.16, clearcoat: 0.85 });
    const mirrorMat = new THREE.MeshStandardMaterial({ color: 0x94a3b8, metalness: 0.96, roughness: 0.06 });
    const buildWashroomFixtures = (cx: number, accentHex: number) => {
      // Sink counter along North/side wall inside washroom
      const counter = new THREE.Mesh(new THREE.BoxGeometry(5.6, 0.82, 0.72), porcelainMat);
      counter.position.set(cx, 0.41, 27.6);
      this.scene.add(counter);
      const mirror = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 1.15), mirrorMat);
      mirror.position.set(cx, 1.65, 27.98);
      mirror.rotation.y = Math.PI;
      this.scene.add(mirror);
      // 3 washbasin bowls
      [-1.7, 0, 1.7].forEach((ox) => {
        const basin = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.22, 0.18, 16), porcelainMat);
        basin.position.set(cx + ox, 0.86, 27.58);
        this.scene.add(basin);
      });
      // Subtle colored wall trim stripe
      const stripe = new THREE.Mesh(
        new THREE.BoxGeometry(10.4, 0.22, 0.12),
        new THREE.MeshBasicMaterial({ color: accentHex }),
      );
      stripe.position.set(cx, 3.2, 33.62);
      this.scene.add(stripe);
    };
    buildWashroomFixtures(-30.5, 0x38bdf8); // Boys Washroom
    buildWashroomFixtures(-14.5, 0xf472b6); // Girls Washroom

    // Grand Central Portico over North School Entrance (facing North out to Main Gate!)
    const portico = createSchoolTowerPortico();
    portico.position.set(0, 0, -26.9);
    portico.rotation.y = Math.PI;
    this.scene.add(portico);

    // Soft warm daylight sunbeams pouring into the open-air Central CAMPUS Courtyard & North Yard
    const moonBeam1 = createVolumetricBeam(2.8, 8.6, 22.0, 0xfff1cc, 0.075, 32);
    moonBeam1.mesh.position.set(-7.5, 16.5, 2.5);
    moonBeam1.mesh.rotation.set(0.14, 0, -0.28);
    this.scene.add(moonBeam1.mesh);
    this.volumetricMats.push(moonBeam1.mat);
    this.volumetricMeshes.push(moonBeam1.mesh);

    const moonBeam2 = createVolumetricBeam(2.4, 6.8, 20.0, 0xfff1cc, 0.06, 28);
    moonBeam2.mesh.position.set(0.0, 17.5, -34.0);
    moonBeam2.mesh.rotation.set(-0.14, 0, 0.25);
    this.scene.add(moonBeam2.mesh);
    this.volumetricMats.push(moonBeam2.mat);
    this.volumetricMeshes.push(moonBeam2.mesh);

    // Campus lamp posts removed for bright natural daylight.

    // School Bus Fleet parked outside the North Main Gate
    const busPositions: Array<[number, number, number]> = [
      [-20.0, -49.0, Math.PI], [-15.0, -49.0, Math.PI], [-10.0, -49.0, Math.PI],
      [10.0, -49.0, Math.PI], [15.0, -49.0, Math.PI], [20.0, -49.0, Math.PI],
    ];
    busPositions.forEach(([bx, bz, ry]) => {
      const bus = createSchoolBus();
      bus.group.position.set(bx, 0, bz);
      bus.group.rotation.y = ry;
      this.scene.add(bus.group);
      bus.beamMats.forEach((m) => this.volumetricMats.push(m));
    });

    // Backlit Room Header Signs matching every single label in the user's floor plan!
    const addWallSign = (
      tex: THREE.CanvasTexture,
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      rotY: number,
      emissiveStrength = 0.55,
    ) => {
      const m = new THREE.Mesh(
        new THREE.PlaneGeometry(w, h),
        new THREE.MeshStandardMaterial({
          map: tex,
          emissive: 0xffffff,
          emissiveMap: tex,
          emissiveIntensity: emissiveStrength,
          roughness: 0.42,
        }),
      );
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      this.scene.add(m);
    };

    // Main School Entrance (North facade + inside lobby)
    addWallSign(this.textures.signSchoolEntrance, 0, 4.02, -27.45, 5.2, 0.92, Math.PI, 0.85);
    addWallSign(this.textures.signCampus, -5.0, 4.02, -13.68, 4.2, 0.82, Math.PI, 0.72);

    // Principal Office & Fees Counter
    addWallSign(this.textures.signPrincipal, -14.2, 4.02, -18.68, 3.6, 0.82, 0, 0.65);
    addWallSign(this.textures.signPrincipal, -14.2, 1.28, -23.5, 1.35, 0.34, 0, 0.45);
    addWallSign(this.textures.signFeesCounter, 12.8, 4.02, -18.68, 3.6, 0.82, 0, 0.75);
    addWallSign(this.textures.signFeesCounter, 5.18, 3.15, -22.5, 2.8, 0.68, -Math.PI / 2, 0.78);

    // Left Wing: Class 10-A, 10-B, 10-C (facing East into Class 10 Corridor)
    addWallSign(this.textures.signClass10A, -24.68, 4.0, -8.5, 3.0, 0.74, Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass10B, -24.68, 4.0, 2.5, 3.0, 0.74, Math.PI / 2, 0.68);
    addWallSign(this.textures.signClass10C, -24.68, 4.0, 13.5, 3.0, 0.74, Math.PI / 2, 0.58);

    // Right Wing Inner Column: Class 12-D, 12-C, 12-A1 (facing East into East Corridor)
    addWallSign(this.textures.signClass12D, 22.32, 4.0, -8.5, 3.0, 0.74, Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12C, 22.32, 4.0, 2.5, 3.0, 0.74, Math.PI / 2, 0.68);
    addWallSign(this.textures.signClass12A1, 22.32, 4.0, 13.5, 3.0, 0.74, Math.PI / 2, 0.58);

    // Right Wing Outer Column: Class 12-B, 12-B1, 12-A (facing West into East Corridor)
    addWallSign(this.textures.signClass12B, 26.18, 4.0, -8.5, 3.0, 0.74, -Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12B1, 26.18, 4.0, 2.5, 3.0, 0.74, -Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12A, 26.18, 4.0, 13.5, 3.0, 0.74, -Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass10A, -24.68, UPPER_FLOOR_Y + 4.0, -8.5, 3.0, 0.74, Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass10B, -24.68, UPPER_FLOOR_Y + 4.0, 2.5, 3.0, 0.74, Math.PI / 2, 0.68);
    addWallSign(this.textures.signClass10C, -24.68, UPPER_FLOOR_Y + 4.0, 13.5, 3.0, 0.74, Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12D, 22.32, UPPER_FLOOR_Y + 4.0, -8.5, 3.0, 0.74, Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12C, 22.32, UPPER_FLOOR_Y + 4.0, 2.5, 3.0, 0.74, Math.PI / 2, 0.68);
    addWallSign(this.textures.signClass12A1, 22.32, UPPER_FLOOR_Y + 4.0, 13.5, 3.0, 0.74, Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12B, 26.18, UPPER_FLOOR_Y + 4.0, -8.5, 3.0, 0.74, -Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12B1, 26.18, UPPER_FLOOR_Y + 4.0, 2.5, 3.0, 0.74, -Math.PI / 2, 0.58);
    addWallSign(this.textures.signClass12A, 26.18, UPPER_FLOOR_Y + 4.0, 13.5, 3.0, 0.74, -Math.PI / 2, 0.58);

    // Bottom-Left Wing: Boys Washroom & Girls Washroom (former Side Entrance board removed & walled off!)
    addWallSign(this.textures.signBoysWashroom, -30.1, 4.0, 23.68, 3.2, 0.74, Math.PI, 0.7);
    addWallSign(this.textures.signGirlsWashroom, -14.5, 4.0, 23.68, 3.2, 0.74, Math.PI, 0.7);

    // Whiteboards on the north wall face every seat on both classroom floors.
    [-14.0, -3.0, 8.0].forEach((zWall) => {
      addWallSign(this.textures.chalkboard, -30.2, 2.35, zWall + 0.30, 5.8, 2.35, 0, 0.24); // Class 10-A/B/C
      addWallSign(this.textures.chalkboard, 16.8, 2.35, zWall + 0.30, 5.8, 2.35, 0, 0.24);  // Class 12-D/C/A1
      addWallSign(this.textures.chalkboard, 31.6, 2.35, zWall + 0.30, 5.8, 2.35, 0, 0.24);  // Class 12-B/B1/A
      addWallSign(this.textures.chalkboard, -30.2, UPPER_FLOOR_Y + 2.35, zWall + 0.30, 5.8, 2.35, 0, 0.24);
      addWallSign(this.textures.chalkboard, 16.8, UPPER_FLOOR_Y + 2.35, zWall + 0.30, 5.8, 2.35, 0, 0.24);
      addWallSign(this.textures.chalkboard, 31.6, UPPER_FLOOR_Y + 2.35, zWall + 0.30, 5.8, 2.35, 0, 0.24);
    });
    // Floating corridor poster near Fees Counter removed to eliminate visual glitch.

    // Campus Gate signboard right above the single opening beside Principal Office (-5.0, -14.0)
    const cgCanvas = document.createElement('canvas');
    cgCanvas.width = 512;
    cgCanvas.height = 128;
    const cgCtx = cgCanvas.getContext('2d')!;
    cgCtx.fillStyle = '#7f1d1d';
    cgCtx.fillRect(0, 0, 512, 128);
    cgCtx.strokeStyle = '#f3c868';
    cgCtx.lineWidth = 8;
    cgCtx.strokeRect(8, 8, 496, 112);
    cgCtx.fillStyle = '#fef3c7';
    cgCtx.font = '800 54px "Barlow Condensed", sans-serif';
    cgCtx.textAlign = 'center';
    cgCtx.textBaseline = 'middle';
    cgCtx.fillText('CAMPUS GATE', 256, 66);
    const cgTex = new THREE.CanvasTexture(cgCanvas);
    cgTex.colorSpace = THREE.SRGBColorSpace;
    addWallSign(cgTex, -5.0, 4.35, -14.32, 3.8, 0.85, Math.PI, 0.72);
    addWallSign(cgTex, -5.0, 4.35, -13.68, 3.8, 0.85, 0, 0.72);

    // Interactive openable / closable doors & single Campus Gate
    this.doors = [];
    INTERACTIVE_DOORS.forEach((def) => {
      if (def.kind !== 'campus_gate') {
        const frame = createClassroomDoorFrame(def.width, def.height);
        frame.position.set(def.x, 0, def.z);
        frame.rotation.y = def.axis === 'z' ? Math.PI / 2 : 0;
        this.scene.add(frame);
      }
      const rig = def.classroomDoor
        ? createSingleLeafDoorModel(
            def.width,
            def.height,
            def.hingeSide,
            this.textures,
            def.label.replace(/ (Front|Back) Door$/, ''),
          )
        : createInteractiveDoorModel(def.width, def.height, def.kind, this.textures);
      rig.root.position.set(def.x, 0, def.z);
      rig.root.rotation.y = def.axis === 'z' ? Math.PI / 2 : 0;
      this.scene.add(rig.root);
      const isOpen = Boolean(def.defaultOpen);
      const openAmount = isOpen ? 1 : 0;
      const maxAngle = Math.PI * 0.54;
      rig.leftPivot.rotation.y = def.swingDir * maxAngle * openAmount;
      rig.rightPivot.rotation.y = -def.swingDir * maxAngle * openAmount;
      this.doors.push({
        def,
        leftPivot: rig.leftPivot,
        rightPivot: rig.rightPivot,
        isOpen,
        openAmount,
        floorLevel: 0,
      });
    });
    INTERACTIVE_DOORS.filter((def) => def.classroomDoor).forEach((def) => {
      const frame = createClassroomDoorFrame(def.width, def.height);
      frame.position.set(def.x, UPPER_FLOOR_Y, def.z);
      frame.rotation.y = def.axis === 'z' ? Math.PI / 2 : 0;
      this.scene.add(frame);

      const rig = createSingleLeafDoorModel(
        def.width,
        def.height,
        def.hingeSide,
        this.textures,
        def.label.replace(/ (Front|Back) Door$/, ''),
      );
      rig.root.position.set(def.x, UPPER_FLOOR_Y, def.z);
      rig.root.rotation.y = def.axis === 'z' ? Math.PI / 2 : 0;
      this.scene.add(rig.root);
      const openAmount = def.defaultOpen ? 1 : 0;
      const maxAngle = Math.PI * 0.54;
      rig.leftPivot.rotation.y = def.swingDir * maxAngle * openAmount;
      rig.rightPivot.rotation.y = -def.swingDir * maxAngle * openAmount;
      this.doors.push({
        def,
        leftPivot: rig.leftPivot,
        rightPivot: rig.rightPivot,
        isOpen: Boolean(def.defaultOpen),
        openAmount,
        floorLevel: 1,
      });
    });

    // Brushed-steel waiting benches along Principal Office outer corridor wall (facing South into North Corridor)
    const prinBenchPositions: Array<[number, number]> = [
      [-18.3, -18.42],
      [-10.1, -18.42],
    ];
    prinBenchPositions.forEach(([bx, bz]) => {
      const bench = createSteelWaitingBench();
      bench.position.set(bx, 0, bz);
      this.scene.add(bench);
    });

    // Plush reception sofa right beside the Campus Gate (backrest flush against camp-n-r, facing North)
    const campusSofa = createReceptionSofa();
    campusSofa.position.set(-0.9, 0, -14.74);
    campusSofa.rotation.y = Math.PI;
    this.scene.add(campusSofa);

    // High-poly Steel Almirah Lockers
    LOCKERS.forEach((l) => {
      const model = createLockerModel(this.textures);
      model.position.set(l.x, 0, l.z);
      model.rotation.y = l.rotY;
      this.scene.add(model);
    });

    // Main Escape Gate (at North yard edge z = -41.0, facing North!)
    const gate = createGateModel(this.textures);
    gate.root.position.set(GATE_POS.x, 0, GATE_POS.z);
    this.scene.add(gate.root);
    this.gateLeft = gate.leftDoor;
    this.gateRight = gate.rightDoor;
    this.gateLockGlow = gate.lockGlow;

    // Basketball Hoop & Flagpole right inside the open-air Central CAMPUS Courtyard!
    const hoop = createBasketballHoop();
    hoop.position.set(-18.8, 0, 2.5);
    hoop.rotation.y = Math.PI / 2;
    this.scene.add(hoop);

    const pole = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.085, 7.6, 16),
      new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, metalness: 0.92, roughness: 0.18 }),
    );
    pole.position.set(6.5, 3.8, -9.5);
    this.scene.add(pole);

    this.flagCloth = new ClothSim({
      segX: 10,
      segY: 5,
      width: 2.05,
      height: 1.18,
      pinEdge: 'left',
      gravity: -3.2,
      damping: 0.968,
      iterations: 4,
      phase: 0.6,
      windScale: 1.35,
      castShadow: this.quality !== 'low',
      material: new THREE.MeshPhysicalMaterial({
        color: 0xd91e2a,
        roughness: 0.62,
        sheen: 0.4,
        side: THREE.DoubleSide,
      }),
    });
    this.flagMesh = this.flagCloth.mesh;
    this.flagMesh.position.set(6.54, 6.95, -9.5);
    this.scene.add(this.flagMesh);

    // === GPU INSTANCED HIGH-POLY TREES & SHRUBS (strictly outside campus!) ===
    this.buildInstancedFoliage();
  }

  private buildOpenWorldDistrict(): void {
    const asphaltCanvas = document.createElement('canvas');
    asphaltCanvas.width = 512;
    asphaltCanvas.height = 512;
    const ctx = asphaltCanvas.getContext('2d');
    if (!ctx) throw new Error('Unable to create the road surface texture canvas.');
    ctx.fillStyle = '#34383d';
    ctx.fillRect(0, 0, 512, 512);

    let seed = 0x7a31d245;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let i = 0; i < 3600; i++) {
      const tone = random() > 0.52 ? 94 : 39;
      const alpha = 0.035 + random() * 0.13;
      ctx.fillStyle = `rgba(${tone}, ${tone + 3}, ${tone + 7}, ${alpha})`;
      const radius = 0.4 + random() * 2.2;
      ctx.beginPath();
      ctx.ellipse(random() * 512, random() * 512, radius * 1.7, radius, random() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let i = 0; i < 16; i++) {
      const x = random() * 512;
      const y = random() * 512;
      ctx.strokeStyle = 'rgba(20, 23, 27, 0.2)';
      ctx.lineWidth = 0.8 + random() * 1.2;
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + (random() - 0.5) * 36, y + 6 + random() * 22);
      ctx.stroke();
    }

    const asphalt = new THREE.CanvasTexture(asphaltCanvas);
    asphalt.colorSpace = THREE.SRGBColorSpace;
    asphalt.wrapS = THREE.RepeatWrapping;
    asphalt.wrapT = THREE.RepeatWrapping;
    asphalt.anisotropy = Math.min(8, this.renderer.capabilities.getMaxAnisotropy());
    const sidewalkMat = new THREE.MeshStandardMaterial({ color: 0x9a9b95, roughness: 0.94 });
    const yellowMat = new THREE.MeshBasicMaterial({ color: 0xf0c84b });
    const whiteMat = new THREE.MeshBasicMaterial({ color: 0xd7d8d1 });
    const markingGeometry = new THREE.BoxGeometry(2.8, 0.026, 0.14);
    const laneMatrices: THREE.Matrix4[] = [];
    const edgeMatrices: THREE.Matrix4[] = [];
    const dummy = new THREE.Object3D();

    const addGroundRect = (x: number, z: number, w: number, d: number, material: THREE.Material, y: number) => {
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d), material);
      mesh.rotation.x = -Math.PI / 2;
      mesh.position.set(x, y, z);
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    };

    for (const road of OPEN_WORLD_ROADS) {
      const dx = road.x2 - road.x1;
      const dz = road.z2 - road.z1;
      const length = Math.hypot(dx, dz);
      const ux = dx / length;
      const uz = dz / length;
      const isHorizontal = Math.abs(dx) >= Math.abs(dz);
      const w = isHorizontal ? length : road.width;
      const d = isHorizontal ? road.width : length;
      const map = asphalt.clone();
      map.repeat.set(w / 18, d / 18);
      map.needsUpdate = true;
      const roadMaterial = new THREE.MeshStandardMaterial({
        map,
        color: 0xffffff,
        roughness: 0.94,
        metalness: 0.02,
      });
      addGroundRect((road.x1 + road.x2) * 0.5, (road.z1 + road.z2) * 0.5, w, d, roadMaterial, -0.025);

      const sidewalkOffset = road.width * 0.5 + 1.25;
      const sideX = -uz * sidewalkOffset;
      const sideZ = ux * sidewalkOffset;
      for (const side of [-1, 1]) {
        addGroundRect(
          (road.x1 + road.x2) * 0.5 + sideX * side,
          (road.z1 + road.z2) * 0.5 + sideZ * side,
          isHorizontal ? length : 2.5,
          isHorizontal ? 2.5 : length,
          sidewalkMat,
          -0.03,
        );
      }

      const yaw = Math.atan2(ux, uz);
      for (let along = 6; along < length - 3; along += 10) {
        const x = road.x1 + ux * along;
        const z = road.z1 + uz * along;
        for (const lateral of [-0.16, 0.16]) {
          dummy.position.set(x - uz * lateral, -0.006, z + ux * lateral);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(1, 1, 1);
          dummy.updateMatrix();
          laneMatrices.push(dummy.matrix.clone());
        }
        for (const lateral of [-road.width * 0.27, road.width * 0.27]) {
          dummy.position.set(x - uz * lateral, -0.006, z + ux * lateral);
          dummy.rotation.set(0, yaw, 0);
          dummy.scale.set(0.62, 1, 1);
          dummy.updateMatrix();
          edgeMatrices.push(dummy.matrix.clone());
        }
      }
    }

    const addInstancedMarkings = (matrices: THREE.Matrix4[], material: THREE.Material) => {
      if (matrices.length === 0) return;
      const mesh = new THREE.InstancedMesh(markingGeometry, material, matrices.length);
      matrices.forEach((matrix, index) => mesh.setMatrixAt(index, matrix));
      mesh.instanceMatrix.needsUpdate = true;
      mesh.frustumCulled = false;
      this.scene.add(mesh);
    };
    addInstancedMarkings(laneMatrices, yellowMat);
    addInstancedMarkings(edgeMatrices, whiteMat);

    const zebraGeometry = new THREE.BoxGeometry(3.8, 0.03, 0.48);
    const zebra = new THREE.InstancedMesh(zebraGeometry, whiteMat, 8);
    for (let i = 0; i < 8; i++) {
      dummy.position.set(-4.4 + i * 1.25, -0.004, -43.0);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      zebra.setMatrixAt(i, dummy.matrix);
    }
    zebra.instanceMatrix.needsUpdate = true;
    this.scene.add(zebra);

    const buildingGeometry = new THREE.BoxGeometry(1, 1, 1);
    const buildingMaterial = new THREE.MeshStandardMaterial({
      map: this.textures.outerWall,
      roughness: 0.9,
      metalness: 0.01,
    });
    const buildings = new THREE.InstancedMesh(buildingGeometry, buildingMaterial, OPEN_WORLD_BUILDINGS.length);
    const roofs = new THREE.InstancedMesh(
      buildingGeometry,
      new THREE.MeshStandardMaterial({ color: 0x514b46, roughness: 0.94 }),
      OPEN_WORLD_BUILDINGS.length,
    );
    const doors = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1.15, 2.0, 0.08),
      new THREE.MeshStandardMaterial({ color: 0x5b3b2b, roughness: 0.74 }),
      OPEN_WORLD_BUILDINGS.length,
    );
    const windowMatrices: THREE.Matrix4[] = [];

    OPEN_WORLD_BUILDINGS.forEach((building, index) => {
      dummy.position.set(building.x, building.h * 0.5, building.z);
      dummy.rotation.set(0, 0, 0);
      dummy.scale.set(building.w, building.h, building.d);
      dummy.updateMatrix();
      buildings.setMatrixAt(index, dummy.matrix);
      _color.setHex(building.color);
      buildings.setColorAt(index, _color);

      dummy.position.set(building.x, building.h + 0.2, building.z);
      dummy.scale.set(building.w + 0.7, 0.38, building.d + 0.7);
      dummy.updateMatrix();
      roofs.setMatrixAt(index, dummy.matrix);

      dummy.position.set(building.x, 1.05, building.z + building.d * 0.5 + 0.06);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      doors.setMatrixAt(index, dummy.matrix);

      const floorCount = Math.max(1, Math.floor((building.h - 1) / 3.1));
      for (let floor = 0; floor < floorCount; floor++) {
        const y = 2.0 + floor * 2.7;
        if (y + 0.45 > building.h - 0.5) continue;
        for (const side of [-1, 1]) {
          for (const fraction of [-0.29, 0, 0.29]) {
            dummy.position.set(
              building.x + building.w * fraction,
              y,
              building.z + side * (building.d * 0.5 + 0.07),
            );
            dummy.rotation.set(0, side < 0 ? Math.PI : 0, 0);
            dummy.scale.set(1.2, 0.9, 0.07);
            dummy.updateMatrix();
            windowMatrices.push(dummy.matrix.clone());
          }
        }
      }
    });
    buildings.instanceMatrix.needsUpdate = true;
    roofs.instanceMatrix.needsUpdate = true;
    doors.instanceMatrix.needsUpdate = true;
    buildings.computeBoundingSphere();
    roofs.computeBoundingSphere();
    doors.computeBoundingSphere();
    const windows = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1),
      new THREE.MeshStandardMaterial({ color: 0x8db6c3, emissive: 0x263e48, roughness: 0.32, metalness: 0.16 }),
      windowMatrices.length,
    );
    windowMatrices.forEach((matrix, index) => windows.setMatrixAt(index, matrix));
    windows.instanceMatrix.needsUpdate = true;
    windows.computeBoundingSphere();
    for (const mesh of [buildings, roofs, doors, windows]) {
      mesh.castShadow = false;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
  }

  private buildInstancedFoliage(): void {
    const treePositions: Array<[number, number]> = [
      [-43, -44], [-30, -47], [-16, -48], [16, -48], [30, -47], [43, -44],
      [-44, -30], [-44, -14], [-44, 2], [-44, 18], [-44, 34],
      [44, -30], [44, -14], [44, 2], [44, 18], [44, 32],
      [-32, 41], [-16, 41], [0, 41], [16, 40], [32, 40],
      [-12, -62], [12, -62], [-12, -76], [12, -76],
    ];

    const trunkPts = [
      new THREE.Vector2(0.42, 0.0),
      new THREE.Vector2(0.28, 0.8),
      new THREE.Vector2(0.22, 2.2),
      new THREE.Vector2(0.16, 3.6),
    ];
    const trunkGeo = new THREE.LatheGeometry(trunkPts, 16);
    const trunkMat = new THREE.MeshStandardMaterial({ color: 0x3b2a1e, roughness: 0.92 });
    const trunkInst = new THREE.InstancedMesh(trunkGeo, trunkMat, treePositions.length);
    trunkInst.castShadow = true;

    const canopyGeo = new THREE.IcosahedronGeometry(1.55, 2);
    const canopyMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.84 });
    const canopyInst = new THREE.InstancedMesh(canopyGeo, canopyMat, treePositions.length * 3);
    canopyInst.castShadow = true;

    const palette = [0x1c4a27, 0x245a30, 0x183c20, 0x2b6232];
    treePositions.forEach(([tx, tz], i) => {
      const s = 0.88 + (i % 4) * 0.14;
      _dummy.position.set(tx, 0, tz);
      _dummy.rotation.set(0, i * 1.3, 0);
      _dummy.scale.set(s, s, s);
      _dummy.updateMatrix();
      trunkInst.setMatrixAt(i, _dummy.matrix);

      const offsets: Array<[number, number, number, number]> = [
        [0, 4.15 * s, 0, 1.15 * s],
        [0.95 * s, 3.45 * s, 0.45 * s, 0.86 * s],
        [-0.85 * s, 3.6 * s, -0.45 * s, 0.82 * s],
      ];
      offsets.forEach(([ox, oy, oz, cs], k) => {
        const idx = i * 3 + k;
        _dummy.position.set(tx + ox, oy, tz + oz);
        _dummy.rotation.set(i * 0.3, k * 1.2, i * 0.2);
        _dummy.scale.set(cs, cs * 0.92, cs);
        _dummy.updateMatrix();
        canopyInst.setMatrixAt(idx, _dummy.matrix);
        _color.setHex(palette[(i + k) % palette.length]);
        canopyInst.setColorAt(idx, _color);
      });
    });

    trunkInst.instanceMatrix.needsUpdate = true;
    canopyInst.instanceMatrix.needsUpdate = true;
    if (canopyInst.instanceColor) canopyInst.instanceColor.needsUpdate = true;
    trunkInst.computeBoundingSphere();
    canopyInst.computeBoundingSphere();
    this.scene.add(trunkInst, canopyInst);

    // GPU Instanced Shrubs strictly outside the entire campus perimeter (ZERO inside any room or courtyard!)
    const shrubCount = 150;
    const shrubGeo = new THREE.DodecahedronGeometry(0.45, 1);
    const shrubMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.86 });
    const shrubInst = new THREE.InstancedMesh(shrubGeo, shrubMat, shrubCount);

    for (let i = 0; i < shrubCount; i++) {
      const ang = (i * 2.39996) % (Math.PI * 2);
      let rad = 43.0 + (i % 15) * 1.65;
      let sx = Math.cos(ang) * rad;
      let sz = Math.sin(ang) * rad - 3.0;
      while (
        (Math.abs(sx) < 40.5 && sz > -43.5 && sz < 37.0) ||
        (Math.abs(sx) < 6.5 && sz < -38.0)
      ) {
        rad += 3.5;
        sx = Math.cos(ang) * rad;
        sz = Math.sin(ang) * rad - 3.0;
      }
      const sc = 0.65 + (i % 5) * 0.16;
      _dummy.position.set(sx, sc * 0.34, sz);
      _dummy.rotation.set(0, i * 0.8, 0);
      _dummy.scale.set(sc * 1.25, sc * 0.72, sc * 1.15);
      _dummy.updateMatrix();
      shrubInst.setMatrixAt(i, _dummy.matrix);
      _color.setHex(i % 3 === 0 ? 0x20522c : i % 3 === 1 ? 0x2c6638 : 0x184222);
      shrubInst.setColorAt(i, _color);
    }
    shrubInst.instanceMatrix.needsUpdate = true;
    if (shrubInst.instanceColor) shrubInst.instanceColor.needsUpdate = true;
    shrubInst.computeBoundingSphere();
    this.scene.add(shrubInst);

    const grassZones: Array<[number, number, number, number]> = [
      [-50, -40, -40, 35],
      [40, 50, -40, 35],
      [-38, 38, 38, 48],
      [-38, 38, -53, -44],
    ];
    const bladeCount = 1200;
    const positions: number[] = [];
    const colors: number[] = [];
    const phases: number[] = [];
    const indices: number[] = [];
    let seed = 0x4f1bbcdc;
    const random = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 0x100000000;
    };
    for (let i = 0; i < bladeCount; i++) {
      const zone = grassZones[i % grassZones.length];
      const x = zone[0] + random() * (zone[1] - zone[0]);
      const z = zone[2] + random() * (zone[3] - zone[2]);
      const width = 0.045 + random() * 0.055;
      const height = 0.2 + random() * 0.32;
      const lean = (random() - 0.5) * 0.16;
      const base = positions.length / 3;
      positions.push(
        x - width, 0.025, z,
        x + width, 0.025, z,
        x + lean, height, z,
        x + lean + width * 0.4, height * 0.48, z,
      );
      const shade = 0.72 + random() * 0.28;
      for (let vertex = 0; vertex < 4; vertex++) {
        colors.push(0.19 * shade, 0.53 * shade, 0.16 * shade);
        phases.push(random() * Math.PI * 2);
      }
      indices.push(base, base + 1, base + 2, base + 1, base + 3, base + 2);
    }

    const grassGeometry = new THREE.BufferGeometry();
    grassGeometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    grassGeometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
    grassGeometry.setAttribute('aGrassPhase', new THREE.Float32BufferAttribute(phases, 1));
    grassGeometry.setIndex(indices);
    grassGeometry.computeVertexNormals();
    const grassMaterial = new THREE.MeshStandardMaterial({
      color: 0xffffff,
      vertexColors: true,
      roughness: 1,
      side: THREE.DoubleSide,
    });
    grassMaterial.onBeforeCompile = (shader) => {
      shader.uniforms.uGrassTime = this.grassTimeUniform;
      shader.vertexShader = shader.vertexShader.replace(
        '#include <common>',
        '#include <common>\nuniform float uGrassTime;\nattribute float aGrassPhase;',
      );
      shader.vertexShader = shader.vertexShader.replace(
        '#include <begin_vertex>',
        '#include <begin_vertex>\ntransformed.x += sin(uGrassTime * 1.15 + aGrassPhase + position.y * 1.4) * position.y * 0.12;',
      );
    };
    grassMaterial.customProgramCacheKey = () => 'campus-grass-sway-v1';
    const grass = new THREE.Mesh(grassGeometry, grassMaterial);
    grass.frustumCulled = false;
    grass.castShadow = false;
    grass.receiveShadow = true;
    this.scene.add(grass);
  }

  private buildTeachers(): void {
    this.teachers.forEach((t) => {
      t.avatar?.dispose();
      this.scene.remove(t.rig.root);
    });
    this.teachers = [];

    const teachingTemplates = TEACHER_CONFIGS.filter((cfg) => cfg.duty === 'teach');
    const classroomTeachers = CLASSROOMS.flatMap((room, roomIndex) =>
      CLASSROOM_FLOOR_LEVELS.map((floorLevel) => {
        const template = teachingTemplates[roomIndex % teachingTemplates.length];
        return {
          ...template,
          id: `teacher-${room.id}-floor-${floorLevel + 1}`,
          name: `${template.name} · ${room.label}`,
          title: `Teaching · ${room.label}`,
          floorLevel,
          waypoints: [[room.x, room.z] as [number, number]],
        };
      }),
    );
    const configs = [
      ...TEACHER_CONFIGS.filter((cfg) => cfg.duty === 'round').map((cfg) => ({ ...cfg, floorLevel: 0 as const })),
      ...classroomTeachers,
    ];

    configs.forEach((cfg) => {
      const rig = createTeacherModel(
        cfg.role,
        this.textures.contactShadow,
        cfg.visionRange,
        cfg.visionAngleDeg,
      );
      rig.bodyRoot.visible = true;
      if (cfg.duty === 'teach') {
        rig.weaponPivot.clear();
        const marker = new THREE.Group();
        const barrel = new THREE.Mesh(
          new THREE.CylinderGeometry(0.018, 0.018, 0.34, 8),
          new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.42 }),
        );
        barrel.rotation.x = Math.PI / 2;
        barrel.position.set(0, -0.02, 0.16);
        const cap = new THREE.Mesh(
          new THREE.CylinderGeometry(0.02, 0.02, 0.05, 8),
          new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.48 }),
        );
        cap.rotation.x = Math.PI / 2;
        cap.position.set(0, -0.02, 0.36);
        marker.add(barrel, cap);
        rig.weaponPivot.add(marker);
      }
      const [sx, sz] = cfg.waypoints[0];
      const initYaw = cfg.teachYaw ?? 0;
      rig.root.position.set(sx, (cfg.floorLevel ?? 0) * UPPER_FLOOR_Y, sz);
      rig.root.rotation.y = initYaw;
      this.scene.add(rig.root);

      const teacher: RuntimeTeacher = {
        cfg,
        rig,
        avatar: null,
        x: sx,
        z: sz,
        yaw: initYaw,
        waypointIdx: 1 % cfg.waypoints.length,
        state: 'patrol',
        targetX: cfg.waypoints[1 % cfg.waypoints.length][0],
        targetZ: cfg.waypoints[1 % cfg.waypoints.length][1],
        stateTimer: 0,
        animationAccumulator: 0,
        walkCycle: Math.random() * 6,
        lastLineAt: -10,
        stuckTimer: 0,
        lastCheckX: sx,
        lastCheckZ: sz,
      };
      this.teachers.push(teacher);
    });
  }

  private setTeacherAvatarMotion(
    teacher: RuntimeTeacher,
    motion: KitAvatarMotion,
    dt = 0,
    timeScale = 1,
    inView = true,
  ): void {
    const useKitAvatar = Boolean(teacher.avatar);
    teacher.rig.bodyRoot.visible = !useKitAvatar;
    if (teacher.avatar) {
      teacher.avatar.root.visible = useKitAvatar;
      if (useKitAvatar) {
        teacher.avatar.setMotion(motion, timeScale);
        if (dt > 0) {
          teacher.animationAccumulator += dt;
          if (inView || teacher.animationAccumulator >= 0.1) {
            teacher.avatar.update(teacher.animationAccumulator);
            teacher.animationAccumulator = 0;
          }
        }
      }
    }
  }

  private buildPlayerRig(): void {
    this.avatarRequestId += 1;
    this.playerAvatar?.dispose();
    this.playerAvatar = null;
    if (this.playerRig) this.scene.remove(this.playerRig.root);
    const isFemale = this.playerGender === 'female';
    this.playerRig = createStudentModel(this.textures.contactShadow, {
      gender: this.playerGender,
      backpackColor: isFemale ? 0xdb2777 : 0xb91c1c,
      tieColor: 0x173b6d,
      ribbonColor: isFemale ? 0xf43f5e : 0x1d4ed8,
      hairStyle: isFemale ? 'ponytail' : 'short',
      scale: isFemale ? 0.94 : 0.96,
      withBackpack: true,
      castShadows: this.quality !== 'low',
      withDynamicCloth: true,
    });
    this.playerRig.bodyRoot.visible = false;
    this.playerRig.root.position.set(this.px, this.floorLevel * UPPER_FLOOR_Y, this.pz);
    this.playerRig.root.rotation.y = this.playerMeshYaw;
    this.playerRig.root.visible = this.cameraMode === 'third' || this.mode === 'fight';
    this.scene.add(this.playerRig.root);
    this.setPlayerAvatarMotion(
      this.mode === 'fight' ? kitMotionFor(this.fightPlayerAction) : this.seatedOn ? 'sit' : 'idle',
    );

    const requestId = this.avatarRequestId;
    const rig = this.playerRig;
    const avatarId = this.playerGender === 'male' ? 'arjun' : 'ananya';
    void KitCharacterAvatar.load(avatarId, !this.isSoftwareGl && this.quality !== 'low', 1, true)
      .then((avatar) => {
        if (this.disposed || requestId !== this.avatarRequestId || rig !== this.playerRig) {
          avatar.dispose();
          return;
        }
        this.playerAvatar = avatar;
        avatar.setCastShadows(!this.isSoftwareGl && this.quality !== 'low');
        rig.root.add(avatar.root);
        this.setPlayerAvatarMotion(this.playerAvatarMotion);
      })
      .catch((error: unknown) => {
        if (requestId === this.avatarRequestId) this.reportAvatarLoadFailure(avatarId, error);
      });
  }

  private setPlayerAvatarMotion(
    motion: KitAvatarMotion,
    dt = 0,
    timeScale = 1,
  ): void {
    this.playerAvatarMotion = motion;
    if (!this.playerRig) return;
    const useKitAvatar = Boolean(this.playerAvatar);
    this.playerRig.bodyRoot.visible = !useKitAvatar;
    if (this.playerAvatar) {
      this.playerAvatar.root.visible = useKitAvatar;
      if (useKitAvatar) {
        this.playerAvatar.setMotion(motion, timeScale);
        if (dt > 0) this.playerAvatar.update(dt);
      }
    }
  }

  private reportAvatarLoadFailure(avatarId: KitAvatarId, error: unknown): void {
    if (this.disposed || this.avatarLoadWarnings.has(avatarId)) return;
    this.avatarLoadWarnings.add(avatarId);
    console.error(`Unable to load the required ${avatarId} 3D Kit character model.`, error);
  }

  private buildSeatedClassmates(): void {
    this.seatedClassmates.forEach((c) => {
      c.avatar?.dispose();
      this.scene.remove(c.rig.root);
    });
    this.seatedClassmates = [];

    const skinPalette = [0xe4b18c, 0xd9a076, 0xc98d63, 0xe8ba97, 0xd0946a];
    const activities: SeatedClassmate['activity'][] = ['write', 'read', 'chat', 'raiseHand'];
    let idx = 0;

    for (const floorLevel of CLASSROOM_FLOOR_LEVELS) {
      for (const room of CLASSROOMS) {
        const roomSeats = this.seats.filter((seat) => seat.id.split('-')[2] === room.id);
        const assignments = [
          ...roomSeats.filter((seat) => seat.rowType === 'girls').slice(0, 3).map((seat) => ({ seat, gender: 'female' as const })),
          ...roomSeats.filter((seat) => seat.rowType === 'boys').slice(0, 3).map((seat) => ({ seat, gender: 'male' as const })),
        ];

        for (const { seat, gender } of assignments) {
          const isFemale = gender === 'female';
          const rig = createStudentModel(this.textures.contactShadow, {
            gender,
            skinTone: skinPalette[idx % skinPalette.length],
            ribbonColor: 0x173b6d,
            tieColor: 0x173b6d,
            hairStyle: isFemale ? (idx % 2 === 0 ? 'ponytail' : 'twin') : 'short',
            scale: isFemale ? 0.91 : 0.93,
            withBackpack: false,
            castShadows: false,
          });
          rig.bodyRoot.visible = true;
          rig.root.position.set(seat.x, floorLevel * UPPER_FLOOR_Y, seat.z);
          rig.root.rotation.y = seat.faceYaw;
          updateHumanoidAnimation(rig, {
            action: 'sit',
            cycle: 0,
            actionTime: 0,
            actionDur: 0,
            time: idx * 1.1,
            dt: 1,
          });
          this.scene.add(rig.root);
          this.seatedClassmates.push({
            seatId: seat.id,
            roomId: room.id,
            gender,
            floorLevel,
            homeFloorLevel: floorLevel,
            rig,
            phase: idx * 1.37,
            avatar: null,
            animationAccumulator: 0,
            lunchState: 'class',
            lunchPath: [],
            lunchWaypoint: 0,
            lunchDelay: 0,
            lunchWait: 0,
            activity: activities[idx % activities.length],
          });
          idx += 1;
        }
      }
    }
  }

  private buildFightArena(): void {
    if (this.fightArenaGroup) {
      this.scene.remove(this.fightArenaGroup);
    }
    const g = new THREE.Group();
    const { cx, cz, halfW, halfD } = FIGHT_ARENA;

    // Dramatic padded ring floor mat inside Central Atrium Hall
    const matGeo = new THREE.BoxGeometry(halfW * 2, 0.08, halfD * 2);
    const matMesh = new THREE.Mesh(
      matGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x151e2c,
        roughness: 0.48,
        metalness: 0.12,
        clearcoat: 0.35,
      }),
    );
    matMesh.position.set(cx, 0.04, cz);
    matMesh.receiveShadow = true;
    g.add(matMesh);

    // Glowing crimson center ring markings
    const ringOuter = new THREE.Mesh(
      new THREE.RingGeometry(2.6, 2.84, 48),
      new THREE.MeshBasicMaterial({ color: 0xd91e2a, transparent: true, opacity: 0.85, side: THREE.DoubleSide }),
    );
    ringOuter.rotation.x = -Math.PI / 2;
    ringOuter.position.set(cx, 0.095, cz);
    g.add(ringOuter);

    const ringInner = new THREE.Mesh(
      new THREE.RingGeometry(0.9, 1.05, 36),
      new THREE.MeshBasicMaterial({ color: 0xfde047, transparent: true, opacity: 0.72, side: THREE.DoubleSide }),
    );
    ringInner.rotation.x = -Math.PI / 2;
    ringInner.position.set(cx, 0.096, cz);
    g.add(ringInner);

    // 4 Corner Posts + taut arena ropes
    const postMat = new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.3, metalness: 0.55, clearcoat: 0.6 });
    const capMat = new THREE.MeshBasicMaterial({ color: 0xfde047 });
    const ropeMat = new THREE.MeshStandardMaterial({ color: 0xe2e8f0, emissive: 0xd91e2a, emissiveIntensity: 0.25, roughness: 0.5 });

    const corners: Array<[number, number]> = [
      [cx - halfW, cz - halfD],
      [cx + halfW, cz - halfD],
      [cx + halfW, cz + halfD],
      [cx - halfW, cz + halfD],
    ];
    corners.forEach(([px, pz]) => {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.13, 1.55, 16), postMat);
      post.position.set(px, 0.78, pz);
      post.castShadow = true;
      const cap = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 10), capMat);
      cap.position.set(px, 1.62, pz);
      g.add(post, cap);
    });

    [0.62, 1.15].forEach((ry) => {
      const rN = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, halfW * 2, 10), ropeMat);
      rN.rotation.z = Math.PI / 2;
      rN.position.set(cx, ry, cz - halfD);
      const rS = rN.clone();
      rS.position.z = cz + halfD;
      const rW = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, halfD * 2, 10), ropeMat);
      rW.rotation.x = Math.PI / 2;
      rW.position.set(cx - halfW, ry, cz);
      const rE = rW.clone();
      rE.position.x = cx + halfW;
      g.add(rN, rS, rW, rE);
    });

    // Dramatic overhead Arena Volumetric Spotlight Beam
    const spotCone = createVolumetricBeam(0.75, 4.4, 4.6, 0xffe4b5, 0.22, 28);
    spotCone.mesh.position.set(cx, 4.5, cz);
    g.add(spotCone.mesh);
    this.volumetricMats.push(spotCone.mat);
    this.volumetricMeshes.push(spotCone.mesh);

    const arenaLight = new THREE.PointLight(0xfff1d6, 26, 18, 1.25);
    arenaLight.position.set(cx, 4.1, cz);
    g.add(arenaLight);

    g.visible = this.mode === 'fight';
    this.fightArenaGroup = g;
    this.scene.add(g);
  }

  // Public API for React UI
  public setStudentName(name: string): void {
    const clean = name.trim().slice(0, 18);
    if (clean) {
      this.studentName = clean;
      if (this.initialized) this.pushHudSnapshot(true);
    }
  }

  public setPlayerGender(gender: CharacterGender): void {
    if (this.playerGender === gender) return;
    this.playerGender = gender;
    if (this.initialized) {
      this.buildPlayerRig();
      this.pushHudSnapshot(true);
    }
  }

  public setSpawnRoom(roomId: SpawnRoomId, respawnNow = false): void {
    this.spawnRoom = roomId;
    if (respawnNow && this.initialized && this.mode === 'escape') {
      const sp = getSpawnPoint(roomId);
      this.seatedOn = null;
      this.hiddenLocker = null;
      this.px = sp.x;
      this.pz = sp.z;
      this.floorLevel = 0;
      this.pyaw = sp.yaw;
      this.playerMeshYaw = sp.yaw + Math.PI;
      this.camSmoothPos.set(this.px, 2.45, this.pz + 3.2);
      this.camLookTarget.set(this.px, 1.35, this.pz);
      if (this.playerRig) {
        this.playerRig.root.visible = this.cameraMode === 'third';
        this.playerRig.root.position.set(this.px, 0, this.pz);
        this.playerRig.root.rotation.y = this.playerMeshYaw;
      }
      this.pushHudSnapshot(true);
    }
  }

  public setMode(mode: GameMode, opponentId?: FightOpponentId, studentName?: string): void {
    this.mode = mode;
    this.setPlayerAvatarMotion(
      mode === 'fight' ? kitMotionFor(this.fightPlayerAction) : this.seatedOn ? 'sit' : 'idle',
    );
    if (opponentId) this.fightOpponentId = opponentId;
    if (studentName?.trim()) this.studentName = studentName.trim().slice(0, 18);
    if (!this.initialized) return;
    if (
      this.phase === 'playing' ||
      this.phase === 'interrogation' ||
      this.phase === 'victory' ||
      this.phase === 'caught' ||
      this.phase === 'paused'
    ) {
      this.startGame(false);
    } else {
      this.applyModeVisibility();
      this.pushHudSnapshot(true);
    }
  }

  public setFightOpponent(id: FightOpponentId): void {
    this.fightOpponentId = id;
    if (this.initialized && this.mode === 'fight') {
      this.startFightMode();
      this.pushHudSnapshot(true);
    }
  }

  public toggleCameraMode(): void {
    if (this.mode === 'fight') return;
    this.cameraMode = this.cameraMode === 'third' ? 'first' : 'third';
    if (this.playerRig) {
      this.playerRig.root.visible = this.cameraMode === 'third' && !this.hiddenLocker;
    }
    this.showCaption(
      'CAMERA',
      this.cameraMode === 'third' ? '3rd-Person Perspective (V)' : '1st-Person Perspective (V)',
      'info',
    );
    this.pushHudSnapshot(true);
  }

  public triggerFightAction(action: 'jab' | 'heavy' | 'special' | 'dodge' | 'block', down = true): void {
    if (this.phase !== 'playing' || this.mode !== 'fight') return;
    this.audio.unlock();
    if (action === 'block') {
      this.fightBlocking = down && this.fightResult === 'fighting';
      return;
    }
    if (!down || this.fightResult !== 'fighting') return;
    if (action === 'jab') this.startPlayerFightAttack('jab');
    else if (action === 'heavy') this.startPlayerFightAttack('heavy');
    else if (action === 'special') this.startPlayerFightAttack('special');
    else if (action === 'dodge') this.startPlayerDodge();
  }

  private applyModeVisibility(): void {
    const isFight = this.mode === 'fight';
    if (this.fightArenaGroup) this.fightArenaGroup.visible = isFight;
    this.teachers.forEach((t) => {
      t.rig.root.visible = !isFight;
    });
    if (this.fightTeacherRig) {
      this.fightTeacherRig.root.visible = isFight;
    }
    if (this.playerRig) {
      this.playerRig.root.visible = isFight || (this.cameraMode === 'third' && !this.hiddenLocker);
    }
  }

  public startGame(lockPointer = true): void {
    this.audio.unlock();
    this.resetWorld();
    this.setVirtualMove(0, 0);
    this.virtualSprint = false;
    this.phase = 'playing';
    this.audio.playSchoolBell();

    if (this.mode === 'fight') {
      this.startFightMode();
      this.pushHudSnapshot(true);
      return;
    }

    this.applyModeVisibility();
    this.showCaption('FREE ROAM', 'Explore the school and neighborhood, talk to teachers, or take an optional task.', 'info');
    this.audio.speakHindi(
      'स्कूल और आसपास की जगह घूमो, टीचर्स से बात करो या कोई वैकल्पिक काम चुनो।',
      'School aur neighborhood explore karo, teachers se baat karo ya optional task lo.',
      'narrator',
      true,
    );
    this.pushHudSnapshot(true);
    if (lockPointer) {
      this.requestPointerLock();
    }
  }

  public restartGame(): void {
    this.startGame(this.mode === 'escape');
  }

  public resumeGame(): void {
    if (this.phase !== 'paused') return;
    this.audio.unlock();
    this.phase = 'playing';
    if (this.mode === 'escape') {
      this.requestPointerLock();
    }
    this.pushHudSnapshot(true);
  }

  public closeTeacherConversation(): void {
    if (!this.teacherConversation) return;
    this.teacherConversation = null;
    this.pushHudSnapshot(true);
    if (this.phase === 'playing' && this.mode === 'escape') this.requestPointerLock();
  }

  public acceptTeacherTask(): void {
    const conversation = this.teacherConversation;
    if (!conversation || conversation.taskState !== 'available') return;
    this.activeTask = {
      ...conversation.task,
      teacherName: conversation.teacherName,
      teacherRole: conversation.teacherRole,
    };
    this.showCaption('OPTIONAL TASK', `${conversation.task.title} — ${conversation.task.targetZone}`, 'info');
    this.closeTeacherConversation();
  }

  public challengeConversationTeacher(): void {
    const role = this.teacherConversation?.teacherRole;
    if (!role) return;
    this.teacherConversation = null;
    this.setMode('fight', role);
  }

  public pauseGame(): void {
    if (this.phase !== 'playing') return;
    this.phase = 'paused';
    this.keys.clear();
    this.setVirtualMove(0, 0);
    this.virtualSprint = false;
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.pushHudSnapshot(true);
  }

  public submitExcuse(excuseId: string): void {
    if (this.phase !== 'interrogation' || !this.interrogation) return;
    this.audio.unlock();
    const chosen = this.interrogation.options.find((o) => o.id === excuseId);
    if (!chosen) return;

    const teacher = this.caughtTeacherRef;
    const tName = this.interrogation.teacherName;
    const tRole = this.interrogation.teacherRole;

    // Reset teacher calmly back to teaching spot or next patrol waypoint
    if (teacher) {
      teacher.state = 'patrol';
      teacher.stateTimer = 0;
      teacher.lastLineAt = this.totalTime + 4.0;
      const wp = teacher.cfg.waypoints[teacher.waypointIdx] ?? teacher.cfg.waypoints[0];
      if (wp) {
        teacher.targetX = wp[0];
        teacher.targetZ = wp[1];
      }
      if (teacher.cfg.duty === 'round' && teacher.cfg.waypoints.length > 1) {
        teacher.waypointIdx = (teacher.waypointIdx + 1) % teacher.cfg.waypoints.length;
        const nextWp = teacher.cfg.waypoints[teacher.waypointIdx];
        teacher.targetX = nextWp[0];
        teacher.targetZ = nextWp[1];
      }
    }

    this.interrogation = null;
    this.caughtTeacherRef = null;
    this.keys.clear();

    if (chosen.isValid) {
      this.excusesPassed += 1;
      this.score += 50;
      this.catchGraceTimer = 6.5;
      this.damageFlash = 0;
      this.phase = 'playing';
      this.audio.playPickup('samosa');
      this.showCaption(`${tName.toUpperCase()} — MAAN GAYE! (+50)`, chosen.reply, 'win');
      this.audio.speakHindi(chosen.replyHi, chosen.reply, tRole, true);
      if (this.mode === 'escape') {
        this.requestPointerLock();
      }
    } else {
      this.strikes += 1;
      this.damageFlash = 0.85;
      this.shakeAmp = 0.8;
      this.audio.playVineBoom();

      if (this.strikes >= this.maxStrikes) {
        this.phase = 'caught';
        this.caughtBy = tRole;
        this.caughtByName = tName;
        this.caughtLine = `${chosen.reply} (3/3 wrong excuses — Principal Office!)`;
        setTimeout(() => this.audio.playSadTrombone(), 260);
        this.audio.speakHindi(
          `${chosen.replyHi} तीन गलत बहाने हो गए! अब सीधा डिटेंशन!`,
          this.caughtLine,
          tRole,
          true,
        );
      } else {
        // Return the student to their current spawn and let them try again.
        const sp = this.spawnRoom ? getSpawnPoint(this.spawnRoom) : PLAYER_SPAWN;
        this.seatedOn = null;
        this.hiddenLocker = null;
        this.px = sp.x;
        this.pz = sp.z;
        this.floorLevel = 0;
        this.pyaw = sp.yaw;
        this.playerMeshYaw = sp.yaw + Math.PI;
        this.camSmoothPos.set(this.px, 2.45, this.pz + 3.4);
        this.camLookTarget.set(this.px, 1.35, this.pz);
        if (this.playerRig) {
            this.playerRig.root.position.set(this.px, 0, this.pz);
          this.playerRig.root.rotation.y = this.playerMeshYaw;
          this.playerRig.root.visible = this.cameraMode === 'third';
        }
        this.catchGraceTimer = 4.5;
        this.phase = 'playing';
        this.showCaption(
          `CAUGHT LYING! (${this.strikes}/${this.maxStrikes})`,
          `${tName}: "${chosen.reply}" — Wapas school gate par bhej diya!`,
          'loss',
        );
        this.audio.speakHindi(chosen.replyHi, chosen.reply, tRole, true);
        if (this.mode === 'escape') {
          this.requestPointerLock();
        }
      }
    }
    this.pushHudSnapshot(true);
  }

  public toggleMute(): void {
    this.audio.unlock();
    this.audio.setMuted(!this.audio.isMuted());
    this.pushHudSnapshot(true);
  }

  public toggleVoices(): void {
    this.audio.unlock();
    this.audio.setVoicesEnabled(!this.audio.isVoicesEnabled());
    this.pushHudSnapshot(true);
  }

  public requestPointerLock(): void {
    try {
      const el = this.renderer?.domElement;
      if (!el || document.pointerLockElement === el || typeof el.requestPointerLock !== 'function') {
        return;
      }
      const res = el.requestPointerLock() as unknown as Promise<void> | undefined;
      if (res && typeof res.catch === 'function') {
        res.catch(() => {
          // Ignore NotAllowedError when invoked outside a live gesture or inside sandboxed iframes
        });
      }
    } catch {
      // Ignore in sandboxed iframes or unsupported browsers
    }
  }

  public setVirtualMove(x: number, z: number): void {
    this.rawVirtualMove.x = Number.isFinite(x) ? x : 0;
    this.rawVirtualMove.z = Number.isFinite(z) ? z : 0;
    const move = normalizeVirtualMove(
      this.rawVirtualMove.x,
      this.rawVirtualMove.z,
      this.movementSensitivity,
    );
    this.virtualMove.x = move.x;
    this.virtualMove.z = move.z;
  }

  public setMovementSensitivity(sensitivity: number): void {
    this.movementSensitivity = this.clampSensitivity(sensitivity);
    this.setVirtualMove(this.rawVirtualMove.x, this.rawVirtualMove.z);
  }

  public setLookSensitivity(sensitivity: number): void {
    this.lookSensitivity = this.clampSensitivity(sensitivity);
  }

  public startGyroscopeLook(): void {
    this.gyroBaseYaw = this.pyaw;
    this.gyroBasePitch = this.ppitch;
    this.gyroLookActive = true;
  }

  public stopGyroscopeLook(): void {
    this.gyroLookActive = false;
  }

  public recenterGyroscopeLook(): void {
    if (!this.gyroLookActive) return;
    this.gyroBaseYaw = this.pyaw;
    this.gyroBasePitch = this.ppitch;
  }

  public setGyroscopeLookAngles(yawOffset: number, pitchOffset: number): void {
    if (!this.gyroLookActive || this.phase !== 'playing') return;
    this.lastManualLookAt = this.totalTime;
    this.pyaw = this.gyroBaseYaw - yawOffset * this.lookSensitivity;
    this.ppitch = THREE.MathUtils.clamp(
      this.gyroBasePitch - pitchOffset * this.lookSensitivity,
      -0.75,
      0.75,
    );
  }

  private clampSensitivity(sensitivity: number): number {
    return Number.isFinite(sensitivity) ? THREE.MathUtils.clamp(sensitivity, 0.5, 2) : 1;
  }

  private applyManualLookDelta(
    dx: number,
    dy: number,
    yawScale: number,
    pitchScale: number,
    pitchLimit: number,
  ): void {
    const yawDelta = dx * yawScale * this.lookSensitivity;
    const pitchDelta = dy * pitchScale * this.lookSensitivity;
    this.pyaw -= yawDelta;
    this.ppitch = THREE.MathUtils.clamp(this.ppitch - pitchDelta, -pitchLimit, pitchLimit);
    if (this.gyroLookActive) {
      this.gyroBaseYaw -= yawDelta;
      this.gyroBasePitch = THREE.MathUtils.clamp(
        this.gyroBasePitch - pitchDelta,
        -pitchLimit,
        pitchLimit,
      );
    }
  }

  public setVirtualLookDelta(dx: number, dy: number): void {
    if (this.phase !== 'playing') return;
    this.lastManualLookAt = this.totalTime;
    this.applyManualLookDelta(dx, dy, 0.0055, 0.004, 0.75);
  }

  public triggerVirtualAction(action: 'crouch' | 'sprint' | 'interact', down = true): void {
    if (this.phase !== 'playing') return;
    if (action === 'crouch' && down) this.crouching = !this.crouching;
    if (action === 'sprint') this.virtualSprint = down;
    if (action === 'interact' && down) this.handleInteract();
  }

  public triggerMemeTestSound(): void {
    this.audio.unlock();
    const r = Math.random();
    if (r < 0.34) {
      this.audio.playVineBoom();
      this.showCaption('MEME SFX', 'VINE BOOM!', 'meme');
      this.audio.speakHindi('ओए रुक जाओ! क्लास बंक कर रहे हो क्या?', 'Oye ruk jao! Class bunk kar rahe ho?', 'coordinator', true);
    } else if (r < 0.67) {
      this.audio.playWhistle();
      this.showCaption('UMAKANT SIR', 'WHISTLE! Ground ke 10 round lagao!', 'meme');
      this.audio.speakHindi('ओए भागो मत! ग्राउंड के दस चक्कर लगाओ!', 'Oye bhago mat! Ground ke das chakkar lagao!', 'sports', true);
    } else {
      this.audio.playMetalPipe();
      this.showCaption('METAL PIPE SFX', 'Sound test only — no items are needed in Free Roam.', 'meme');
      this.audio.speakHindi('कैंटीन के अंदर बर्तन किसने गिरा दिया?', 'Canteen ke andar bartan kisne gira diya?', 'canteen', true);
    }
  }

  private resetWorld(): void {
    const sp = this.spawnRoom ? getSpawnPoint(this.spawnRoom) : PLAYER_SPAWN;
    this.px = sp.x;
    this.pz = sp.z;
    this.floorLevel = 0;
    this.pyaw = sp.yaw;
    this.playerMeshYaw = sp.yaw + Math.PI;
    this.ppitch = 0;
    this.camHeight = 1.65;
    this.camSmoothPos.set(this.px, 2.45, this.pz + 3.4);
    this.camLookTarget.set(this.px, 1.35, this.pz);
    this.stamina = 100;
    this.noiseLevel = 0;
    this.elapsedSec = 0;
    this.score = 0;
    this.teacherConversation = null;
    this.activeTask = null;
    this.completedTeacherTasks.clear();
    this.crouching = false;
    this.sprinting = false;
    this.seatedOn = null;
    this.hiddenLocker = null;
    this.walkAnimCycle = 0;
    this.hitstopTimer = 0;
    this.gateOpen = false;
    this.gateOpenAmount = 0;
    this.gateLeft.rotation.y = 0;
    this.gateRight.rotation.y = 0;
    const lgMat = this.gateLockGlow.material as THREE.MeshStandardMaterial;
    lgMat.color.setHex(0xef4444);
    lgMat.emissive.setHex(0xdc2626);
    this.doors.forEach((d) => {
      d.isOpen = Boolean(d.def.defaultOpen);
      d.openAmount = d.isOpen ? 1 : 0;
      const maxAngle = Math.PI * 0.54;
      d.leftPivot.rotation.y = d.def.swingDir * maxAngle * d.openAmount;
      d.rightPivot.rotation.y = -d.def.swingDir * maxAngle * d.openAmount;
    });
    this.caughtBy = null;
    this.caughtByName = '';
    this.caughtLine = '';
    this.interrogation = null;
    this.caughtTeacherRef = null;
    this.catchGraceTimer = 2.0;
    this.excusesPassed = 0;
    this.strikes = 0;
    this.discoveredZones = new Set<string>();
    const startZone = normalizeExploreZone(getZoneLabel(this.px, this.pz));
    if (EXPLORE_ZONES.includes(startZone)) {
      this.discoveredZones.add(startZone);
    }
    this.shakeAmp = 0;
    this.damageFlash = 0;
    this.bellTimer = SCHOOL_BELL_INTERVAL;
    this.schoolBellCount = 0;
    for (const classmate of this.seatedClassmates) {
      const seat = this.seats.find((entry) => entry.id === classmate.seatId);
      if (!seat) continue;
      classmate.rig.root.position.set(seat.x, 0, seat.z);
      classmate.rig.root.rotation.y = seat.faceYaw;
      classmate.lunchState = 'class';
      classmate.lunchPath = [];
      classmate.lunchWaypoint = 0;
      classmate.lunchDelay = 0;
      classmate.lunchWait = 0;
      classmate.avatar?.setMotion('sit', 1);
    }
    this.keys.clear();
    this.fightBlocking = false;
    this.fightPopups = [];

    this.soundRings.forEach((r) => {
      this.scene.remove(r.mesh);
      r.mesh.geometry.dispose();
      r.mat.dispose();
    });
    this.soundRings = [];
    this.slashEffects.forEach((s) => {
      this.scene.remove(s.mesh);
      s.mesh.geometry.dispose();
      s.mat.dispose();
    });
    this.slashEffects = [];

    this.fightAvatarRequestId += 1;
    this.fightTeacherAvatar?.dispose();
    this.fightTeacherAvatar = null;
    if (this.fightTeacherRig) {
      this.scene.remove(this.fightTeacherRig.root);
      this.fightTeacherRig = null;
    }

    this.buildTeachers();
    if (this.playerRig) {
      this.playerRig.root.position.set(this.px, this.floorLevel * UPPER_FLOOR_Y, this.pz);
      this.playerRig.root.rotation.y = this.playerMeshYaw;
      this.playerRig.root.visible = this.cameraMode === 'third' || this.mode === 'fight';
    }
  }

  private showCaption(speaker: string, text: string, tone: MemeCaption['tone']): void {
    this.caption = { id: this.captionSeq++, speaker, text, tone };
    this.captionTimer = 3.4;
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = Math.max(1, this.container.clientHeight || window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    const code = e.code;
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'Space'].includes(code)) {
      e.preventDefault();
    }
    this.keys.add(code);

    if (code === 'Escape' && this.teacherConversation) {
      this.closeTeacherConversation();
      return;
    }

    if (code === 'Escape' || code === 'KeyP') {
      if (this.phase === 'playing') this.pauseGame();
      else if (this.phase === 'paused') this.resumeGame();
      return;
    }

    if (this.phase !== 'playing') return;

    if (code === 'KeyM') {
      this.toggleMute();
      return;
    }

    if (this.mode === 'fight') {
      if (this.fightResult !== 'fighting') return;
      if (code === 'KeyJ') this.startPlayerFightAttack('jab');
      else if (code === 'KeyK') this.startPlayerFightAttack('heavy');
      else if (code === 'KeyL' || code === 'KeyQ') this.startPlayerFightAttack('special');
      else if (code === 'Space') this.startPlayerDodge();
      else if (code === 'KeyH' || code === 'ShiftLeft' || code === 'ShiftRight') {
        this.fightBlocking = true;
      }
      return;
    }

    if (code === 'KeyC' || code === 'ControlLeft') {
      if (this.seatedOn) this.standUpFromSeat();
      this.crouching = !this.crouching;
    } else if (code === 'KeyE') {
      this.handleInteract();
    } else if (code === 'KeyV') {
      this.toggleCameraMode();
    }
  }

  private handleKeyUp(e: KeyboardEvent): void {
    this.keys.delete(e.code);
    if (this.mode === 'fight' && (e.code === 'KeyH' || e.code === 'ShiftLeft' || e.code === 'ShiftRight')) {
      this.fightBlocking = false;
    }
  }

  private handleMouseDown(e: MouseEvent): void {
    if (this.phase !== 'playing') return;
    this.audio.unlock();
    if (this.mode === 'fight') {
      if (this.fightResult !== 'fighting') return;
      if (e.button === 0) this.startPlayerFightAttack('jab');
      else if (e.button === 2) this.startPlayerFightAttack('heavy');
      return;
    }
    if (document.pointerLockElement !== this.renderer.domElement) {
      this.isDraggingLook = true;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.requestPointerLock();
    }
  }

  private handleMouseUp(): void {
    this.isDraggingLook = false;
  }

  private handleMouseMove(e: MouseEvent): void {
    if (this.phase !== 'playing') return;
    if (this.pointerLocked) {
      this.lastManualLookAt = this.totalTime;
      this.applyManualLookDelta(e.movementX, e.movementY, 0.0024, 0.0021, 0.72);
    } else if (this.isDraggingLook) {
      this.lastManualLookAt = this.totalTime;
      const dx = e.clientX - this.lastDragX;
      const dy = e.clientY - this.lastDragY;
      this.lastDragX = e.clientX;
      this.lastDragY = e.clientY;
      this.applyManualLookDelta(dx, dy, 0.0045, 0.0038, 0.72);
    }
  }

  private handlePointerLockChange(): void {
    this.pointerLocked = document.pointerLockElement === this.renderer.domElement;
    this.pushHudSnapshot(true);
  }

  private getNearestLocker(maxDist = 2.1): LockerDef | null {
    if (this.floorLevel !== 0) return null;
    let best: LockerDef | null = null;
    let bestD = maxDist;
    for (const l of this.lockers) {
      const d = Math.hypot(this.px - l.x, this.pz - l.z);
      if (d < bestD) {
        bestD = d;
        best = l;
      }
    }
    return best;
  }

  private getNearestSeat(maxDist = 2.05): SeatDef | null {
    let best: SeatDef | null = null;
    let bestD = maxDist;
    for (const s of this.seats) {
      // Skip seats occupied by classmate NPCs
      const occupied = this.seatedClassmates.some(
        (c) => c.floorLevel === this.floorLevel && c.seatId === s.id,
      );
      if (occupied) continue;
      const d = Math.hypot(this.px - s.x, this.pz - s.z);
      if (d < bestD) {
        bestD = d;
        best = s;
      }
    }
    return best;
  }

  private getNearestDoor(maxDist: number): RuntimeDoor | null {
    let best: RuntimeDoor | null = null;
    let bestD = maxDist;
    for (const d of this.doors) {
      if (d.floorLevel !== this.floorLevel) continue;
      const dist = Math.hypot(this.px - d.def.x, this.pz - d.def.z);
      if (dist < bestD) {
        bestD = dist;
        best = d;
      }
    }
    return best;
  }

  private resolveDoorCollisions(x: number, z: number, radius: number): { x: number; z: number } {
    let nx = x;
    let nz = z;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.floorLevel !== this.floorLevel) continue;
      if (d.openAmount >= 0.45) continue;
      const halfX = d.def.axis === 'x' ? d.def.width * 0.5 : 0.16;
      const halfZ = d.def.axis === 'z' ? d.def.width * 0.5 : 0.16;
      const minX = d.def.x - halfX;
      const maxX = d.def.x + halfX;
      const minZ = d.def.z - halfZ;
      const maxZ = d.def.z + halfZ;
      const closestX = Math.max(minX, Math.min(nx, maxX));
      const closestZ = Math.max(minZ, Math.min(nz, maxZ));
      const dx = nx - closestX;
      const dz = nz - closestZ;
      const distSq = dx * dx + dz * dz;
      if (distSq < radius * radius) {
        if (distSq > 0.00001) {
          const dist = Math.sqrt(distSq);
          const push = radius - dist;
          nx += (dx / dist) * push;
          nz += (dz / dist) * push;
        } else if (d.def.axis === 'x') {
          nz = d.def.z + (nz >= d.def.z ? halfZ + radius : -(halfZ + radius));
        } else {
          nx = d.def.x + (nx >= d.def.x ? halfX + radius : -(halfX + radius));
        }
      }
    }
    return { x: nx, z: nz };
  }

  private hasDoorLineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
    if (!hasLineOfSight(ax, az, bx, bz)) return false;
    const dx = bx - ax;
    const dz = bz - az;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      if (d.floorLevel !== this.floorLevel) continue;
      if (d.openAmount >= 0.45) continue;
      const halfX = d.def.axis === 'x' ? d.def.width * 0.5 : 0.14;
      const halfZ = d.def.axis === 'z' ? d.def.width * 0.5 : 0.14;
      const minX = d.def.x - halfX;
      const maxX = d.def.x + halfX;
      const minZ = d.def.z - halfZ;
      const maxZ = d.def.z + halfZ;
      let tmin = 0;
      let tmax = 1;
      if (Math.abs(dx) < 1e-6) {
        if (ax < minX || ax > maxX) continue;
      } else {
        const inv = 1 / dx;
        let t1 = (minX - ax) * inv;
        let t2 = (maxX - ax) * inv;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (Math.abs(dz) < 1e-6) {
        if (az < minZ || az > maxZ) continue;
      } else {
        const inv = 1 / dz;
        let t1 = (minZ - az) * inv;
        let t2 = (maxZ - az) * inv;
        if (t1 > t2) [t1, t2] = [t2, t1];
        tmin = Math.max(tmin, t1);
        tmax = Math.min(tmax, t2);
        if (tmin > tmax) continue;
      }
      if (tmin <= tmax && tmax >= 0 && tmin <= 1) return false;
    }
    return true;
  }

  private standUpFromSeat(): void {
    if (!this.seatedOn) return;
    this.px = this.preSitPos.x;
    this.pz = this.preSitPos.z;
    this.seatedOn = null;
    this.audio.playFootstep(false, true);
  }

  private handleInteract(): void {
    if (this.teacherConversation) {
      this.closeTeacherConversation();
      return;
    }

    if (this.hiddenLocker) {
      this.px = this.preHidePos.x;
      this.pz = this.preHidePos.z;
      this.hiddenLocker = null;
      if (this.playerRig) this.playerRig.root.visible = this.cameraMode === 'third';
      this.audio.playLockerToggle();
      this.showCaption('STEALTH', 'Left the Steel Almirah!', 'info');
      return;
    }

    if (this.seatedOn) {
      this.standUpFromSeat();
      this.showCaption('CLASSROOM', 'Stood up from the bench.', 'info');
      return;
    }

    const nextFloor = getFloorChangeAtStairs(this.px, this.pz, this.floorLevel);
    if (nextFloor !== null) {
      this.floorLevel = nextFloor;
      const floorY = this.floorLevel * UPPER_FLOOR_Y;
      if (this.playerRig) this.playerRig.root.position.y = floorY;
      this.camSmoothPos.y = floorY + 2.45;
      this.camLookTarget.y = floorY + 1.35;
      this.showCaption(
        this.floorLevel === 0 ? 'GROUND FLOOR' : 'FIRST FLOOR',
        this.floorLevel === 0 ? 'You are back on the ground floor.' : 'You are on the classroom floor above.',
        'info',
      );
      this.pushHudSnapshot(true);
      return;
    }

    const nearbyTeacher = this.getNearestTeacher(3.2);
    if (nearbyTeacher && this.hasDoorLineOfSight(this.px, this.pz, nearbyTeacher.x, nearbyTeacher.z)) {
      this.openTeacherConversation(nearbyTeacher);
      return;
    }

    const door = this.getNearestDoor(2.9);
    if (door) {
      door.isOpen = !door.isOpen;
      this.audio.playLockerToggle();
      // If closing while player overlaps doorway seam, nudge player gently clear perpendicular to door
      if (!door.isOpen) {
        if (door.def.axis === 'x' && Math.abs(this.pz - door.def.z) < 0.65 && Math.abs(this.px - door.def.x) < door.def.width * 0.5) {
          this.pz = door.def.z + (this.pz >= door.def.z ? 0.72 : -0.72);
        } else if (door.def.axis === 'z' && Math.abs(this.px - door.def.x) < 0.65 && Math.abs(this.pz - door.def.z) < door.def.width * 0.5) {
          this.px = door.def.x + (this.px >= door.def.x ? 0.72 : -0.72);
        }
      }
      this.showCaption(
        door.def.label.toUpperCase(),
        door.isOpen ? 'Door opened!' : 'Door closed — safe cover from roaming teachers!',
        'info',
      );
      return;
    }

    const gateDist = Math.hypot(this.px - GATE_POS.x, this.pz - GATE_POS.z);
    if (gateDist < 3.4) {
      this.gateOpen = !this.gateOpen;
      const lockMaterial = this.gateLockGlow.material as THREE.MeshStandardMaterial;
      lockMaterial.color.setHex(this.gateOpen ? 0x22c55e : 0xef4444);
      lockMaterial.emissive.setHex(this.gateOpen ? 0x16a34a : 0xdc2626);
      this.audio.playLockerToggle();
      this.showCaption(
        'SCHOOL ENTRANCE',
        this.gateOpen ? 'Steel gate opened. Welcome to school!' : 'Steel gate closed.',
        'info',
      );
      return;
    }

    const locker = this.getNearestLocker(2.15);
    if (locker) {
      this.preHidePos = { x: this.px, z: this.pz };
      this.hiddenLocker = locker;
      this.px = locker.x;
      this.pz = locker.z;
      this.pyaw = locker.rotY;
      this.crouching = false;
      if (this.playerRig) this.playerRig.root.visible = false;
      this.audio.playLockerToggle();
      this.showCaption('HIDING', 'Safe inside the Steel Almirah! Press E to exit.', 'info');
      return;
    }

    const seat = this.getNearestSeat(2.1);
    if (seat) {
      this.preSitPos = { x: this.px, z: this.pz };
      this.seatedOn = seat;
      this.px = seat.x;
      this.pz = seat.z;
      this.playerMeshYaw = seat.faceYaw;
      this.pyaw = seat.faceYaw + Math.PI; // face exact same direction as chalkboard in 1st-person
      this.crouching = false;
      this.sprinting = false;
      this.audio.playFootstep(false, true);
      this.showCaption('SEATED', `Sitting on ${seat.label}! Harder for teachers to spot. Press E or WASD to stand.`, 'info');
    }
  }

  private getNearestTeacher(maxDist: number): RuntimeTeacher | null {
    let best: RuntimeTeacher | null = null;
    let bestDist = maxDist;
    for (const teacher of this.teachers) {
      if ((teacher.cfg.floorLevel ?? 0) !== this.floorLevel) continue;
      const dist = Math.hypot(this.px - teacher.x, this.pz - teacher.z);
      if (dist < bestDist) {
        best = teacher;
        bestDist = dist;
      }
    }
    return best;
  }

  private openTeacherConversation(teacher: RuntimeTeacher): void {
    const taskState: TeacherConversation['taskState'] = this.completedTeacherTasks.has(teacher.cfg.role)
      ? 'completed'
      : this.activeTask?.teacherRole === teacher.cfg.role
        ? 'active'
        : this.activeTask
          ? 'busy'
          : 'available';
    const dialogue = teacher.cfg.investigateLines[0] ?? `Hello, ${this.studentName}. What are you up to?`;
    this.teacherConversation = {
      teacherRole: teacher.cfg.role,
      teacherName: teacher.cfg.name,
      dialogue,
      task: TEACHER_TASKS[teacher.cfg.role],
      taskState,
    };
    this.keys.clear();
    this.setVirtualMove(0, 0);
    this.virtualSprint = false;
    if (document.pointerLockElement === this.renderer.domElement) document.exitPointerLock();
    this.audio.speakHindi(teacher.cfg.investigateLinesHi[0] ?? dialogue, dialogue, teacher.cfg.role);
    this.pushHudSnapshot(true);
  }

  public talkToConversationTeacher(): void {
    const conversation = this.teacherConversation;
    if (!conversation) return;
    const teacher = this.teachers.find((entry) => entry.cfg.role === conversation.teacherRole);
    if (!teacher) return;
    const lines = teacher.cfg.investigateLines;
    const index = lines.length > 1 ? 1 + Math.floor(Math.random() * (lines.length - 1)) : 0;
    const dialogue = lines[index] ?? conversation.dialogue;
    this.teacherConversation = { ...conversation, dialogue };
    this.audio.speakHindi(teacher.cfg.investigateLinesHi[index] ?? dialogue, dialogue, teacher.cfg.role);
    this.pushHudSnapshot(true);
  }

  private spawnSoundRing(x: number, z: number, radius: number, color = 0xfbbf24): void {
    const geo = new THREE.RingGeometry(0.4, 0.72, 32);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.78,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.set(x, 0.08, z);
    this.scene.add(mesh);
    this.soundRings.push({
      mesh,
      mat,
      age: 0,
      maxAge: 0.9,
      maxRadius: radius,
    });
  }

  private alertNearbyTeachers(x: number, z: number, radius: number, reason: 'sprint'): void {
    this.teachers.forEach((t) => {
      // Classroom-teaching teachers ignore distant corridor noise so they stay teaching inside their class!
      const effRadius = t.cfg.duty === 'teach' ? Math.min(radius, 6.0) : radius;
      const dist = Math.hypot(t.x - x, t.z - z);
      if (dist <= effRadius && t.state !== 'chase') {
        if (t.cfg.duty === 'teach' && reason === 'sprint') return;
        t.state = 'investigate';
        t.targetX = x;
        t.targetZ = z;
        t.stateTimer = t.cfg.duty === 'teach' ? 3.5 : 5.5;
      }
    });
  }

  private scheduleNextTick(): void {
    if (this.disposed) return;
    if (this.isSoftwareGl) {
      this.afterDraw(() => this.tick());
    } else {
      this.frameId = requestAnimationFrame(() => this.tick());
    }
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    if (!gl || typeof gl.fenceSync !== 'function') {
      this.frameId = window.setTimeout(cb, 80);
      return;
    }
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private tick(): void {
    if (this.disposed) return;
    const rawDt = this.clock.getDelta();
    const dt = Math.min(rawDt, 0.05);
    this.totalTime += dt;
    this.grassTimeUniform.value = this.totalTime;

    // Update Night HDRI sky dome, twinkling stars, volumetric light shaders & particles
    this.nightEnv.update(this.totalTime);
    this.particles.update(dt, this.totalTime);
    if (this.quality !== 'low') {
      for (let i = 0; i < this.volumetricMats.length; i++) {
        this.volumetricMats[i].uniforms.uTime.value = this.totalTime;
      }
    }

    // Spin ceiling fans & run real-time Verlet cloth simulations!
    for (let i = 0; i < this.fans.length; i++) {
      this.fans[i].rotation.y += dt * (3.6 + (i % 2) * 0.55);
    }
    const windGust = 1.0 + 0.45 * Math.sin(this.totalTime * 1.15);
    if (this.flagCloth) {
      this.flagCloth.step(
        dt,
        this.totalTime,
        9.5 * windGust,
        0.9 + Math.sin(this.totalTime * 2.1) * 0.7,
        2.8 + Math.cos(this.totalTime * 1.7) * 2.2,
      );
    }
    // Open-window classroom breeze curtains (skip far-off rooms on low quality)
    const maxCurtainDistSq = this.quality === 'low' ? 18 * 18 : 42 * 42;
    for (let i = 0; i < this.curtainCloths.length; i++) {
      const c = this.curtainCloths[i];
      const dx = c.sim.mesh.position.x - this.px;
      const dz = c.sim.mesh.position.z - this.pz;
      if (dx * dx + dz * dz <= maxCurtainDistSq) {
        c.sim.step(dt, this.totalTime, c.windDirX * windGust, 0.25, c.windDirZ * windGust);
      }
    }
    this.gateOpenAmount = THREE.MathUtils.damp(
      this.gateOpenAmount,
      this.gateOpen ? 1 : 0,
      3.8,
      dt,
    );
    if (this.gateOpenAmount > 0.002) {
      const ang = this.gateOpenAmount * (Math.PI * 0.48);
      this.gateLeft.rotation.y = -ang;
      this.gateRight.rotation.y = ang;
    } else {
      this.gateLeft.rotation.y = 0;
      this.gateRight.rotation.y = 0;
    }

    this.updateSoundRings(dt);
    this.updateSlashEffects(dt);
    this.updateFightPopups(dt);

    // Hitstop freeze-frame for punchy 1v1 fight impacts
    if (this.hitstopTimer > 0) {
      this.hitstopTimer = Math.max(0, this.hitstopTimer - dt);
      this.renderer.render(this.scene, this.camera);
      this.scheduleNextTick();
      return;
    }

    // Smoothly animate all interactive classroom doors & Campus Gate
    const maxDoorAngle = Math.PI * 0.54;
    for (let i = 0; i < this.doors.length; i++) {
      const d = this.doors[i];
      const target = d.isOpen ? 1 : 0;
      if (Math.abs(d.openAmount - target) > 0.002) {
        d.openAmount = THREE.MathUtils.damp(d.openAmount, target, 8.5, dt);
        d.leftPivot.rotation.y = d.def.swingDir * maxDoorAngle * d.openAmount;
        d.rightPivot.rotation.y = -d.def.swingDir * maxDoorAngle * d.openAmount;
      }
    }

    if (this.phase === 'title') {
      this.updateTitleCamera();
      this.updateTeachers(dt, true);
    } else if (this.phase === 'playing') {
      if (this.mode === 'fight') {
        this.updateFightMode(dt);
      } else {
        if (!this.teacherConversation) this.elapsedSec += dt;
        if (this.catchGraceTimer > 0) this.catchGraceTimer = Math.max(0, this.catchGraceTimer - dt);
        if (!this.teacherConversation && this.schoolBellCount < 8) {
          this.bellTimer -= dt;
        }
        if (!this.teacherConversation && this.schoolBellCount < 8 && this.bellTimer <= 0) {
          this.schoolBellCount += 1;
          this.bellTimer = SCHOOL_BELL_INTERVAL;
          this.audio.playSchoolBell();
          if (this.schoolBellCount === 4) {
            this.startLunchRoutine();
            this.showCaption(
              'LUNCH BREAK · BELL 4/8',
              'Students line up by gender and head to their separate washrooms.',
              'info',
            );
          } else {
            this.showCaption(
              `SCHOOL BELL ${this.schoolBellCount}/8`,
              this.schoolBellCount === 8
                ? 'Last bell! School day is over.'
                : `Period ${this.schoolBellCount} is starting.`,
              'info',
            );
          }
        }
        if (!this.teacherConversation) {
          this.updateLunchRoutine(dt);
          this.updatePlayer(dt);
          this.audio.updateClassroomAmbience(
            CLASSROOMS.some(
              (room) => Math.abs(this.px - room.x) < 5 && Math.abs(this.pz - room.z) < 5,
            ),
          );
          this.updateTeachers(dt, false);
          this.checkExploreZones();
          this.updateActiveTask();
        }
      }
    } else {
      this.damageFlash = Math.max(0, this.damageFlash - dt * 1.5);
    }

    this.updateSeatedClassmates(dt);

    if (this.captionTimer > 0) {
      this.captionTimer -= dt;
      if (this.captionTimer <= 0) {
        this.caption = null;
      }
    }

    this.renderer.render(this.scene, this.camera);

    if (this.totalTime - this.lastHudPush > 0.085) {
      this.lastHudPush = this.totalTime;
      this.pushHudSnapshot(false);
    }

    this.scheduleNextTick();
  }

  private updateSeatedClassmates(dt: number): void {
    this.refreshCameraFrustum();

    for (let i = 0; i < this.seatedClassmates.length; i++) {
      const classmate = this.seatedClassmates[i];
      if (classmate.floorLevel !== this.floorLevel) {
        classmate.rig.root.visible = false;
        continue;
      }
      const inView = this.isPointInCameraView(
        classmate.rig.root.position.x,
        classmate.rig.root.position.y + 0.9,
        classmate.rig.root.position.z,
        1.25,
      );
      classmate.rig.root.visible = inView;
      classmate.animationAccumulator += dt;
      if (!inView && classmate.animationAccumulator < 0.1) continue;
      const animationDt = classmate.animationAccumulator;
      classmate.animationAccumulator = 0;

      if (classmate.avatar) {
        const walking =
          classmate.lunchState === 'to-restroom' || classmate.lunchState === 'returning';
        const motion = walking ? 'walk' : classmate.lunchState === 'restroom' ? 'idle' : 'sit';
        classmate.avatar.setMotion(motion, walking ? 0.9 : 1);
        classmate.avatar.update(animationDt);
        continue;
      }

      if (
        classmate.lunchState === 'to-restroom' ||
        classmate.lunchState === 'returning' ||
        classmate.lunchState === 'restroom'
      ) {
        updateHumanoidAnimation(classmate.rig, {
          action:
            classmate.lunchState === 'restroom'
              ? 'idle'
              : 'walk',
          cycle: this.totalTime * 8 + classmate.phase,
          actionTime: 0,
          actionDur: 0,
          time: this.totalTime,
          dt: animationDt,
        });
        continue;
      }

      updateHumanoidAnimation(classmate.rig, {
        action: classmate.activity,
        cycle: this.totalTime * 1.7 + classmate.phase,
        actionTime: 0,
        actionDur: 0,
        time: this.totalTime,
        dt: animationDt,
        headYaw: Math.sin(this.totalTime * 0.55 + classmate.phase * 1.7) * 0.08,
      });
    }
  }

  private startLunchRoutine(): void {
    const doorIds = new Set(['door-bwash', 'door-gwash']);
    this.doors.forEach((door) => {
      if (door.def.classroomDoor || doorIds.has(door.def.id)) door.isOpen = true;
    });

    const nextInLine: Record<CharacterGender, number> = { male: 0, female: 0 };
    for (const classmate of this.seatedClassmates) {
      const linePosition = nextInLine[classmate.gender]++;
      classmate.lunchPath = this.buildLunchPath(classmate, linePosition);
      classmate.lunchWaypoint = 1;
      classmate.lunchDelay = linePosition * 0.55;
      classmate.lunchWait = 0;
      classmate.lunchState = 'to-restroom';
    }
  }

  private buildLunchPath(
    classmate: SeatedClassmate,
    linePosition: number,
  ): Array<{ x: number; z: number }> {
    const seat = this.seats.find((entry) => entry.id === classmate.seatId);
    if (!seat) return [];

    const roomCenterZ: Record<string, number> = {
      '10a': -8.5, '10b': 2.5, '10c': 13.5,
      '12d': -8.5, '12c': 2.5, '12a1': 13.5,
      '12b': -8.5, '12b1': 2.5, '12a': 13.5,
    };
    const centerZ = roomCenterZ[classmate.roomId];
    if (centerZ === undefined) return [];

    const isLeftWing = classmate.roomId.startsWith('10');
    const isOuterRightWing = ['12b', '12b1', '12a'].includes(classmate.roomId);
    const wallX = isLeftWing ? -25 : isOuterRightWing ? 26.5 : 22;
    const insideX = wallX + (isLeftWing || isOuterRightWing ? 0.8 : -0.8);
    const aisleX = isLeftWing ? -30.5 : isOuterRightWing ? 32 : 16.4;
    const corridorX = isLeftWing ? -23.2 : 24.2;
    const restroomX = classmate.gender === 'male' ? -30.1 : -14.5;
    const targetX = restroomX + ((linePosition % 5) - 2) * 0.7;
    const targetZ = 26.2 + Math.floor(linePosition / 5) * 0.8;
    const doorZ = centerZ - 2.75;

    return [
      { x: seat.x, z: seat.z },
      { x: seat.x, z: seat.z + 0.58 },
      { x: aisleX, z: seat.z + 0.58 },
      { x: aisleX, z: doorZ },
      { x: insideX, z: doorZ },
      { x: corridorX, z: doorZ },
      { x: corridorX, z: -16.5 },
      { x: -23.2, z: -16.5 },
      { x: -23.2, z: 20.8 },
      { x: restroomX, z: 20.8 },
      { x: restroomX, z: 22.4 },
      { x: restroomX, z: 25.5 },
      { x: targetX, z: targetZ },
    ];
  }

  private updateLunchRoutine(dt: number): void {
    for (const classmate of this.seatedClassmates) {
      if (classmate.lunchState === 'class' || classmate.lunchState === 'lunch') continue;

      if (classmate.lunchState === 'restroom') {
        classmate.lunchWait -= dt;
        if (classmate.lunchWait <= 0) {
          classmate.lunchPath.reverse();
          classmate.lunchWaypoint = 1;
          classmate.lunchState = 'returning';
        }
        continue;
      }

      if (classmate.lunchDelay > 0) {
        classmate.lunchDelay = Math.max(0, classmate.lunchDelay - dt);
        continue;
      }

      const target = classmate.lunchPath[classmate.lunchWaypoint];
      if (!target) {
        if (classmate.lunchState === 'to-restroom') {
          classmate.lunchState = 'restroom';
          classmate.lunchWait = 35;
        } else {
          classmate.lunchState = 'lunch';
          const seat = this.seats.find((entry) => entry.id === classmate.seatId);
          if (seat) classmate.rig.root.rotation.y = seat.faceYaw;
        }
        continue;
      }

      const root = classmate.rig.root;
      const dx = target.x - root.position.x;
      const dz = target.z - root.position.z;
      const distance = Math.hypot(dx, dz);
      const step = Math.min(distance, dt * 2.2);
      if (distance > 0.001) {
        root.position.x += (dx / distance) * step;
        root.position.z += (dz / distance) * step;
        root.rotation.y = Math.atan2(dx, dz);
        const stair = FLOOR_STAIRS.find(
          ({ x, z }) => Math.hypot(root.position.x - x, root.position.z - z) < 1.5,
        );
        if (stair && classmate.homeFloorLevel === 1 && classmate.lunchState === 'to-restroom') {
          classmate.floorLevel = 0;
          root.position.y = 0;
        } else if (stair && classmate.homeFloorLevel === 1 && classmate.lunchState === 'returning') {
          classmate.floorLevel = 1;
          root.position.y = UPPER_FLOOR_Y;
        }
      }
      if (distance <= step + 0.04) classmate.lunchWaypoint += 1;
    }
  }

  private refreshCameraFrustum(): void {
    this.camera.updateMatrixWorld();
    _cameraFrustum.setFromProjectionMatrix(
      _viewProjection.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse),
    );
  }

  private isPointInCameraView(x: number, y: number, z: number, radius: number): boolean {
    _classmateBounds.center.set(x, y, z);
    _classmateBounds.radius = radius;
    return _cameraFrustum.intersectsSphere(_classmateBounds);
  }

  private updateTitleCamera(): void {
    const t = this.totalTime * 0.14;
    this.camera.position.set(
      Math.sin(t) * 19.5,
      11.8 + Math.sin(t * 2) * 0.8,
      37.5 + Math.cos(t * 0.5) * 4.0,
    );
    this.camera.lookAt(0, 4.8, 9.0);
  }

  private updatePlayer(dt: number): void {
    const floorY = this.floorLevel * UPPER_FLOOR_Y;
    const turnRate = 2.0;
    if (this.keys.has('ArrowLeft')) this.pyaw += turnRate * dt;
    if (this.keys.has('ArrowRight')) this.pyaw -= turnRate * dt;

    if (this.hiddenLocker) {
      if (this.playerRig) this.playerRig.root.visible = false;
      this.camera.position.set(
        this.hiddenLocker.x + Math.sin(this.hiddenLocker.rotY) * 0.3,
        1.52,
        this.hiddenLocker.z + Math.cos(this.hiddenLocker.rotY) * 0.3,
      );
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(0, this.pyaw, 0);
      this.noiseLevel = THREE.MathUtils.damp(this.noiseLevel, 0, 8, dt);
      this.stamina = Math.min(100, this.stamina + dt * 18);
      return;
    }

    let moveF = 0;
    let moveR = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) moveF += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) moveF -= 1;
    if (this.keys.has('KeyD')) moveR += 1;
    if (this.keys.has('KeyA')) moveR -= 1;

    moveF += -this.virtualMove.z;
    moveR += this.virtualMove.x;

    const moving = Math.hypot(moveF, moveR) > 0.05;

    // Stand up smoothly if the student presses any movement key while seated on a classroom bench
    if (this.seatedOn && moving) {
      this.standUpFromSeat();
    }

    const wantSprint =
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.virtualSprint) &&
      moving &&
      !this.crouching &&
      !this.seatedOn;

    if (wantSprint && this.stamina > 2) {
      this.sprinting = true;
      this.stamina = Math.max(0, this.stamina - dt * 26);
    } else {
      this.sprinting = false;
      this.stamina = Math.min(100, this.stamina + dt * (moving ? 9 : 18));
    }

    let speed = 5.1;
    if (this.crouching) speed = 2.85;
    else if (this.sprinting) speed = 8.1;

    let moveDx = 0;
    let moveDz = 0;
    if (moving && !this.seatedOn) {
      const mag = Math.hypot(moveF, moveR);
      const nf = moveF / Math.max(1, mag);
      const nr = moveR / Math.max(1, mag);

      const fwdX = -Math.sin(this.pyaw);
      const fwdZ = -Math.cos(this.pyaw);
      const rightX = Math.cos(this.pyaw);
      const rightZ = -Math.sin(this.pyaw);

      moveDx = (fwdX * nf + rightX * nr) * speed * dt;
      moveDz = (fwdZ * nf + rightZ * nr) * speed * dt;
      const next = movePlayerWithCollisions(
        this.px,
        this.pz,
        moveDx,
        moveDz,
        PLAYER_COLLISION_RADIUS,
        (x, z) => {
          const resWall = resolveCircleCollisions(x, z, PLAYER_COLLISION_RADIUS, this.gateOpen);
          return this.resolveDoorCollisions(resWall.x, resWall.z, PLAYER_COLLISION_RADIUS);
        },
      );
      this.px = THREE.MathUtils.clamp(next.x, -219.5, 219.5);
      this.pz = THREE.MathUtils.clamp(next.z, -219.5, 219.5);

      this.bobPhase += dt * (this.sprinting ? 14 : this.crouching ? 6 : 9.5);
      this.walkAnimCycle += dt * (this.sprinting ? 13.5 : this.crouching ? 6.2 : 9.2);
      this.stepTimer -= dt;
      if (this.stepTimer <= 0) {
        this.stepTimer = this.sprinting ? 0.28 : this.crouching ? 0.62 : 0.42;
        this.audio.playFootstep(this.sprinting, this.crouching);
        if (this.sprinting) {
          this.alertNearbyTeachers(this.px, this.pz, 10.5, 'sprint');
        }
      }
    }

    const targetNoise = this.seatedOn ? 2 : !moving ? 4 : this.crouching ? 15 : this.sprinting ? 95 : 40;
    this.noiseLevel = THREE.MathUtils.damp(this.noiseLevel, targetNoise, 6, dt);

    const targetH = this.seatedOn ? 1.18 : this.crouching ? 0.98 : 1.65;
    this.camHeight = THREE.MathUtils.damp(this.camHeight, targetH, 10, dt);
    const targetFov = this.sprinting ? 76 : this.crouching ? 64 : 68;
    if (Math.abs(this.camera.fov - targetFov) > 0.1) {
      this.camera.fov = THREE.MathUtils.damp(this.camera.fov, targetFov, 7, dt);
      this.camera.updateProjectionMatrix();
    }

    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 2.5);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.2);

    if (this.keys.has('ArrowLeft') || this.keys.has('ArrowRight')) {
      this.lastManualLookAt = this.totalTime;
    }

    // Update visible articulated Student character rig
    if (this.playerRig) {
      const showRig = this.cameraMode === 'third' && !this.hiddenLocker;
      this.playerRig.root.visible = showRig;
      this.playerRig.root.position.set(this.px, floorY, this.pz);

      let desiredMeshYaw = this.pyaw + Math.PI;
      if (this.seatedOn) {
        desiredMeshYaw = this.seatedOn.faceYaw;
      } else if (moving && Math.hypot(moveDx, moveDz) > 0.0005) {
        desiredMeshYaw = Math.atan2(moveDx, moveDz);
      }
      let yDiff = desiredMeshYaw - this.playerMeshYaw;
      while (yDiff > Math.PI) yDiff -= Math.PI * 2;
      while (yDiff < -Math.PI) yDiff += Math.PI * 2;
      this.playerMeshYaw += yDiff * Math.min(1, dt * (this.seatedOn ? 14 : 11));
      this.playerRig.root.rotation.y = this.playerMeshYaw;

      // In 3rd-person POV, smoothly swing camera behind the student's movement heading when not dragging look
      if (
        this.cameraMode === 'third' &&
        !this.seatedOn &&
        moving &&
        moveF > -0.15 &&
        this.totalTime - this.lastManualLookAt > 0.45
      ) {
        const followYaw = this.playerMeshYaw + Math.PI;
        let camDiff = followYaw - this.pyaw;
        while (camDiff > Math.PI) camDiff -= Math.PI * 2;
        while (camDiff < -Math.PI) camDiff += Math.PI * 2;
        const turnSpeed = Math.abs(moveR) > 0.25 ? 2.6 : 1.1;
        this.pyaw += camDiff * Math.min(1, dt * turnSpeed);
      }

      const avatarMotion: KitAvatarMotion = this.mode === 'fight'
        ? kitMotionFor(this.fightPlayerAction)
        : this.seatedOn
          ? 'sit'
          : this.crouching || !moving
            ? 'idle'
            : this.sprinting
              ? 'run'
              : 'walk';
      const rate =
        avatarMotion === 'walk'
          ? speed / 5.1
          : avatarMotion === 'run'
            ? speed / 8.1
            : 1;
      this.setPlayerAvatarMotion(avatarMotion, dt, rate);
      const playerAction: AnimAction = this.mode === 'fight'
        ? this.fightPlayerAction
        : this.seatedOn
          ? 'sit'
          : this.crouching
            ? 'crouch'
            : !moving
              ? 'idle'
              : this.sprinting
                ? 'run'
                : 'walk';
      updateHumanoidAnimation(this.playerRig, {
        action: playerAction,
        cycle: this.walkAnimCycle,
        actionTime: this.fightPlayerActionTime,
        actionDur: this.fightPlayerActionDur,
        time: this.totalTime,
        dt,
      });
      this.playerRig.cloths.forEach((cloth) =>
        cloth.sim.step(dt, this.totalTime, moveDx * 0.16 * cloth.windScale, 0.18, moveDz * 0.16 * cloth.windScale),
      );
    }

    const shakeX = (Math.random() - 0.5) * this.shakeAmp * 0.22;
    const shakeY = (Math.random() - 0.5) * this.shakeAmp * 0.22;

    if (this.cameraMode === 'third') {
      // Collision-aware spring-damped 3rd-person follow camera locked smoothly behind the student
      const backDist = this.seatedOn ? 2.45 : this.sprinting ? 3.65 : 3.1;
      const pitchOffset = THREE.MathUtils.clamp(this.ppitch, -0.45, 0.52);
      const lookY = this.seatedOn ? 1.16 : this.crouching ? 1.02 : 1.44;
      const desiredCamX = this.px + Math.sin(this.pyaw) * backDist * Math.cos(pitchOffset);
      const desiredCamZ = this.pz + Math.cos(this.pyaw) * backDist * Math.cos(pitchOffset);
      const desiredCamY = floorY + THREE.MathUtils.clamp(lookY + 0.92 - Math.sin(pitchOffset) * backDist * 0.62, 0.95, 3.5);

      let camX = desiredCamX;
      let camZ = desiredCamZ;
      if (!hasLineOfSight(this.px, this.pz, desiredCamX, desiredCamZ)) {
        let safeScale = 0.28;
        for (let s = 0.9; s >= 0.28; s -= 0.1) {
          const tx = THREE.MathUtils.lerp(this.px, desiredCamX, s);
          const tz = THREE.MathUtils.lerp(this.pz, desiredCamZ, s);
          if (hasLineOfSight(this.px, this.pz, tx, tz)) {
            safeScale = s;
            break;
          }
        }
        camX = THREE.MathUtils.lerp(this.px, desiredCamX, safeScale);
        camZ = THREE.MathUtils.lerp(this.pz, desiredCamZ, safeScale);
      }

      this.camSmoothPos.x = THREE.MathUtils.damp(this.camSmoothPos.x, camX, 13, dt);
      this.camSmoothPos.y = THREE.MathUtils.damp(this.camSmoothPos.y, desiredCamY, 11, dt);
      this.camSmoothPos.z = THREE.MathUtils.damp(this.camSmoothPos.z, camZ, 13, dt);

      const fwdX = -Math.sin(this.pyaw);
      const fwdZ = -Math.cos(this.pyaw);
      this.camLookTarget.x = THREE.MathUtils.damp(this.camLookTarget.x, this.px + fwdX * 1.6, 15, dt);
      this.camLookTarget.y = THREE.MathUtils.damp(this.camLookTarget.y, floorY + lookY + this.ppitch * 0.9, 15, dt);
      this.camLookTarget.z = THREE.MathUtils.damp(this.camLookTarget.z, this.pz + fwdZ * 1.6, 15, dt);

      this.camera.position.set(this.camSmoothPos.x + shakeX, this.camSmoothPos.y + shakeY, this.camSmoothPos.z);
      this.camera.lookAt(this.camLookTarget);
    } else {
      const bobY = moving && !this.seatedOn ? Math.sin(this.bobPhase) * (this.sprinting ? 0.075 : 0.038) : 0;
      this.camera.position.set(this.px + shakeX, floorY + this.camHeight + bobY + shakeY, this.pz);
      this.camera.rotation.order = 'YXZ';
      this.camera.rotation.set(this.ppitch, this.pyaw, 0);
    }

    let minD = 99;
    for (const t of this.teachers) {
      if ((t.cfg.floorLevel ?? 0) !== this.floorLevel) continue;
      const d = Math.hypot(t.x - this.px, t.z - this.pz);
      if (d < minD) minD = d;
    }
    if (minD < 12) {
      this.heartbeatTimer -= dt;
      if (this.heartbeatTimer <= 0) {
        const intensity = THREE.MathUtils.clamp(1 - minD / 12, 0.15, 1);
        this.heartbeatTimer = 0.95 - intensity * 0.5;
        this.audio.playHeartbeat(intensity);
      }
    }
  }

  private updateSoundRings(dt: number): void {
    for (let i = this.soundRings.length - 1; i >= 0; i--) {
      const r = this.soundRings[i];
      r.age += dt;
      const p = r.age / r.maxAge;
      const sc = 0.6 + p * r.maxRadius;
      r.mesh.scale.set(sc, sc, sc);
      r.mat.opacity = Math.max(0, 0.72 * (1 - p));
      if (r.age >= r.maxAge) {
        this.scene.remove(r.mesh);
        r.mesh.geometry.dispose();
        r.mat.dispose();
        this.soundRings.splice(i, 1);
      }
    }
  }

  private updateTeachers(dt: number, titleDemo: boolean): void {
    const halfFovCos = (deg: number) => Math.cos(THREE.MathUtils.degToRad(deg * 0.5));
    this.refreshCameraFrustum();

    for (const t of this.teachers) {
      const onActiveFloor = (t.cfg.floorLevel ?? 0) === this.floorLevel;
      t.rig.root.visible = onActiveFloor;
      if (!onActiveFloor) continue;
      let seesPlayer = false;
      const dxP = this.px - t.x;
      const dzP = this.pz - t.z;
      const distP = Math.hypot(dxP, dzP);

      const isTeachingDuty = t.cfg.duty === 'teach';

      if (!titleDemo && !this.hiddenLocker && this.catchGraceTimer <= 0) {
        if (isTeachingDuty) {
          // Teachers teaching inside classrooms stay calm unless student runs right up to their podium!
          if (!this.seatedOn && ((this.sprinting && distP < 4.8) || (!this.crouching && distP < 2.25))) {
            if (this.hasDoorLineOfSight(t.x, t.z, this.px, this.pz)) {
              seesPlayer = true;
            }
          }
        } else {
          const effRange = this.seatedOn
            ? t.cfg.visionRange * 0.44
            : this.crouching
              ? t.cfg.visionRange * 0.62
              : t.cfg.visionRange;
          if (distP < effRange) {
            const dirX = dxP / Math.max(0.001, distP);
            const dirZ = dzP / Math.max(0.001, distP);
            const fwdX = Math.sin(t.yaw);
            const fwdZ = Math.cos(t.yaw);
            const dot = dirX * fwdX + dirZ * fwdZ;
            if (dot > halfFovCos(t.cfg.visionAngleDeg) || distP < 2.2) {
              if (this.hasDoorLineOfSight(t.x, t.z, this.px, this.pz)) {
                seesPlayer = true;
              }
            }
          }
        }
      }

      if (seesPlayer) {
        if (t.state !== 'chase') {
          t.state = 'chase';
          t.stateTimer = isTeachingDuty ? 3.2 : 4.2;
          this.damageFlash = 0.55;
          this.shakeAmp = 0.6;
          if (t.cfg.role === 'sports') this.audio.playWhistle();
          else this.audio.playVineBoom();

          if (this.totalTime - t.lastLineAt > 3.2) {
            t.lastLineAt = this.totalTime;
            const idx = Math.floor(Math.random() * t.cfg.spotLines.length);
            const line = t.cfg.spotLines[idx];
            const lineHi = t.cfg.spotLinesHi[idx] ?? line;
            this.showCaption(t.cfg.name.toUpperCase(), line, 'alert');
            this.audio.speakHindi(lineHi, line, t.cfg.role, true);
          }
        } else {
          t.stateTimer = isTeachingDuty ? 2.8 : 4.0;
        }
        t.targetX = this.px;
        t.targetZ = this.pz;
      } else if (t.state === 'chase') {
        t.stateTimer -= dt;
        if (t.stateTimer <= 0) {
          t.state = 'patrol';
          const wp = t.cfg.waypoints[t.waypointIdx];
          t.targetX = wp[0];
          t.targetZ = wp[1];
        }
      } else if (t.state === 'investigate') {
        t.stateTimer -= dt;
        const dT = Math.hypot(t.targetX - t.x, t.targetZ - t.z);
        if (t.stateTimer <= 0 || dT < 1.2) {
          t.state = 'patrol';
          const wp = t.cfg.waypoints[t.waypointIdx];
          t.targetX = wp[0];
          t.targetZ = wp[1];
        }
      }

      const spd = t.state === 'chase' ? t.cfg.chaseSpeed : isTeachingDuty ? 2.2 : t.cfg.patrolSpeed;
      const toX = t.targetX - t.x;
      const toZ = t.targetZ - t.z;
      const toDist = Math.hypot(toX, toZ);
      let isMoving = false;
      const teachingAtBoard = isTeachingDuty && t.state === 'patrol' && toDist <= 0.45;

      if (teachingAtBoard) {
        // Stay right at classroom podium facing students, gently turning toward Girls/Boys rows
        const baseYaw = t.cfg.teachYaw ?? 0;
        const scanYaw = baseYaw + Math.sin(this.totalTime * 0.65 + t.rig.root.id * 0.7) * 0.36;
        let diff = scanYaw - t.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        t.yaw += diff * Math.min(1, dt * 3.5);
      } else if (toDist > 0.35) {
        isMoving = true;
        const desiredYaw = Math.atan2(toX, toZ);
        let diff = desiredYaw - t.yaw;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;
        t.yaw += diff * Math.min(1, dt * (t.state === 'chase' ? 8.5 : 5.0));

        const nx = t.x + (toX / toDist) * spd * dt;
        const nz = t.z + (toZ / toDist) * spd * dt;
        // Teachers smoothly push open any closed doorway/gate they approach so they never get stuck/glitch!
        for (let di = 0; di < this.doors.length; di++) {
          const dr = this.doors[di];
          if (dr.floorLevel !== (t.cfg.floorLevel ?? 0)) continue;
          if (!dr.isOpen && Math.hypot(nx - dr.def.x, nz - dr.def.z) < 2.15) {
            dr.isOpen = true;
          }
        }
        const res = resolveCircleCollisions(nx, nz, 0.46, false);
        t.x = res.x;
        t.z = res.z;

        t.walkCycle += dt * (t.state === 'chase' ? 12.6 : 7.6);
      } else if (t.state === 'patrol' && !isTeachingDuty) {
        t.waypointIdx = (t.waypointIdx + 1) % t.cfg.waypoints.length;
        const wp = t.cfg.waypoints[t.waypointIdx];
        t.targetX = wp[0];
        t.targetZ = wp[1];
      }

      const teacherMotion: KitAvatarMotion = teachingAtBoard
        ? 'idle'
        : !isMoving
          ? 'idle'
          : t.state === 'chase'
            ? 'run'
            : 'walk';
      const teacherInView = this.isPointInCameraView(t.x, this.floorLevel * UPPER_FLOOR_Y + 0.9, t.z, 1.65);
      t.rig.root.visible = teacherInView;
      this.setTeacherAvatarMotion(
        t,
        teacherMotion,
        dt,
        teacherMotion === 'run' ? t.cfg.chaseSpeed / 8.1 : teacherMotion === 'walk' ? spd / 5.1 : 1,
        teacherInView,
      );
      updateHumanoidAnimation(t.rig, {
        action: teacherMotion === 'walk' ? 'walk' : teacherMotion === 'run' ? 'run' : 'idle',
        cycle: t.walkCycle,
        actionTime: 0,
        actionDur: 0,
        time: this.totalTime,
        dt,
      });
      // Realistic classroom teaching gestures (pointing at chalkboard / explaining to Girls & Boys rows!)
      if (teachingAtBoard) {
        const phase = this.totalTime * 1.9 + t.rig.root.id * 0.5;
        t.rig.rightArm.rotation.x = -0.95 - Math.sin(phase) * 0.28;
        t.rig.rightArm.rotation.z = -0.18 + Math.cos(phase * 0.7) * 0.14;
        t.rig.rightElbow.rotation.x = -0.45 + Math.sin(phase * 1.3) * 0.18;
        t.rig.leftArm.rotation.x = -0.35 + Math.sin(phase * 0.6) * 0.12;
        t.rig.head.rotation.x = Math.sin(phase * 0.5) * 0.08;
      }
      t.rig.cloths.forEach((cloth) =>
        cloth.sim.step(dt, this.totalTime, 0.12 * cloth.windScale, 0.25, -0.08 * cloth.windScale),
      );

      t.stuckTimer += dt;
      if (t.stuckTimer > 1.35) {
        const moved = Math.hypot(t.x - t.lastCheckX, t.z - t.lastCheckZ);
        t.lastCheckX = t.x;
        t.lastCheckZ = t.z;
        t.stuckTimer = 0;
        if (!isTeachingDuty && moved < 0.35) {
          t.state = 'patrol';
          t.waypointIdx = (t.waypointIdx + 1) % t.cfg.waypoints.length;
          const wp = t.cfg.waypoints[t.waypointIdx];
          t.targetX = wp[0];
          t.targetZ = wp[1];
        }
      }

      t.rig.root.position.set(t.x, this.floorLevel * UPPER_FLOOR_Y, t.z);
      t.rig.root.rotation.y = t.yaw;

      // Update dynamic VOLUMETRIC FLASHLIGHT beam & floor cone per alert state!
      t.rig.beamMat.uniforms.uTime.value = this.totalTime;
      if (t.state === 'chase') {
        t.rig.coneMat.color.setHex(0xef4444);
        t.rig.coneMat.opacity = 0.04;
        t.rig.beamMat.uniforms.uColor.value.setHex(0xff3344);
        t.rig.beamMat.uniforms.uOpacity.value = 0.025;
        t.rig.alertLight.visible = true;
        const alertMaterial = t.rig.alertLight.material as THREE.MeshStandardMaterial;
        alertMaterial.color.setHex(0xef4444);
        alertMaterial.emissive.setHex(0xdc2626);
        alertMaterial.emissiveIntensity = 0.65;
        t.rig.alertLight.rotation.y += dt * 4;
      } else if (t.state === 'investigate') {
        t.rig.coneMat.color.setHex(0xfbbf24);
        t.rig.coneMat.opacity = 0.03;
        t.rig.beamMat.uniforms.uColor.value.setHex(0xffcf54);
        t.rig.beamMat.uniforms.uOpacity.value = 0.018;
        t.rig.alertLight.visible = true;
        const alertMaterial = t.rig.alertLight.material as THREE.MeshStandardMaterial;
        alertMaterial.color.setHex(0xfbbf24);
        alertMaterial.emissive.setHex(0xd97706);
        alertMaterial.emissiveIntensity = 0.45;
        t.rig.alertLight.rotation.y += dt * 2.5;
      } else if (isTeachingDuty) {
        // Subtle calm marker in bright daylight
        t.rig.coneMat.color.set(t.cfg.color);
        t.rig.coneMat.opacity = 0.02;
        t.rig.beamMat.uniforms.uColor.value.set(t.cfg.color);
        t.rig.beamMat.uniforms.uOpacity.value = 0.0;
        t.rig.alertLight.visible = false;
      } else {
        t.rig.coneMat.color.set(t.cfg.color);
        t.rig.coneMat.opacity = 0.03;
        t.rig.beamMat.uniforms.uColor.value.set(t.cfg.color);
        t.rig.beamMat.uniforms.uOpacity.value = 0.0;
        t.rig.alertLight.visible = false;
      }

      if (!titleDemo && !this.hiddenLocker && this.catchGraceTimer <= 0 && this.phase === 'playing' && distP < t.cfg.catchRadius) {
        if (!isTeachingDuty || t.state === 'chase') {
          this.triggerCaught(t);
          return;
        }
      }
    }
  }

  private triggerCaught(t: RuntimeTeacher): void {
    const inter = getTeacherInterrogation(t.cfg.role, t.cfg.name);
    this.phase = 'interrogation';
    this.interrogation = inter;
    this.caughtTeacherRef = t;
    this.caughtBy = t.cfg.role;
    this.caughtByName = t.cfg.name;
    this.caughtLine = inter.question;
    this.keys.clear();
    this.setVirtualMove(0, 0);
    this.virtualSprint = false;
    this.damageFlash = 0.72;
    this.shakeAmp = 0.85;
    if (t.cfg.role === 'sports') this.audio.playWhistle();
    else this.audio.playVineBoom();
    this.audio.speakHindi(inter.questionHi, inter.question, t.cfg.role, true);
    if (document.pointerLockElement === this.renderer.domElement) {
      document.exitPointerLock();
    }
    this.pushHudSnapshot(true);
  }

  private checkExploreZones(): void {
    const zone = normalizeExploreZone(getZoneLabel(this.px, this.pz));
    if (EXPLORE_ZONES.includes(zone) && !this.discoveredZones.has(zone)) {
      this.discoveredZones.add(zone);
      this.showCaption('AREA DISCOVERED', zone, 'info');
    }
  }

  private updateActiveTask(): void {
    if (!this.activeTask || Math.hypot(this.px - this.activeTask.x, this.pz - this.activeTask.z) > 4.5) return;
    const task = this.activeTask;
    this.activeTask = null;
    this.completedTeacherTasks.add(task.teacherRole);
    this.score += task.reward;
    this.showCaption('TASK COMPLETE', `${task.title} · +${task.reward} points`, 'win');
    this.pushHudSnapshot(true);
  }

  // === 1v1 WITH TEACHER FIGHT MODE ===
  private startFightMode(): void {
    this.floorLevel = 0;
    const opp = FIGHT_OPPONENTS[this.fightOpponentId];
    this.applyModeVisibility();

    // Hide roaming escape teachers and show the fight arena.
    this.px = FIGHT_ARENA.playerSpawn.x;
    this.pz = FIGHT_ARENA.playerSpawn.z;
    this.playerMeshYaw = Math.PI; // face North toward teacher (-Z)
    this.pyaw = 0;
    this.ppitch = 0;
    this.stamina = 100;
    this.walkAnimCycle = 0;

    this.fightPlayerHp = this.fightPlayerMaxHp;
    this.fightTeacherHp = opp.maxHp;
    this.fightTeacherMaxHp = opp.maxHp;
    this.fightRoundTimer = 99;
    this.fightResult = 'intro';
    this.fightIntroTimer = 2.1;
    this.fightBanner = `${this.studentName.toUpperCase()} VS ${opp.name.toUpperCase()}`;

    this.fightPlayerAction = 'idle';
    this.fightPlayerActionTime = 0;
    this.fightPlayerActionDur = 0;
    this.fightPlayerHitApplied = false;
    this.fightComboStep = 0;
    this.fightComboCount = 0;
    this.fightComboResetTimer = 0;
    this.fightBlocking = false;
    this.fightInvulnTimer = 0;
    this.fightDodgeVelX = 0;
    this.fightDodgeVelZ = 0;
    this.fightPlayerKnockX = 0;
    this.fightPlayerKnockZ = 0;

    this.fightTeacherX = FIGHT_ARENA.teacherSpawn.x;
    this.fightTeacherZ = FIGHT_ARENA.teacherSpawn.z;
    this.fightTeacherYaw = 0;
    this.fightTeacherAction = 'idle';
    this.fightTeacherActionTime = 0;
    this.fightTeacherActionDur = 0;
    this.fightTeacherHitApplied = false;
    this.fightTeacherAiState = 'circle';
    this.fightTeacherAiTimer = 0.9;
    this.fightTeacherStrafeDir = 1;
    this.fightTeacherWalkCycle = 0;
    this.fightTeacherKnockX = 0;
    this.fightTeacherKnockZ = 0;
    this.fightPopups = [];

    if (this.fightTeacherRig) {
      this.fightTeacherAvatar?.dispose();
      this.fightTeacherAvatar = null;
      this.fightAvatarRequestId += 1;
      this.scene.remove(this.fightTeacherRig.root);
    }
    this.fightTeacherRig = createTeacherModel(opp.role, this.textures.contactShadow, 2.2, 50);
    this.fightTeacherRig.bodyRoot.visible = false;
    // Hide patrol vision cone inside arena for clean fighting visuals
    this.fightTeacherRig.coneMesh.visible = false;
    this.fightTeacherRig.alertLight.visible = false;
    this.fightTeacherRig.telegraphRing.visible = false;
    this.fightTeacherRig.root.position.set(this.fightTeacherX, 0, this.fightTeacherZ);
    this.fightTeacherRig.root.rotation.y = this.fightTeacherYaw;
    this.scene.add(this.fightTeacherRig.root);
    this.loadFightTeacherAvatar(this.fightTeacherRig);

    if (this.playerRig) {
      this.playerRig.root.visible = true;
      this.playerRig.root.position.set(this.px, 0, this.pz);
      this.playerRig.root.rotation.y = this.playerMeshYaw;
      this.setPlayerAvatarMotion(kitMotionFor(this.fightPlayerAction));
    }

    this.camSmoothPos.set(this.px + 1.05, 2.25, this.pz + 3.65);
    this.camLookTarget.set(this.fightTeacherX, 1.25, this.fightTeacherZ);
    this.camera.fov = 60;
    this.camera.updateProjectionMatrix();

    this.audio.playKoGong();
    this.showCaption(opp.name.toUpperCase(), opp.introLine, 'alert');
    this.audio.speakHindi(opp.introLineHi, opp.introLine, opp.role, true);
  }

  private loadFightTeacherAvatar(rig: TeacherRig): void {
    this.fightAvatarRequestId += 1;
    this.fightTeacherAvatar?.dispose();
    this.fightTeacherAvatar = null;
    rig.bodyRoot.visible = true;
  }

  private setFightTeacherAvatarMotion(
    motion: KitAvatarMotion,
    dt = 0,
    timeScale = 1,
  ): void {
    const rig = this.fightTeacherRig;
    const avatar = this.fightTeacherAvatar;
    if (!rig) return;
    const useKitAvatar = Boolean(avatar);
    rig.bodyRoot.visible = !useKitAvatar;
    if (avatar) {
      avatar.root.visible = useKitAvatar;
      if (useKitAvatar) {
        avatar.setMotion(motion, timeScale);
        if (dt > 0) avatar.update(dt);
      }
    }
  }

  private clampToArena(x: number, z: number, margin = 0.55): { x: number; z: number } {
    return {
      x: THREE.MathUtils.clamp(x, FIGHT_ARENA.cx - FIGHT_ARENA.halfW + margin, FIGHT_ARENA.cx + FIGHT_ARENA.halfW - margin),
      z: THREE.MathUtils.clamp(z, FIGHT_ARENA.cz - FIGHT_ARENA.halfD + margin, FIGHT_ARENA.cz + FIGHT_ARENA.halfD - margin),
    };
  }

  private startPlayerFightAttack(kind: 'jab' | 'heavy' | 'special'): void {
    const busy =
      this.fightPlayerAction === 'jab' ||
      this.fightPlayerAction === 'cross' ||
      this.fightPlayerAction === 'kick' ||
      this.fightPlayerAction === 'special' ||
      this.fightPlayerAction === 'hit' ||
      this.fightPlayerAction === 'dodge' ||
      this.fightPlayerAction === 'ko';
    if (busy) return;

    if (kind === 'jab') {
      if (this.stamina < 8) return;
      this.stamina -= 8;
      this.fightComboStep = (this.fightComboStep + 1) % 3;
      this.fightPlayerAction = this.fightComboStep === 2 ? 'cross' : 'jab';
      this.fightPlayerActionDur = this.fightComboStep === 2 ? 0.36 : 0.28;
      this.audio.playWhoosh(false);
    } else if (kind === 'heavy') {
      if (this.stamina < 16) return;
      this.stamina -= 16;
      this.fightPlayerAction = 'kick';
      this.fightPlayerActionDur = 0.44;
      this.audio.playWhoosh(true);
    } else {
      if (this.stamina < 34) {
        this.showCaption('STAMINA LOW', 'Wait for stamina bar to charge for Duster Slam!', 'info');
        return;
      }
      this.stamina -= 34;
      this.fightPlayerAction = 'special';
      this.fightPlayerActionDur = 0.72;
      this.audio.playWhoosh(true);
      this.showCaption('BACKBENCHER SPECIAL!', 'FLYING DUSTER SLAM!', 'meme');
    }
    this.fightPlayerActionTime = 0;
    this.fightPlayerHitApplied = false;
    this.fightBlocking = false;
  }

  private startPlayerDodge(): void {
    if (
      this.fightPlayerAction === 'dodge' ||
      this.fightPlayerAction === 'ko' ||
      this.fightPlayerAction === 'hit' ||
      this.stamina < 14
    ) {
      return;
    }
    this.stamina -= 14;
    this.fightPlayerAction = 'dodge';
    this.fightPlayerActionTime = 0;
    this.fightPlayerActionDur = 0.32;
    this.fightInvulnTimer = 0.34;
    this.fightBlocking = false;

    const toTX = this.fightTeacherX - this.px;
    const toTZ = this.fightTeacherZ - this.pz;
    const d = Math.max(0.01, Math.hypot(toTX, toTZ));
    const rightX = -toTZ / d;
    const rightZ = toTX / d;
    let dir = 0;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.virtualMove.x < -0.25) dir -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.virtualMove.x > 0.25) dir += 1;
    if (dir === 0) {
      // Back-step dodge away from teacher
      this.fightDodgeVelX = (-toTX / d) * 9.5;
      this.fightDodgeVelZ = (-toTZ / d) * 9.5;
    } else {
      this.fightDodgeVelX = rightX * dir * 10.2;
      this.fightDodgeVelZ = rightZ * dir * 10.2;
    }
    this.audio.playWhoosh(false);
    this.particles.spawnBurst(this.px, 0.25, this.pz, 0xcbd5e1, 10);
  }

  private spawnSlashEffect(x: number, y: number, z: number, yaw: number, colorHex: number, radius: number, tiltX: number, spinZ: number): void {
    const mesh = createSlashArc(colorHex, radius);
    mesh.position.set(x, y, z);
    mesh.rotation.set(tiltX, yaw, spinZ);
    this.scene.add(mesh);
    this.slashEffects.push({
      mesh,
      mat: mesh.material as THREE.MeshBasicMaterial,
      age: 0,
      maxAge: 0.22,
      spinZ: spinZ > 0 ? 4.5 : -4.5,
    });
  }

  private spawnFightPopup(x: number, y: number, z: number, text: string, color: string, scale = 1): void {
    this.fightPopups.push({
      id: this.fightPopupSeq++,
      text,
      x: x + (Math.random() - 0.5) * 0.45,
      y,
      z: z + (Math.random() - 0.5) * 0.25,
      vy: 1.85,
      color,
      age: 0,
      maxAge: 0.88,
      scale,
    });
  }

  private updateSlashEffects(dt: number): void {
    for (let i = this.slashEffects.length - 1; i >= 0; i--) {
      const s = this.slashEffects[i];
      s.age += dt;
      const p = s.age / s.maxAge;
      const sc = 0.85 + p * 0.55;
      s.mesh.scale.set(sc, sc, sc);
      s.mesh.rotation.z += s.spinZ * dt;
      s.mat.opacity = Math.max(0, 0.92 * (1 - p));
      if (s.age >= s.maxAge) {
        this.scene.remove(s.mesh);
        s.mesh.geometry.dispose();
        s.mat.dispose();
        this.slashEffects.splice(i, 1);
      }
    }
  }

  private updateFightPopups(dt: number): void {
    for (let i = this.fightPopups.length - 1; i >= 0; i--) {
      const p = this.fightPopups[i];
      p.age += dt;
      p.y += p.vy * dt;
      p.vy *= 0.94;
      if (p.age >= p.maxAge) {
        this.fightPopups.splice(i, 1);
      }
    }
  }

  private updateFightMode(dt: number): void {
    this.shakeAmp = Math.max(0, this.shakeAmp - dt * 2.8);
    this.damageFlash = Math.max(0, this.damageFlash - dt * 2.4);
    this.fightInvulnTimer = Math.max(0, this.fightInvulnTimer - dt);

    if (this.fightComboResetTimer > 0) {
      this.fightComboResetTimer -= dt;
      if (this.fightComboResetTimer <= 0) {
        this.fightComboCount = 0;
        this.fightComboStep = 0;
      }
    }

    if (this.fightResult === 'intro') {
      this.fightIntroTimer -= dt;
      this.fightBanner =
        this.fightIntroTimer > 0.65
          ? `${this.studentName.toUpperCase()} VS ${FIGHT_OPPONENTS[this.fightOpponentId].name.toUpperCase()}`
          : 'FIGHT!';
      if (this.fightIntroTimer <= 0) {
        this.fightResult = 'fighting';
        this.fightBanner = null;
        this.audio.playWhistle();
      }
    } else if (this.fightResult === 'fighting') {
      this.fightRoundTimer = Math.max(0, this.fightRoundTimer - dt);
      this.updateFightPlayer(dt);
      this.updateFightTeacherAi(dt);
      if (this.fightRoundTimer <= 0) {
        this.finishFight(this.fightPlayerHp >= this.fightTeacherHp ? 'win' : 'lose', true);
      }
    }

    // Apply separation so fighters never overlap
    const dx = this.fightTeacherX - this.px;
    const dz = this.fightTeacherZ - this.pz;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.96 && dist > 0.001) {
      const push = (0.96 - dist) * 0.5;
      const nx = dx / dist;
      const nz = dz / dist;
      const pClamp = this.clampToArena(this.px - nx * push, this.pz - nz * push);
      const tClamp = this.clampToArena(this.fightTeacherX + nx * push, this.fightTeacherZ + nz * push);
      this.px = pClamp.x;
      this.pz = pClamp.z;
      this.fightTeacherX = tClamp.x;
      this.fightTeacherZ = tClamp.z;
    }

    // Animate Student rig
    if (this.playerRig) {
      this.playerRig.root.visible = true;
      this.playerRig.root.position.set(this.px, 0, this.pz);
      this.playerRig.root.rotation.y = this.playerMeshYaw;
      this.setPlayerAvatarMotion(kitMotionFor(this.fightPlayerAction), dt);
      this.playerAvatar?.setFightPose(
        this.fightPlayerAction,
        this.fightPlayerActionTime,
        this.fightPlayerActionDur,
        this.totalTime,
      );
      if (!this.playerAvatar) {
        updateHumanoidAnimation(this.playerRig, {
          action: this.fightPlayerAction,
          cycle: this.walkAnimCycle,
          actionTime: this.fightPlayerActionTime,
          actionDur: this.fightPlayerActionDur,
          time: this.totalTime,
          dt,
        });
      }
    }

    // Animate Teacher rig
    if (this.fightTeacherRig) {
      this.fightTeacherRig.root.visible = true;
      this.fightTeacherRig.root.position.set(this.fightTeacherX, 0, this.fightTeacherZ);
      this.fightTeacherRig.root.rotation.y = this.fightTeacherYaw;
      const showTelegraph = this.fightTeacherAiState === 'windup' && this.fightResult === 'fighting';
      this.fightTeacherRig.telegraphRing.visible = showTelegraph;
      if (showTelegraph) {
        const pulse = 1 + Math.sin(this.totalTime * 22) * 0.14;
        this.fightTeacherRig.telegraphRing.scale.set(pulse, pulse, 1);
      }
      this.setFightTeacherAvatarMotion(kitMotionFor(this.fightTeacherAction), dt);
      this.fightTeacherAvatar?.setFightPose(
        this.fightTeacherAction,
        this.fightTeacherActionTime,
        this.fightTeacherActionDur,
        this.totalTime,
      );
      if (!this.fightTeacherAvatar) {
        updateHumanoidAnimation(this.fightTeacherRig, {
          action: this.fightTeacherAction,
          cycle: this.fightTeacherWalkCycle,
          actionTime: this.fightTeacherActionTime,
          actionDur: this.fightTeacherActionDur,
          time: this.totalTime,
          dt,
        });
      }
    }

    // Dynamic 3D over-the-shoulder follow camera tracking right behind the player character toward the Teacher!
    const fDist = Math.max(0.01, Math.hypot(dx, dz));
    const fwdX = dx / fDist;
    const fwdZ = dz / fDist;
    const rightX = -fwdZ;
    const rightZ = fwdX;
    const midX = (this.px + this.fightTeacherX) * 0.5;
    const midZ = (this.pz + this.fightTeacherZ) * 0.5;

    let desiredCamX: number;
    let desiredCamZ: number;
    let desiredCamY: number;
    if (this.fightResult === 'win' || this.fightResult === 'lose' || this.fightResult === 'timeout') {
      const orbit = this.totalTime * 0.65;
      desiredCamX = THREE.MathUtils.clamp(midX + Math.sin(orbit) * 4.2, FIGHT_ARENA.cx - 4.7, FIGHT_ARENA.cx + 4.7);
      desiredCamZ = THREE.MathUtils.clamp(midZ + Math.cos(orbit) * 4.2, FIGHT_ARENA.cz - 8.2, FIGHT_ARENA.cz + 6.4);
      desiredCamY = 2.05;
    } else {
      desiredCamX = THREE.MathUtils.clamp(this.px - fwdX * 3.55 + rightX * 1.18, FIGHT_ARENA.cx - 4.75, FIGHT_ARENA.cx + 4.75);
      desiredCamZ = THREE.MathUtils.clamp(this.pz - fwdZ * 3.55 + rightZ * 1.18, FIGHT_ARENA.cz - 9.0, FIGHT_ARENA.cz + 6.6);
      desiredCamY = 2.18;
    }

    this.camSmoothPos.x = THREE.MathUtils.damp(this.camSmoothPos.x, desiredCamX, 8.0, dt);
    this.camSmoothPos.y = THREE.MathUtils.damp(this.camSmoothPos.y, desiredCamY, 7.5, dt);
    this.camSmoothPos.z = THREE.MathUtils.damp(this.camSmoothPos.z, desiredCamZ, 8.0, dt);

    const lookX = midX * 0.55 + this.fightTeacherX * 0.45;
    const lookZ = midZ * 0.55 + this.fightTeacherZ * 0.45;
    this.camLookTarget.x = THREE.MathUtils.damp(this.camLookTarget.x, lookX, 11.0, dt);
    this.camLookTarget.y = THREE.MathUtils.damp(this.camLookTarget.y, 1.24, 11.0, dt);
    this.camLookTarget.z = THREE.MathUtils.damp(this.camLookTarget.z, lookZ, 11.0, dt);

    const shakeX = (Math.random() - 0.5) * this.shakeAmp * 0.34;
    const shakeY = (Math.random() - 0.5) * this.shakeAmp * 0.26;
    this.camera.position.set(this.camSmoothPos.x + shakeX, this.camSmoothPos.y + shakeY, this.camSmoothPos.z);
    this.camera.lookAt(this.camLookTarget);
  }

  private updateFightPlayer(dt: number): void {
    const toTX = this.fightTeacherX - this.px;
    const toTZ = this.fightTeacherZ - this.pz;
    const dist = Math.hypot(toTX, toTZ);
    const faceYaw = Math.atan2(toTX, toTZ);
    let yDiff = faceYaw - this.playerMeshYaw;
    while (yDiff > Math.PI) yDiff -= Math.PI * 2;
    while (yDiff < -Math.PI) yDiff += Math.PI * 2;
    this.playerMeshYaw += yDiff * Math.min(1, dt * 12);

    // Decay knockback
    if (Math.hypot(this.fightPlayerKnockX, this.fightPlayerKnockZ) > 0.05) {
      const kPos = this.clampToArena(this.px + this.fightPlayerKnockX * dt, this.pz + this.fightPlayerKnockZ * dt);
      this.px = kPos.x;
      this.pz = kPos.z;
      this.fightPlayerKnockX = THREE.MathUtils.damp(this.fightPlayerKnockX, 0, 10, dt);
      this.fightPlayerKnockZ = THREE.MathUtils.damp(this.fightPlayerKnockZ, 0, 10, dt);
    }

    const isAction =
      this.fightPlayerAction === 'jab' ||
      this.fightPlayerAction === 'cross' ||
      this.fightPlayerAction === 'kick' ||
      this.fightPlayerAction === 'special' ||
      this.fightPlayerAction === 'hit' ||
      this.fightPlayerAction === 'dodge';

    if (isAction) {
      this.fightPlayerActionTime += dt;

      if (this.fightPlayerAction === 'dodge') {
        const next = this.clampToArena(this.px + this.fightDodgeVelX * dt, this.pz + this.fightDodgeVelZ * dt);
        this.px = next.x;
        this.pz = next.z;
        this.fightDodgeVelX *= 0.88;
        this.fightDodgeVelZ *= 0.88;
      }

      // Check hit frames for each attack
      const u = this.fightPlayerActionTime / Math.max(0.01, this.fightPlayerActionDur);
      const hitWindow =
        this.fightPlayerAction === 'jab'
          ? u >= 0.3 && u <= 0.56
          : this.fightPlayerAction === 'cross'
            ? u >= 0.36 && u <= 0.62
            : this.fightPlayerAction === 'kick'
              ? u >= 0.34 && u <= 0.6
              : this.fightPlayerAction === 'special'
                ? u >= 0.44 && u <= 0.66
                : false;

      if (hitWindow && !this.fightPlayerHitApplied) {
        const range =
          this.fightPlayerAction === 'special' ? 3.2 : this.fightPlayerAction === 'kick' ? 2.45 : 2.15;
        const fx = Math.sin(this.playerMeshYaw);
        const fz = Math.cos(this.playerMeshYaw);

        // Emit crisp melee slash trail arc right at peak extension
        if (this.fightPlayerAction === 'special') {
          this.spawnSlashEffect(this.px + fx * 1.1, 1.05, this.pz + fz * 1.1, this.playerMeshYaw, 0xfde047, 1.9, Math.PI * 0.48, 0.5);
          this.spawnSoundRing(this.px + fx * 1.0, this.pz + fz * 1.0, 3.8, 0xf97316);
          this.particles.spawnBurst(this.px + fx * 1.1, 0.35, this.pz + fz * 1.1, 0xfde047, 28);
          this.shakeAmp = Math.max(this.shakeAmp, 0.85);
        } else if (this.fightPlayerAction === 'kick') {
          this.spawnSlashEffect(this.px + fx * 0.95, 1.0, this.pz + fz * 0.95, this.playerMeshYaw, 0x38bdf8, 1.38, Math.PI * 0.42, -0.4);
        } else {
          this.spawnSlashEffect(
            this.px + fx * 0.85,
            1.28,
            this.pz + fz * 0.85,
            this.playerMeshYaw,
            this.fightPlayerAction === 'cross' ? 0xfb923c : 0xe2e8f0,
            1.05,
            0.18,
            this.fightPlayerAction === 'cross' ? -0.4 : 0.4,
          );
        }

        if (dist <= range) {
          this.fightPlayerHitApplied = true;
          const baseDmg =
            this.fightPlayerAction === 'special'
              ? 28
              : this.fightPlayerAction === 'kick'
                ? 17
                : this.fightPlayerAction === 'cross'
                  ? 13
                  : 9;
          const tier =
            this.fightPlayerAction === 'special'
              ? 'special'
              : this.fightPlayerAction === 'kick' || this.fightPlayerAction === 'cross'
                ? 'heavy'
                : 'light';
          this.applyHitToTeacher(baseDmg, tier, toTX / Math.max(0.01, dist), toTZ / Math.max(0.01, dist));
        } else {
          this.fightPlayerHitApplied = true;
        }
      }

      if (this.fightPlayerActionTime >= this.fightPlayerActionDur) {
        this.fightPlayerAction = this.fightBlocking ? 'block' : 'idle';
        this.fightPlayerActionTime = 0;
        this.fightPlayerActionDur = 0;
      }
      return;
    }

    if (this.fightBlocking) {
      this.fightPlayerAction = 'block';
      this.stamina = Math.min(100, this.stamina + dt * 10);
      return;
    }

    this.stamina = Math.min(100, this.stamina + dt * 24);

    // Camera-relative movement inside arena so WASD always feels natural from the side-angle camera
    let inF = 0;
    let inR = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) inF += 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) inF -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) inR += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) inR -= 1;
    inF += -this.virtualMove.z;
    inR += this.virtualMove.x;

    const moving = Math.hypot(inF, inR) > 0.05;
    if (moving) {
      const m = Math.hypot(inF, inR);
      const nf = inF / Math.max(1, m);
      const nr = inR / Math.max(1, m);
      // Forward moves toward opponent; Right strafes around opponent
      const fwdX = toTX / Math.max(0.01, dist);
      const fwdZ = toTZ / Math.max(0.01, dist);
      const rightX = -fwdZ;
      const rightZ = fwdX;
      const spd = 4.6;
      const next = this.clampToArena(
        this.px + (fwdX * nf + rightX * nr) * spd * dt,
        this.pz + (fwdZ * nf + rightZ * nr) * spd * dt,
      );
      this.px = next.x;
      this.pz = next.z;
      this.walkAnimCycle += dt * 10.5;
      this.fightPlayerAction = 'walk';
    } else {
      this.fightPlayerAction = 'idle';
    }
  }

  private applyHitToTeacher(damage: number, tier: 'light' | 'heavy' | 'special', dirX: number, dirZ: number): void {
    const teacherBlocked = this.fightTeacherAiState === 'block' && tier !== 'special';
    const finalDmg = teacherBlocked ? Math.max(2, Math.round(damage * 0.25)) : damage;
    this.fightTeacherHp = Math.max(0, this.fightTeacherHp - finalDmg);
    this.score += finalDmg * 10;

    const hx = this.fightTeacherX;
    const hz = this.fightTeacherZ;

    if (teacherBlocked) {
      this.audio.playBlockClang();
      this.spawnFightPopup(hx, 2.25, hz, `BLOCKED -${finalDmg}`, '#93c5fd', 0.92);
      this.particles.spawnBurst(hx - dirX * 0.3, 1.35, hz - dirZ * 0.3, 0x7dd3fc, 14);
    } else {
      this.fightComboCount += 1;
      this.fightComboResetTimer = 2.6;
      this.audio.playHitImpact(tier);
      this.hitstopTimer = tier === 'special' ? 0.085 : tier === 'heavy' ? 0.055 : 0.032;
      this.shakeAmp = Math.max(this.shakeAmp, tier === 'special' ? 1.15 : tier === 'heavy' ? 0.72 : 0.38);

      const sparkColor = tier === 'special' ? 0xfde047 : tier === 'heavy' ? 0xff7b29 : 0xffffff;
      this.particles.spawnBurst(hx - dirX * 0.25, 1.35, hz - dirZ * 0.25, sparkColor, tier === 'special' ? 36 : 20);
      this.spawnSoundRing(hx, hz, tier === 'special' ? 3.5 : 2.1, sparkColor);
      this.spawnFightPopup(
        hx,
        2.25,
        hz,
        tier === 'special' ? `SLAM! -${finalDmg}` : this.fightComboCount >= 3 ? `${this.fightComboCount}× -${finalDmg}` : `-${finalDmg}`,
        tier === 'special' ? '#fde047' : tier === 'heavy' ? '#fb923c' : '#fef08a',
        tier === 'special' ? 1.35 : tier === 'heavy' ? 1.12 : 1.0,
      );

      this.fightTeacherKnockX = dirX * (tier === 'special' ? 7.8 : tier === 'heavy' ? 5.2 : 3.1);
      this.fightTeacherKnockZ = dirZ * (tier === 'special' ? 7.8 : tier === 'heavy' ? 5.2 : 3.1);
      if (this.fightTeacherHp > 0 && tier !== 'light') {
        this.fightTeacherAiState = 'stagger';
        this.fightTeacherAction = 'hit';
        this.fightTeacherActionTime = 0;
        this.fightTeacherActionDur = tier === 'special' ? 0.56 : 0.36;
      }
    }

    if (this.fightTeacherHp <= 0) {
      this.finishFight('win', false);
    }
  }

  private updateFightTeacherAi(dt: number): void {
    const opp = FIGHT_OPPONENTS[this.fightOpponentId];
    const toPX = this.px - this.fightTeacherX;
    const toPZ = this.pz - this.fightTeacherZ;
    const dist = Math.hypot(toPX, toPZ);
    const nx = toPX / Math.max(0.01, dist);
    const nz = toPZ / Math.max(0.01, dist);

    // Smoothly face student
    const desiredYaw = Math.atan2(toPX, toPZ);
    let yDiff = desiredYaw - this.fightTeacherYaw;
    while (yDiff > Math.PI) yDiff -= Math.PI * 2;
    while (yDiff < -Math.PI) yDiff += Math.PI * 2;
    this.fightTeacherYaw += yDiff * Math.min(1, dt * 8.5);

    // Knockback decay
    if (Math.hypot(this.fightTeacherKnockX, this.fightTeacherKnockZ) > 0.05) {
      const kPos = this.clampToArena(
        this.fightTeacherX + this.fightTeacherKnockX * dt,
        this.fightTeacherZ + this.fightTeacherKnockZ * dt,
      );
      this.fightTeacherX = kPos.x;
      this.fightTeacherZ = kPos.z;
      this.fightTeacherKnockX = THREE.MathUtils.damp(this.fightTeacherKnockX, 0, 9.5, dt);
      this.fightTeacherKnockZ = THREE.MathUtils.damp(this.fightTeacherKnockZ, 0, 9.5, dt);
    }

    this.fightTeacherAiTimer -= dt;

    switch (this.fightTeacherAiState) {
      case 'stagger': {
        this.fightTeacherActionTime += dt;
        if (this.fightTeacherActionTime >= this.fightTeacherActionDur) {
          this.fightTeacherAiState = 'circle';
          this.fightTeacherAiTimer = 0.45 + Math.random() * 0.4;
          this.fightTeacherAction = 'idle';
        }
        break;
      }
      case 'circle': {
        const rightX = -nz;
        const rightZ = nx;
        const approachFactor = dist > 2.8 ? 0.85 : dist < 1.85 ? -0.4 : 0.1;
        const moveX = (nx * approachFactor + rightX * this.fightTeacherStrafeDir * 0.65) * opp.speed * 0.72 * dt;
        const moveZ = (nz * approachFactor + rightZ * this.fightTeacherStrafeDir * 0.65) * opp.speed * 0.72 * dt;
        const next = this.clampToArena(this.fightTeacherX + moveX, this.fightTeacherZ + moveZ);
        this.fightTeacherX = next.x;
        this.fightTeacherZ = next.z;
        this.fightTeacherWalkCycle += dt * 7.8;
        this.fightTeacherAction = 'walk';

        if (this.fightTeacherAiTimer <= 0) {
          const r = Math.random();
          if (dist < 2.65 && r < 0.72 * opp.aggression) {
            this.fightTeacherAiState = 'windup';
            this.fightTeacherAttackKind = r < 0.25 ? 'heavy' : r < 0.42 && opp.id === 'principal' ? 'special' : 'light';
            this.fightTeacherAiTimer = this.fightTeacherAttackKind === 'light' ? 0.34 : 0.56;
            this.fightTeacherAction = 'idle';
          } else if (dist < 3.0 && r > 0.78) {
            this.fightTeacherAiState = 'block';
            this.fightTeacherAiTimer = 0.7;
            this.fightTeacherAction = 'block';
          } else {
            this.fightTeacherAiState = 'approach';
            this.fightTeacherAiTimer = 0.95;
            this.fightTeacherStrafeDir = Math.random() < 0.5 ? -1 : 1;
          }
        }
        break;
      }
      case 'approach': {
        const next = this.clampToArena(
          this.fightTeacherX + nx * opp.speed * dt,
          this.fightTeacherZ + nz * opp.speed * dt,
        );
        this.fightTeacherX = next.x;
        this.fightTeacherZ = next.z;
        this.fightTeacherWalkCycle += dt * 10.2;
        this.fightTeacherAction = 'walk';
        if (dist < 2.25) {
          this.fightTeacherAiState = 'windup';
          this.fightTeacherAttackKind = Math.random() < 0.38 ? 'heavy' : 'light';
          this.fightTeacherAiTimer = this.fightTeacherAttackKind === 'light' ? 0.32 : 0.54;
          this.fightTeacherAction = 'idle';
        } else if (this.fightTeacherAiTimer <= 0) {
          this.fightTeacherAiState = 'circle';
          this.fightTeacherAiTimer = 0.8;
        }
        break;
      }
      case 'block': {
        this.fightTeacherAction = 'block';
        if (this.fightTeacherAiTimer <= 0) {
          this.fightTeacherAiState = 'circle';
          this.fightTeacherAiTimer = 0.6;
        }
        break;
      }
      case 'windup': {
        this.fightTeacherAction = 'idle';
        if (this.fightTeacherAiTimer <= 0) {
          this.fightTeacherAiState = 'attack';
          this.fightTeacherAction =
            this.fightTeacherAttackKind === 'special'
              ? 'special'
              : this.fightTeacherAttackKind === 'heavy'
                ? 'cross'
                : 'jab';
          this.fightTeacherActionTime = 0;
          this.fightTeacherActionDur =
            this.fightTeacherAttackKind === 'special' ? 0.72 : this.fightTeacherAttackKind === 'heavy' ? 0.5 : 0.36;
          this.fightTeacherHitApplied = false;
          this.audio.playWhoosh(this.fightTeacherAttackKind !== 'light');
        }
        break;
      }
      case 'attack': {
        this.fightTeacherActionTime += dt;
        const u = this.fightTeacherActionTime / Math.max(0.01, this.fightTeacherActionDur);
        const strike =
          this.fightTeacherAttackKind === 'special' ? u >= 0.45 && u <= 0.66 : u >= 0.32 && u <= 0.6;
        if (strike && !this.fightTeacherHitApplied) {
          this.fightTeacherHitApplied = true;
          const colorHex = this.fightTeacherAttackKind === 'special' ? 0xef4444 : 0xf97316;
          this.spawnSlashEffect(
            this.fightTeacherX + nx * 1.0,
            1.28,
            this.fightTeacherZ + nz * 1.0,
            this.fightTeacherYaw,
            colorHex,
            this.fightTeacherAttackKind === 'special' ? 1.85 : 1.25,
            0.2,
            -0.45,
          );
          const range = this.fightTeacherAttackKind === 'special' ? 3.1 : 2.35;
          if (dist <= range) {
            const rawDmg =
              this.fightTeacherAttackKind === 'special'
                ? opp.damageHeavy + 6
                : this.fightTeacherAttackKind === 'heavy'
                  ? opp.damageHeavy
                  : opp.damageLight;
            this.applyHitToPlayer(rawDmg, this.fightTeacherAttackKind, nx, nz);
          }
        }
        if (this.fightTeacherActionTime >= this.fightTeacherActionDur) {
          this.fightTeacherAiState = 'recover';
          this.fightTeacherAiTimer = 0.42 + Math.random() * 0.45;
          this.fightTeacherAction = 'idle';
        }
        break;
      }
      case 'recover': {
        this.fightTeacherAction = 'idle';
        if (this.fightTeacherAiTimer <= 0) {
          this.fightTeacherAiState = 'circle';
          this.fightTeacherAiTimer = 0.55 + Math.random() * 0.65;
          this.fightTeacherStrafeDir = Math.random() < 0.5 ? -1 : 1;
        }
        break;
      }
      case 'ko': {
        this.fightTeacherActionTime += dt;
        break;
      }
    }
  }

  private applyHitToPlayer(damage: number, tier: 'light' | 'heavy' | 'special', dirX: number, dirZ: number): void {
    if (this.fightInvulnTimer > 0) {
      this.spawnFightPopup(this.px, 2.15, this.pz, 'DODGED!', '#86efac', 1.0);
      this.score += 50;
      return;
    }

    const blocked = this.fightBlocking && tier !== 'special';
    const finalDmg = blocked ? Math.max(2, Math.round(damage * 0.25)) : damage;
    this.fightPlayerHp = Math.max(0, this.fightPlayerHp - finalDmg);

    if (blocked) {
      this.audio.playBlockClang();
      this.particles.spawnBurst(this.px - dirX * 0.25, 1.35, this.pz - dirZ * 0.25, 0x93c5fd, 14);
      this.spawnFightPopup(this.px, 2.2, this.pz, `GUARD -${finalDmg}`, '#93c5fd', 0.92);
      this.shakeAmp = Math.max(this.shakeAmp, 0.25);
    } else {
      this.fightComboCount = 0;
      this.audio.playHitImpact(tier);
      this.damageFlash = tier === 'light' ? 0.42 : 0.72;
      this.hitstopTimer = tier === 'special' ? 0.08 : 0.045;
      this.shakeAmp = Math.max(this.shakeAmp, tier === 'special' ? 1.1 : 0.65);
      this.particles.spawnBurst(this.px - dirX * 0.25, 1.32, this.pz - dirZ * 0.25, 0xff4d4f, 22);
      this.spawnFightPopup(this.px, 2.2, this.pz, `-${finalDmg}`, '#f87171', tier === 'special' ? 1.25 : 1.05);

      this.fightPlayerKnockX = dirX * (tier === 'special' ? 7.2 : 4.2);
      this.fightPlayerKnockZ = dirZ * (tier === 'special' ? 7.2 : 4.2);
      if (this.fightPlayerHp > 0) {
        this.fightPlayerAction = 'hit';
        this.fightPlayerActionTime = 0;
        this.fightPlayerActionDur = 0.3;
      }
    }

    if (this.fightPlayerHp <= 0) {
      this.finishFight('lose', false);
    }
  }

  private finishFight(outcome: 'win' | 'lose', isTimeout: boolean): void {
    const opp = FIGHT_OPPONENTS[this.fightOpponentId];
    this.fightResult = isTimeout ? 'timeout' : outcome;
    this.fightBanner = isTimeout
      ? outcome === 'win'
        ? `TIME UP — ${this.studentName.toUpperCase()} WINS!`
        : `TIME UP — ${opp.name.toUpperCase()} WINS!`
      : 'K.O.!';
    this.audio.playKoGong();
    this.hitstopTimer = 0.11;
    this.shakeAmp = 1.2;

    if (outcome === 'win') {
      this.fightTeacherAiState = 'ko';
      this.fightTeacherAction = 'ko';
      this.fightTeacherActionTime = 0;
      this.fightTeacherActionDur = 0.9;
      this.fightPlayerAction = 'victory';
      this.score += 1000;
      this.saveBestRecords(99 - this.fightRoundTimer, this.score);
      this.particles.spawnBurst(this.fightTeacherX, 1.5, this.fightTeacherZ, 0xfde047, 40);
      this.showCaption(opp.name.toUpperCase(), opp.winLine, 'win');
      this.audio.speakHindi(opp.winLineHi, opp.winLine, opp.role, true);
    } else {
      this.fightPlayerAction = 'ko';
      this.fightPlayerActionTime = 0;
      this.fightPlayerActionDur = 0.9;
      this.fightTeacherAction = 'victory';
      this.showCaption(opp.name.toUpperCase(), opp.loseLine, 'loss');
      this.audio.speakHindi(opp.loseLineHi, opp.loseLine, opp.role, true);
    }
    this.pushHudSnapshot(true);
  }

  private computeInteractPrompt(): string | null {
    if (this.mode === 'fight') return null;
    if (this.teacherConversation) return 'Press E — Close conversation';
    if (this.hiddenLocker) return 'Press E — Exit Steel Almirah';
    if (this.seatedOn) return 'Press E or WASD — Stand Up';
    if (FLOOR_STAIRS.some(({ x, z }) => Math.hypot(this.px - x, this.pz - z) < 2.4)) {
      return `Press E — Go to ${this.floorLevel === 0 ? 'First Floor' : 'Ground Floor'}`;
    }
    const teacher = this.getNearestTeacher(3.2);
    if (teacher && this.hasDoorLineOfSight(this.px, this.pz, teacher.x, teacher.z)) {
      return `Press E — Talk to ${teacher.cfg.name}`;
    }
    const door = this.getNearestDoor(2.9);
    if (door) {
      return `Press E — ${door.isOpen ? 'Close' : 'Open'} ${door.def.label}`;
    }
    const gateDist = Math.hypot(this.px - GATE_POS.x, this.pz - GATE_POS.z);
    if (gateDist < 3.4) {
      return `Press E — ${this.gateOpen ? 'Close' : 'Open'} Steel School Gate`;
    }
    const locker = this.getNearestLocker(2.15);
    if (locker) return `Press E — Hide in ${locker.label}`;
    const seat = this.getNearestSeat(2.1);
    if (seat) return `Press E — Sit on ${seat.label}`;
    return null;
  }

  private pushHudSnapshot(_force: boolean): void {
    let minD = 99;
    let danger: HudSnapshot['dangerState'] = 'safe';
    if (this.mode === 'escape') {
      for (const t of this.teachers) {
        if ((t.cfg.floorLevel ?? 0) !== this.floorLevel) continue;
        const d = Math.hypot(t.x - this.px, t.z - this.pz);
        if (d < minD) minD = d;
        if (t.state === 'chase') danger = 'chase';
        else if (t.state === 'investigate' && danger !== 'chase') danger = 'caution';
      }
      if (danger === 'safe' && minD < 8.5) danger = 'caution';
    }

    const teacherLabels =
      this.mode === 'escape'
      ? this.teachers.filter((t) => (t.cfg.floorLevel ?? 0) === this.floorLevel).map((t) => {
          _vec3.set(t.x, this.floorLevel * UPPER_FLOOR_Y + 2.65, t.z);
            _vec3b.copy(_vec3).project(this.camera);
            const dist = Math.hypot(t.x - this.px, t.z - this.pz);
            const inFront = _vec3b.z > 0 && _vec3b.z < 1 && dist < 19;
            const los = this.phase === 'playing' ? hasLineOfSight(this.px, this.pz, t.x, t.z) : true;
            return {
              id: t.cfg.id,
              name: t.cfg.name,
              state: t.state,
              color: t.state === 'chase' ? '#ef4444' : t.cfg.color,
              sx: (_vec3b.x + 1) * 0.5,
              sy: (-_vec3b.y + 1) * 0.5,
              visible: inFront && los && _vec3b.x > -0.9 && _vec3b.x < 0.9 && _vec3b.y > -0.85 && _vec3b.y < 0.9,
            };
          })
        : [];

    let fightState: FightHudState | null = null;
    if (this.mode === 'fight') {
      const opp = FIGHT_OPPONENTS[this.fightOpponentId];
      const damagePopups: DamagePopup[] = [];
      for (const p of this.fightPopups) {
        _vec3.set(p.x, p.y, p.z);
        _vec3b.copy(_vec3).project(this.camera);
        if (_vec3b.z > 0 && _vec3b.z < 1) {
          damagePopups.push({
            id: p.id,
            text: p.text,
            sx: (_vec3b.x + 1) * 0.5,
            sy: (-_vec3b.y + 1) * 0.5,
            color: p.color,
            alpha: Math.max(0, 1 - p.age / p.maxAge),
            scale: p.scale,
          });
        }
      }
      fightState = {
        studentName: this.studentName,
        opponentId: this.fightOpponentId,
        opponentName: opp.name,
        opponentTitle: opp.title,
        playerHp: Math.round(this.fightPlayerHp),
        playerMaxHp: this.fightPlayerMaxHp,
        playerStamina: Math.round(this.stamina),
        teacherHp: Math.round(this.fightTeacherHp),
        teacherMaxHp: this.fightTeacherMaxHp,
        roundTimer: Math.ceil(this.fightRoundTimer),
        comboCount: this.fightComboCount,
        playerBlocking: this.fightBlocking,
        teacherWindup: this.fightTeacherAiState === 'windup',
        result: this.fightResult,
        bannerText: this.fightBanner,
        damagePopups,
      };
    }

    this.onHudUpdate({
      mode: this.mode,
      cameraMode: this.cameraMode,
      phase: this.phase,
      score: this.score,
      stamina: Math.round(this.stamina),
      noiseLevel: Math.round(this.noiseLevel),
      elapsedSec: this.elapsedSec,
      crouching: this.crouching,
      sprinting: this.sprinting,
      seated: Boolean(this.seatedOn),
      hiddenInLocker: Boolean(this.hiddenLocker),
      pointerLocked: this.pointerLocked,
      muted: this.audio.isMuted(),
      voicesEnabled: this.audio.isVoicesEnabled(),
      hindiVoiceName: this.audio.getVoiceLabel(),
      closestTeacherDist: minD,
      dangerState: danger,
      interactPrompt: this.phase === 'playing' ? this.computeInteractPrompt() : null,
      teacherConversation: this.teacherConversation,
      activeTask: this.activeTask,
      caption: this.caption,
      caughtBy: this.caughtBy,
      caughtByName: this.caughtByName,
      caughtLine: this.caughtLine,
      interrogation: this.interrogation,
      exploredCount: this.discoveredZones.size,
      totalExploreZones: EXPLORE_ZONES.length,
      discoveredZones: Array.from(this.discoveredZones),
      excusesPassed: this.excusesPassed,
      strikes: this.strikes,
      maxStrikes: this.maxStrikes,
      bestTimeSec: this.bestTimeSec,
      bestScore: this.bestScore,
      zoneLabel: this.mode === 'fight'
        ? 'Central Atrium Arena'
        : `${getZoneLabel(this.px, this.pz)}${this.floorLevel === 1 ? ' · First Floor' : ''}`,
      player: { x: this.px, z: this.pz, yaw: this.pyaw },
      teachers:
        this.mode === 'escape'
          ? this.teachers.filter((t) => (t.cfg.floorLevel ?? 0) === this.floorLevel).map((t) => ({
              x: t.x,
              z: t.z,
              yaw: t.yaw,
              color: t.cfg.color,
              state: t.state,
              label: t.cfg.name,
            }))
          : [],
      lockers: this.lockers.map((l) => ({ x: l.x, z: l.z })),
      gateOpen: this.gateOpen,
      teacherLabels,
      damageFlash: this.damageFlash,
      fight: fightState,
    });
  }

  public dispose(): void {
    this.disposed = true;
    this.avatarRequestId += 1;
    this.fightAvatarRequestId += 1;
    this.playerAvatar?.dispose();
    this.playerAvatar = null;
    this.fightTeacherAvatar?.dispose();
    this.fightTeacherAvatar = null;
    this.teachers.forEach((teacher) => teacher.avatar?.dispose());
    this.seatedClassmates.forEach((classmate) => classmate.avatar?.dispose());
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    if (this.listenersBound) {
      window.removeEventListener('resize', this.onResizeBound);
      window.removeEventListener('keydown', this.onKeyDownBound);
      window.removeEventListener('keyup', this.onKeyUpBound);
      window.removeEventListener('mousemove', this.onMouseMoveBound);
      window.removeEventListener('mouseup', this.onMouseUpBound);
      document.removeEventListener('pointerlockchange', this.onPointerLockChangeBound);
      this.renderer?.domElement?.removeEventListener('mousedown', this.onMouseDownBound);
      this.renderer?.domElement?.removeEventListener('webglcontextlost', this.onContextLostBound);
      this.renderer?.domElement?.removeEventListener('webglcontextrestored', this.onContextRestoredBound);
    }

    this.scene?.traverse((obj) => {
      if ((obj as THREE.Mesh).isMesh || (obj as THREE.InstancedMesh).isInstancedMesh) {
        const m = obj as THREE.Mesh;
        m.geometry?.dispose();
        if (Array.isArray(m.material)) m.material.forEach((mm) => mm.dispose());
        else m.material?.dispose();
      }
    });

    this.reflector?.dispose();
    this.nightEnv?.dispose();
    this.particles?.dispose();
    this.textures?.dispose();
    this.audio.dispose();
    this.renderer?.dispose();
  }
}
