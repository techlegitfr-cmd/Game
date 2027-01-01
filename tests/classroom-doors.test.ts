import assert from 'node:assert/strict';
import * as THREE from 'three';
import test from 'node:test';
import { INTERACTIVE_DOORS, MAP_WALLS } from '../map';
import { createInteractiveDoorModel, createSingleLeafDoorModel } from '../models';

const classroomWalls = [
  { id: '10a', x: -25, minZ: -14, maxZ: -3, inwardX: -1, doorZs: [-11.25, -5.75] },
  { id: '10b', x: -25, minZ: -3, maxZ: 8, inwardX: -1, doorZs: [-0.25, 5.25] },
  { id: '10c', x: -25, minZ: 8, maxZ: 19, inwardX: -1, doorZs: [10.75, 16.25] },
  { id: '12d', x: 22, minZ: -14, maxZ: -3, inwardX: -1, doorZs: [-11.25, -5.75] },
  { id: '12c', x: 22, minZ: -3, maxZ: 8, inwardX: -1, doorZs: [-0.25, 5.25] },
  { id: '12a1', x: 22, minZ: 8, maxZ: 19, inwardX: -1, doorZs: [10.75, 16.25] },
  { id: '12b', x: 26.5, minZ: -14, maxZ: -3, inwardX: 1, doorZs: [-11.25, -5.75] },
  { id: '12b1', x: 26.5, minZ: -3, maxZ: 8, inwardX: 1, doorZs: [-0.25, 5.25] },
  { id: '12a', x: 26.5, minZ: 8, maxZ: 19, inwardX: 1, doorZs: [10.75, 16.25] },
] as const;

test('each classroom has two single-leaf doors that swing inward', () => {
  for (const room of classroomWalls) {
    const doors = INTERACTIVE_DOORS.filter(
      (door) => door.classroomDoor && door.id.startsWith(`door-${room.id}-`),
    );

    assert.equal(doors.length, 2, `${room.id} should have a front and back door`);
    assert.deepEqual(
      doors.map((door) => door.z).sort((a, b) => a - b),
      [...room.doorZs].sort((a, b) => a - b),
      `${room.id} doors should align to the front and back openings`,
    );

    for (const door of doors) {
      assert.equal(door.x, room.x);
      assert.equal(door.axis, 'z');
      assert.equal(door.width, 2.4);
      assert.equal(door.height, 3.2);
      assert.equal(door.inwardX, room.inwardX);
      assert.equal(door.swingDir, (door.inwardX ?? -1) * (door.hingeSide ?? -1));
    }
  }
});

test('classroom door openings remain wide enough for the player capsule', () => {
  for (const room of classroomWalls) {
    const wallIntervals = MAP_WALLS.filter(
      (wall) => Math.abs(wall.x - room.x) < 0.01 && Math.abs(wall.w - 0.48) < 0.01,
    )
      .map((wall) => ({
        min: Math.max(room.minZ, wall.z - wall.d * 0.5),
        max: Math.min(room.maxZ, wall.z + wall.d * 0.5),
      }))
      .filter((wall) => wall.max > wall.min)
      .sort((a, b) => a.min - b.min);

    for (const doorZ of room.doorZs) {
      const before = wallIntervals.find((wall) => wall.max <= doorZ);
      const after = wallIntervals.find((wall) => wall.min >= doorZ);
      assert.ok(before && after, `${room.id} at z=${doorZ} must be between wall segments`);
      const clearWidth = after.min - before.max;
      assert.ok(clearWidth >= 0.88, `${room.id} at z=${doorZ} has only ${clearWidth}m clearance`);
    }
  }
});

test('classroom door model has one inward-hinged leaf', () => {
  const door = createSingleLeafDoorModel(2.4, 3.2, -1);

  assert.ok(door.leftPivot.children.length > 0, 'hinged pivot should contain the door leaf');
  assert.equal(door.rightPivot.children.length, 0, 'classroom doors should not render a second leaf');
  assert.ok(door.leftPivot.position.x < 0, 'the hinge should be on the configured side');
});

test('classroom door wood uses the shared albedo, normal, and roughness textures', () => {
  const woodTextures = {
    woodDesk: new THREE.CanvasTexture(null!),
    woodDeskNormal: new THREE.CanvasTexture(null!),
    woodDeskRough: new THREE.CanvasTexture(null!),
  };
  const door = createSingleLeafDoorModel(2.4, 3.2, -1, woodTextures);
  const materials = door.leftPivot.children
    .filter((child): child is THREE.Mesh => child instanceof THREE.Mesh)
    .map((mesh) => mesh.material)
    .filter((material): material is THREE.MeshStandardMaterial => material instanceof THREE.MeshStandardMaterial);

  assert.ok(materials.length >= 2, 'door body and inset panels should have textured materials');
  for (const material of materials.slice(0, 3)) {
    assert.equal(material.map, woodTextures.woodDesk);
    assert.equal(material.normalMap, woodTextures.woodDeskNormal);
    assert.equal(material.roughnessMap, woodTextures.woodDeskRough);
  }
});

test('double-leaf wood doors use the shared wood PBR textures', () => {
  const woodTextures = {
    woodDesk: new THREE.CanvasTexture(null!),
    woodDeskNormal: new THREE.CanvasTexture(null!),
    woodDeskRough: new THREE.CanvasTexture(null!),
  };
  const door = createInteractiveDoorModel(3, 3.4, 'wood', woodTextures);
  const materials: THREE.MeshStandardMaterial[] = [];
  door.root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const list = Array.isArray(object.material) ? object.material : [object.material];
    for (const material of list) {
      if (material instanceof THREE.MeshStandardMaterial && material.map) materials.push(material);
    }
  });

  assert.ok(materials.length > 0, 'double-leaf door should contain textured wood meshes');
  for (const material of materials) {
    assert.equal(material.map, woodTextures.woodDesk);
    assert.equal(material.normalMap, woodTextures.woodDeskNormal);
    assert.equal(material.roughnessMap, woodTextures.woodDeskRough);
  }
});
