import assert from 'node:assert/strict';
import test from 'node:test';
import { clampHudOffset, parseHudLayout } from '../hud-layout';

test('HUD layout restores finite, bounded offsets and ignores malformed data', () => {
  const layout = parseHudLayout(
    JSON.stringify({ actions: { x: 82, y: -44 }, joystick: { x: 9000, y: 'bad' } }),
  );
  assert.deepEqual(layout.actions, { x: 82, y: -44 });
  assert.deepEqual(layout.joystick, { x: 1600, y: 0 });
  assert.deepEqual(parseHudLayout('{'), {
    joystick: { x: 0, y: 0 },
    actions: { x: 0, y: 0 },
    utilities: { x: 0, y: 0 },
  });
});

test('HUD dragging clamps groups within a reasonable viewport margin', () => {
  assert.deepEqual(clampHudOffset({ x: 900, y: -900 }, 1000, 800), {
    x: 450,
    y: -360,
  });
});
