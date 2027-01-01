import { BenchDef, FightOpponentId, FloorLevel, InteractiveDoorDef, LockerDef, OpenWorldBuilding, OpenWorldRoad, SeatDef, SpawnRoomDef, SpawnRoomId, TeacherConfig, TeacherRole, TeacherTaskDef, WallBox } from './types';

// Exact 1:1 floor plan layout matching the user's school interior sketch:
// - North (-Z) = TOP of sketch: School Entrance (center), Principal Office (left), Fees Counter (right)
// - Center = Open-air CAMPUS courtyard (x: -21..11, z: -14..19)
// - Left Wing (-X) = Class 10 corridor + Class 10-A / 10-B / 10-C (30 seats each, Girls + Boys rows)
// - Right Wing (+X) = Class 12 two-column wing separated by vertical East Corridor:
//     Inner column: Class 12-D, Class 12-C, Class 12-A1 (30 seats each)
//     Outer column: Class 12-B, Class 12-B1, Class 12-A (30 seats each)
// - Bottom-Left (+Z, -X) = Side Entrance + Boys Washroom (left) + Girls Washroom (right)
export const WORLD_HALF = 46;
export const WALL_HEIGHT = 4.6;
export const UPPER_FLOOR_Y = 5.2;
export const CLASSROOMS = [
  { id: '10a', label: 'Class 10-A', x: -30.2, z: -12.25 },
  { id: '10b', label: 'Class 10-B', x: -30.2, z: -1.25 },
  { id: '10c', label: 'Class 10-C', x: -30.2, z: 9.75 },
  { id: '12d', label: 'Class 12-D', x: 16.8, z: -12.25 },
  { id: '12c', label: 'Class 12-C', x: 16.8, z: -1.25 },
  { id: '12a1', label: 'Class 12-A1', x: 16.8, z: 9.75 },
  { id: '12b', label: 'Class 12-B', x: 31.6, z: -12.25 },
  { id: '12b1', label: 'Class 12-B1', x: 31.6, z: -1.25 },
  { id: '12a', label: 'Class 12-A', x: 31.6, z: 9.75 },
] as const;
export const CLASSROOM_FLOOR_LEVELS = [0, 1] as const satisfies readonly FloorLevel[];
export const FLOOR_STAIRS = [
  { id: 'west-stairs', x: -23.2, z: -7.0 },
  { id: 'east-stairs', x: 24.2, z: -7.0 },
] as const;
export function getFloorChangeAtStairs(x: number, z: number, currentFloor: FloorLevel): FloorLevel | null {
  if (!Number.isFinite(x) || !Number.isFinite(z)) return null;
  if (!FLOOR_STAIRS.some((stair) => Math.hypot(x - stair.x, z - stair.z) < 2.4)) return null;
  return currentFloor === 0 ? 1 : 0;
}
export const GATE_POS = { x: 0, z: -41.0 };
export const CAMPUS_GATE_POS = { x: -5.0, z: -14.0 };
export const SCHOOL_ENTRANCE_Z = -27.0;
export const PLAYER_SPAWN = { x: 0, z: -44.2, yaw: Math.PI };
export const OPEN_WORLD_ROADS: OpenWorldRoad[] = [
  { id: 'freedom-road', name: 'Freedom Road', x1: 0, z1: -41.0, x2: 0, z2: -140, width: 12 },
  { id: 'north-boulevard', name: 'North Boulevard', x1: -190, z1: -140, x2: 190, z2: -140, width: 14 },
  { id: 'west-avenue', name: 'West Avenue', x1: -110, z1: -190, x2: -110, z2: 180, width: 12 },
  { id: 'east-avenue', name: 'East Avenue', x1: 110, z1: -190, x2: 110, z2: 180, width: 12 },
  { id: 'west-academy-road', name: 'Academy Road', x1: -74, z1: -72, x2: -74, z2: 92, width: 10 },
  { id: 'east-academy-road', name: 'Academy Road', x1: 74, z1: -72, x2: 74, z2: 92, width: 10 },
  { id: 'north-cross-street', name: 'Market Street', x1: -190, z1: -72, x2: 190, z2: -72, width: 10 },
  { id: 'southwest-cross-street', name: 'Market Street', x1: -190, z1: 4, x2: -46, z2: 4, width: 10 },
  { id: 'southeast-cross-street', name: 'Market Street', x1: 46, z1: 4, x2: 190, z2: 4, width: 10 },
  { id: 'south-cross-street', name: 'Garden Street', x1: -190, z1: 92, x2: 190, z2: 92, width: 10 },
  { id: 'north-market-link', name: 'Market Link', x1: -74, z1: -140, x2: -74, z2: -72, width: 10 },
  { id: 'east-market-link', name: 'Market Link', x1: 74, z1: -140, x2: 74, z2: -72, width: 10 },
];

const buildingRows = [-176, -105, -24, 58, 153];
const buildingColumns = [-158, -128, -52, 52, 128, 158];
const buildingColors = [0xc6a98a, 0xb9c2c2, 0xd4b67f, 0xa9b8a7, 0xc98d72];
export const OPEN_WORLD_BUILDINGS: OpenWorldBuilding[] = buildingRows.flatMap((z, row) =>
  buildingColumns.map((x, column) => {
    const seed = row * 17 + column * 11;
    return {
      id: `district-${row}-${column}`,
      x,
      z,
      w: 15 + (seed % 4) * 1.8,
      d: 16 + (seed % 3) * 2.2,
      h: 7 + (seed % 5) * 1.35,
      color: buildingColors[(row * 2 + column) % buildingColors.length],
    };
  }),
);

export const SPAWN_ROOMS: SpawnRoomDef[] = [
  { id: '10a', label: 'Class 10-A', shortLabel: '10-A', wing: 'Left Wing', x: -30.5, z: -7.2, yaw: 0 },
  { id: '10b', label: 'Class 10-B', shortLabel: '10-B', wing: 'Left Wing · Maths Sir', x: -30.5, z: 3.8, yaw: 0 },
  { id: '10c', label: 'Class 10-C', shortLabel: '10-C', wing: 'Left Wing', x: -30.5, z: 14.8, yaw: 0 },
  { id: '12d', label: 'Class 12-D', shortLabel: '12-D', wing: 'East Inner · Duggu Sir', x: 16.4, z: -7.2, yaw: 0 },
  { id: '12c', label: 'Class 12-C', shortLabel: '12-C', wing: 'East Inner · Hindi Maam', x: 16.4, z: 3.8, yaw: 0 },
  { id: '12a1', label: 'Class 12-A1', shortLabel: '12-A1', wing: 'East Inner', x: 16.4, z: 14.8, yaw: 0 },
  { id: '12b', label: 'Class 12-B', shortLabel: '12-B', wing: 'East Outer · Canteen Sir', x: 32.0, z: -7.2, yaw: 0 },
  { id: '12b1', label: 'Class 12-B1', shortLabel: '12-B1', wing: 'East Outer', x: 32.0, z: 3.8, yaw: 0 },
  { id: '12a', label: 'Class 12-A', shortLabel: '12-A', wing: 'East Outer', x: 32.0, z: 14.8, yaw: 0 },
];

export function getSpawnPoint(roomId?: SpawnRoomId): { x: number; z: number; yaw: number } {
  const found = SPAWN_ROOMS.find((r) => r.id === roomId);
  return found ? { x: found.x, z: found.z, yaw: found.yaw } : PLAYER_SPAWN;
}

export const CAMPUS_RECT = { x1: -21.0, z1: -14.0, x2: 11.0, z2: 19.0 };

function wall(
  id: string,
  x1: number,
  z1: number,
  x2: number,
  z2: number,
  thickness = 0.52,
  h = WALL_HEIGHT,
  kind: WallBox['kind'] = 'solid',
  shutterDir?: -1 | 1,
): WallBox {
  const cx = (x1 + x2) * 0.5;
  const cz = (z1 + z2) * 0.5;
  const dx = Math.abs(x2 - x1);
  const dz = Math.abs(z2 - z1);
  const w = dx >= dz ? dx + thickness : thickness;
  const d = dz > dx ? dz + thickness : thickness;
  return {
    id,
    x: cx,
    z: cz,
    w,
    d,
    h,
    y: 0,
    kind,
    blocksVision: kind === 'solid' || kind === 'pillar' || kind === 'glass_wall' || kind === 'open_window_wall',
    blocksMove: true,
    shutterDir,
  };
}

