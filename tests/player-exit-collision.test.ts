import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { transformSync } from 'esbuild';
import {
  CLASS_BENCHES,
  INTERACTIVE_DOORS,
  SPAWN_ROOMS,
  resolveCircleCollisions,
} from '../map';

function loadMovementHelpers(): Record<string, unknown> {
  const source = readFileSync(fileURLToPath(new URL('../engine.ts', import.meta.url)), 'utf8');
  const start = source.indexOf('export const PLAYER_COLLISION_RADIUS');
  const end = source.indexOf('export class BunkpurGameEngine', start);
  assert.ok(start >= 0 && end > start, 'Could not find player movement helpers');

  const javascript = transformSync(source.slice(start, end), { loader: 'ts', format: 'cjs' }).code;
  const module = { exports: {} as Record<string, unknown> };
  new Function('exports', 'module', javascript)(module.exports, module);
  return module.exports;
}

const movementHelpers = loadMovementHelpers();
const playerRadius = movementHelpers.PLAYER_COLLISION_RADIUS as number;
const movePlayerWithCollisions = movementHelpers.movePlayerWithCollisions as (
  x: number,
  z: number,
  dx: number,
  dz: number,
  radius: number,
  resolvePosition: (x: number, z: number) => { x: number; z: number },
) => { x: number; z: number };
const class10bSpawn =
  SPAWN_ROOMS.find((room) => room.id === '10b') ??
  (() => {
    throw new Error('Class 10-B spawn should remain available for the collision regression');
  })();

function walkToBackDoor(radius: number): { x: number; z: number } {
  const backDoor = INTERACTIVE_DOORS.find((door) => door.id === 'door-10b-back');
  assert.ok(backDoor, 'Class 10-B back door must exist');

  const rows = [...new Set(CLASS_BENCHES
    .filter((bench) => bench.room === 'Class 10-B')
    .map((bench) => bench.z))].sort((a, b) => a - b);
  const lowerRow = [...rows].reverse().find((z) => z < backDoor.z);
  const upperRow = rows.find((z) => z > backDoor.z);
  assert.ok(lowerRow !== undefined && upperRow !== undefined, 'Back door should sit between bench rows');
  const aisleZ = (lowerRow + upperRow) / 2;
  assert.ok(Math.abs(backDoor.z - aisleZ) < backDoor.width / 2, 'Aisle center should align with door opening');

  // The regression path uses the back door after it has been opened.
  const resolve = (x: number, z: number) => resolveCircleCollisions(x, z, radius, false);
  const aislePosition = movePlayerWithCollisions(
    class10bSpawn.x,
    class10bSpawn.z,
    0,
    aisleZ - class10bSpawn.z,
    radius,
    resolve,
  );
  return movePlayerWithCollisions(
    aislePosition.x,
    aislePosition.z,
    backDoor.x + 0.5 - aislePosition.x,
    0,
    radius,
    resolve,
  );
}

test('Class 10-B corridor spawn can exit through its paired back door aisle', () => {
  const frontDoor = INTERACTIVE_DOORS.find((door) => door.id === 'door-10b-front');
  const backDoor = INTERACTIVE_DOORS.find((door) => door.id === 'door-10b-back');
  assert.ok(frontDoor && backDoor, 'Class 10-B front and back doors should be present');
  assert.equal(class10bSpawn.x, -30.5);
  assert.equal(class10bSpawn.z, 3.8);

  const oldRadiusPosition = walkToBackDoor(0.44);
  assert.ok(oldRadiusPosition.x < -29.5, 'The former collider should be stopped by the bench row');

  const position = walkToBackDoor(playerRadius);
  assert.equal(playerRadius, 0.26);
  assert.ok(position.x > backDoor.x, `Player should pass the wall at x=${backDoor.x}`);
});
