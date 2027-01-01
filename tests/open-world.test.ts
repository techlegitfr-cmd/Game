import assert from 'node:assert/strict';
import test from 'node:test';
import {
  FIGHT_OPPONENT_IDS,
  FIGHT_OPPONENTS,
  GATE_POS,
  getZoneLabel,
  MAP_WALLS,
  OPEN_WORLD_BUILDINGS,
  OPEN_WORLD_ROADS,
  TEACHER_TASKS,
  resolveCircleCollisions,
} from '../map';

test('school gate connects to the neighborhood road grid', () => {
  const freedomRoad = OPEN_WORLD_ROADS.find((road) => road.id === 'freedom-road');
  const boulevard = OPEN_WORLD_ROADS.find((road) => road.id === 'north-boulevard');

  assert.ok(freedomRoad);
  assert.ok(boulevard);
  assert.deepEqual([freedomRoad.x1, freedomRoad.z1], [GATE_POS.x, GATE_POS.z]);
  assert.equal(freedomRoad.x2, boulevard.x1 + (boulevard.x2 - boulevard.x1) / 2);
  assert.equal(freedomRoad.z2, boulevard.z1);
  assert.equal(getZoneLabel(0, -66), 'Freedom Road');
  assert.equal(getZoneLabel(0, 100), 'Garden District');
  assert.equal(getZoneLabel(100, 0), 'Academy District');
});

test('all roaming teachers have optional tasks and fight opponents', () => {
  const taskRoles = Object.keys(TEACHER_TASKS).sort();
  const opponentRoles = [...FIGHT_OPPONENT_IDS].sort();

  assert.deepEqual(taskRoles, opponentRoles);
  for (const role of FIGHT_OPPONENT_IDS) {
    assert.equal(FIGHT_OPPONENTS[role].role, role);
    assert.ok(TEACHER_TASKS[role].targetZone.length > 0);
    assert.ok(Number.isFinite(TEACHER_TASKS[role].x));
    assert.ok(Number.isFinite(TEACHER_TASKS[role].z));
  }
});

test('neighborhood buildings are solid player collision obstacles', () => {
  const building = OPEN_WORLD_BUILDINGS[0];
  assert.ok(MAP_WALLS.some((wall) => wall.id === `city:${building.id}`));

  const resolved = resolveCircleCollisions(building.x, building.z, 0.46, false);
  const isInsideBuilding =
    Math.abs(resolved.x - building.x) < building.w / 2 &&
    Math.abs(resolved.z - building.z) < building.d / 2;
  assert.equal(isInsideBuilding, false);
});