/**
 * Transform a bench-local (lx, lz) point into world (x, z) using Three.js right-handed Y rotation.
 * Local rotY = 0 -> desk at -Z (North), seat at +Z (South), facing -Z.
 * rotY = +Math.PI / 2 -> desk at -X (West chalkboard), seat at +X (East), facing -X.
 * rotY = -Math.PI / 2 -> desk at +X (East chalkboard), seat at -X (West), facing +X.
 */
export function benchLocalToWorld(
  bx: number,
  bz: number,
  rotY: number,
  lx: number,
  lz: number,
): { x: number; z: number } {
  const c = Math.cos(rotY);
  const s = Math.sin(rotY);
  return {
    x: bx + lx * c + lz * s,
    z: bz - lx * s + lz * c,
  };
}

// 2-column classroom layout (Girls Row + Boys Row), 5 rows x 2 cols x 3 seats = 30 seats per classroom!
// All benches have rotY = 0 so every student faces North (-Z) straight toward the North wall blackboard!
function makeNorthFacingClassBenches(
  roomId: string,
  roomLabel: string,
  zWall: number,
  girlsX: number,
  boysX: number,
  width = 2.75,
): BenchDef[] {
  const out: BenchDef[] = [];
  const rowOffsets = [3.25, 4.75, 6.25, 7.75, 9.25];
  rowOffsets.forEach((off, i) => {
    const rz = zWall + off;
    out.push({
      id: `bench-${roomId}-g${i + 1}`,
      x: girlsX,
      z: rz,
      rotY: 0,
      room: roomLabel,
      rowType: 'girls',
      seatCount: 3,
      width,
      depth: 0.94,
    });
    out.push({
      id: `bench-${roomId}-b${i + 1}`,
      x: boysX,
      z: rz,
      rotY: 0,
      room: roomLabel,
      rowType: 'boys',
      seatCount: 3,
      width,
      depth: 0.94,
    });
  });
  return out;
}

// === ALL 9 CLASSROOMS: 30 SEATS EACH (15 GIRLS + 15 BOYS) = 270 TOTAL SIT-ABLE SEATS ===
// Every classroom faces NORTH (rotY = 0) straight toward its North-wall blackboard beside the almirah!
export const CLASS_BENCHES: BenchDef[] = [
  // LEFT WING: CLASS 10 (Girls near West 3 open windows, Boys near corridor door)
  ...makeNorthFacingClassBenches('10a', 'Class 10-A', -14.0, -33.0, -28.0),
  ...makeNorthFacingClassBenches('10b', 'Class 10-B', -3.0, -33.0, -28.0),
  ...makeNorthFacingClassBenches('10c', 'Class 10-C', 8.0, -33.0, -28.0),

  // RIGHT WING INNER COLUMN: CLASS 12-D, 12-C, 12-A1 (Girls near Campus 3 open windows, Boys near East corridor)
  ...makeNorthFacingClassBenches('12d', 'Class 12-D', -14.0, 13.9, 18.9),
  ...makeNorthFacingClassBenches('12c', 'Class 12-C', -3.0, 13.9, 18.9),
  ...makeNorthFacingClassBenches('12a1', 'Class 12-A1', 8.0, 13.9, 18.9),

  // RIGHT WING OUTER COLUMN: CLASS 12-B, 12-B1, 12-A (Girls near East 3 open windows, Boys near East corridor)
  ...makeNorthFacingClassBenches('12b', 'Class 12-B', -14.0, 34.5, 29.5),
  ...makeNorthFacingClassBenches('12b1', 'Class 12-B1', -3.0, 34.5, 29.5),
  ...makeNorthFacingClassBenches('12a', 'Class 12-A', 8.0, 34.5, 29.5),
];

// Auto-generate individual sit-able SeatDefs from CLASS_BENCHES
export const SEATS: SeatDef[] = [];
CLASS_BENCHES.forEach((b) => {
  const halfSpacing = Math.max(0.75, (b.width - 0.65) * 0.5);
  const localXs = [-halfSpacing, 0, halfSpacing];
  localXs.forEach((lx, idx) => {
    const pos = benchLocalToWorld(b.x, b.z, b.rotY, lx, 0.34);
    const rowTag = b.rowType === 'girls' ? 'Girls' : b.rowType === 'boys' ? 'Boys' : 'Seat';
    SEATS.push({
      id: `seat-${b.id}-${idx + 1}`,
      benchId: b.id,
      x: pos.x,
      z: pos.z,
      seatY: 0.45,
      faceYaw: b.rotY + Math.PI, // StudentRig forward is +Z; +PI aims student straight at desk & chalkboard
      rowType: b.rowType,
      label: `${b.room} · ${rowTag} Row`,
    });
  });
});

// Convert CLASS_BENCHES into rotated AABB collision boxes
const BENCH_WALLS: WallBox[] = CLASS_BENCHES.map((b) => {
  const rotated = Math.abs(Math.sin(b.rotY)) > 0.7;
  return {
    id: b.id,
    x: b.x,
    z: b.z,
    w: rotated ? b.depth : b.width,
    d: rotated ? b.width : b.depth,
    h: 0.78,
    y: 0,
    kind: 'low_desk',
    blocksVision: false,
    blocksMove: true,
  };
});

