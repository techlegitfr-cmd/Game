import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CAMPUS_GATE_POS,
  CAMPUS_RECT,
  CLASS_BENCHES,
  EXPLORE_ZONES,
  FIGHT_ARENA,
  FIGHT_OPPONENTS,
  GATE_POS,
  getTeacherInterrogation,
  INITIAL_PICKUPS,
  INTERACTIVE_DOORS,
  LOCKERS,
  MAP_WALLS,
  PLAYER_SPAWN,
  SCHOOL_ENTRANCE_Z,
  SEATS,
  SPAWN_ROOMS,
  TEACHER_CONFIGS,
  WALL_HEIGHT,
  WORLD_HALF,
} from '../map';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dataDirectory = resolve(projectRoot, 'native', 'data');
const outputPath = resolve(dataDirectory, 'school_map.json');
const data = {
  worldHalf: WORLD_HALF,
  wallHeight: WALL_HEIGHT,
  gatePosition: GATE_POS,
  campusGatePosition: CAMPUS_GATE_POS,
  schoolEntranceZ: SCHOOL_ENTRANCE_Z,
  playerSpawn: PLAYER_SPAWN,
  spawnRooms: SPAWN_ROOMS,
  campusRect: CAMPUS_RECT,
  benches: CLASS_BENCHES,
  seats: SEATS,
  walls: MAP_WALLS,
  doors: INTERACTIVE_DOORS,
  fightOpponents: FIGHT_OPPONENTS,
  fightArena: FIGHT_ARENA,
  lockers: LOCKERS,
  pickups: INITIAL_PICKUPS,
  teachers: TEACHER_CONFIGS,
  interrogations: TEACHER_CONFIGS.map((teacher) => getTeacherInterrogation(teacher.role, teacher.name)),
  exploreZones: EXPLORE_ZONES,
};

mkdirSync(dataDirectory, { recursive: true });
writeFileSync(outputPath, JSON.stringify(data));
console.log(`Exported ${data.walls.length} walls and ${data.seats.length} seats to ${outputPath}`);
