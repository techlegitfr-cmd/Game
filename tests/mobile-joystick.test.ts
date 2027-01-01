import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { transformSync } from 'esbuild';

// Extract only these pure helpers so the direct Node test does not load WebView-only assets.
function loadSourceExports(path: string, startMarker: string, endMarker: string): Record<string, (...args: never[]) => unknown> {
  const source = readFileSync(path, 'utf8');
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker, start);
  assert.ok(start >= 0 && end > start, `Could not find helper section in ${path}`);

  const javascript = transformSync(source.slice(start, end), { loader: 'ts', format: 'cjs' }).code;
  const module = { exports: {} as Record<string, (...args: never[]) => unknown> };
  new Function('exports', 'module', javascript)(module.exports, module);
  return module.exports;
}

const appHelpers = loadSourceExports(
  fileURLToPath(new URL('../App.tsx', import.meta.url)),
  'export function getJoystickInput',
  'const GRAPHICS_OPTIONS',
);
const engineHelpers = loadSourceExports(
  fileURLToPath(new URL('../engine.ts', import.meta.url)),
  'export function normalizeVirtualMove',
  'export class BunkpurGameEngine',
);
const getJoystickInput = appHelpers.getJoystickInput as (
  ...args: number[]
) => { knobX: number; knobY: number; x: number; z: number };
const trackPointerId = appHelpers.trackPointerId as (
  ...args: (number | null | string)[]
) => number | null;
const getGyroscopeAxes = appHelpers.getGyroscopeAxes as (
  beta: number,
  gamma: number,
  screenAngle: number,
) => { yaw: number; pitch: number };
const normalizeVirtualMove = engineHelpers.normalizeVirtualMove as (
  x: number,
  z: number,
  sensitivity?: number,
) => { x: number; z: number };

test('joystick keeps analog magnitude and clamps diagonals to the radius', () => {
  const partial = getJoystickInput(50, 50, 68, 50, 36);
  assert.deepEqual(partial, { knobX: 18, knobY: 0, x: 0.5, z: 0 });

  const diagonal = getJoystickInput(0, 0, 100, 100, 36);
  assert.ok(Math.hypot(diagonal.knobX, diagonal.knobY) <= 36.000001);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z) - 1) < 1e-10);
  assert.ok(Math.abs(diagonal.x - diagonal.z) < 1e-10);
});

test('virtual movement caps diagonal direction without losing partial input', () => {
  assert.deepEqual(normalizeVirtualMove(0.5, 0), { x: 0.5, z: 0 });
  const diagonal = normalizeVirtualMove(1, 1);
  assert.ok(Math.abs(Math.hypot(diagonal.x, diagonal.z) - 1) < 1e-10);
  assert.ok(Math.abs(diagonal.x - diagonal.z) < 1e-10);
});

test('joystick sensitivity scales partial movement and keeps full input capped', () => {
  assert.deepEqual(normalizeVirtualMove(0.5, 0, 0.5), { x: 0.25, z: 0 });
  assert.deepEqual(normalizeVirtualMove(0.5, 0, 1.5), { x: 0.75, z: 0 });
  assert.deepEqual(normalizeVirtualMove(0.8, 0, 2), { x: 1, z: 0 });
  assert.deepEqual(normalizeVirtualMove(0.5, 0, Number.NaN), { x: 0.5, z: 0 });
});

test('gyroscope axes rotate correctly with device screen orientation', () => {
  assert.deepEqual(getGyroscopeAxes(-4, 8, 0), { yaw: 8, pitch: -4 });
  assert.deepEqual(getGyroscopeAxes(-4, 8, 90), { yaw: -4, pitch: -8 });
  assert.deepEqual(getGyroscopeAxes(-4, 8, 180), { yaw: -8, pitch: 4 });
  assert.deepEqual(getGyroscopeAxes(-4, 8, 270), { yaw: 4, pitch: 8 });
  assert.deepEqual(getGyroscopeAxes(-4, 8, 450), { yaw: -4, pitch: -8 });
});

test('joystick pointer ownership ignores other pointers and resets only on its own end', () => {
  let activePointerId: number | null = null;
  activePointerId = trackPointerId(activePointerId, 0, 'start');
  assert.equal(activePointerId, 0);

  activePointerId = trackPointerId(activePointerId, 7, 'start');
  assert.equal(activePointerId, 0);
  activePointerId = trackPointerId(activePointerId, 7, 'end');
  assert.equal(activePointerId, 0);
  activePointerId = trackPointerId(activePointerId, 0, 'move');
  assert.equal(activePointerId, 0);

  activePointerId = trackPointerId(activePointerId, 0, 'end');
  assert.equal(activePointerId, null);
  activePointerId = trackPointerId(activePointerId, 7, 'start');
  assert.equal(activePointerId, 7);
  activePointerId = trackPointerId(activePointerId, 7, 'end');
  assert.equal(activePointerId, null);
});