export const MAP_WALLS: WallBox[] = [
  // === OUTER NORTH CAMPUS YARD & MAIN GATE (z = -41.0, x ∈ [-38, 38]) ===
  wall('outer-n-w', -38, -41.0, -3.5, -41.0, 0.8, 4.4, 'solid'),
  wall('outer-n-e', 3.5, -41.0, 38, -41.0, 0.8, 4.4, 'solid'),
  { id: 'gate-pillar-l', x: -3.6, z: -41.0, w: 1.35, d: 1.35, h: 6.4, y: 0, kind: 'pillar', blocksVision: true, blocksMove: true },
  { id: 'gate-pillar-r', x: 3.6, z: -41.0, w: 1.35, d: 1.35, h: 6.4, y: 0, kind: 'pillar', blocksVision: true, blocksMove: true },
  wall('outer-yard-w', -38, -41.0, -38, -27.0, 0.8, 4.4, 'solid'),
  wall('outer-yard-e', 38, -41.0, 38, -27.0, 0.8, 4.4, 'solid'),
  wall('outer-yard-sw', -38, -27.0, -21.0, -27.0, 0.8, 4.4, 'solid'),
  wall('outer-yard-se', 19.0, -27.0, 38, -27.0, 0.8, 4.4, 'solid'),

  // === TOP SCHOOL ENTRANCE BLOCK (z ∈ [-27, -19], x ∈ [-21, 19]) ===
  // Front wall with grand School Entrance doorway x ∈ [-3.5, 3.5]
  wall('ent-front-w', -21.0, -27.0, -3.6, -27.0, 0.72, WALL_HEIGHT, 'solid'),
  wall('ent-front-e', 3.6, -27.0, 19.0, -27.0, 0.72, WALL_HEIGHT, 'solid'),
  { id: 'ent-pillar-l', x: -3.7, z: -27.0, w: 0.95, d: 1.05, h: WALL_HEIGHT, y: 0, kind: 'pillar', blocksVision: true, blocksMove: true },
  { id: 'ent-pillar-r', x: 3.7, z: -27.0, w: 0.95, d: 1.05, h: WALL_HEIGHT, y: 0, kind: 'pillar', blocksVision: true, blocksMove: true },

  // Principal Office (x: -21..-7.5, z: -27..-19)
  wall('prin-w', -21.0, -27.0, -21.0, -19.0, 0.65, WALL_HEIGHT, 'solid'),
  wall('prin-e', -7.5, -27.0, -7.5, -19.0, 0.48, WALL_HEIGHT, 'glass_wall'),
  wall('prin-s-w', -21.0, -19.0, -15.8, -19.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('prin-s-e', -12.6, -19.0, -7.5, -19.0, 0.48, WALL_HEIGHT, 'glass_wall'),
  // Principal desk
  { id: 'prin-desk', x: -14.2, z: -24.2, w: 3.4, d: 1.25, h: 0.9, y: 0, kind: 'low_desk', blocksVision: false, blocksMove: true },

  // Fees Counter (x: 5.5..19.0, z: -27..-19)
  wall('fees-e', 19.0, -27.0, 19.0, -19.0, 0.65, WALL_HEIGHT, 'solid'),
  wall('fees-w-n', 5.5, -27.0, 5.5, -24.2, 0.48, WALL_HEIGHT, 'solid'),
  wall('fees-w-glass', 5.5, -24.2, 5.5, -20.8, 0.4, WALL_HEIGHT, 'glass_wall'),
  wall('fees-w-s', 5.5, -20.8, 5.5, -19.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('fees-s-w', 5.5, -19.0, 11.2, -19.0, 0.48, WALL_HEIGHT, 'glass_wall'),
  wall('fees-s-e', 14.5, -19.0, 19.0, -19.0, 0.48, WALL_HEIGHT, 'solid'),
  // Fees payment counter inside Fees Counter room
  { id: 'fees-counter-desk', x: 7.4, z: -23.0, w: 1.1, d: 5.2, h: 1.05, y: 0, kind: 'counter', blocksVision: false, blocksMove: true },

  // Outer wing caps flanking North Horizontal Corridor (z ∈ [-19, -14])
  wall('ncor-nw-top', -36.0, -19.0, -21.0, -19.0, 0.65, WALL_HEIGHT, 'solid'),
  wall('ncor-ne-top', 19.0, -19.0, 37.5, -19.0, 0.65, WALL_HEIGHT, 'solid'),
  wall('ncor-w-cap', -36.0, -19.0, -36.0, -14.0, 0.72, WALL_HEIGHT, 'solid'),
  wall('ncor-e-cap', 37.5, -19.0, 37.5, -14.0, 0.72, WALL_HEIGHT, 'solid'),

  // === CENTRAL OPEN-AIR CAMPUS COURTYARD BORDER (x: -21..11, z: -14..19) ===
  // Fully enclosed on West, South & East; ONLY ONE opening at North (-5.0, -14.0) beside Principal Office with an interactive Campus Gate!
  wall('camp-n-l', -21.0, -14.0, -7.0, -14.0, 0.54, WALL_HEIGHT, 'solid'),
  wall('camp-n-r', -3.0, -14.0, 11.0, -14.0, 0.54, WALL_HEIGHT, 'solid'),
  wall('camp-w-solid', -21.0, -14.0, -21.0, 19.0, 0.56, WALL_HEIGHT, 'solid'),
  wall('camp-s-solid', -21.0, 19.0, 11.0, 19.0, 0.56, WALL_HEIGHT, 'solid'),
  // Corridor seating collisions (Principal Office steel waiting benches + Campus Gate reception sofa)
  { id: 'prin-bench-w', x: -18.3, z: -18.42, w: 2.15, d: 0.62, h: 0.82, y: 0, kind: 'low_desk', blocksVision: false, blocksMove: true },
  { id: 'prin-bench-e', x: -10.1, z: -18.42, w: 2.15, d: 0.62, h: 0.82, y: 0, kind: 'low_desk', blocksVision: false, blocksMove: true },
  { id: 'campus-gate-sofa', x: -0.9, z: -14.74, w: 2.48, d: 0.88, h: 0.85, y: 0, kind: 'low_desk', blocksVision: false, blocksMove: true },
  // East side of CAMPUS: 3 OPEN windows per classroom for Class 12-D, 12-C, 12-A1 (old chalkboard wall, shutters open West into Campus!)
  wall('camp-e-12d', 11.0, -14.0, 11.0, -3.0, 0.56, WALL_HEIGHT, 'open_window_wall', -1),
  wall('camp-e-12c', 11.0, -3.0, 11.0, 8.0, 0.56, WALL_HEIGHT, 'open_window_wall', -1),
  wall('camp-e-12a1', 11.0, 8.0, 11.0, 19.0, 0.56, WALL_HEIGHT, 'open_window_wall', -1),

  // === LEFT WING: CLASS 10-A, 10-B, 10-C (x: -36..-25, z: -14..19) ===
  // West outer wall: 3 OPEN windows per classroom (old chalkboard wall, shutters open outward West!)
  wall('lw-outer-10a', -36.0, -14.0, -36.0, -3.0, 0.68, WALL_HEIGHT, 'open_window_wall', -1),
  wall('lw-outer-10b', -36.0, -3.0, -36.0, 8.0, 0.68, WALL_HEIGHT, 'open_window_wall', -1),
  wall('lw-outer-10c', -36.0, 8.0, -36.0, 19.0, 0.68, WALL_HEIGHT, 'open_window_wall', -1),
  // Room dividers
  wall('lw-div-n', -36.0, -14.0, -25.0, -14.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('lw-div-1', -36.0, -3.0, -25.0, -3.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('lw-div-2', -36.0, 8.0, -25.0, 8.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('lw-div-s', -36.0, 19.0, -25.0, 19.0, 0.48, WALL_HEIGHT, 'solid'),
  // Classroom corridor walls keep two separate door openings per room.
  wall('c10a-e1', -25.0, -14.0, -25.0, -12.84, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10a-mid', -25.0, -9.66, -25.0, -7.34, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10a-e2', -25.0, -4.16, -25.0, -3.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10b-e1', -25.0, -3.0, -25.0, -1.84, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10b-mid', -25.0, 1.34, -25.0, 3.66, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10b-e2', -25.0, 6.84, -25.0, 8.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10c-e1', -25.0, 8.0, -25.0, 9.16, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10c-mid', -25.0, 12.34, -25.0, 14.66, 0.48, WALL_HEIGHT, 'solid'),
  wall('c10c-e2', -25.0, 17.84, -25.0, 19.0, 0.48, WALL_HEIGHT, 'solid'),

  // === RIGHT WING INNER COLUMN: CLASS 12-D, 12-C, 12-A1 (x: 11..22, z: -14..19) ===
  wall('rw-in-n', 11.0, -14.0, 22.0, -14.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('rw-in-1', 11.0, -3.0, 22.0, -3.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('rw-in-2', 11.0, 8.0, 22.0, 8.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('rw-in-s', 11.0, 19.0, 22.0, 19.0, 0.56, WALL_HEIGHT, 'solid'),
  // Inner east-corridor classroom walls with paired door openings.
  wall('c12d-e1', 22.0, -14.0, 22.0, -12.84, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12d-mid', 22.0, -9.66, 22.0, -7.34, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12d-e2', 22.0, -4.16, 22.0, -3.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12c-e1', 22.0, -3.0, 22.0, -1.84, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12c-mid', 22.0, 1.34, 22.0, 3.66, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12c-e2', 22.0, 6.84, 22.0, 8.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12a1-e1', 22.0, 8.0, 22.0, 9.16, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12a1-mid', 22.0, 12.34, 22.0, 14.66, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12a1-e2', 22.0, 17.84, 22.0, 19.0, 0.48, WALL_HEIGHT, 'solid'),

  // === RIGHT WING OUTER COLUMN: CLASS 12-B, 12-B1, 12-A (x: 26.5..37.5, z: -14..19) ===
  // East outer wall: 3 OPEN windows per classroom (old chalkboard wall, shutters open outward East!)
  wall('rw-outer-12b', 37.5, -14.0, 37.5, -3.0, 0.68, WALL_HEIGHT, 'open_window_wall', 1),
  wall('rw-outer-12b1', 37.5, -3.0, 37.5, 8.0, 0.68, WALL_HEIGHT, 'open_window_wall', 1),
  wall('rw-outer-12a', 37.5, 8.0, 37.5, 19.0, 0.68, WALL_HEIGHT, 'open_window_wall', 1),
  wall('rw-out-n', 26.5, -14.0, 37.5, -14.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('rw-out-1', 26.5, -3.0, 37.5, -3.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('rw-out-2', 26.5, 8.0, 37.5, 8.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('rw-out-s', 26.5, 19.0, 37.5, 19.0, 0.56, WALL_HEIGHT, 'solid'),
  // West-corridor classroom walls with paired door openings.
  wall('c12b-w1', 26.5, -14.0, 26.5, -12.84, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12b-mid', 26.5, -9.66, 26.5, -7.34, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12b-w2', 26.5, -4.16, 26.5, -3.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12b1-w1', 26.5, -3.0, 26.5, -1.84, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12b1-mid', 26.5, 1.34, 26.5, 3.66, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12b1-w2', 26.5, 6.84, 26.5, 8.0, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12a-w1', 26.5, 8.0, 26.5, 9.16, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12a-mid', 26.5, 12.34, 26.5, 14.66, 0.48, WALL_HEIGHT, 'solid'),
  wall('c12a-w2', 26.5, 17.84, 26.5, 19.0, 0.48, WALL_HEIGHT, 'solid'),
  // South cap closing the East Central Corridor (z = 19.0)
  wall('ecor-s-cap', 22.0, 19.0, 26.5, 19.0, 0.65, WALL_HEIGHT, 'solid'),

  // === BOTTOM-LEFT WING: BOYS WASHROOM + GIRLS WASHROOM (SIDE ENTRANCE CLOSED WITH SOLID WALL!) ===
  // Hallway (x: -36..-9, z: 19..24)
  wall('sw-hall-w', -36.0, 19.0, -36.0, 24.0, 0.72, WALL_HEIGHT, 'solid'),
  wall('sw-hall-e', -9.0, 19.0, -9.0, 24.0, 0.65, WALL_HEIGHT, 'solid'),
  wall('sw-hall-n', -25.0, 19.0, -21.0, 19.0, 0.48, WALL_HEIGHT, 'solid'), // wait, let's leave gap from Left Corridor!
  // Hallway South wall: doors ONLY to Boys Washroom & Girls Washroom — former Side Entrance completely walled off!
  wall('sw-s-1', -36.0, 24.0, -31.8, 24.0, 0.56, WALL_HEIGHT, 'solid'),
  wall('sw-s-2', -28.4, 24.0, -16.2, 24.0, 0.56, WALL_HEIGHT, 'solid'),
  wall('sw-s-4', -12.8, 24.0, -9.0, 24.0, 0.56, WALL_HEIGHT, 'solid'),

  // Boys Washroom (x: -36..-25, z: 24..34)
  wall('bwash-w', -36.0, 24.0, -36.0, 34.0, 0.72, WALL_HEIGHT, 'solid'),
  wall('bwash-e', -25.0, 24.0, -25.0, 34.0, 0.65, WALL_HEIGHT, 'solid'),
  wall('bwash-s', -36.0, 34.0, -25.0, 34.0, 0.72, WALL_HEIGHT, 'solid'),
  // Boys washroom interior stall partitions
  wall('bwash-st1', -33.2, 31.4, -33.2, 34.0, 0.22, 2.2, 'solid'),
  wall('bwash-st2', -30.5, 31.4, -30.5, 34.0, 0.22, 2.2, 'solid'),
  wall('bwash-st3', -27.8, 31.4, -27.8, 34.0, 0.22, 2.2, 'solid'),

  // Girls Washroom (x: -20..-9, z: 24..34)
  wall('gwash-w', -20.0, 24.0, -20.0, 34.0, 0.65, WALL_HEIGHT, 'solid'),
  wall('gwash-e', -9.0, 24.0, -9.0, 34.0, 0.72, WALL_HEIGHT, 'solid'),
  wall('gwash-s', -20.0, 34.0, -9.0, 34.0, 0.72, WALL_HEIGHT, 'solid'),
  // Girls washroom interior stall partitions
  wall('gwash-st1', -17.2, 31.4, -17.2, 34.0, 0.22, 2.2, 'solid'),
  wall('gwash-st2', -14.5, 31.4, -14.5, 34.0, 0.22, 2.2, 'solid'),
  wall('gwash-st3', -11.8, 31.4, -11.8, 34.0, 0.22, 2.2, 'solid'),

  // === ALL 3-SEATER CLASSROOM BENCHES ===
  ...BENCH_WALLS,
];

for (const building of OPEN_WORLD_BUILDINGS) {
  MAP_WALLS.push({
    id: `city:${building.id}`,
    x: building.x,
    z: building.z,
    w: building.w,
    d: building.d,
    h: building.h,
    y: 0,
    kind: 'solid',
    blocksVision: true,
    blocksMove: true,
  });
}

// Keep Left Corridor open straight into South-West Hallway (remove blocking wall 'sw-hall-n')
const corridorIdx = MAP_WALLS.findIndex((w) => w.id === 'sw-hall-n');
if (corridorIdx !== -1) MAP_WALLS.splice(corridorIdx, 1);

// Interactive openable / closable doors for all 9 classrooms, Campus Gate, offices & washrooms
export const INTERACTIVE_DOORS: InteractiveDoorDef[] = [
  // Single Campus Gate right next to Principal Office!
  { id: 'campus-gate', label: 'Campus Gate', x: -5.0, z: -14.0, width: 4.0, height: 3.4, axis: 'x', kind: 'campus_gate', swingDir: 1, defaultOpen: false },

  // Principal Office & Fees Counter
  { id: 'door-principal', label: 'Principal Office Door', x: -14.2, z: -19.0, width: 3.2, height: 3.4, axis: 'x', kind: 'wood', swingDir: -1, defaultOpen: true },
  { id: 'door-fees', label: 'Fees Counter Door', x: 12.85, z: -19.0, width: 3.2, height: 3.4, axis: 'x', kind: 'wood', swingDir: -1, defaultOpen: true },

  // Left Wing classrooms: single-leaf front/back doors swing inward.
  { id: 'door-10a-front', label: 'Class 10-A Front Door', x: -25.0, z: -11.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-10a-back', label: 'Class 10-A Back Door', x: -25.0, z: -5.75, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-10b-front', label: 'Class 10-B Front Door', x: -25.0, z: -0.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-10b-back', label: 'Class 10-B Back Door', x: -25.0, z: 5.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-10c-front', label: 'Class 10-C Front Door', x: -25.0, z: 10.75, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-10c-back', label: 'Class 10-C Back Door', x: -25.0, z: 16.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },

  // Right Wing inner classrooms open toward the west.
  { id: 'door-12d-front', label: 'Class 12-D Front Door', x: 22.0, z: -11.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-12d-back', label: 'Class 12-D Back Door', x: 22.0, z: -5.75, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-12c-front', label: 'Class 12-C Front Door', x: 22.0, z: -0.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-12c-back', label: 'Class 12-C Back Door', x: 22.0, z: 5.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-12a1-front', label: 'Class 12-A1 Front Door', x: 22.0, z: 10.75, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },
  { id: 'door-12a1-back', label: 'Class 12-A1 Back Door', x: 22.0, z: 16.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: 1, defaultOpen: false, classroomDoor: true, inwardX: -1, hingeSide: -1 },

  // Right Wing outer classrooms open toward the east.
  { id: 'door-12b-front', label: 'Class 12-B Front Door', x: 26.5, z: -11.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: -1, defaultOpen: false, classroomDoor: true, inwardX: 1, hingeSide: -1 },
  { id: 'door-12b-back', label: 'Class 12-B Back Door', x: 26.5, z: -5.75, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: -1, defaultOpen: false, classroomDoor: true, inwardX: 1, hingeSide: -1 },
  { id: 'door-12b1-front', label: 'Class 12-B1 Front Door', x: 26.5, z: -0.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: -1, defaultOpen: false, classroomDoor: true, inwardX: 1, hingeSide: -1 },
  { id: 'door-12b1-back', label: 'Class 12-B1 Back Door', x: 26.5, z: 5.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: -1, defaultOpen: false, classroomDoor: true, inwardX: 1, hingeSide: -1 },
  { id: 'door-12a-front', label: 'Class 12-A Front Door', x: 26.5, z: 10.75, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: -1, defaultOpen: false, classroomDoor: true, inwardX: 1, hingeSide: -1 },
  { id: 'door-12a-back', label: 'Class 12-A Back Door', x: 26.5, z: 16.25, width: 2.4, height: 3.2, axis: 'z', kind: 'wood', swingDir: -1, defaultOpen: false, classroomDoor: true, inwardX: 1, hingeSide: -1 },

  // Washrooms
  { id: 'door-bwash', label: 'Boys Washroom Door', x: -30.1, z: 24.0, width: 3.2, height: 3.4, axis: 'x', kind: 'wood', swingDir: 1, defaultOpen: false },
  { id: 'door-gwash', label: 'Girls Washroom Door', x: -14.5, z: 24.0, width: 3.2, height: 3.4, axis: 'x', kind: 'wood', swingDir: 1, defaultOpen: false },
];

export interface FightOpponentConfig {
  id: FightOpponentId;
  role: TeacherRole;
  name: string;
  title: string;
  maxHp: number;
  damageLight: number;
  damageHeavy: number;
  speed: number;
  aggression: number;
  introLine: string;
  introLineHi: string;
  winLine: string;
  winLineHi: string;
  loseLine: string;
  loseLineHi: string;
}

export const FIGHT_OPPONENTS: Record<FightOpponentId, FightOpponentConfig> = {
  sports: {
    id: 'sports',
    role: 'sports',
    name: 'Umakant Sir',
    title: 'PT Sir · Whistle Striker',
    maxHp: 110,
    damageLight: 9,
    damageHeavy: 16,
    speed: 4.3,
    aggression: 0.9,
    introLine: 'Aaja bache! Aaj seedha campus mein 1v1!',
    introLineHi: 'आजा बच्चे! आज सीधा कैंपस में मुकाबला होगा!',
    winLine: 'Arrey bas bas! Tu toh Champion nikla!',
    winLineHi: 'अरे बस बस! तू तो चैंपियन निकला!',
    loseLine: 'Haar gaya! Ab 500 push-ups maar!',
    loseLineHi: 'हार गया! अब पाँच सौ पुश अप लगा!',
  },
  maths: {
    id: 'maths',
    role: 'maths',
    name: 'Maths Sir',
    title: 'Wooden Scale Master · Fast',
    maxHp: 125,
    damageLight: 10,
    damageHeavy: 19,
    speed: 4.6,
    aggression: 1.05,
    introLine: 'Pythagoras theorem bhool gaya? Scale taiyaar hai!',
    introLineHi: 'पाइथागोरस भूल गया? मेरा डंडा तैयार है!',
    winLine: 'Zero se Hero! Full marks de raha hoon!',
    winLineHi: 'शून्य से हीरो! पूरे नंबर दे रहा हूँ!',
    loseLine: 'Haath laal ho gaye? Ab algebra solve kar!',
    loseLineHi: 'हाथ लाल हो गए? अब सवाल हल कर!',
  },
  principal: {
    id: 'principal',
    role: 'principal',
    name: 'Principal Sir',
    title: 'Academy Boss · Heavy',
    maxHp: 155,
    damageLight: 13,
    damageHeavy: 24,
    speed: 4.1,
    aggression: 1.15,
    introLine: 'Meri academy mein hungama?! Aaj final faisla!',
    introLineHi: 'मेरी एकेडमी में हंगामा? आज अंतिम फैसला होगा!',
    winLine: 'Shabaash! Kal se tu Head Boy!',
    winLineHi: 'शाबाश! कल से तू ही हेड बॉय बनेगा!',
    loseLine: 'TC ready hai! Kal parents ko leke aana!',
    loseLineHi: 'टी सी तैयार है! कल माता पिता को लेकर आना!',
  },
  coordinator: {
    id: 'coordinator',
    role: 'coordinator',
    name: 'Coordinator',
    title: 'Campus Warden · Tactical',
    maxHp: 120,
    damageLight: 10,
    damageHeavy: 18,
    speed: 4.5,
    aggression: 1.0,
    introLine: 'Attendance se bachoge? Pehle mujhse bach ke dikhao!',
    introLineHi: 'अटेंडेंस से बचोगे? पहले मुझसे बचकर दिखाओ!',
    winLine: 'Theek hai, aaj tumhari chhutti!',
    winLineHi: 'ठीक है, आज तुम्हारी छुट्टी!',
    loseLine: 'Ab seedhe class mein report karo!',
    loseLineHi: 'अब सीधे क्लास में रिपोर्ट करो!',
  },
  hindi: {
    id: 'hindi',
    role: 'hindi',
    name: 'Hindi Maam',
    title: 'Hindi Teacher · Counter',
    maxHp: 112,
    damageLight: 9,
    damageHeavy: 17,
    speed: 4.15,
    aggression: 0.9,
    introLine: 'Aaj ka akhada yahin lagega, taiyaar ho?',
    introLineHi: 'आज का मुकाबला यहीं होगा, तैयार हो?',
    winLine: 'Wah, tumne toh kamaal kar diya!',
    winLineHi: 'वाह, तुमने तो कमाल कर दिया!',
    loseLine: 'Chalo, ab shaant hokar baat karte hain.',
    loseLineHi: 'चलो, अब शांत होकर बात करते हैं।',
  },
  canteen: {
    id: 'canteen',
    role: 'canteen',
    name: 'Canteen Sir',
    title: 'Canteen Keeper · Heavy',
    maxHp: 132,
    damageLight: 11,
    damageHeavy: 20,
    speed: 3.9,
    aggression: 1.0,
    introLine: 'Canteen ka champion kaun hai? Aao dekhte hain!',
    introLineHi: 'कैंटीन का चैंपियन कौन है? आओ देखते हैं!',
    winLine: 'Aaj se tum VIP guest ho!',
    winLineHi: 'आज से तुम वीआईपी मेहमान हो!',
    loseLine: 'Pehle paani piyo, phir rematch!',
    loseLineHi: 'पहले पानी पियो, फिर रीमैच!',
  },
  durgesh: {
    id: 'durgesh',
    role: 'durgesh',
    name: 'Durgesh "Duggu" Sir',
    title: 'Humanities HOD · Scholar',
    maxHp: 128,
    damageLight: 10,
    damageHeavy: 19,
    speed: 4.05,
    aggression: 0.98,
    introLine: 'History ka ek round ho jaaye?',
    introLineHi: 'इतिहास का एक राउंड हो जाए?',
    winLine: 'Aaj tumne history bana di!',
    winLineHi: 'आज तुमने इतिहास बना दिया!',
    loseLine: 'Koi baat nahi, kal phir practice karenge.',
    loseLineHi: 'कोई बात नहीं, कल फिर अभ्यास करेंगे।',
  },
};

export const FIGHT_OPPONENT_IDS: FightOpponentId[] = [
  'sports',
  'maths',
  'principal',
  'coordinator',
  'hindi',
  'canteen',
  'durgesh',
];

export const TEACHER_TASKS: Record<TeacherRole, TeacherTaskDef> = {
  coordinator: {
    title: 'Check Class 10-B',
    description: 'Walk into Class 10-B and check that the room is ready.',
    targetZone: 'Class 10-B',
    x: -30.5,
    z: 3.8,
    reward: 150,
  },
  principal: {
    title: 'Visit the Fees Counter',
    description: 'Stop by the Fees Counter and inspect the front desk.',
    targetZone: 'Fees Counter',
    x: 7.4,
    z: -23,
    reward: 175,
  },
  sports: {
    title: 'Walk the Campus Lap',
    description: 'Cross the central courtyard and check the open campus.',
    targetZone: 'Central Campus',
    x: -5,
    z: 2.5,
    reward: 125,
  },
  maths: {
    title: 'Check Class 12-C',
    description: 'Visit Class 12-C and look over the classroom.',
    targetZone: 'Class 12-C',
    x: 16.4,
    z: 3.8,
    reward: 150,
  },
  hindi: {
    title: 'Visit Class 10-C',
    description: 'Go to Class 10-C and check the classroom board.',
    targetZone: 'Class 10-C',
    x: -30.5,
    z: 14.8,
    reward: 150,
  },
  canteen: {
    title: 'Check the Bus Lane',
    description: 'Walk down Freedom Road and check the school bus lane.',
    targetZone: 'Freedom Road',
    x: 0,
    z: -66,
    reward: 150,
  },
  durgesh: {
    title: 'Visit Class 12-D',
    description: 'Go to Class 12-D and check the humanities room.',
    targetZone: 'Class 12-D',
    x: 16.4,
    z: -7.2,
    reward: 150,
  },
};

// Dedicated 1v1 Fight Arena right inside the open-air Central CAMPUS Courtyard!
export const FIGHT_ARENA = {
  cx: -5.0,
  cz: 2.5,
  halfW: 5.5,
  halfD: 6.5,
  playerSpawn: { x: -5.0, z: 6.2 },
  teacherSpawn: { x: -5.0, z: -1.4 },
};

export const LOCKERS: LockerDef[] = [
  { id: 'locker-prin', x: -19.8, z: -25.4, rotY: Math.PI / 2, label: 'Almirah (Principal Office)' },
  { id: 'locker-fees', x: 17.8, z: -25.4, rotY: -Math.PI / 2, label: 'Almirah (Fees Counter)' },
  // Every classroom has a Steel Almirah placed on the North wall right beside its Blackboard!
  { id: 'locker-10a', x: -34.6, z: -13.05, rotY: 0, label: 'Almirah (Class 10-A)' },
  { id: 'locker-10b', x: -34.6, z: -2.05, rotY: 0, label: 'Almirah (Class 10-B)' },
  { id: 'locker-10c', x: -34.6, z: 8.95, rotY: 0, label: 'Almirah (Class 10-C)' },
  { id: 'locker-12d', x: 12.4, z: -13.05, rotY: 0, label: 'Almirah (Class 12-D)' },
  { id: 'locker-12c', x: 12.4, z: -2.05, rotY: 0, label: 'Almirah (Class 12-C)' },
  { id: 'locker-12a1', x: 12.4, z: 8.95, rotY: 0, label: 'Almirah (Class 12-A1)' },
  { id: 'locker-12b', x: 36.1, z: -13.05, rotY: 0, label: 'Almirah (Class 12-B)' },
  { id: 'locker-12b1', x: 36.1, z: -2.05, rotY: 0, label: 'Almirah (Class 12-B1)' },
  { id: 'locker-12a', x: 36.1, z: 8.95, rotY: 0, label: 'Almirah (Class 12-A)' },
];

export const TEACHER_CONFIGS: TeacherConfig[] = [
  // === 3 ROUND-PATROL TEACHERS ONLY: COORDINATOR, PRINCIPAL, PT SIR ===
  {
    id: 'coordinator',
    role: 'coordinator',
    name: 'Coordinator',
    title: 'On Round · Corridors',
    color: '#38bdf8',
    duty: 'round',
    patrolSpeed: 2.95,
    chaseSpeed: 5.4,
    visionRange: 8.5,
    visionAngleDeg: 68,
    hearingRange: 11.0,
    catchRadius: 1.25,
    waypoints: [
      [-23.0, -16.5],
      [-1.0, -16.5],
      [24.2, -16.5],
      [24.2, 2.5],
      [24.2, 13.5],
      [24.2, -16.5],
      [-1.0, -16.5],
      [-1.0, -23.0],
      [-1.0, -16.5],
    ],
    spotLines: [
      'Arey idhar aao! Class bunk karke kahan jaa rahe ho?',
      'Pehle attendance lagao aur ID card dikhao!',
    ],
    spotLinesHi: [
      'अरे इधर आओ! क्लास बंक करके कहाँ भाग रहे हो?',
      'पहले अटेंडेंस लगाओ और अपना आई डी कार्ड दिखाओ!',
    ],
    chaseLines: ['Ruko! Register mein naam likhunga!'],
    investigateLines: ['Awaz kahan se aayi? Kaun school mein ghoom raha hai?'],
    investigateLinesHi: ['यह आवाज़ कहाँ से आई? स्कूल में कौन घूम रहा है?'],
    catchLine: 'Coordinator ne pakad liya! Seedha Class mein baitho!',
    catchLineHi: 'कोऑर्डिनेटर ने पकड़ लिया! सीधे क्लास में जाकर बैठो!',
  },
  {
    id: 'principal',
    role: 'principal',
    name: 'Principal',
    title: 'On Round · Office & Wing',
    color: '#ef4444',
    duty: 'round',
    patrolSpeed: 2.6,
    chaseSpeed: 5.05,
    visionRange: 10.0,
    visionAngleDeg: 74,
    hearingRange: 11.0,
    catchRadius: 1.32,
    waypoints: [
      [-14.2, -21.0],
      [-14.2, -16.5],
      [0.0, -16.5],
      [12.8, -16.5],
      [12.8, -22.5],
      [12.8, -16.5],
      [-23.0, -16.5],
      [-23.0, 2.5],
      [-23.0, -16.5],
      [-14.2, -16.5],
    ],
    spotLines: [
      'Apne mummy-papa ko kal school bulao!',
      'Suspended! Hus Hus Hus ! se seedha TC!',
    ],
    spotLinesHi: [
      'कल अपने मम्मी पापा को स्कूल बुलाकर लाना!',
      'सस्पेंड! हुस हुस हुस से सीधे टी सी कटेगी!',
    ],
    chaseLines: ['Mera office se chabi churayi?!'],
    investigateLines: ['Kaun school mein shor macha raha hai?'],
    investigateLinesHi: ['कौन स्कूल में इतना शोर मचा रहा है?'],
    catchLine: 'Principal Sir: "Kal parents ko leke office mein aana!"',
    catchLineHi: 'प्रिंसिपल सर बोले: कल माता पिता को लेकर ऑफिस में आना!',
  },
  {
    id: 'sports',
    role: 'sports',
    name: 'Umakant Sir',
    title: 'PT Sir · Campus & Yard',
    color: '#f59e0b',
    duty: 'round',
    patrolSpeed: 3.4,
    chaseSpeed: 5.9,
    visionRange: 9.0,
    visionAngleDeg: 72,
    hearingRange: 13.0,
    catchRadius: 1.25,
    // Strictly unobstructed waypoints through the single Campus Gate (-5, -14) & clear corridors!
    waypoints: [
      [-5.0, -9.0],
      [3.5, -2.0],
      [3.5, 11.5],
      [-5.0, 14.0],
      [-14.0, 11.5],
      [-14.0, -2.0],
      [-5.0, -9.0],
      [-5.0, -16.5],
      [-23.0, -16.5],
      [-23.0, 21.2],
      [-23.0, -16.5],
      [-5.0, -16.5],
      [0.0, -33.0],
      [-5.0, -16.5],
    ],
    spotLines: [
      'Oye! Campus ke dus round lagao!',
      'Bhago mat! Umakant Sir aa gaye hain!',
    ],
    spotLinesHi: [
      'ओए! रुक जाओ, कैंपस के दस चक्कर लगाओ!',
      'भागो मत! उमाकांत सर आ गए हैं!',
    ],
    chaseLines: ['Pakad ke pachaas push-ups karwaunga!'],
    investigateLines: ['Oye! Class chhod ke kaun ghoom raha hai?'],
    investigateLinesHi: ['ओए! क्लास छोड़कर कौन घूम रहा है?'],
    catchLine: 'Umakant Sir: "Abhi 200 sit-ups maaro! Bunk cancel!"',
    catchLineHi: 'उमाकांत सर बोले: अभी दो सौ उठक बैठक लगाओ! बंक कैंसिल!',
  },

  // === SUBJECT TEACHERS: STAYING & TEACHING INSIDE CLASSROOMS (NOT ON CORRIDOR ROUNDS!) ===
  {
    id: 'maths',
    role: 'maths',
    name: 'Maths Sir',
    title: 'Teaching · Class 10-B',
    color: '#3b82f6',
    duty: 'teach',
    teachYaw: 0, // facing South straight at Girls & Boys rows from North blackboard in Class 10-B
    patrolSpeed: 0,
    chaseSpeed: 4.8,
    visionRange: 5.5,
    visionAngleDeg: 85,
    hearingRange: 6.0,
    catchRadius: 1.2,
    waypoints: [[-30.2, -1.25]],
    spotLines: [
      'Class chal rahi hai! Apni seat pe baitho!',
      'Arey! Pythagoras theorem sunao pehle!',
    ],
    spotLinesHi: [
      'क्लास चल रही है! अपनी सीट पर बैठो!',
      'अरे रुक जाओ! पहले पाइथागोरस प्रमेय सुनाओ!',
    ],
    chaseLines: ['Scale se haath laal karunga!'],
    investigateLines: ['Class mein shor kaun macha raha hai?'],
    investigateLinesHi: ['क्लास में शोर कौन मचा रहा है?'],
    catchLine: 'Maths Sir: "200 algebra sawal solve karke hi ghar jaoge!"',
    catchLineHi: 'मैथ्स सर बोले: दो सौ गणित के सवाल हल करके ही घर जाओगे!',
  },
  {
    id: 'hindi',
    role: 'hindi',
    name: 'Hindi Maam',
    title: 'Teaching · Class 12-C',
    color: '#10b981',
    duty: 'teach',
    teachYaw: 0, // facing South straight at Girls & Boys rows from North blackboard in Class 12-C
    patrolSpeed: 0,
    chaseSpeed: 4.6,
    visionRange: 5.5,
    visionAngleDeg: 85,
    hearingRange: 6.0,
    catchRadius: 1.2,
    waypoints: [[16.8, -1.25]],
    spotLines: [
      'Balak! Chupchaap apni jagah par baith jao!',
      'Shudh Hindi mein batao kahan jaa rahe ho!',
    ],
    spotLinesHi: [
      'बालक! चुपचाप अपनी जगह पर बैठ जाओ!',
      'शुद्ध हिंदी में बताओ कहाँ जा रहे हो!',
    ],
    chaseLines: ['Ruko! Do sau shabd ka nibandh likhna padega!'],
    investigateLines: ['Kaksha mein yeh kaisa shor hai?'],
    investigateLinesHi: ['कक्षा में यह कैसा शोर हो रहा है?'],
    catchLine: 'Hindi Maam: "Anushasan par 10 page nibandh likho!"',
    catchLineHi: 'हिंदी मैम बोलीं: अनुशासन पर दस पन्ने का निबंध लिखो!',
  },
  {
    id: 'canteen',
    role: 'canteen',
    name: 'Canteen Sir',
    title: 'Teaching · Class 12-B',
    color: '#f97316',
    duty: 'teach',
    teachYaw: 0, // facing South straight at Girls & Boys rows from North blackboard in Class 12-B
    patrolSpeed: 0,
    chaseSpeed: 4.6,
    visionRange: 5.5,
    visionAngleDeg: 85,
    hearingRange: 6.0,
    catchRadius: 1.2,
    waypoints: [[31.6, -12.25]],
    spotLines: [
      'Oye! Beech lecture mein kahan chal diye?',
      'Pehle syllabus khatam hone do!',
    ],
    spotLinesHi: [
      'ओए! बीच क्लास में कहाँ चल दिए?',
      'पहले पढ़ाई खत्म होने दो!',
    ],
    chaseLines: ['Ruko! Attendance kaat dunga!'],
    investigateLines: ['Class 12-B mein kya gir gaya?'],
    investigateLinesHi: ['क्लास बारह बी में क्या गिर गया?'],
    catchLine: 'Canteen Sir: "Ab extra class mein baithna padega!"',
    catchLineHi: 'कैंटीन सर बोले: अब एक्स्ट्रा क्लास में बैठना पड़ेगा!',
  },
  {
    id: 'durgesh',
    role: 'durgesh',
    name: 'Durgesh "Duggu" Sir',
    title: 'Humanities HOD · Class 12-D',
    color: '#a855f7',
    duty: 'teach',
    teachYaw: 0, // facing South straight at Girls & Boys rows from North blackboard in Class 12-D
    patrolSpeed: 0,
    chaseSpeed: 4.8,
    visionRange: 5.8,
    visionAngleDeg: 85,
    hearingRange: 6.5,
    catchRadius: 1.2,
    waypoints: [[16.8, -12.25]],
    spotLines: [
      'Arey oye! Humanities class chhod ke kahan jaa rahe ho?',
      'Duggu Sir se bachke nahi nikal paoge!',
    ],
    spotLinesHi: [
      'अरे ओए! ह्यूमैनिटीज़ की क्लास छोड़कर कहाँ जा रहे हो?',
      'दुग्गू सर से बचकर नहीं निकल पाओगे!',
    ],
    chaseLines: ['Ruko! History ka viva abhi baaki hai!'],
    investigateLines: ['Class 12-D mein kisne awaaz ki?'],
    investigateLinesHi: ['क्लास बारह डी में किसने आवाज़ की?'],
    catchLine: 'Durgesh "Duggu" Sir: "Ab poora constitution yaad karke jaana!"',
    catchLineHi: 'दुग्गू सर बोले: अब पूरा संविधान याद करके ही जाना!',
  },
];

export function getZoneLabel(x: number, z: number): string {
  if (z < -41.0) {
    if (Math.abs(x) < 20 && z >= -140) return 'Freedom Road';
    if (z < -130) return 'North Boulevard';
    if (x < -120) return 'West Market';
    if (x > 120) return 'East Market';
    return 'Academy District';
  }
  if (z > 34.4) {
    if (x < -120) return 'West Market';
    if (x > 120) return 'East Market';
    return 'Garden District';
  }
  if (x < -38.0 || x > 38.0) {
    if (x < -120) return 'West Market';
    if (x > 120) return 'East Market';
    return 'Academy District';
  }
  if (z < -27.0) return 'School Main Yard';
  if (z < -19.0) {
    if (x < -7.5) return 'Principal Office';
    if (x > 5.5) return 'Fees Counter';
    return 'School Entrance';
  }
  if (z < -14.0) return 'Main North Corridor';
  if (z < 19.0) {
    if (x < -25.0) {
      if (z < -3.0) return 'Class 10-A (30 Seats)';
      if (z < 8.0) return 'Class 10-B (30 Seats)';
      return 'Class 10-C (30 Seats)';
    }
    if (x < -21.0) return 'Class 10 Corridor';
    if (x < 11.0) return 'Central Campus';
    if (x < 22.0) {
      if (z < -3.0) return 'Class 12-D (30 Seats)';
      if (z < 8.0) return 'Class 12-C (30 Seats)';
      return 'Class 12-A1 (30 Seats)';
    }
    if (x < 26.5) return 'Class 12 Corridor';
    if (z < -3.0) return 'Class 12-B (30 Seats)';
    if (z < 8.0) return 'Class 12-B1 (30 Seats)';
    return 'Class 12-A (30 Seats)';
  }
  if (z < 24.0) {
    return 'Washroom Hallway';
  }
  if (x < -25.0) return 'Boys Washroom';
  if (x >= -20.0 && x <= -9.0) return 'Girls Washroom';
  return 'Washroom Hallway';
}

// Fast circle-vs-AABB collision resolution in XZ plane
export function resolveCircleCollisions(
  x: number,
  z: number,
  radius: number,
  gateOpen: boolean,
): { x: number; z: number } {
  let nx = x;
  let nz = z;

  for (let i = 0; i < MAP_WALLS.length; i++) {
    const w = MAP_WALLS[i];
    if (!w.blocksMove) continue;
    const minX = w.x - w.w * 0.5;
    const maxX = w.x + w.w * 0.5;
    const minZ = w.z - w.d * 0.5;
    const maxZ = w.z + w.d * 0.5;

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
      } else {
        const penLeft = Math.abs(nx - minX);
        const penRight = Math.abs(maxX - nx);
        const penTop = Math.abs(nz - minZ);
        const penBottom = Math.abs(maxZ - nz);
        const minPen = Math.min(penLeft, penRight, penTop, penBottom);
        if (minPen === penLeft) nx = minX - radius;
        else if (minPen === penRight) nx = maxX + radius;
        else if (minPen === penTop) nz = minZ - radius;
        else nz = maxZ + radius;
      }
    }
  }

  if (!gateOpen) {
    const minX = -3.3;
    const maxX = 3.3;
    const minZ = -41.35;
    const maxZ = -40.65;
    const closestX = Math.max(minX, Math.min(nx, maxX));
    const closestZ = Math.max(minZ, Math.min(nz, maxZ));
    const dx = nx - closestX;
    const dz = nz - closestZ;
    const distSq = dx * dx + dz * dz;
    if (distSq < radius * radius) {
      const dist = Math.sqrt(Math.max(distSq, 0.00001));
      const push = radius - dist;
      nx += (dx / dist) * push;
      nz += (dz / dist) * push;
    }
  }

  return { x: nx, z: nz };
}

export function hasLineOfSight(ax: number, az: number, bx: number, bz: number): boolean {
  const dx = bx - ax;
  const dz = bz - az;

  for (let i = 0; i < MAP_WALLS.length; i++) {
    const w = MAP_WALLS[i];
    if (!w.blocksVision) continue;
    const minX = w.x - w.w * 0.5;
    const maxX = w.x + w.w * 0.5;
    const minZ = w.z - w.d * 0.5;
    const maxZ = w.z + w.d * 0.5;

    let tmin = 0;
    let tmax = 1;

    if (Math.abs(dx) < 1e-6) {
      if (ax < minX || ax > maxX) continue;
    } else {
      const invD = 1 / dx;
      let t1 = (minX - ax) * invD;
      let t2 = (maxX - ax) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (Math.abs(dz) < 1e-6) {
      if (az < minZ || az > maxZ) continue;
    } else {
      const invD = 1 / dz;
      let t1 = (minZ - az) * invD;
      let t2 = (maxZ - az) * invD;
      if (t1 > t2) {
        const tmp = t1;
        t1 = t2;
        t2 = tmp;
      }
      tmin = Math.max(tmin, t1);
      tmax = Math.min(tmax, t2);
      if (tmin > tmax) continue;
    }

    if (tmin <= tmax && tmax >= 0 && tmin <= 1) {
      return false;
    }
  }
  return true;
}

export const EXPLORE_ZONES: string[] = [
  'Class 10-A',
  'Class 10-B',
  'Class 10-C',
  'Class 12-D',
  'Class 12-C',
  'Class 12-A1',
  'Class 12-B',
  'Class 12-B1',
  'Class 12-A',
  'Central Campus',
  'Principal Office',
  'Fees Counter',
  'Main North Corridor',
  'Boys Washroom',
  'Girls Washroom',
  'School Main Yard',
  'Freedom Road',
  'North Boulevard',
  'West Market',
  'East Market',
  'Academy District',
  'Garden District',
];

export function normalizeExploreZone(label: string): string {
  return label.replace(/\s*\(\d+\s*Seats\)\s*$/i, '').trim();
}

const TEACHER_QUESTIONS: Record<TeacherRole, { q: string; qHi: string }> = {
  principal: {
    q: 'Ruko! Period chal raha hai aur tum bahar kya kar rahe ho? Sahi reason batao!',
    qHi: 'रुको! पीरियड चल रहा है और तुम बाहर क्या कर रहे हो? सही वजह बताओ!',
  },
  coordinator: {
    q: 'Oye student! Class chhod ke yahan kaise ghoom rahe ho? Bahana nahi, sach bolo!',
    qHi: 'ओए स्टूडेंट! क्लास छोड़कर यहाँ कैसे घूम रहे हो? सच बताओ!',
  },
  sports: {
    q: 'Whistle! Ground se bahar bhaagne ki koshish? Reason batao warna 10 round!',
    qHi: 'ओए! क्लास से बाहर क्यों घूम रहे हो? कारण बताओ वरना ग्राउंड के दस चक्कर!',
  },
  maths: {
    q: 'Beech lecture mein podium ke paas kya kaam tha? Jaldi reason do!',
    qHi: 'बीच क्लास में बाहर क्यों जा रहे हो? जल्दी कारण बताओ!',
  },
  hindi: {
    q: 'Arey bachhe, padhai chhod ke kahan ja rahe ho? Seedha jawab do!',
    qHi: 'अरे बच्चे, पढ़ाई छोड़कर कहाँ जा रहे हो? सीधा जवाब दो!',
  },
  canteen: {
    q: 'Oye! Attendance kaatne se pehle batao ki yahan kyun aaye ho?',
    qHi: 'ओए! अटेंडेंस काटने से पहले बताओ यहाँ क्यों आए हो?',
  },
  durgesh: {
    q: 'Arey! Main Duggu Sir hoon — seedha sach batao, Humanities chhod ke kahan nikle?',
    qHi: 'अरे! मैं दुग्गू सर बोल रहा हूँ — सच बताओ, क्लास छोड़कर कहाँ निकले?',
  },
};

interface ExcuseTemplate {
  id: string;
  text: string;
  isValid: boolean;
  reply: string;
  replyHi: string;
}

const VALID_EXCUSE_POOL: ExcuseTemplate[] = [
  {
    id: 'washroom',
    text: 'Washroom ja raha tha, emergency thi!',
    isValid: true,
    reply: 'Achha theek hai, jaldi wapas class mein jaana!',
    replyHi: 'अच्छा ठीक है, जल्दी वापस क्लास में जाना!',
  },
  {
    id: 'water',
    text: 'Peene ka paani lene ja raha tha, bottle khaali hai.',
    isValid: true,
    reply: 'Haan theek hai, paani pi ke seedha seat pe baitho.',
    replyHi: 'हाँ ठीक है, पानी पी के सीधा सीट पर बैठो।',
  },
  {
    id: 'chalk',
    text: 'Teacher ne chalk aur duster laane bheja hai.',
    isValid: true,
    reply: 'Hmm, theek hai jao leke aao. Time waste mat karna!',
    replyHi: 'हम्म, ठीक है जाओ लेके आओ। टाइम वेस्ट मत करना!',
  },
  {
    id: 'register',
    text: 'Principal office mein attendance register dene bheja hai.',
    isValid: true,
    reply: 'Oh, office ka kaam hai? Jaldi deke wapas aana.',
    replyHi: 'ओह, ऑफिस का काम है? जल्दी देके वापस आना।',
  },
  {
    id: 'fees',
    text: 'Fees counter se receipt sign karwane ja raha hoon.',
    isValid: true,
    reply: 'Chalo theek hai, receipt leke direct class mein jaana.',
    replyHi: 'चलो ठीक है, रसीद लेके सीधे क्लास में जाना।',
  },
  {
    id: 'notebook',
    text: 'Doosri class se notes ki copy maangne bheja hai.',
    isValid: true,
    reply: 'Theek hai, ek minute mein copy leke wapas aao!',
    replyHi: 'ठीक है, एक मिनट में कॉपी लेके वापस आओ!',
  },
];

const BAD_EXCUSE_POOL: ExcuseTemplate[] = [
  {
    id: 'samosa',
    text: 'Canteen mein garama-garam samosa lene ja raha tha!',
    isValid: false,
    reply: 'Kya?! Period mein samosa? Chalo seedha apni class mein!',
    replyHi: 'क्या?! पीरियड में समोसा? चलो सीधा अपनी क्लास में!',
  },
  {
    id: 'reel',
    text: 'Bas campus mein Instagram reel bana raha tha!',
    isValid: false,
    reply: 'Reel banaoge school mein? Abhi warning lag rahi hai!',
    replyHi: 'रील बनाओगे स्कूल में? अभी वार्निंग लग रही है!',
  },
  {
    id: 'hawa',
    text: 'Class mein garmi lag rahi thi, hawa khane nikla hoon.',
    isValid: false,
    reply: 'Hawa khane ka time recess mein hota hai! Wapas class chalo!',
    replyHi: 'हवा खाने का टाइम रिसेस में होता है! वापस क्लास चलो!',
  },
  {
    id: 'neend',
    text: 'Neend aa rahi thi toh socha campus ghoom aaoon.',
    isValid: false,
    reply: 'Neend aa rahi hai? Mooh dhoko aur seat pe baitho!',
    replyHi: 'नींद आ रही है? मुंह धोको और सीट पर बैठो!',
  },
  {
    id: 'bunk',
    text: 'Sach bataoon... main class bunk kar raha tha!',
    isValid: false,
    reply: 'Itni himmat?! Bunk maaroge? Wapas jao apni class mein!',
    replyHi: 'इतनी हिम्मत?! बंक मारोगे? वापस जाओ अपनी क्लास में!',
  },
  {
    id: 'friends',
    text: 'Doston ke saath timepass karne nikla hoon.',
    isValid: false,
    reply: 'Timepass karna hai toh ghar jao! Warning mil gayi!',
    replyHi: 'टाइमपास करना है तो घर जाओ! वार्निंग मिल गई!',
  },
];

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function getTeacherInterrogation(role: TeacherRole, name: string) {
  const prompt = TEACHER_QUESTIONS[role] ?? TEACHER_QUESTIONS.coordinator;
  const valids = shuffleArray(VALID_EXCUSE_POOL).slice(0, 2);
  const bads = shuffleArray(BAD_EXCUSE_POOL).slice(0, 2);
  const options = shuffleArray([...valids, ...bads]).map((o) => ({
    id: o.id,
    text: o.text,
    isValid: o.isValid,
    reply: o.reply,
    replyHi: o.replyHi,
  }));
  return {
    teacherRole: role,
    teacherName: name,
    question: prompt.q,
    questionHi: prompt.qHi,
    options,
  };
}

