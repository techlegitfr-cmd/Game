import assert from 'node:assert/strict';
import test from 'node:test';
import {
  CLASSROOMS,
  CLASSROOM_FLOOR_LEVELS,
  FLOOR_STAIRS,
  SEATS,
  getFloorChangeAtStairs,
  UPPER_FLOOR_Y,
  WALL_HEIGHT,
} from '../map';

test('the first floor mirrors all nine classrooms and provides two stair connections', () => {
  assert.equal(CLASSROOMS.length, 9);
  assert.equal(new Set(CLASSROOMS.map((room) => room.id)).size, 9);
  assert.deepEqual(CLASSROOM_FLOOR_LEVELS, [0, 1]);
  assert.equal(CLASSROOMS.length * CLASSROOM_FLOOR_LEVELS.length, 18);
  assert.equal(FLOOR_STAIRS.length, 2);
  assert.ok(UPPER_FLOOR_Y > WALL_HEIGHT);
  for (const room of CLASSROOMS) {
    const seats = SEATS.filter((seat) => seat.id.split('-')[2] === room.id);
    assert.ok(seats.filter((seat) => seat.rowType === 'girls').length >= 3);
    assert.ok(seats.filter((seat) => seat.rowType === 'boys').length >= 3);
  }
});

test('stairs switch floors only when the player is at a landing', () => {
  const [stair] = FLOOR_STAIRS;
  assert.equal(getFloorChangeAtStairs(stair.x, stair.z, 0), 1);
  assert.equal(getFloorChangeAtStairs(stair.x, stair.z, 1), 0);
  assert.equal(getFloorChangeAtStairs(0, 0, 0), null);
});
