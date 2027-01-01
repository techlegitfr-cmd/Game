import assert from 'node:assert/strict';
import test from 'node:test';
import { resolveCircleCollisions, TEACHER_CONFIGS } from '../map';

test('rounding teachers have reduced vision range without changing classroom teacher range', () => {
  const patrolTeachers = TEACHER_CONFIGS.filter((teacher) => teacher.duty === 'round');
  const classroomTeachers = TEACHER_CONFIGS.filter((teacher) => teacher.duty === 'teach');

  assert.equal(patrolTeachers.length, 3);
  assert.ok(
    patrolTeachers.every((teacher) => teacher.visionRange >= 8 && teacher.visionRange <= 10),
  );
  assert.ok(
    classroomTeachers.every((teacher) => teacher.visionRange >= 5.5 && teacher.visionRange <= 5.8),
  );
});

test('teacher patrol waypoints are reachable without crossing walls', () => {
  for (const teacher of TEACHER_CONFIGS) {
    for (let index = 0; index < teacher.waypoints.length; index += 1) {
      const start = teacher.waypoints[index];
      const target = teacher.waypoints[(index + 1) % teacher.waypoints.length];
      let position = { x: start[0], z: start[1] };

      for (let stepIndex = 0; stepIndex < 2_000; stepIndex += 1) {
        const dx = target[0] - position.x;
        const dz = target[1] - position.z;
        const distance = Math.hypot(dx, dz);
        if (distance <= 0.4) break;

        const step = Math.min(0.05, distance);
        position = resolveCircleCollisions(
          position.x + (dx / distance) * step,
          position.z + (dz / distance) * step,
          0.46,
          false,
        );
      }

      const remaining = Math.hypot(target[0] - position.x, target[1] - position.z);
      assert.ok(
        remaining <= 0.5,
        `${teacher.id} patrol segment ${index} cannot reach its next waypoint (${remaining.toFixed(2)}m away)`,
      );
    }
  }
});
