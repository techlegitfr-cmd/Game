import * as THREE from 'three';
import { CharacterGender, TeacherRole } from './types';
import { TextureLibrary } from './textures';
import { createVolumetricBeam } from './vfx';

import { ArticulatedHumanoid } from './animator';
import { ClothSim } from './cloth';

/**
 * Assigns smooth vertex skinning attributes onto a torso LatheGeometry so waist & neck
 * deform seamlessly between hipsBone (0), torsoBone (1), and headBone (2).
 */
function skinTorsoGeometry(
  geo: THREE.BufferGeometry,
  hipsIdx: number,
  torsoIdx: number,
  headIdx: number,
  yMin: number,
  yMax: number,
): void {
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);

  for (let i = 0; i < count; i++) {
    const vy = pos.getY(i);
    let wHips = 0;
    let wHead = 0;
    if (vy < yMin + 0.16) {
      const t = Math.max(0, Math.min(1, 1 - (vy - yMin) / 0.16));
      wHips = t * t * (3 - 2 * t) * 0.48;
    } else if (vy > yMax - 0.12) {
      const t = Math.max(0, Math.min(1, (vy - (yMax - 0.12)) / 0.12));
      wHead = t * t * (3 - 2 * t) * 0.36;
    }
    const wTorso = Math.max(0, 1 - wHips - wHead);

    skinIndices[i * 4] = hipsIdx;
    skinIndices[i * 4 + 1] = torsoIdx;
    skinIndices[i * 4 + 2] = headIdx;
    skinIndices[i * 4 + 3] = 0;

    skinWeights[i * 4] = wHips;
    skinWeights[i * 4 + 1] = wTorso;
    skinWeights[i * 4 + 2] = wHead;
    skinWeights[i * 4 + 3] = 0;
  }

  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));
}

/**
 * Builds a single continuous two-segment tapered limb BufferGeometry with smooth elbow/knee
 * skinning weights blending seamlessly between upperBoneIdx and lowerBoneIdx.
 * Split into two material groups at y = -upperLen (e.g. sleeve + skin forearm, or thigh + sock).
 */
function createContinuousSkinnedLimbGeometry(
  topR: number,
  midR: number,
  botR: number,
  upperLen: number,
  lowerLen: number,
  upperBoneIdx: number,
  lowerBoneIdx: number,
  radialSegs = 12,
  heightSegs = 10,
): THREE.BufferGeometry {
  const totalLen = upperLen + lowerLen;
  const geo = new THREE.CylinderGeometry(topR, botR, totalLen, radialSegs, heightSegs, false);
  geo.translate(0, -totalLen * 0.5, 0);

  const pos = geo.attributes.position as THREE.BufferAttribute;
  const count = pos.count;
  const skinIndices = new Uint16Array(count * 4);
  const skinWeights = new Float32Array(count * 4);
  const blendHalf = Math.min(upperLen, lowerLen) * 0.42;

  for (let i = 0; i < count; i++) {
    const vx = pos.getX(i);
    const vy = pos.getY(i);
    const vz = pos.getZ(i);

    // Subtle organic muscle taper & joint pinch shaping
    const u = Math.max(0, Math.min(1, -vy / totalLen));
    const targetR =
      u < 0.5
        ? THREE.MathUtils.lerp(topR, midR, u * 2)
        : THREE.MathUtils.lerp(midR, botR, (u - 0.5) * 2);
    const linearR = THREE.MathUtils.lerp(topR, botR, u);
    const rScale = linearR > 0.001 ? targetR / linearR : 1;
    pos.setX(i, vx * rScale);
    pos.setZ(i, vz * rScale);

    // Smoothstep skeletal bend weights across the elbow/knee joint
    const t = Math.max(0, Math.min(1, (-upperLen + blendHalf - vy) / (blendHalf * 2)));
    const wLower = t * t * (3 - 2 * t);
    const wUpper = 1 - wLower;

    skinIndices[i * 4] = upperBoneIdx;
    skinIndices[i * 4 + 1] = lowerBoneIdx;
    skinIndices[i * 4 + 2] = 0;
    skinIndices[i * 4 + 3] = 0;

    skinWeights[i * 4] = wUpper;
    skinWeights[i * 4 + 1] = wLower;
    skinWeights[i * 4 + 2] = 0;
    skinWeights[i * 4 + 3] = 0;
  }
  pos.needsUpdate = true;
  geo.computeVertexNormals();
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndices, 4));
  geo.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeights, 4));

  // Partition triangles into upper (material 0) vs lower (material 1) across the joint line
  const index = geo.getIndex();
  if (index) {
    const upperTris: number[] = [];
    const lowerTris: number[] = [];
    for (let t = 0; t < index.count; t += 3) {
      const a = index.getX(t);
      const b = index.getX(t + 1);
      const c = index.getX(t + 2);
      const avgY = (pos.getY(a) + pos.getY(b) + pos.getY(c)) / 3;
      if (avgY >= -upperLen) upperTris.push(a, b, c);
      else lowerTris.push(a, b, c);
    }
    const merged = [...upperTris, ...lowerTris];
    geo.setIndex(merged);
    geo.clearGroups();
    geo.addGroup(0, upperTris.length, 0);
    geo.addGroup(upperTris.length, lowerTris.length, 1);
  }

  return geo;
}

// Shared geometry cache for crisp human eye/face details (minimal memory & fast GPU batching)
const _eyeWhiteGeo = new THREE.SphereGeometry(0.032, 12, 10);
const _irisGeo = new THREE.SphereGeometry(0.02, 10, 8);
const _pupilGeo = new THREE.SphereGeometry(0.011, 8, 8);
const _catchlightGeo = new THREE.SphereGeometry(0.005, 6, 6);
const _browGeo = new THREE.BoxGeometry(0.056, 0.013, 0.016);
const _earGeo = new THREE.SphereGeometry(0.042, 10, 8);
const _earInnerGeo = new THREE.SphereGeometry(0.022, 8, 6);
const _cheekGeo = new THREE.CircleGeometry(0.034, 12);

const _eyeWhiteMat = new THREE.MeshPhysicalMaterial({ color: 0xfafcff, roughness: 0.12, clearcoat: 1.0 });
const _pupilMat = new THREE.MeshBasicMaterial({ color: 0x090b10 });
const _catchlightMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
const _cheekBlushMat = new THREE.MeshBasicMaterial({
  color: 0xe87b7b,
  transparent: true,
  opacity: 0.28,
  depthWrite: false,
});

function buildDetailedHumanHead(
  head: THREE.Object3D,
  skinMat: THREE.MeshPhysicalMaterial,
  hairMat: THREE.MeshStandardMaterial,
  opts: {
    gender: CharacterGender;
    irisColor?: number;
    lipColor?: number;
    isTeacher?: boolean;
    role?: TeacherRole;
    hairStyle?: 'short' | 'ponytail' | 'twin' | 'bun';
    ribbonColor?: number;
    headScale?: number;
  },
): void {
  const s = opts.headScale ?? 1.0;
  const g = new THREE.Group();
  g.scale.setScalar(s);
  head.add(g);

  // Upper cranium (natural oval human skull)
  const cranium = new THREE.Mesh(new THREE.SphereGeometry(0.185, 22, 18), skinMat);
  cranium.scale.set(0.92, 1.02, 0.96);
  cranium.position.set(0, 0.035, -0.008);
  cranium.castShadow = true;
  g.add(cranium);

  // Lower jaw & gently tapered chin for unmistakable human face silhouette
  const jawGeo = new THREE.CylinderGeometry(0.148, 0.088, 0.155, 16);
  jawGeo.scale(0.98, 1.0, 0.94);
  const jaw = new THREE.Mesh(jawGeo, skinMat);
  jaw.position.set(0, -0.085, 0.024);
  jaw.castShadow = true;
  g.add(jaw);

  const chin = new THREE.Mesh(new THREE.SphereGeometry(0.084, 14, 10), skinMat);
  chin.scale.set(0.95, 0.72, 0.85);
  chin.position.set(0, -0.155, 0.038);
  g.add(chin);

  // Ears with subtle inner depression
  [-0.17, 0.17].forEach((ex) => {
    const ear = new THREE.Mesh(_earGeo, skinMat);
    ear.scale.set(0.45, 1.1, 0.78);
    ear.position.set(ex, 0.0, -0.018);
    g.add(ear);
    const inner = new THREE.Mesh(_earInnerGeo, new THREE.MeshStandardMaterial({ color: 0xb87b56, roughness: 0.75 }));
    inner.scale.set(0.35, 0.9, 0.55);
    inner.position.set(ex + (ex < 0 ? -0.009 : 0.009), -0.005, -0.014);
    g.add(inner);
  });

  // Sculpted natural human nose (bridge + soft rounded tip)
  const noseBridge = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.052, 6, 10), skinMat);
  noseBridge.position.set(0, -0.014, 0.172);
  noseBridge.rotation.x = 0.24;
  g.add(noseBridge);
  const noseTip = new THREE.Mesh(new THREE.SphereGeometry(0.025, 10, 8), skinMat);
  noseTip.scale.set(1.12, 0.82, 0.92);
  noseTip.position.set(0, -0.044, 0.186);
  g.add(noseTip);

  // Detailed layered human eyes (sclera + colored iris + pupil + bright specular catchlight)
  const irisMat = new THREE.MeshPhysicalMaterial({
    color: opts.irisColor ?? (opts.gender === 'female' ? 0x3b2213 : 0x2a1a10),
    roughness: 0.14,
    clearcoat: 1.0,
  });
  const lashMat = new THREE.MeshStandardMaterial({ color: 0x111217, roughness: 0.65 });
  const browMat = hairMat;

  [-0.068, 0.068].forEach((ex) => {
    const eyeGrp = new THREE.Group();
    eyeGrp.position.set(ex, 0.032, 0.148);

    const sclera = new THREE.Mesh(_eyeWhiteGeo, _eyeWhiteMat);
    sclera.scale.set(1.02, opts.gender === 'female' ? 0.92 : 0.82, 0.58);
    eyeGrp.add(sclera);

    const iris = new THREE.Mesh(_irisGeo, irisMat);
    iris.scale.set(1.0, 1.0, 0.55);
    iris.position.set(0, 0, 0.013);
    eyeGrp.add(iris);

    const pupil = new THREE.Mesh(_pupilGeo, _pupilMat);
    pupil.position.set(0, 0, 0.02);
    eyeGrp.add(pupil);

    const catchLight = new THREE.Mesh(_catchlightGeo, _catchlightMat);
    catchLight.position.set(0.008, 0.009, 0.025);
    eyeGrp.add(catchLight);

    // Upper eyelid / lash line
    const lash = new THREE.Mesh(
      new THREE.BoxGeometry(0.062, opts.gender === 'female' ? 0.014 : 0.01, 0.022),
      lashMat,
    );
    lash.position.set(0, opts.gender === 'female' ? 0.024 : 0.021, 0.009);
    lash.rotation.z = ex < 0 ? 0.08 : -0.08;
    eyeGrp.add(lash);

    g.add(eyeGrp);

    // Sculpted arched eyebrow
    const brow = new THREE.Mesh(_browGeo, browMat);
    brow.position.set(ex, 0.084, 0.156);
    brow.scale.y = opts.gender === 'female' ? 0.82 : 1.18;
    brow.rotation.z = ex < 0 ? 0.12 : -0.12;
    g.add(brow);

    // Subtle warm cheek blush
    const cheek = new THREE.Mesh(_cheekGeo, _cheekBlushMat);
    cheek.position.set(ex * 1.32, -0.038, 0.145);
    cheek.rotation.y = ex < 0 ? -0.45 : 0.45;
    g.add(cheek);
  });

  // Expressive smiling mouth & sculpted lips
  const lipColor = opts.lipColor ?? (opts.gender === 'female' ? 0xc25464 : 0xa65f52);
  const lipMat = new THREE.MeshPhysicalMaterial({ color: lipColor, roughness: 0.42, clearcoat: 0.25 });
  const upperLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.011, 0.056, 6, 10), lipMat);
  upperLip.rotation.z = Math.PI / 2;
  upperLip.position.set(0, -0.095, 0.142);
  upperLip.scale.set(1.0, 1.0, 0.72);
  g.add(upperLip);

  const lowerLip = new THREE.Mesh(new THREE.CapsuleGeometry(0.013, 0.05, 6, 10), lipMat);
  lowerLip.rotation.z = Math.PI / 2;
  lowerLip.position.set(0, -0.109, 0.138);
  lowerLip.scale.set(1.0, 1.0, 0.72);
  g.add(lowerLip);

  // Hair styling
  const ribbonMat = new THREE.MeshStandardMaterial({ color: opts.ribbonColor ?? 0xd91e2a, roughness: 0.45 });
  if (opts.role === 'sports') {
    const capDome = new THREE.Mesh(
      new THREE.SphereGeometry(0.194, 22, 14, 0, Math.PI * 2, 0, Math.PI * 0.56),
      new THREE.MeshStandardMaterial({ color: 0xd91e2a, roughness: 0.55 }),
    );
    capDome.position.set(0, 0.058, -0.012);
    g.add(capDome);
    const brim = new THREE.Mesh(
      new THREE.CylinderGeometry(0.17, 0.19, 0.024, 18, 1, false, -Math.PI * 0.46, Math.PI * 0.92),
      new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.42 }),
    );
    brim.position.set(0, 0.075, 0.14);
    g.add(brim);
    // Side hair visible under cap
    const backHair = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.12, 0.16), hairMat);
    backHair.position.set(0, 0.01, -0.1);
    g.add(backHair);
  } else if (opts.gender === 'female') {
    // Full smooth rounded crown + back hair mass + soft side-swept bangs
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.196, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.6),
      hairMat,
    );
    crown.scale.set(0.98, 1.04, 1.04);
    crown.position.set(0, 0.055, -0.02);
    g.add(crown);

    // Side framing locks
    [-0.145, 0.145].forEach((sx) => {
      const lock = new THREE.Mesh(new THREE.CapsuleGeometry(0.044, 0.2, 8, 12), hairMat);
      lock.position.set(sx, -0.02, 0.025);
      lock.rotation.z = sx < 0 ? 0.12 : -0.12;
      g.add(lock);
    });

    // Front soft parted bangs
    const bangL = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.11, 6, 10), hairMat);
    bangL.position.set(-0.07, 0.155, 0.115);
    bangL.rotation.set(0.35, 0, -0.82);
    const bangR = new THREE.Mesh(new THREE.CapsuleGeometry(0.042, 0.12, 6, 10), hairMat);
    bangR.position.set(0.06, 0.15, 0.115);
    bangR.rotation.set(0.35, 0, 0.92);
    g.add(bangL, bangR);

    if (opts.hairStyle === 'bun') {
      // Classic Indian Teacher bun + white gajra flowers + bindi + earrings
      const bun = new THREE.Mesh(new THREE.SphereGeometry(0.1, 16, 12), hairMat);
      bun.position.set(0, 0.02, -0.22);
      g.add(bun);
      const gajra = new THREE.Mesh(
        new THREE.TorusGeometry(0.095, 0.022, 8, 18),
        new THREE.MeshStandardMaterial({ color: 0xfefce8, roughness: 0.72 }),
      );
      gajra.position.set(0, 0.02, -0.185);
      g.add(gajra);
      const bindi = new THREE.Mesh(
        new THREE.CircleGeometry(0.015, 10),
        new THREE.MeshBasicMaterial({ color: 0xdc2626 }),
      );
      bindi.position.set(0, 0.105, 0.168);
      g.add(bindi);
    } else if (opts.hairStyle === 'twin') {
      // Twin school braids with ribbons
      [-0.165, 0.165].forEach((tx) => {
        const tie = new THREE.Mesh(new THREE.TorusGeometry(0.036, 0.013, 8, 12), ribbonMat);
        tie.position.set(tx, -0.02, -0.09);
        tie.rotation.x = Math.PI * 0.4;
        g.add(tie);
        const braid = new THREE.Mesh(new THREE.CapsuleGeometry(0.038, 0.28, 8, 10), hairMat);
        braid.position.set(tx * 1.05, -0.18, -0.095);
        braid.rotation.z = tx < 0 ? 0.14 : -0.14;
        g.add(braid);
        const bow = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.032, 0.025), ribbonMat);
        bow.position.set(tx, -0.02, -0.115);
        g.add(bow);
      });
    } else {
      // Long sleek ponytail with crimson/blue ribbon scrunchy
      const scrunchy = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.018, 8, 16), ribbonMat);
      scrunchy.position.set(0, 0.095, -0.18);
      g.add(scrunchy);
      const tail = new THREE.Mesh(new THREE.CapsuleGeometry(0.056, 0.28, 8, 12), hairMat);
      tail.position.set(0, -0.06, -0.22);
      tail.rotation.x = 0.22;
      g.add(tail);
    }
  } else {
    // Realistic short styled male hair (crown + nape + sideburns + soft swept fringe)
    const crown = new THREE.Mesh(
      new THREE.SphereGeometry(0.194, 22, 16, 0, Math.PI * 2, 0, Math.PI * 0.56),
      hairMat,
    );
    crown.scale.set(0.98, 1.03, 1.03);
    crown.position.set(0, 0.058, -0.018);
    g.add(crown);

    const nape = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.14, 0.15), hairMat);
    nape.position.set(0, -0.005, -0.11);
    g.add(nape);

    [-0.16, 0.16].forEach((sx) => {
      const burn = new THREE.Mesh(new THREE.BoxGeometry(0.036, 0.12, 0.075), hairMat);
      burn.position.set(sx, 0.03, 0.04);
      g.add(burn);
    });

    const quiff = new THREE.Mesh(new THREE.CapsuleGeometry(0.052, 0.16, 6, 10), hairMat);
    quiff.rotation.z = Math.PI / 2 - 0.18;
    quiff.position.set(0.01, 0.188, 0.088);
    g.add(quiff);
  }
}

function buildSculptedHand(skinMat: THREE.MeshPhysicalMaterial, side: -1 | 1): THREE.Group {
  const hand = new THREE.Group();
  const palm = new THREE.Mesh(new THREE.BoxGeometry(0.072, 0.088, 0.036), skinMat);
  palm.position.y = -0.025;
  hand.add(palm);

  const fingers = new THREE.Mesh(new THREE.CapsuleGeometry(0.032, 0.044, 6, 10), skinMat);
  fingers.scale.set(1.08, 1.0, 0.56);
  fingers.position.set(0, -0.078, 0.004);
  hand.add(fingers);

  const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.015, 0.036, 6, 8), skinMat);
  thumb.position.set(-side * 0.042, -0.032, 0.016);
  thumb.rotation.z = -side * 0.42;
  hand.add(thumb);

  return hand;
}

export interface ClothAttachment {
  sim: ClothSim;
  windScale: number;
  baseAccelZ?: number;
}

export interface TeacherRig extends ArticulatedHumanoid {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  cloths: ClothAttachment[];
  coneMat: THREE.MeshBasicMaterial;
  coneMesh: THREE.Mesh;
  beamMat: THREE.ShaderMaterial;
  alertLight: THREE.Mesh;
  telegraphRing: THREE.Mesh;
  weaponPivot: THREE.Group;
}

export interface StudentRig extends ArticulatedHumanoid {
  root: THREE.Group;
  skeleton: THREE.Skeleton;
  cloths: ClothAttachment[];
  shadowMesh: THREE.Mesh;
}

export function createTeacherModel(
  role: TeacherRole,
  contactShadowTex: THREE.CanvasTexture,
  visionRange: number,
  visionAngleDeg: number,
): TeacherRig {
  const root = new THREE.Group();

  // Contact shadow disc grounded just above floor
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.6, 1.6),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.72,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.022;
  root.add(shadowMesh);

  // Subtle floor vision arc pointing toward local +Z
  const halfAngleRad = THREE.MathUtils.degToRad(visionAngleDeg * 0.5);
  const coneGeo = new THREE.CircleGeometry(
    visionRange,
    40,
    Math.PI * 0.5 - halfAngleRad,
    halfAngleRad * 2,
  );
  coneGeo.rotateX(-Math.PI / 2);
  coneGeo.rotateY(Math.PI);

  const coneHex =
    role === 'principal'
      ? 0xef4444
      : role === 'sports'
        ? 0xf59e0b
        : role === 'maths'
          ? 0x3b82f6
          : role === 'hindi'
            ? 0x10b981
            : role === 'canteen'
              ? 0xf97316
              : role === 'durgesh'
                ? 0xa855f7
                : 0x38bdf8;

  const coneMat = new THREE.MeshBasicMaterial({
    color: coneHex,
    transparent: true,
    opacity: 0.035,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const coneMesh = new THREE.Mesh(coneGeo, coneMat);
  coneMesh.position.y = 0.04;
  coneMesh.renderOrder = 2;
  root.add(coneMesh);

  // Combat wind-up telegraph ring (visible only during 1v1 Teacher heavy wind-up)
  const telegraphRing = new THREE.Mesh(
    new THREE.RingGeometry(0.75, 1.12, 32),
    new THREE.MeshBasicMaterial({
      color: 0xff3344,
      transparent: true,
      opacity: 0.75,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    }),
  );
  telegraphRing.rotation.x = -Math.PI / 2;
  telegraphRing.position.y = 0.05;
  telegraphRing.visible = false;
  root.add(telegraphRing);

  // PBR Materials
  const skinMat = new THREE.MeshPhysicalMaterial({
    color: 0xd09b72,
    roughness: 0.62,
    metalness: 0.0,
    sheen: 0.2,
    sheenRoughness: 0.8,
  });
  const darkHairMat = new THREE.MeshStandardMaterial({ color: 0x1b1c20, roughness: 0.78, metalness: 0.05 });
  const grayHairMat = new THREE.MeshStandardMaterial({ color: 0x8b93a0, roughness: 0.76, metalness: 0.08 });
  const shoeMat = new THREE.MeshPhysicalMaterial({
    color: 0x18181b,
    roughness: 0.26,
    metalness: 0.15,
    clearcoat: 0.7,
    clearcoatRoughness: 0.2,
  });
  const metalMat = new THREE.MeshPhysicalMaterial({
    color: 0xdde3ec,
    roughness: 0.18,
    metalness: 0.94,
    clearcoat: 0.5,
  });
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xe5b12e,
    roughness: 0.16,
    metalness: 0.95,
    clearcoat: 0.6,
  });

  const pantsColor =
    role === 'principal' || role === 'sports'
      ? 0x1e293b
      : role === 'hindi'
        ? 0x0f766e
        : role === 'maths'
          ? 0x334155
          : role === 'canteen'
            ? 0x3f2e21
            : role === 'durgesh'
              ? 0x171b24
              : 0x1f2937;
  // Matching light sky-blue formal dress shirts for Principal, Coordinator & Durgesh (Duggu) Sir!
  const torsoColor =
    role === 'principal'
      ? 0x9ec4f0
      : role === 'sports'
        ? 0xd91e2a
        : role === 'maths'
          ? 0x3b82f6
          : role === 'hindi'
            ? 0x14b8a6
            : role === 'canteen'
              ? 0xd97706
              : role === 'durgesh'
                ? 0x94bbed
                : 0xc2def7;
  const shirtColor =
    role === 'principal'
      ? 0x1d4ed8
      : role === 'sports'
        ? 0xffffff
        : role === 'maths'
          ? 0x1e3a8a
          : role === 'hindi'
            ? 0xfef3c7
            : role === 'canteen'
              ? 0xf8fafc
              : role === 'durgesh'
                ? 0x334155
                : 0x475569;

  const pantsMat = new THREE.MeshPhysicalMaterial({ color: pantsColor, roughness: 0.78, metalness: 0.04, sheen: 0.25 });
  const torsoMat = new THREE.MeshPhysicalMaterial({ color: torsoColor, roughness: 0.62, metalness: 0.04, sheen: 0.3 });
  const accentMat = new THREE.MeshStandardMaterial({ color: shirtColor, roughness: 0.56, metalness: 0.08 });

  const scale = role === 'principal' ? 1.07 : role === 'coordinator' ? 1.09 : role === 'durgesh' ? 1.08 : role === 'sports' ? 1.04 : role === 'hindi' ? 0.95 : 1.0;
  const bodyRoot = new THREE.Group();
  bodyRoot.scale.set(
    role === 'durgesh' ? scale * 1.12 : role === 'principal' ? scale * 1.04 : role === 'coordinator' ? scale * 0.94 : scale,
    scale,
    role === 'durgesh' ? scale * 1.1 : role === 'principal' ? scale * 1.04 : scale,
  );
  root.add(bodyRoot);

  // Real THREE.Bone skeletal hierarchy (ground y = 0, hips rest at y = 0.90)
  const hips = new THREE.Bone();
  hips.position.y = 0.9;
  bodyRoot.add(hips);

  const pelvis = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.16, 0.26), pantsMat);
  pelvis.position.y = -0.02;
  pelvis.castShadow = true;
  hips.add(pelvis);

  // Smooth belt & brass buckle
  const belt = new THREE.Mesh(new THREE.TorusGeometry(0.255, 0.04, 10, 24), shoeMat);
  belt.rotation.x = Math.PI / 2;
  belt.scale.set(1.06, 0.66, 1.0);
  belt.position.y = 0.03;
  hips.add(belt);
  const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.095, 0.075, 0.036), goldMat);
  buckle.position.set(0, 0.03, 0.185);
  hips.add(buckle);

  // Real skeletal Bone Torso & Head mounted atop hips
  const torso = new THREE.Bone();
  torso.position.y = 0.02;
  hips.add(torso);

  const head = new THREE.Bone();
  head.position.set(0, 0.96, 0);
  torso.add(head);

  // Articulated Bone Legs with real Knee hinges
  const makeLeg = (xOff: number): { leg: THREE.Bone; knee: THREE.Bone } => {
    const leg = new THREE.Bone();
    leg.position.set(xOff, -0.04, 0);

    if (role === 'sports') {
      const stripe = new THREE.Mesh(
        new THREE.CylinderGeometry(0.016, 0.016, 0.34, 8),
        new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.5 }),
      );
      stripe.position.set(xOff < 0 ? -0.112 : 0.112, -0.22, 0);
      leg.add(stripe);
    }

    const knee = new THREE.Bone();
    knee.position.set(0, -0.43, 0);
    leg.add(knee);

    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.082, 0.16, 8, 14), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.scale.set(1.12, 1.0, 0.78);
    shoe.position.set(0, -0.38, 0.06);
    shoe.castShadow = true;
    knee.add(shoe);

    return { leg, knee };
  };
  const lLeg = makeLeg(-0.15);
  const rLeg = makeLeg(0.15);
  hips.add(lLeg.leg, rLeg.leg);

  // Articulated Bone Arms with real Elbow hinges!
  const makeArm = (xOff: number): { arm: THREE.Bone; elbow: THREE.Bone; handPos: THREE.Group } => {
    const arm = new THREE.Bone();
    arm.position.set(xOff, 0.63, 0);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(0.105, 14, 10), torsoMat);
    arm.add(shoulder);

    const elbow = new THREE.Bone();
    elbow.position.set(0, -0.3, 0);
    arm.add(elbow);

    const hand = buildSculptedHand(skinMat, xOff < 0 ? -1 : 1);
    hand.position.y = -0.255;
    elbow.add(hand);

    const handPos = new THREE.Group();
    handPos.position.set(0, -0.28, 0.06);
    elbow.add(handPos);

    return { arm, elbow, handPos };
  };
  const lArm = makeArm(-0.37);
  const rArm = makeArm(0.37);
  torso.add(lArm.arm, rArm.arm);

  // Build shared Skeleton & bind smoothly weighted SkinnedMeshes (continuous torso, arms, legs)
  // Bone indices: 0 hips, 1 torso, 2 head, 3 lArm, 4 lElbow, 5 rArm, 6 rElbow, 7 lLeg, 8 lKnee, 9 rLeg, 10 rKnee
  const bones: THREE.Bone[] = [
    hips,
    torso,
    head,
    lArm.arm,
    lArm.elbow,
    rArm.arm,
    rArm.elbow,
    lLeg.leg,
    lLeg.knee,
    rLeg.leg,
    rLeg.knee,
  ];
  const skeleton = new THREE.Skeleton(bones);

  const torsoPts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.25, 0.02),
    new THREE.Vector2(0.265, 0.22),
    new THREE.Vector2(0.315, 0.52),
    new THREE.Vector2(0.305, 0.67),
    new THREE.Vector2(0.17, 0.74),
    new THREE.Vector2(0.0, 0.74),
  ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 20);
  torsoGeo.scale(1.06, 1.0, 0.62);
  torsoGeo.translate(0, 0.02, 0);
  skinTorsoGeometry(torsoGeo, 0, 1, 2, 0.02, 0.76);
  const torsoSkinned = new THREE.SkinnedMesh(torsoGeo, torsoMat);
  torsoSkinned.castShadow = true;
  torsoSkinned.receiveShadow = true;
  torsoSkinned.frustumCulled = false;
  hips.add(torsoSkinned);

  const lArmSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(0.095, 0.08, 0.068, 0.3, 0.26, 3, 4, 12, 10),
    [torsoMat, skinMat],
  );
  lArmSkinned.castShadow = true;
  lArmSkinned.frustumCulled = false;
  lArm.arm.add(lArmSkinned);

  const rArmSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(0.095, 0.08, 0.068, 0.3, 0.26, 5, 6, 12, 10),
    [torsoMat, skinMat],
  );
  rArmSkinned.castShadow = true;
  rArmSkinned.frustumCulled = false;
  rArm.arm.add(rArmSkinned);

  const lLegSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(0.118, 0.098, 0.084, 0.43, 0.38, 7, 8, 12, 10),
    [pantsMat, pantsMat],
  );
  lLegSkinned.castShadow = true;
  lLegSkinned.frustumCulled = false;
  lLeg.leg.add(lLegSkinned);

  const rLegSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(0.118, 0.098, 0.084, 0.43, 0.38, 9, 10, 12, 10),
    [pantsMat, pantsMat],
  );
  rLegSkinned.castShadow = true;
  rLegSkinned.frustumCulled = false;
  rLeg.leg.add(rLegSkinned);

  // Bind all skinned meshes once rest bone hierarchy is in place
  root.updateMatrixWorld(true);
  torsoSkinned.bind(skeleton);
  lArmSkinned.bind(skeleton);
  rArmSkinned.bind(skeleton);
  lLegSkinned.bind(skeleton);
  rLegSkinned.bind(skeleton);

  // Neck cylinder
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.105, 0.18, 14), skinMat);
  neck.position.y = 0.76;
  torso.add(neck);

  // Distinct chest details + real Verlet ClothSim ties / coat tails / shawls!
  const cloths: ClothAttachment[] = [];
  if (role === 'principal') {
    const shirtFront = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.34, 0.04), accentMat);
    shirtFront.position.set(0, 0.52, 0.175);
    torso.add(shirtFront);
    const tieCloth = new ClothSim({
      segX: 2,
      segY: 5,
      width: 0.105,
      height: 0.44,
      pinEdge: 'top',
      gravity: -8.5,
      damping: 0.96,
      iterations: 3,
      minLocalZ: 0.0,
      phase: 1.2,
      windScale: 0.65,
      material: new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.38, clearcoat: 0.2, side: THREE.DoubleSide }),
    });
    tieCloth.mesh.position.set(0, 0.62, 0.21);
    torso.add(tieCloth.mesh);
    cloths.push({ sim: tieCloth, windScale: 0.7 });

    // Principal blazer coat-tail flowing behind legs when patrolling
    const coatCloth = new ClothSim({
      segX: 4,
      segY: 5,
      width: 0.46,
      height: 0.36,
      pinEdge: 'top',
      gravity: -9.5,
      damping: 0.96,
      iterations: 3,
      maxLocalZ: 0.01,
      phase: 0.5,
      windScale: 0.85,
      material: new THREE.MeshPhysicalMaterial({ color: 0x1f2937, roughness: 0.7, sheen: 0.3, side: THREE.DoubleSide }),
    });
    coatCloth.mesh.position.set(0, 0.12, -0.17);
    torso.add(coatCloth.mesh);
    cloths.push({ sim: coatCloth, windScale: 0.9, baseAccelZ: -1.4 });
  } else if (role === 'coordinator') {
    const vest = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.26, 0.54, 18), accentMat);
    vest.scale.set(1.04, 1.0, 0.65);
    vest.position.y = 0.32;
    torso.add(vest);
    const idCard = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.15, 0.028),
      new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x38bdf8, emissiveIntensity: 0.22, roughness: 0.3 }),
    );
    idCard.position.set(0.12, 0.4, 0.205);
    torso.add(idCard);
    const sashCloth = new ClothSim({
      segX: 3,
      segY: 5,
      width: 0.4,
      height: 0.34,
      pinEdge: 'top',
      gravity: -9.2,
      damping: 0.96,
      iterations: 3,
      maxLocalZ: 0.01,
      phase: 2.1,
      windScale: 0.75,
      material: new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.58, sheen: 0.25, side: THREE.DoubleSide }),
    });
    sashCloth.mesh.position.set(0, 0.16, -0.175);
    torso.add(sashCloth.mesh);
    cloths.push({ sim: sashCloth, windScale: 0.8, baseAccelZ: -1.1 });
  } else {
    const lanyard = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.015, 8, 22), accentMat);
    lanyard.position.set(0, 0.62, 0.12);
    lanyard.rotation.x = 0.55;
    torso.add(lanyard);
    const whistle = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.09, 14), metalMat);
    whistle.position.set(0, 0.5, 0.225);
    whistle.rotation.z = Math.PI / 2;
    torso.add(whistle);
    if (role === 'sports' || role === 'maths') {
      const tailCloth = new ClothSim({
        segX: 3,
        segY: 4,
        width: role === 'sports' ? 0.12 : 0.38,
        height: role === 'sports' ? 0.28 : 0.32,
        pinEdge: 'top',
        gravity: -11.0,
        damping: role === 'sports' ? 0.90 : 0.96,
        iterations: 4,
        minLocalZ: role === 'sports' ? -0.18 : undefined,
        maxLocalZ: role === 'sports' ? -0.01 : 0.01,
        phase: 1.7,
        windScale: role === 'sports' ? 0.35 : 0.85,
        material: new THREE.MeshPhysicalMaterial({ color: torsoColor, roughness: 0.65, sheen: 0.25, side: THREE.DoubleSide }),
      });
      tailCloth.mesh.position.set(0, role === 'sports' ? 0.54 : 0.14, -0.19);
      torso.add(tailCloth.mesh);
      cloths.push({ sim: tailCloth, windScale: role === 'sports' ? 0.35 : 0.9, baseAccelZ: role === 'sports' ? -0.55 : -1.2 });
    }
  }

  // Patrol Flashlight in Left Hand
  const torchBody = new THREE.Mesh(new THREE.CylinderGeometry(0.042, 0.034, 0.24, 14), metalMat);
  torchBody.rotation.x = Math.PI / 2;
  torchBody.position.set(0, 0, 0.06);
  lArm.handPos.add(torchBody);
  const torchLens = new THREE.Mesh(
    new THREE.CircleGeometry(0.04, 14),
    new THREE.MeshBasicMaterial({ color: 0xffffff }),
  );
  torchLens.position.set(0, 0, 0.185);
  lArm.handPos.add(torchLens);

  // Volumetric Flashlight Beam extending along +Z from teacher root
  const beamLength = Math.min(8.8, visionRange * 0.78);
  const beam = createVolumetricBeam(0.12, 2.35, beamLength, coneHex, 0.18, 28);
  beam.mesh.position.set(-0.32, 1.15, 0.36);
  beam.mesh.rotation.x = -Math.PI * 0.5 + 0.11;
  root.add(beam.mesh);

  // Iconic handheld prop mounted in Right Hand
  const weaponPivot = rArm.handPos;
  if (role === 'coordinator') {
    const board = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.38, 0.035),
      new THREE.MeshStandardMaterial({ color: 0x78350f, roughness: 0.65 }),
    );
    board.position.set(0, -0.02, 0.14);
    board.rotation.x = -0.6;
    weaponPivot.add(board);
    const paper = new THREE.Mesh(
      new THREE.BoxGeometry(0.23, 0.32, 0.04),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.85 }),
    );
    paper.position.set(0, -0.02, 0.15);
    paper.rotation.x = -0.6;
    weaponPivot.add(paper);
  } else if (role === 'principal') {
    const cane = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.018, 1.05, 14), goldMat);
    cane.position.set(0, -0.18, 0.16);
    cane.rotation.x = 0.85;
    weaponPivot.add(cane);
    const knob = new THREE.Mesh(new THREE.SphereGeometry(0.042, 14, 10), goldMat);
    knob.position.set(0, 0.06, 0.02);
    weaponPivot.add(knob);
  } else if (role === 'sports') {
    const baton = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.026, 0.56, 8, 14),
      new THREE.MeshPhysicalMaterial({ color: 0xef4444, roughness: 0.32, clearcoat: 0.65 }),
    );
    baton.position.set(0, -0.06, 0.22);
    baton.rotation.x = 1.25;
    weaponPivot.add(baton);
  } else if (role === 'maths') {
    const scaleStick = new THREE.Mesh(
      new THREE.BoxGeometry(0.085, 1.05, 0.028),
      new THREE.MeshStandardMaterial({ color: 0xeab308, roughness: 0.44 }),
    );
    scaleStick.position.set(0, -0.05, 0.34);
    scaleStick.rotation.x = 1.3;
    weaponPivot.add(scaleStick);
  } else if (role === 'hindi') {
    const book = new THREE.Mesh(
      new THREE.BoxGeometry(0.28, 0.34, 0.08),
      new THREE.MeshStandardMaterial({ color: 0xbe123c, roughness: 0.58 }),
    );
    book.position.set(0, -0.02, 0.14);
    book.rotation.x = -0.5;
    weaponPivot.add(book);
  } else if (role === 'canteen') {
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.72, 12), metalMat);
    handle.position.set(0, -0.04, 0.2);
    handle.rotation.x = 1.1;
    weaponPivot.add(handle);
    const spoon = new THREE.Mesh(new THREE.SphereGeometry(0.095, 16, 12), metalMat);
    spoon.scale.y = 0.4;
    spoon.position.set(0, 0.08, 0.48);
    weaponPivot.add(spoon);
  } else if (role === 'durgesh') {
    const humBook = new THREE.Mesh(
      new THREE.BoxGeometry(0.3, 0.38, 0.09),
      new THREE.MeshStandardMaterial({ color: 0x581c87, roughness: 0.52 }),
    );
    humBook.position.set(0, -0.02, 0.14);
    humBook.rotation.x = -0.5;
    const spine = new THREE.Mesh(
      new THREE.BoxGeometry(0.04, 0.385, 0.096),
      goldMat,
    );
    spine.position.set(-0.14, -0.02, 0.14);
    spine.rotation.x = -0.5;
    weaponPivot.add(humBook, spine);
  }

  // Sculpted Realistic Human Head & Detailed Face mounted atop skeletal head bone

  const isFemaleTeacher = role === 'hindi';
  buildDetailedHumanHead(head, skinMat, darkHairMat, {
    gender: isFemaleTeacher ? 'female' : 'male',
    role,
    isTeacher: true,
    hairStyle: isFemaleTeacher ? 'bun' : 'short',
    lipColor: isFemaleTeacher ? 0xbe3455 : 0x9b5a4d,
    headScale: 1.06,
  });

  // Red ID card lanyard + white hanging ID badge for Principal, Coordinator & Durgesh (Duggu) Sir!
  if (role === 'principal' || role === 'coordinator' || role === 'durgesh') {
    const lanyardRedMat = new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55 });
    const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.34, 0.014), lanyardRedMat);
    strapL.position.set(-0.075, 0.44, 0.165);
    strapL.rotation.z = -0.26;
    const strapR = new THREE.Mesh(new THREE.BoxGeometry(0.022, 0.34, 0.014), lanyardRedMat);
    strapR.position.set(0.075, 0.44, 0.165);
    strapR.rotation.z = 0.26;
    const idCard = new THREE.Mesh(
      new THREE.BoxGeometry(0.095, 0.125, 0.012),
      new THREE.MeshStandardMaterial({ color: 0xf8fafc, roughness: 0.35 }),
    );
    idCard.position.set(0, 0.255, 0.178);
    const idStripe = new THREE.Mesh(
      new THREE.BoxGeometry(0.096, 0.024, 0.015),
      lanyardRedMat,
    );
    idStripe.position.set(0, 0.305, 0.178);
    torso.add(strapL, strapR, idCard, idStripe);
  }

  // Gold wristwatch on Principal left wrist matching reference
  if (role === 'principal') {
    const watch = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.025, 14), goldMat);
    watch.rotation.x = Math.PI / 2;
    watch.position.set(0, -0.02, -0.04);
    lArm.handPos.add(watch);
  }

  if (role === 'maths' || role === 'hindi') {
    const frameMat = metalMat;
    [-0.072, 0.072].forEach((gx) => {
      const rim = new THREE.Mesh(new THREE.TorusGeometry(0.048, 0.008, 8, 20), frameMat);
      rim.position.set(gx, 0.032, 0.194);
      head.add(rim);
    });
    const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.007, 0.007, 0.048, 8), frameMat);
    bridge.rotation.z = Math.PI / 2;
    bridge.position.set(0, 0.036, 0.198);
    head.add(bridge);
  }

  if (role === 'principal' || role === 'canteen') {
    const stache = new THREE.Mesh(new THREE.CapsuleGeometry(0.02, 0.105, 6, 12), darkHairMat);
    stache.rotation.z = Math.PI / 2;
    stache.position.set(0, -0.076, 0.172);
    head.add(stache);
  }

  // Real Verlet cloth dupatta / shawl drape for Hindi Maam!
  if (role === 'hindi') {
    const shawlCloth = new ClothSim({
      segX: 4,
      segY: 6,
      width: 0.28,
      height: 0.72,
      pinEdge: 'top',
      gravity: -8.6,
      damping: 0.962,
      iterations: 3,
      minLocalZ: -0.02,
      phase: 0.9,
      windScale: 0.85,
      material: new THREE.MeshPhysicalMaterial({ color: 0xfef3c7, roughness: 0.65, sheen: 0.35, side: THREE.DoubleSide }),
    });
    shawlCloth.mesh.position.set(-0.2, 0.66, 0.13);
    shawlCloth.mesh.rotation.y = 0.25;
    torso.add(shawlCloth.mesh);
    cloths.push({ sim: shawlCloth, windScale: 0.9 });
  }

  // Emissive overhead alert diamond
  const alertLight = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.14, 0),
    new THREE.MeshStandardMaterial({
      color: 0xfbbf24,
      emissive: 0xf59e0b,
      emissiveIntensity: 0.5,
      transparent: true,
      opacity: 0.55,
      roughness: 0.2,
    }),
  );
  alertLight.position.set(0, 2.46, 0);
  alertLight.scale.setScalar(0.7);
  alertLight.visible = false;
  bodyRoot.add(alertLight);

  return {
    root,
    skeleton,
    cloths,
    bodyRoot,
    hips,
    torso,
    head,
    leftArm: lArm.arm,
    leftElbow: lArm.elbow,
    rightArm: rArm.arm,
    rightElbow: rArm.elbow,
    leftLeg: lLeg.leg,
    leftKnee: lLeg.knee,
    rightLeg: rLeg.leg,
    rightKnee: rLeg.knee,
    coneMat,
    coneMesh,
    beamMat: beam.mat,
    alertLight,
    telegraphRing,
    weaponPivot,
  };
}

export function createKeyModel(): THREE.Group {
  const g = new THREE.Group();
  const goldMat = new THREE.MeshPhysicalMaterial({
    color: 0xfbbf24,
    emissive: 0xd97706,
    emissiveIntensity: 0.85,
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 1.0,
  });

  const bow = new THREE.Mesh(new THREE.TorusGeometry(0.18, 0.044, 16, 36), goldMat);
  bow.position.set(-0.22, 0, 0);
  g.add(bow);
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.055, 0.02, 10, 24), goldMat);
  collar.rotation.y = Math.PI / 2;
  collar.position.set(-0.04, 0, 0);
  g.add(collar);

  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.036, 0.52, 20), goldMat);
  shaft.rotation.z = Math.PI / 2;
  shaft.position.set(0.16, 0, 0);
  g.add(shaft);

  const tooth1 = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.13, 0.04), goldMat);
  tooth1.position.set(0.25, -0.075, 0);
  const tooth2 = new THREE.Mesh(new THREE.BoxGeometry(0.055, 0.088, 0.04), goldMat);
  tooth2.position.set(0.35, -0.055, 0);
  g.add(tooth1, tooth2);

  // Glowing beacon ring & soft vertical light column
  const halo = new THREE.Mesh(
    new THREE.RingGeometry(0.28, 0.39, 36),
    new THREE.MeshBasicMaterial({
      color: 0xfde047,
      transparent: true,
      opacity: 0.65,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    }),
  );
  halo.rotation.x = -Math.PI / 2;
  halo.position.y = -0.32;
  g.add(halo);

  return g;
}

export function createSamosaModel(): THREE.Group {
  const g = new THREE.Group();
  const plateMat = new THREE.MeshPhysicalMaterial({
    color: 0xe2e8f0,
    metalness: 0.94,
    roughness: 0.16,
    clearcoat: 0.7,
  });
  const pastryMat = new THREE.MeshPhysicalMaterial({
    color: 0xda8b26,
    emissive: 0x92400e,
    emissiveIntensity: 0.35,
    roughness: 0.64,
    metalness: 0.04,
    sheen: 0.25,
  });

  // Lathed curved stainless-steel plate
  const platePts = [
    new THREE.Vector2(0.0, 0.0),
    new THREE.Vector2(0.20, 0.0),
    new THREE.Vector2(0.29, 0.048),
    new THREE.Vector2(0.31, 0.058),
    new THREE.Vector2(0.27, 0.058),
    new THREE.Vector2(0.19, 0.018),
    new THREE.Vector2(0.0, 0.018),
  ];
  const plate = new THREE.Mesh(new THREE.LatheGeometry(platePts, 32), plateMat);
  plate.position.y = -0.10;
  g.add(plate);

  // Beveled high-poly triangular samosa pastry
  const tri = new THREE.Shape();
  tri.moveTo(-0.18, -0.02);
  tri.lineTo(0.18, -0.02);
  tri.lineTo(0.0, 0.28);
  tri.closePath();
  const samosaGeo = new THREE.ExtrudeGeometry(tri, {
    depth: 0.12,
    bevelEnabled: true,
    bevelThickness: 0.05,
    bevelSize: 0.04,
    bevelSegments: 5,
  });
  samosaGeo.center();
  const samosa = new THREE.Mesh(samosaGeo, pastryMat);
  samosa.position.set(-0.04, 0.08, -0.02);
  samosa.rotation.y = 0.4;
  g.add(samosa);

  // Glossy chutney bowl
  const bowl = new THREE.Mesh(new THREE.LatheGeometry([
    new THREE.Vector2(0, 0), new THREE.Vector2(0.06, 0), new THREE.Vector2(0.082, 0.055),
  ], 24), plateMat);
  bowl.position.set(0.14, -0.085, 0.08);
  g.add(bowl);
  const chutney = new THREE.Mesh(
    new THREE.CircleGeometry(0.072, 20),
    new THREE.MeshPhysicalMaterial({ color: 0x16a34a, roughness: 0.22, clearcoat: 0.85 }),
  );
  chutney.rotation.x = -Math.PI / 2;
  chutney.position.set(0.14, -0.032, 0.08);
  g.add(chutney);

  return g;
}

export function createTiffinModel(): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshPhysicalMaterial({
    color: 0xe6ecf5,
    metalness: 0.96,
    roughness: 0.14,
    clearcoat: 0.8,
  });
  const bandMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.34,
  });

  // Lathed rounded 3-tier Indian steel tiffin carrier
  for (let i = 0; i < 3; i++) {
    const tier = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.14, 0.11, 28), steelMat);
    tier.position.y = i * 0.115 - 0.11;
    g.add(tier);
    const rim = new THREE.Mesh(new THREE.TorusGeometry(0.146, 0.014, 12, 32), bandMat);
    rim.rotation.x = Math.PI / 2;
    rim.position.y = i * 0.115 - 0.055;
    g.add(rim);
  }
  const lid = new THREE.Mesh(
    new THREE.SphereGeometry(0.146, 28, 12, 0, Math.PI * 2, 0, Math.PI * 0.35),
    steelMat,
  );
  lid.position.y = 0.14;
  g.add(lid);
  const lidHandle = new THREE.Mesh(new THREE.TorusGeometry(0.062, 0.015, 12, 24, Math.PI), steelMat);
  lidHandle.position.y = 0.27;
  g.add(lidHandle);

  return g;
}

export function createLockerModel(textures: TextureLibrary): THREE.Group {
  const g = new THREE.Group();
  const bodyMat = new THREE.MeshPhysicalMaterial({
    color: 0xd9e1ec,
    roughness: 0.38,
    metalness: 0.62,
    clearcoat: 0.45,
  });
  const frontMat = new THREE.MeshPhysicalMaterial({
    map: textures.lockerMetal,
    normalMap: textures.lockerNormal,
    normalScale: new THREE.Vector2(1.0, 1.0),
    roughnessMap: textures.lockerRough,
    roughness: 0.85,
    metalness: 0.78,
    clearcoat: 0.5,
  });
  const handleMat = new THREE.MeshPhysicalMaterial({ color: 0xe5b12e, roughness: 0.2, metalness: 0.94, clearcoat: 0.7 });

  const box = new THREE.Mesh(new THREE.BoxGeometry(1.18, 2.35, 0.8), [
    bodyMat, bodyMat, bodyMat, bodyMat, frontMat, bodyMat,
  ]);
  box.position.y = 1.18;
  box.castShadow = true;
  box.receiveShadow = true;
  g.add(box);

  // Sculpted brass vertical handles
  [-0.08, 0.08].forEach((hx) => {
    const h = new THREE.Mesh(new THREE.CapsuleGeometry(0.018, 0.18, 6, 12), handleMat);
    h.position.set(hx, 1.15, 0.425);
    g.add(h);
  });

  return g;
}

export function createBenchModel(textures: TextureLibrary, width = 2.95): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshPhysicalMaterial({
    map: textures.woodDesk,
    normalMap: textures.woodDeskNormal,
    roughnessMap: textures.woodDeskRough,
    roughness: 0.9,
    metalness: 0.04,
    clearcoat: 0.22,
  });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x2a3342, roughness: 0.42, metalness: 0.82 });

  // Long 3-seater desktop + book shelf underneath + front modesty panel
  const top = new THREE.Mesh(new THREE.BoxGeometry(width, 0.065, 0.52), woodMat);
  top.position.set(0, 0.78, -0.2);
  top.castShadow = true;
  top.receiveShadow = true;
  g.add(top);

  const shelf = new THREE.Mesh(new THREE.BoxGeometry(width - 0.16, 0.04, 0.36), woodMat);
  shelf.position.set(0, 0.61, -0.2);
  g.add(shelf);

  const modesty = new THREE.Mesh(new THREE.BoxGeometry(width - 0.1, 0.36, 0.04), woodMat);
  modesty.position.set(0, 0.56, -0.44);
  g.add(modesty);

  // 3-seater seat plank + wooden backrest slat
  const seat = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, 0.34), woodMat);
  seat.position.set(0, 0.45, 0.34);
  seat.castShadow = true;
  g.add(seat);

  const backrest = new THREE.Mesh(new THREE.BoxGeometry(width, 0.16, 0.04), woodMat);
  backrest.position.set(0, 0.74, 0.5);
  g.add(backrest);

  const legXs = [-width * 0.44, 0, width * 0.44];
  legXs.forEach((x, idx) => {
    const legF = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.78, 10), frameMat);
    legF.position.set(x, 0.39, -0.38);
    const legM = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.78, 10), frameMat);
    legM.position.set(x, 0.39, 0.02);
    const legB = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 0.78, 10), frameMat);
    legB.position.set(x, 0.39, 0.5);
    g.add(legF, legM, legB);
    if (idx !== 1) {
      const bar = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.9), frameMat);
      bar.position.set(x, 0.2, 0.06);
      g.add(bar);
    }
  });
  return g;
}

export function createComputerDeskModel(textures: TextureLibrary): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshPhysicalMaterial({
    map: textures.woodDesk,
    normalMap: textures.woodDeskNormal,
    roughnessMap: textures.woodDeskRough,
    roughness: 0.85,
    clearcoat: 0.25,
  });
  const caseMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.34, metalness: 0.65 });
  const screenMat = new THREE.MeshStandardMaterial({
    color: 0x7dd3fc,
    emissive: 0x0ea5e9,
    emissiveIntensity: 1.45,
    roughness: 0.12,
  });

  const table = new THREE.Mesh(new THREE.BoxGeometry(2.2, 0.09, 0.85), woodMat);
  table.position.y = 0.78;
  g.add(table);

  [-0.95, 0.95].forEach((lx) => {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.78, 0.75), caseMat);
    leg.position.set(lx, 0.39, 0);
    g.add(leg);
  });

  [-0.55, 0.55].forEach((mx) => {
    const stand = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.055, 0.16, 14), caseMat);
    stand.position.set(mx, 0.9, -0.14);
    const mon = new THREE.Mesh(new THREE.BoxGeometry(0.64, 0.44, 0.06), caseMat);
    mon.position.set(mx, 1.15, -0.14);
    const scr = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.36), screenMat);
    scr.position.set(mx, 1.15, -0.105);
    const kb = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.16), caseMat);
    kb.position.set(mx, 0.84, 0.16);
    g.add(stand, mon, scr, kb);
  });
  return g;
}

export function createCeilingFanModel(): { group: THREE.Group; blades: THREE.Group } {
  const group = new THREE.Group();
  const metalMat = new THREE.MeshPhysicalMaterial({ color: 0x334155, roughness: 0.32, metalness: 0.82, clearcoat: 0.4 });
  const bladeMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.36, metalness: 0.55, clearcoat: 0.4 });
  const glowMat = new THREE.MeshBasicMaterial({ color: 0xfff3c4 });

  const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.7, 16), metalMat);
  rod.position.y = -0.35;
  group.add(rod);

  const blades = new THREE.Group();
  blades.position.y = -0.7;
  const hub = new THREE.Mesh(
    new THREE.LatheGeometry([
      new THREE.Vector2(0, -0.09),
      new THREE.Vector2(0.18, -0.07),
      new THREE.Vector2(0.24, 0.0),
      new THREE.Vector2(0.18, 0.07),
      new THREE.Vector2(0, 0.08),
    ], 28),
    metalMat,
  );
  blades.add(hub);

  // Subtle warm emissive ceiling lamp ring below fan hub
  const lampRing = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.022, 10, 24), glowMat);
  lampRing.rotation.x = Math.PI / 2;
  lampRing.position.y = -0.09;
  blades.add(lampRing);

  for (let i = 0; i < 3; i++) {
    const arm = new THREE.Group();
    arm.rotation.y = (i * Math.PI * 2) / 3;
    const blade = new THREE.Mesh(new THREE.BoxGeometry(1.18, 0.025, 0.22), bladeMat);
    blade.position.set(0.68, 0, 0);
    blade.rotation.x = 0.09;
    arm.add(blade);
    blades.add(arm);
  }
  group.add(blades);
  return { group, blades };
}

export function createCampusLampPost(): { group: THREE.Group; beamMat: THREE.ShaderMaterial } {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshPhysicalMaterial({ color: 0x1e293b, roughness: 0.34, metalness: 0.86, clearcoat: 0.4 });
  const bulbMat = new THREE.MeshStandardMaterial({
    color: 0xffe4a3,
    emissive: 0xffb74d,
    emissiveIntensity: 2.2,
    roughness: 0.15,
  });

  // Ornate lathed cast-iron pole
  const pts = [
    new THREE.Vector2(0.22, 0.0),
    new THREE.Vector2(0.19, 0.32),
    new THREE.Vector2(0.11, 0.55),
    new THREE.Vector2(0.08, 4.4),
    new THREE.Vector2(0.12, 4.55),
    new THREE.Vector2(0.07, 4.75),
  ];
  const pole = new THREE.Mesh(new THREE.LatheGeometry(pts, 20), poleMat);
  pole.castShadow = true;
  g.add(pole);

  const hood = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.24, 20), poleMat);
  hood.position.y = 4.96;
  g.add(hood);

  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.2, 18, 14), bulbMat);
  bulb.position.y = 4.76;
  g.add(bulb);

  // Soft downward volumetric sodium-vapor cone!
  const beam = createVolumetricBeam(0.24, 2.8, 4.75, 0xffc86b, 0.2, 24);
  beam.mesh.position.y = 4.72;
  g.add(beam.mesh);

  return { group: g, beamMat: beam.mat };
}

export function createGateModel(textures: TextureLibrary): {
  root: THREE.Group;
  leftDoor: THREE.Group;
  rightDoor: THREE.Group;
  lockGlow: THREE.Mesh;
} {
  const root = new THREE.Group();
  const ironMat = new THREE.MeshPhysicalMaterial({ color: 0x1e242c, roughness: 0.32, metalness: 0.88, clearcoat: 0.3 });
  const panelMat = new THREE.MeshPhysicalMaterial({ color: 0x46515e, roughness: 0.38, metalness: 0.9, clearcoat: 0.24 });
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.68, metalness: 0.04 });
  const redMat = new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.42, metalness: 0.1, clearcoat: 0.35 });

  const makeDoor = (side: -1 | 1): THREE.Group => {
    const pivot = new THREE.Group();
    pivot.position.set(side * 2.95, 0, 0);
    const doorW = 2.92;
    const doorH = 4.6;
    const sign = -side;
    const doorPanel = new THREE.Mesh(
      new THREE.BoxGeometry(doorW - 0.12, doorH - 0.12, 0.18),
      panelMat,
    );
    doorPanel.position.set(sign * (doorW - 0.12) * 0.5, doorH * 0.5, 0);
    doorPanel.castShadow = true;
    doorPanel.receiveShadow = true;
    pivot.add(doorPanel);

    for (const y of [0.34, 1.48, 2.62, 3.76, 4.42]) {
      const rail = new THREE.Mesh(
        new THREE.BoxGeometry(doorW, y === 0.34 || y === 4.42 ? 0.16 : 0.09, 0.24),
        ironMat,
      );
      rail.position.set(sign * doorW * 0.5, y, 0);
      pivot.add(rail);
    }

    const handle = new THREE.Mesh(
      new THREE.BoxGeometry(0.11, 0.62, 0.12),
      ironMat,
    );
    handle.position.set(sign * 0.4, 2.2, 0.16);
    pivot.add(handle);
    return pivot;
  };

  const leftDoor = makeDoor(-1);
  const rightDoor = makeDoor(1);
  root.add(leftDoor, rightDoor);

  const lintel = new THREE.Mesh(new THREE.BoxGeometry(9.2, 0.62, 1.4), whiteMat);
  lintel.position.set(0, 6.2, 0);
  lintel.castShadow = true;
  root.add(lintel);

  const redBand = new THREE.Mesh(new THREE.BoxGeometry(9.4, 0.22, 1.48), redMat);
  redBand.position.set(0, 5.88, 0);
  root.add(redBand);

  // Backlit Emissive Signboard housing
  const signBack = new THREE.Mesh(new THREE.BoxGeometry(7.7, 1.98, 0.28), redMat);
  signBack.position.set(0, 7.32, 0);
  root.add(signBack);

  const signMat = new THREE.MeshStandardMaterial({
    map: textures.mainSign,
    emissive: 0xffffff,
    emissiveMap: textures.mainSignEmissive,
    emissiveIntensity: 1.35,
    roughness: 0.28,
    metalness: 0.06,
  });
  const signFront = new THREE.Mesh(new THREE.PlaneGeometry(7.45, 1.82), signMat);
  signFront.position.set(0, 7.32, -0.155);
  signFront.rotation.y = Math.PI;
  root.add(signFront);

  const signOuter = new THREE.Mesh(new THREE.PlaneGeometry(7.45, 1.82), signMat);
  signOuter.position.set(0, 7.32, 0.155);
  root.add(signOuter);

  // Beveled high-poly triangular pediment + glowing red bullseye ring!
  const pedShape = new THREE.Shape();
  pedShape.moveTo(-4.2, 0);
  pedShape.lineTo(0, 1.45);
  pedShape.lineTo(4.2, 0);
  pedShape.closePath();
  const pedGeo = new THREE.ExtrudeGeometry(pedShape, {
    depth: 0.34,
    bevelEnabled: true,
    bevelThickness: 0.06,
    bevelSize: 0.05,
    bevelSegments: 3,
  });
  pedGeo.translate(0, 0, -0.17);
  const pediment = new THREE.Mesh(pedGeo, whiteMat);
  pediment.position.set(0, 8.32, 0);
  root.add(pediment);

  const ringMat = new THREE.MeshStandardMaterial({
    color: 0xd91e2a,
    emissive: 0xd91e2a,
    emissiveIntensity: 0.9,
    roughness: 0.3,
  });
  const ringGeo = new THREE.TorusGeometry(0.42, 0.11, 18, 36);
  const ringF = new THREE.Mesh(ringGeo, ringMat);
  ringF.position.set(0, 8.85, -0.24);
  const ringB = ringF.clone();
  ringB.position.z = 0.24;
  root.add(ringF, ringB);

  const lockGlow = new THREE.Mesh(
    new THREE.BoxGeometry(0.95, 0.42, 0.44),
    new THREE.MeshStandardMaterial({
      color: 0xef4444,
      emissive: 0xdc2626,
      emissiveIntensity: 2.2,
      roughness: 0.2,
    }),
  );
  lockGlow.position.set(0, 5.45, -0.35);
  root.add(lockGlow);

  return { root, leftDoor, rightDoor, lockGlow };
}

// Grand central multi-story entrance portico with fluted columns, beveled pediment & glowing atrium glass!
export function createSchoolTowerPortico(): THREE.Group {
  const g = new THREE.Group();
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xf4f6f9, roughness: 0.65, metalness: 0.04 });
  const redMat = new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.44, metalness: 0.08, clearcoat: 0.35 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x102238,
    emissive: 0x1d4d80,
    emissiveIntensity: 0.55,
    roughness: 0.08,
    metalness: 0.9,
    clearcoat: 1.0,
    clearcoatRoughness: 0.06,
  });

  // 4 fluted crimson columns with plinth bases & capitals
  [-4.4, -1.6, 1.6, 4.4].forEach((x) => {
    const base = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.38, 0.92), whiteMat);
    base.position.set(x, 0.19, 2.1);
    const col = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.36, 4.82, 20), redMat);
    col.position.set(x, 2.75, 2.1);
    col.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.92, 0.26, 0.92), whiteMat);
    cap.position.set(x, 5.05, 2.1);
    g.add(base, col, cap);
  });

  const canopy = new THREE.Mesh(new THREE.BoxGeometry(10.8, 0.55, 5.2), redMat);
  canopy.position.set(0, 5.2, 0.2);
  g.add(canopy);

  // Beveled white triangular pediment
  const pedShape = new THREE.Shape();
  pedShape.moveTo(-5.3, 0);
  pedShape.lineTo(0, 2.25);
  pedShape.lineTo(5.3, 0);
  pedShape.closePath();
  const pedGeo = new THREE.ExtrudeGeometry(pedShape, {
    depth: 0.8,
    bevelEnabled: true,
    bevelThickness: 0.08,
    bevelSize: 0.06,
    bevelSegments: 3,
  });
  pedGeo.translate(0, 0, -0.4);
  const ped = new THREE.Mesh(pedGeo, whiteMat);
  ped.position.set(0, 5.48, 2.2);
  g.add(ped);

  const slopeL = new THREE.Mesh(new THREE.BoxGeometry(5.9, 0.34, 0.96), redMat);
  slopeL.position.set(-2.66, 6.62, 2.22);
  slopeL.rotation.z = Math.atan2(2.25, 5.3);
  const slopeR = slopeL.clone();
  slopeR.position.x = 2.66;
  slopeR.rotation.z = -Math.atan2(2.25, 5.3);
  g.add(slopeL, slopeR);

  // Glowing crimson circular bullseye emblem
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.54, 0.14, 20, 40),
    new THREE.MeshStandardMaterial({
      color: 0xd91e2a,
      emissive: 0xd91e2a,
      emissiveIntensity: 1.05,
      roughness: 0.25,
    }),
  );
  ring.position.set(0, 6.32, 2.72);
  g.add(ring);

  // Upper glass atrium tower with illuminated horizontal floor bands
  const glassCore = new THREE.Mesh(new THREE.BoxGeometry(9.6, 5.6, 3.6), glassMat);
  glassCore.position.set(0, 8.2, -0.3);
  g.add(glassCore);

  [7.2, 9.2].forEach((gy) => {
    const strip = new THREE.Mesh(
      new THREE.BoxGeometry(9.7, 0.14, 3.7),
      new THREE.MeshBasicMaterial({ color: 0xfde68a }),
    );
    strip.position.set(0, gy, -0.25);
    g.add(strip);
  });

  [-4.4, -1.6, 1.6, 4.4].forEach((x) => {
    const tCol = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.32, 6.2, 18), redMat);
    tCol.position.set(x, 8.5, 1.62);
    g.add(tCol);
  });

  const topSlab = new THREE.Mesh(new THREE.BoxGeometry(11.6, 0.65, 5.8), whiteMat);
  topSlab.position.set(0, 11.6, 0.1);
  g.add(topSlab);
  const topRed = new THREE.Mesh(new THREE.BoxGeometry(11.8, 0.28, 6.0), redMat);
  topRed.position.set(0, 11.95, 0.1);
  g.add(topRed);

  return g;
}

// High-poly clearcoat canary-yellow Indian school bus with glowing headlights & volumetric cones!
export function createSchoolBus(): { group: THREE.Group; beamMats: THREE.ShaderMaterial[] } {
  const g = new THREE.Group();
  const beamMats: THREE.ShaderMaterial[] = [];

  const yellowMat = new THREE.MeshPhysicalMaterial({
    color: 0xf4c430,
    roughness: 0.24,
    metalness: 0.18,
    clearcoat: 1.0,
    clearcoatRoughness: 0.1,
  });
  const redMat = new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.35, clearcoat: 0.8 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0x162436,
    emissive: 0x1e3a5f,
    emissiveIntensity: 0.25,
    roughness: 0.08,
    metalness: 0.85,
    clearcoat: 1.0,
  });
  const tireMat = new THREE.MeshStandardMaterial({ color: 0x161618, roughness: 0.9 });
  const steelMat = new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, roughness: 0.18, metalness: 0.95 });
  const headMat = new THREE.MeshBasicMaterial({ color: 0xfff7d1 });
  const tailMat = new THREE.MeshBasicMaterial({ color: 0xff2a3c });

  // Beveled extruded body silhouette
  const profile = new THREE.Shape();
  profile.moveTo(-3.65, 0.56);
  profile.lineTo(3.7, 0.56);
  profile.quadraticCurveTo(3.9, 0.56, 3.9, 0.85);
  profile.lineTo(3.85, 2.55);
  profile.quadraticCurveTo(3.75, 3.05, 3.25, 3.05);
  profile.lineTo(-3.35, 3.05);
  profile.quadraticCurveTo(-3.8, 3.05, -3.8, 2.6);
  profile.lineTo(-3.8, 0.78);
  profile.quadraticCurveTo(-3.8, 0.56, -3.65, 0.56);

  const bodyGeo = new THREE.ExtrudeGeometry(profile, {
    depth: 2.15,
    bevelEnabled: true,
    bevelThickness: 0.12,
    bevelSize: 0.08,
    bevelSegments: 4,
  });
  bodyGeo.center();
  // Extrude runs along Z; rotate so bus length runs along Z
  bodyGeo.rotateY(Math.PI / 2);
  const body = new THREE.Mesh(bodyGeo, yellowMat);
  body.position.set(0, 1.84, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  g.add(body);

  const stripe = new THREE.Mesh(new THREE.BoxGeometry(2.42, 0.18, 7.66), redMat);
  stripe.position.set(0, 1.25, 0);
  g.add(stripe);

  const signCanvas = document.createElement('canvas');
  signCanvas.width = 768;
  signCanvas.height = 128;
  const signContext = signCanvas.getContext('2d');
  if (signContext) {
    signContext.fillStyle = '#fff4bd';
    signContext.fillRect(0, 0, signCanvas.width, signCanvas.height);
    signContext.strokeStyle = '#a21b22';
    signContext.lineWidth = 12;
    signContext.strokeRect(7, 7, signCanvas.width - 14, signCanvas.height - 14);
    signContext.fillStyle = '#a21b22';
    signContext.font = '900 82px Arial, sans-serif';
    signContext.textAlign = 'center';
    signContext.textBaseline = 'middle';
    signContext.fillText('HUS HUS HUS', signCanvas.width / 2, signCanvas.height / 2 + 2);
  }
  const signTexture = new THREE.CanvasTexture(signCanvas);
  signTexture.colorSpace = THREE.SRGBColorSpace;
  const signMat = new THREE.MeshBasicMaterial({
    map: signTexture,
    side: THREE.DoubleSide,
    polygonOffset: true,
    polygonOffsetFactor: -1,
  });
  for (const side of [-1, 1]) {
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(3.9, 0.46), signMat);
    sign.position.set(side * 1.245, 1.58, 0.08);
    sign.rotation.y = side * Math.PI * 0.5;
    g.add(sign);
  }

  const windshield = new THREE.Mesh(new THREE.BoxGeometry(2.05, 0.96, 0.08), glassMat);
  windshield.position.set(0, 2.15, 3.86);
  g.add(windshield);

  [-1.2, 1.2].forEach((sx) => {
    const sideWin = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.74, 6.2), glassMat);
    sideWin.position.set(sx, 2.16, -0.08);
    g.add(sideWin);
  });

  const bumper = new THREE.Mesh(new THREE.BoxGeometry(2.46, 0.28, 0.26), steelMat);
  bumper.position.set(0, 0.68, 3.9);
  g.add(bumper);

  // Glowing Headlights + volumetric headlight beams!
  [-0.82, 0.82].forEach((hx) => {
    const hl = new THREE.Mesh(new THREE.SphereGeometry(0.14, 16, 12), headMat);
    hl.scale.z = 0.5;
    hl.position.set(hx, 1.05, 3.89);
    g.add(hl);

    const beam = createVolumetricBeam(0.18, 1.5, 6.2, 0xfff0b5, 0.16, 20);
    beam.mesh.position.set(hx, 1.05, 3.94);
    beam.mesh.rotation.x = -Math.PI * 0.5 + 0.08;
    g.add(beam.mesh);
    beamMats.push(beam.mat);

    const tl = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.16, 0.08), tailMat);
    tl.position.set(hx, 1.05, -3.9);
    g.add(tl);
  });

  // High-segment tires with chrome hubcaps
  [
    [-1.14, 2.1], [1.14, 2.1], [-1.14, -2.0], [1.14, -2.0],
  ].forEach(([wx, wz]) => {
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.46, 0.46, 0.34, 24), tireMat);
    wheel.rotation.z = Math.PI / 2;
    wheel.position.set(wx, 0.46, wz);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.22, 0.36, 18), steelMat);
    hub.rotation.z = Math.PI / 2;
    hub.position.set(wx, 0.46, wz);
    g.add(wheel, hub);
  });

  return { group: g, beamMats };
}

export function createBasketballHoop(): THREE.Group {
  const g = new THREE.Group();
  const poleMat = new THREE.MeshPhysicalMaterial({ color: 0x334155, roughness: 0.36, metalness: 0.85, clearcoat: 0.3 });
  const boardMat = new THREE.MeshPhysicalMaterial({ color: 0xf1f5f9, roughness: 0.22, clearcoat: 0.65 });
  const rimMat = new THREE.MeshStandardMaterial({
    color: 0xea580c,
    emissive: 0x7c2d12,
    emissiveIntensity: 0.25,
    roughness: 0.3,
    metalness: 0.68,
  });

  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.11, 0.15, 4.4, 20), poleMat);
  pole.position.y = 2.2;
  pole.castShadow = true;
  g.add(pole);

  const arm = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.16, 0.9), poleMat);
  arm.position.set(0, 3.8, 0.45);
  g.add(arm);

  const board = new THREE.Mesh(new THREE.BoxGeometry(1.65, 1.05, 0.08), boardMat);
  board.position.set(0, 3.9, 0.92);
  g.add(board);

  const sq = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.09), rimMat);
  sq.position.set(0, 3.74, 0.93);
  g.add(sq);

  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.28, 0.032, 14, 32), rimMat);
  rim.rotation.x = Math.PI / 2;
  rim.position.set(0, 3.55, 1.24);
  g.add(rim);

  // Subtle woven net cone
  const net = new THREE.Mesh(
    new THREE.CylinderGeometry(0.26, 0.14, 0.46, 16, 3, true),
    new THREE.MeshBasicMaterial({ color: 0xe2e8f0, wireframe: true, transparent: true, opacity: 0.65 }),
  );
  net.position.set(0, 3.31, 1.24);
  g.add(net);

  return g;
}

/**
 * Full articulated Bunkpur Academy Student rig (Male & Female human body & detailed face).
 * Used for player in 3rd-person / 1v1 Fight Mode and seated Girls/Boys rows in classrooms.
 */
export function createStudentModel(
  contactShadowTex: THREE.CanvasTexture,
  options?: {
    gender?: CharacterGender;
    backpackColor?: number;
    tieColor?: number;
    ribbonColor?: number;
    skinTone?: number;
    hairColor?: number;
    hairStyle?: 'short' | 'ponytail' | 'twin';
    scale?: number;
    withBackpack?: boolean;
    castShadows?: boolean;
    withDynamicCloth?: boolean;
  },
): StudentRig {
  const gender: CharacterGender = options?.gender ?? 'male';
  const isFemale = gender === 'female';
  const doShadow = options?.castShadows !== false;

  const root = new THREE.Group();
  const shadowMesh = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 1.35),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.62,
    }),
  );
  shadowMesh.rotation.x = -Math.PI / 2;
  shadowMesh.position.y = 0.022;
  root.add(shadowMesh);

  const skinMat = new THREE.MeshPhysicalMaterial({
    color: options?.skinTone ?? (isFemale ? 0xdfa882 : 0xd39b71),
    roughness: 0.56,
    metalness: 0.0,
    sheen: 0.22,
    sheenRoughness: 0.78,
  });
  const shirtMat = new THREE.MeshPhysicalMaterial({
    color: isFemale ? 0xfef3c7 : 0xf6f8fc,
    roughness: 0.62,
    metalness: 0.02,
    sheen: 0.3,
  });
  const uniformDarkMat = new THREE.MeshPhysicalMaterial({
    color: isFemale ? 0xfdf8f0 : 0x1c2a44,
    roughness: 0.74,
    metalness: 0.04,
    sheen: 0.25,
  });
  const blazerMat = new THREE.MeshPhysicalMaterial({
    color: 0x7f1d1d,
    roughness: 0.68,
    metalness: 0.04,
  });
  const sockMat = new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.75 });
  const tieMat = new THREE.MeshPhysicalMaterial({
    color: options?.tieColor ?? 0xd91e2a,
    roughness: 0.36,
    clearcoat: 0.25,
  });
  const shoeMat = new THREE.MeshPhysicalMaterial({
    color: isFemale ? 0x18181b : 0xf1f5f9,
    roughness: isFemale ? 0.24 : 0.34,
    clearcoat: isFemale ? 0.75 : 0.5,
  });
  const soleMat = new THREE.MeshStandardMaterial({ color: isFemale ? 0x111114 : 0xd91e2a, roughness: 0.55 });
  const hairMat = new THREE.MeshStandardMaterial({
    color: options?.hairColor ?? 0x18161a,
    roughness: 0.72,
  });
  const bagMat = new THREE.MeshPhysicalMaterial({
    color: options?.backpackColor ?? (isFemale ? 0xdb2777 : 0xb91c1c),
    roughness: 0.68,
    sheen: 0.25,
  });
  const bagTrimMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.6 });

  const bodyRoot = new THREE.Group();
  bodyRoot.scale.setScalar(options?.scale ?? (isFemale ? 0.92 : 0.96));
  root.add(bodyRoot);

  // Real THREE.Bone skeletal hierarchy for student rig
  const hips = new THREE.Bone();
  hips.position.y = 0.9;
  bodyRoot.add(hips);

  // Pelvis / Belt or Pleated School Skirt
  const pelvis = new THREE.Mesh(
    new THREE.CapsuleGeometry(isFemale ? 0.12 : 0.115, isFemale ? 0.17 : 0.19, 8, 14),
    uniformDarkMat,
  );
  pelvis.rotation.z = Math.PI / 2;
  pelvis.scale.set(1.0, 1.0, 0.72);
  pelvis.castShadow = doShadow;
  hips.add(pelvis);

  if (isFemale) {
    const skirtPts = [
      new THREE.Vector2(0.18, 0.08),
      new THREE.Vector2(0.21, -0.02),
      new THREE.Vector2(0.27, -0.2),
      new THREE.Vector2(0.32, -0.34),
    ];
    const skirtGeo = new THREE.LatheGeometry(skirtPts, 20);
    skirtGeo.scale(1.05, 1.0, 0.86);
    const skirt = new THREE.Mesh(
      skirtGeo,
      new THREE.MeshPhysicalMaterial({
        color: 0x1c2a44,
        roughness: 0.72,
        sheen: 0.28,
        side: THREE.DoubleSide,
      }),
    );
    skirt.castShadow = doShadow;
    hips.add(skirt);
    const hem = new THREE.Mesh(new THREE.TorusGeometry(0.305, 0.012, 8, 20), tieMat);
    hem.rotation.x = Math.PI / 2;
    hem.scale.set(1.05, 0.86, 1.0);
    hem.position.y = -0.32;
    hips.add(hem);
  } else {
    const belt = new THREE.Mesh(new THREE.TorusGeometry(0.215, 0.028, 8, 20), new THREE.MeshStandardMaterial({ color: 0x111827, roughness: 0.35 }));
    belt.rotation.x = Math.PI / 2;
    belt.scale.set(1.06, 0.65, 1.0);
    belt.position.y = 0.055;
    hips.add(belt);
    const buckle = new THREE.Mesh(new THREE.BoxGeometry(0.068, 0.052, 0.028), new THREE.MeshPhysicalMaterial({ color: 0xe2e8f0, metalness: 0.9, roughness: 0.18 }));
    buckle.position.set(0, 0.055, 0.145);
    hips.add(buckle);
  }

  // Bone Torso & Head mounted atop hips
  const torso = new THREE.Bone();
  torso.position.y = 0.02;
  hips.add(torso);

  const jacket = new THREE.Mesh(
    new THREE.CylinderGeometry(isFemale ? 0.20 : 0.23, isFemale ? 0.22 : 0.25, 0.48, 16),
    blazerMat,
  );
  jacket.position.set(0, 0.36, 0);
  torso.add(jacket);

  const head = new THREE.Bone();
  head.position.set(0, 0.94, 0);
  torso.add(head);

  // Articulated Bone Legs with real Knee hinges
  const makeLeg = (xOff: number) => {
    const leg = new THREE.Bone();
    leg.position.set(xOff, -0.04, 0);

    const knee = new THREE.Bone();
    knee.position.set(0, -0.42, 0);
    leg.add(knee);

    const shoe = new THREE.Mesh(new THREE.CapsuleGeometry(0.068, 0.15, 8, 12), shoeMat);
    shoe.rotation.x = Math.PI / 2;
    shoe.scale.set(1.06, 1.0, 0.72);
    shoe.position.set(0, -0.37, 0.062);
    shoe.castShadow = doShadow;
    knee.add(shoe);

    const sole = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.032, 0.25), soleMat);
    sole.position.set(0, -0.422, 0.055);
    knee.add(sole);

    if (isFemale) {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.145, 0.024, 0.04), shoeMat);
      strap.position.set(0, -0.335, 0.04);
      knee.add(strap);
    }

    return { leg, knee };
  };
  const lLeg = makeLeg(isFemale ? -0.12 : -0.135);
  const rLeg = makeLeg(isFemale ? 0.12 : 0.135);
  hips.add(lLeg.leg, rLeg.leg);

  // Articulated Bone Arms with real Elbow hinges & sculpted human hands
  const makeArm = (xOff: number) => {
    const arm = new THREE.Bone();
    arm.position.set(xOff, isFemale ? 0.59 : 0.61, 0);

    const shoulder = new THREE.Mesh(new THREE.SphereGeometry(isFemale ? 0.082 : 0.092, 12, 10), shirtMat);
    arm.add(shoulder);

    const cuff = new THREE.Mesh(new THREE.TorusGeometry(isFemale ? 0.065 : 0.075, 0.012, 6, 12), shirtMat);
    cuff.rotation.x = Math.PI / 2;
    cuff.position.y = -0.22;
    arm.add(cuff);

    const elbow = new THREE.Bone();
    elbow.position.set(0, -0.27, 0);
    arm.add(elbow);

    const hand = buildSculptedHand(skinMat, xOff < 0 ? -1 : 1);
    hand.position.y = -0.24;
    elbow.add(hand);

    return { arm, elbow };
  };
  const lArm = makeArm(isFemale ? -0.285 : -0.335);
  const rArm = makeArm(isFemale ? 0.285 : 0.335);
  torso.add(lArm.arm, rArm.arm);

  // Bind shared Skeleton & smoothly weighted SkinnedMeshes (continuous torso, arms, legs)
  const bones: THREE.Bone[] = [
    hips,
    torso,
    head,
    lArm.arm,
    lArm.elbow,
    rArm.arm,
    rArm.elbow,
    lLeg.leg,
    lLeg.knee,
    rLeg.leg,
    rLeg.knee,
  ];
  const skeleton = new THREE.Skeleton(bones);

  const torsoPts = isFemale
    ? [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.17, 0.02),
        new THREE.Vector2(0.16, 0.22),
        new THREE.Vector2(0.225, 0.45),
        new THREE.Vector2(0.22, 0.62),
        new THREE.Vector2(0.12, 0.7),
        new THREE.Vector2(0.0, 0.7),
      ]
    : [
        new THREE.Vector2(0.0, 0.0),
        new THREE.Vector2(0.2, 0.02),
        new THREE.Vector2(0.22, 0.24),
        new THREE.Vector2(0.275, 0.5),
        new THREE.Vector2(0.265, 0.65),
        new THREE.Vector2(0.14, 0.72),
        new THREE.Vector2(0.0, 0.72),
      ];
  const torsoGeo = new THREE.LatheGeometry(torsoPts, 16);
  torsoGeo.scale(1.02, 1.0, 0.62);
  torsoGeo.translate(0, 0.02, 0);
  skinTorsoGeometry(torsoGeo, 0, 1, 2, 0.02, isFemale ? 0.72 : 0.74);
  const torsoSkinned = new THREE.SkinnedMesh(torsoGeo, shirtMat);
  torsoSkinned.castShadow = doShadow;
  torsoSkinned.receiveShadow = true;
  torsoSkinned.frustumCulled = false;
  hips.add(torsoSkinned);

  const lArmSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(
      isFemale ? 0.072 : 0.082,
      isFemale ? 0.062 : 0.07,
      isFemale ? 0.05 : 0.058,
      0.27,
      0.24,
      3,
      4,
      10,
      8,
    ),
    [shirtMat, skinMat],
  );
  lArmSkinned.castShadow = doShadow;
  lArmSkinned.frustumCulled = false;
  lArm.arm.add(lArmSkinned);

  const rArmSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(
      isFemale ? 0.072 : 0.082,
      isFemale ? 0.062 : 0.07,
      isFemale ? 0.05 : 0.058,
      0.27,
      0.24,
      5,
      6,
      10,
      8,
    ),
    [shirtMat, skinMat],
  );
  rArmSkinned.castShadow = doShadow;
  rArmSkinned.frustumCulled = false;
  rArm.arm.add(rArmSkinned);

  const lLegSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(
      isFemale ? 0.092 : 0.1,
      isFemale ? 0.078 : 0.086,
      isFemale ? 0.066 : 0.072,
      0.42,
      0.36,
      7,
      8,
      10,
      8,
    ),
    isFemale ? [skinMat, sockMat] : [uniformDarkMat, uniformDarkMat],
  );
  lLegSkinned.castShadow = doShadow;
  lLegSkinned.frustumCulled = false;
  lLeg.leg.add(lLegSkinned);

  const rLegSkinned = new THREE.SkinnedMesh(
    createContinuousSkinnedLimbGeometry(
      isFemale ? 0.092 : 0.1,
      isFemale ? 0.078 : 0.086,
      isFemale ? 0.066 : 0.072,
      0.42,
      0.36,
      9,
      10,
      10,
      8,
    ),
    isFemale ? [skinMat, sockMat] : [uniformDarkMat, uniformDarkMat],
  );
  rLegSkinned.castShadow = doShadow;
  rLegSkinned.frustumCulled = false;
  rLeg.leg.add(rLegSkinned);

  root.updateMatrixWorld(true);
  torsoSkinned.bind(skeleton);
  lArmSkinned.bind(skeleton);
  rArmSkinned.bind(skeleton);
  lLegSkinned.bind(skeleton);
  rLegSkinned.bind(skeleton);

  // Shirt Collar Ring
  const collar = new THREE.Mesh(new THREE.TorusGeometry(0.125, 0.028, 8, 18), shirtMat);
  collar.rotation.x = Math.PI / 2 + 0.12;
  collar.position.set(0, 0.68, 0.01);
  torso.add(collar);

  const cloths: ClothAttachment[] = [];

  // Uniform Tie (boys) or Ribbon Bow + Tie (girls) & optional real-time Verlet cloth!
  if (isFemale) {
    const bowL = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.085, 6), tieMat);
    bowL.rotation.z = -Math.PI / 2;
    bowL.position.set(-0.042, 0.6, 0.155);
    const bowR = bowL.clone();
    bowR.rotation.z = Math.PI / 2;
    bowR.position.x = 0.042;
    const knot = new THREE.Mesh(new THREE.SphereGeometry(0.025, 8, 8), tieMat);
    knot.position.set(0, 0.6, 0.162);
    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.036, 0.22, 4), tieMat);
    tail.rotation.z = Math.PI;
    tail.position.set(0, 0.49, 0.152);
    torso.add(bowL, bowR, knot, tail);

    if (options?.withDynamicCloth) {
      // Flowing school dupatta / scarf over shoulder reacting to player movement & wind!
      const scarfCloth = new ClothSim({
        segX: 3,
        segY: 6,
        width: 0.22,
        height: 0.62,
        pinEdge: 'top',
        gravity: -8.8,
        damping: 0.96,
        iterations: 3,
        maxLocalZ: 0.02,
        phase: 0.4,
        windScale: 1.0,
        material: new THREE.MeshPhysicalMaterial({
          color: options?.ribbonColor ?? 0xd91e2a,
          roughness: 0.62,
          sheen: 0.35,
          side: THREE.DoubleSide,
        }),
      });
      scarfCloth.mesh.position.set(-0.14, 0.64, -0.14);
      torso.add(scarfCloth.mesh);
      cloths.push({ sim: scarfCloth, windScale: 1.05, baseAccelZ: -1.6 });
    }
  } else {
    if (options?.withDynamicCloth) {
      const tieCloth = new ClothSim({
        segX: 2,
        segY: 5,
        width: 0.095,
        height: 0.4,
        pinEdge: 'top',
        gravity: -9.2,
        damping: 0.955,
        iterations: 3,
        minLocalZ: 0.0,
        phase: 0.8,
        windScale: 0.85,
        material: new THREE.MeshPhysicalMaterial({
          color: options?.tieColor ?? 0xd91e2a,
          roughness: 0.38,
          clearcoat: 0.25,
          side: THREE.DoubleSide,
        }),
      });
      tieCloth.mesh.position.set(0, 0.63, 0.176);
      torso.add(tieCloth.mesh);
      cloths.push({ sim: tieCloth, windScale: 0.8 });

      // Subtle trailing school scarf / sash behind collar for clear 3rd-person cloth motion
      const scarfTail = new ClothSim({
        segX: 2,
        segY: 5,
        width: 0.16,
        height: 0.46,
        pinEdge: 'top',
        gravity: -8.6,
        damping: 0.96,
        iterations: 3,
        maxLocalZ: 0.01,
        phase: 1.5,
        windScale: 1.0,
        material: new THREE.MeshPhysicalMaterial({
          color: options?.tieColor ?? 0xd91e2a,
          roughness: 0.58,
          sheen: 0.28,
          side: THREE.DoubleSide,
        }),
      });
      scarfTail.mesh.position.set(0.1, 0.64, -0.21);
      torso.add(scarfTail.mesh);
      cloths.push({ sim: scarfTail, windScale: 1.05, baseAccelZ: -1.6 });
    } else {
      const tie = new THREE.Mesh(new THREE.ConeGeometry(0.044, 0.39, 4), tieMat);
      tie.rotation.z = Math.PI;
      tie.position.set(0, 0.43, 0.172);
      torso.add(tie);
    }
  }

  const crest = new THREE.Mesh(new THREE.CircleGeometry(0.036, 12), tieMat);
  crest.position.set(isFemale ? 0.105 : 0.125, 0.48, 0.162);
  torso.add(crest);

  if (options?.withBackpack !== false) {
    const bagBody = new THREE.Mesh(new THREE.BoxGeometry(0.35, 0.44, 0.16), bagMat);
    bagBody.position.set(0, 0.38, -0.2);
    bagBody.castShadow = doShadow;
    torso.add(bagBody);
    const bagPocket = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.18, 0.055), bagTrimMat);
    bagPocket.position.set(0, 0.28, -0.29);
    torso.add(bagPocket);
    const bagZip = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.022, 0.065), new THREE.MeshStandardMaterial({ color: 0xfde047, metalness: 0.7, roughness: 0.25 }));
    bagZip.position.set(0, 0.38, -0.295);
    torso.add(bagZip);
    [-0.125, 0.125].forEach((sx) => {
      const strap = new THREE.Mesh(new THREE.BoxGeometry(0.048, 0.44, 0.036), bagTrimMat);
      strap.position.set(sx, 0.44, 0.15);
      torso.add(strap);
    });
  }

  // Natural slender Neck & Detailed Expressive Human Head on head Bone
  const neck = new THREE.Mesh(new THREE.CylinderGeometry(isFemale ? 0.068 : 0.078, isFemale ? 0.08 : 0.092, 0.18, 12), skinMat);
  neck.position.y = 0.74;
  torso.add(neck);

  buildDetailedHumanHead(head, skinMat, hairMat, {
    gender,
    hairStyle: options?.hairStyle ?? (isFemale ? 'ponytail' : 'short'),
    ribbonColor: options?.ribbonColor ?? (isFemale ? 0xd91e2a : 0x1d4ed8),
    headScale: isFemale ? 0.98 : 1.0,
  });

  return {
    root,
    skeleton,
    cloths,
    shadowMesh,
    bodyRoot,
    hips,
    torso,
    head,
    leftArm: lArm.arm,
    leftElbow: lArm.elbow,
    rightArm: rArm.arm,
    rightElbow: rArm.elbow,
    leftLeg: lLeg.leg,
    leftKnee: lLeg.knee,
    rightLeg: rLeg.leg,
    rightKnee: rLeg.knee,
  };
}

/**
 * Closed Classroom Glass Partition Wall (replaces jail bars!):
 * Lower white plaster with crimson dado band, upper clear-tinted glass window with crisp mullions.
 */
export function createClassroomGlassWall(w: number, d: number, h: number): THREE.Group {
  const g = new THREE.Group();
  const isX = w >= d;
  const len = isX ? w : d;
  const thick = isX ? d : w;

  const lowerH = 1.48;
  const plasterMat = new THREE.MeshStandardMaterial({ color: 0xf1f4f8, roughness: 0.72, metalness: 0.02 });
  const redDadoMat = new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.42, clearcoat: 0.3 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x3b2a20, roughness: 0.48, metalness: 0.12 });
  const glassMat = new THREE.MeshPhysicalMaterial({
    color: 0xb8d8f8,
    emissive: 0x1e3a5f,
    emissiveIntensity: 0.14,
    roughness: 0.08,
    metalness: 0.15,
    transparent: true,
    opacity: 0.32,
    depthWrite: false,
    clearcoat: 1.0,
  });

  // Lower solid dado wall
  const lower = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len : thick, lowerH, isX ? thick : len),
    plasterMat,
  );
  lower.position.y = lowerH * 0.5;
  lower.castShadow = true;
  lower.receiveShadow = true;
  g.add(lower);

  // Crimson window sill & trim
  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len + 0.04 : thick + 0.08, 0.12, isX ? thick + 0.08 : len + 0.04),
    redDadoMat,
  );
  sill.position.y = lowerH + 0.04;
  g.add(sill);

  // Upper solid header beam
  const topH = 0.82;
  const header = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len : thick, topH, isX ? thick : len),
    plasterMat,
  );
  header.position.y = h - topH * 0.5;
  g.add(header);

  // Observation glass pane in the middle
  const winH = h - lowerH - topH - 0.08;
  const winY = lowerH + 0.1 + winH * 0.5;
  const glass = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len - 0.12 : 0.05, winH, isX ? 0.05 : len - 0.12),
    glassMat,
  );
  glass.position.y = winY;
  g.add(glass);

  // Warm wooden window mullions
  const mullions = Math.max(2, Math.floor(len / 1.15));
  for (let i = 0; i <= mullions; i++) {
    const t = -len * 0.5 + (i * len) / mullions;
    const post = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? 0.09 : thick * 0.48, winH + 0.1, isX ? thick * 0.48 : 0.09),
      frameMat,
    );
    post.position.set(isX ? t : 0, winY, isX ? 0 : t);
    g.add(post);
  }
  const midBar = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len : thick * 0.46, 0.075, isX ? thick * 0.46 : len),
    frameMat,
  );
  midBar.position.y = winY;
  g.add(midBar);

  return g;
}

/**
 * Classroom Open Window Wall (replaces solid blackboard wall):
 * Renders `windowCount` (default 3) wide OPEN casement window bays with white plaster piers,
 * crimson sill trim, warm wooden frames, slim vertical iron safety grilles, and double wooden
 * louvered shutters swung WIDE OPEN outward toward the exterior/campus!
 */
export function createOpenWindowWall(
  w: number,
  d: number,
  h: number,
  windowCount = 3,
  shutterDir: -1 | 1 = -1,
): THREE.Group {
  const g = new THREE.Group();
  const isX = w >= d;
  const len = isX ? w : d;
  const thick = isX ? d : w;

  const sillH = 1.35;
  const winH = 2.05;
  const topY = sillH + winH; // 3.40
  const headerH = Math.max(0.45, h - topY);
  const winCenterY = sillH + winH * 0.5;

  const plasterMat = new THREE.MeshStandardMaterial({ color: 0xf1f4f8, roughness: 0.72, metalness: 0.02 });
  const redDadoMat = new THREE.MeshPhysicalMaterial({ color: 0xd91e2a, roughness: 0.42, clearcoat: 0.3 });
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x5c3820, roughness: 0.52, metalness: 0.08 });
  const shutterMat = new THREE.MeshStandardMaterial({ color: 0x7c4a26, roughness: 0.58, metalness: 0.06 });
  const grilleMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.34, metalness: 0.85 });

  // Solid lower dado wall
  const lower = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len : thick, sillH, isX ? thick : len),
    plasterMat,
  );
  lower.position.y = sillH * 0.5;
  lower.castShadow = true;
  lower.receiveShadow = true;
  g.add(lower);

  // Crimson outer/inner continuous sill ledge
  const sill = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len + 0.06 : thick + 0.14, 0.12, isX ? thick + 0.14 : len + 0.06),
    redDadoMat,
  );
  sill.position.y = sillH + 0.04;
  g.add(sill);

  // Upper solid header beam above the 3 open windows
  const header = new THREE.Mesh(
    new THREE.BoxGeometry(isX ? len : thick, headerH, isX ? thick : len),
    plasterMat,
  );
  header.position.y = topY + headerH * 0.5;
  header.castShadow = true;
  header.receiveShadow = true;
  g.add(header);

  // Divide wall into 3 wide open window bays separated by crisp white masonry piers
  const margin = 0.85;
  const pierW = 0.85;
  const usable = Math.max(2.0, len - margin * 2 - pierW * (windowCount - 1));
  const bayW = usable / windowCount;

  // Add side & inner vertical masonry piers
  const addPier = (centerOffset: number, pLen: number) => {
    const pier = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? pLen : thick, winH, isX ? thick : pLen),
      plasterMat,
    );
    pier.position.set(isX ? centerOffset : 0, winCenterY, isX ? 0 : centerOffset);
    pier.castShadow = true;
    pier.receiveShadow = true;
    g.add(pier);
  };

  addPier(-len * 0.5 + margin * 0.5, margin);
  addPier(len * 0.5 - margin * 0.5, margin);

  for (let i = 0; i < windowCount; i++) {
    const bayStart = -len * 0.5 + margin + i * (bayW + pierW);
    const bayCenter = bayStart + bayW * 0.5;

    if (i < windowCount - 1) {
      addPier(bayStart + bayW + pierW * 0.5, pierW);
    }

    // Wooden outer window jambs & top lintel frame
    const frameThick = thick * 0.62;
    [-bayW * 0.5 + 0.06, bayW * 0.5 - 0.06].forEach((off) => {
      const jamb = new THREE.Mesh(
        new THREE.BoxGeometry(isX ? 0.12 : frameThick, winH, isX ? frameThick : 0.12),
        frameMat,
      );
      jamb.position.set(isX ? bayCenter + off : 0, winCenterY, isX ? 0 : bayCenter + off);
      g.add(jamb);
    });
    const topFrame = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? bayW : frameThick, 0.1, isX ? frameThick : bayW),
      frameMat,
    );
    topFrame.position.set(isX ? bayCenter : 0, topY - 0.05, isX ? 0 : bayCenter);
    g.add(topFrame);

    // Slim dark iron vertical security grille rods (completely open air between rods!)
    const rods = 4;
    for (let r = 1; r <= rods; r++) {
      const off = -bayW * 0.5 + (bayW * r) / (rods + 1);
      const rod = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, winH - 0.12, 8), grilleMat);
      rod.position.set(isX ? bayCenter + off : 0, winCenterY, isX ? 0 : bayCenter + off);
      g.add(rod);
    }
    // Single slim horizontal crossbar
    const hRod = new THREE.Mesh(
      new THREE.BoxGeometry(isX ? bayW - 0.12 : 0.04, 0.04, isX ? 0.04 : bayW - 0.12),
      grilleMat,
    );
    hRod.position.set(isX ? bayCenter : 0, winCenterY, isX ? 0 : bayCenter);
    g.add(hRod);

    // Double wooden casement shutters swung WIDE OPEN outward (~120 deg) so openings feel unmistakably open!
    const leafW = bayW * 0.48;
    const leafH = winH - 0.12;
    const leafThick = 0.07;

    [-1, 1].forEach((side) => {
      const hinge = new THREE.Group();
      if (isX) {
        hinge.position.set(bayCenter + side * (bayW * 0.5 - 0.04), winCenterY, shutterDir * (thick * 0.42));
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafW, leafH, leafThick), shutterMat);
        leaf.position.x = -side * (leafW * 0.5);
        leaf.castShadow = true;
        hinge.add(leaf);
        // Louver slats on shutter leaf for crisp realism
        for (let sy = -leafH * 0.34; sy <= leafH * 0.34; sy += 0.28) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(leafW * 0.82, 0.08, leafThick + 0.03), frameMat);
          slat.position.set(-side * (leafW * 0.5), sy, 0);
          hinge.add(slat);
        }
        hinge.rotation.y = side * shutterDir * -2.05;
      } else {
        hinge.position.set(shutterDir * (thick * 0.42), winCenterY, bayCenter + side * (bayW * 0.5 - 0.04));
        const leaf = new THREE.Mesh(new THREE.BoxGeometry(leafThick, leafH, leafW), shutterMat);
        leaf.position.z = -side * (leafW * 0.5);
        leaf.castShadow = true;
        hinge.add(leaf);
        for (let sy = -leafH * 0.34; sy <= leafH * 0.34; sy += 0.28) {
          const slat = new THREE.Mesh(new THREE.BoxGeometry(leafThick + 0.03, 0.08, leafW * 0.82), frameMat);
          slat.position.set(0, sy, -side * (leafW * 0.5));
          hinge.add(slat);
        }
        hinge.rotation.y = -side * shutterDir * 2.05;
      }
      g.add(hinge);
    });
  }

  return g;
}

/**
 * Wooden closed-classroom doorway frame (replaces jail bars around room entrances).
 */
export function createClassroomDoorFrame(width = 3.0, height = 3.4): THREE.Group {
  const g = new THREE.Group();
  const woodMat = new THREE.MeshStandardMaterial({ color: 0x5c3820, roughness: 0.55, metalness: 0.08 });
  const jambGeo = new THREE.BoxGeometry(0.18, height, 0.56);
  const leftJ = new THREE.Mesh(jambGeo, woodMat);
  leftJ.position.set(-width * 0.5, height * 0.5, 0);
  const rightJ = new THREE.Mesh(jambGeo, woodMat);
  rightJ.position.set(width * 0.5, height * 0.5, 0);
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(width + 0.36, 0.24, 0.62), woodMat);
  lintel.position.set(0, height + 0.12, 0);
  g.add(leftJ, rightJ, lintel);
  return g;
}

export interface InteractiveDoorRig {
  root: THREE.Group;
  leftPivot: THREE.Group;
  rightPivot: THREE.Group;
}

/**
 * Interactive double-leaf door/gate for all 9 classrooms, offices, washrooms & the Campus Gate.
 * Local space spans along X (-width/2 .. +width/2); rotate root.rotation.y = Math.PI/2 for Z-axis doorways.
 */
export function createInteractiveDoorModel(
  width = 3.0,
  height = 3.4,
  kind: 'wood' | 'campus_gate' = 'wood',
  textures?: Pick<TextureLibrary, 'woodDesk' | 'woodDeskNormal' | 'woodDeskRough'>,
): InteractiveDoorRig {
  const root = new THREE.Group();
  const leafW = Math.max(0.6, width * 0.5 - 0.06);

  const leftPivot = new THREE.Group();
  leftPivot.position.set(-width * 0.5 + 0.05, 0, 0);
  const rightPivot = new THREE.Group();
  rightPivot.position.set(width * 0.5 - 0.05, 0, 0);

  if (kind === 'campus_gate') {
    const ironMat = new THREE.MeshPhysicalMaterial({
      color: 0x161b24,
      metalness: 0.82,
      roughness: 0.34,
    });
    const goldMat = new THREE.MeshPhysicalMaterial({
      color: 0xf3c868,
      metalness: 0.9,
      roughness: 0.22,
    });
    const crimsonMat = new THREE.MeshStandardMaterial({
      color: 0x991b1b,
      roughness: 0.48,
      metalness: 0.15,
    });

    const buildGateLeaf = (dir: 1 | -1) => {
      const leaf = new THREE.Group();
      const cx = dir * leafW * 0.5;
      // Outer iron frame
      const stileGeo = new THREE.BoxGeometry(0.11, height, 0.12);
      const railGeo = new THREE.BoxGeometry(leafW, 0.12, 0.12);
      const s1 = new THREE.Mesh(stileGeo, ironMat);
      s1.position.set(dir * 0.055, height * 0.5, 0);
      const s2 = new THREE.Mesh(stileGeo, ironMat);
      s2.position.set(dir * (leafW - 0.055), height * 0.5, 0);
      const topR = new THREE.Mesh(railGeo, ironMat);
      topR.position.set(cx, height - 0.08, 0);
      const midR = new THREE.Mesh(railGeo, crimsonMat);
      midR.position.set(cx, 1.38, 0);
      const botR = new THREE.Mesh(railGeo, ironMat);
      botR.position.set(cx, 0.24, 0);
      leaf.add(s1, s2, topR, midR, botR);

      // Lower steel modesty plate
      const plate = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.14, 1.06, 0.05), ironMat);
      plate.position.set(cx, 0.8, 0);
      leaf.add(plate);

      // Vertical wrought-iron bars with gold finials
      const barCount = 5;
      const barGeo = new THREE.CylinderGeometry(0.025, 0.025, height - 0.3, 8);
      const tipGeo = new THREE.ConeGeometry(0.045, 0.16, 6);
      for (let i = 1; i <= barCount; i++) {
        const bx = dir * ((leafW * i) / (barCount + 1));
        const bar = new THREE.Mesh(barGeo, ironMat);
        bar.position.set(bx, height * 0.5, 0);
        const tip = new THREE.Mesh(tipGeo, goldMat);
        tip.position.set(bx, height + 0.05, 0);
        leaf.add(bar, tip);
      }

      // Gold handle near center seam
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.28, 0.24), goldMat);
      handle.position.set(dir * (leafW - 0.16), 1.18, 0);
      leaf.add(handle);
      return leaf;
    };

    leftPivot.add(buildGateLeaf(1));
    rightPivot.add(buildGateLeaf(-1));

    // Sturdy crimson-and-stone gate piers flanking the Campus Gate opening
    const pierMat = new THREE.MeshStandardMaterial({ color: 0xede5d8, roughness: 0.78 });
    const pierGeo = new THREE.BoxGeometry(0.46, height + 0.55, 0.68);
    const pL = new THREE.Mesh(pierGeo, pierMat);
    pL.position.set(-width * 0.5 - 0.12, (height + 0.55) * 0.5, 0);
    const pR = new THREE.Mesh(pierGeo, pierMat);
    pR.position.set(width * 0.5 + 0.12, (height + 0.55) * 0.5, 0);
    const capGeo = new THREE.BoxGeometry(width + 0.9, 0.28, 0.78);
    const cap = new THREE.Mesh(capGeo, crimsonMat);
    cap.position.set(0, height + 0.58, 0);
    root.add(pL, pR, cap);
  } else {
    // Classic solid teakwood double-leaf classroom door with recessed panels & brass handles
    const woodMat = new THREE.MeshStandardMaterial({
      color: textures ? 0xffffff : 0x7c4a26,
      roughness: 0.56,
      metalness: 0.06,
    });
    const panelMat = new THREE.MeshStandardMaterial({
      color: textures ? 0xd9c2a3 : 0x623719,
      roughness: 0.62,
      metalness: 0.04,
    });
    if (textures) {
      for (const material of [woodMat, panelMat]) {
        material.map = textures.woodDesk;
        material.normalMap = textures.woodDeskNormal;
        material.roughnessMap = textures.woodDeskRough;
        material.needsUpdate = true;
      }
    }
    const kickMat = new THREE.MeshStandardMaterial({
      color: 0x94a3b8,
      metalness: 0.78,
      roughness: 0.34,
    });
    const brassMat = new THREE.MeshStandardMaterial({
      color: 0xeab308,
      metalness: 0.88,
      roughness: 0.24,
    });

    const buildWoodLeaf = (dir: 1 | -1) => {
      const leaf = new THREE.Group();
      const cx = dir * leafW * 0.5;
      const body = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.02, height - 0.08, 0.1), woodMat);
      body.position.set(cx, (height - 0.08) * 0.5 + 0.02, 0);
      body.castShadow = true;
      body.receiveShadow = true;
      leaf.add(body);

      // Upper & lower recessed decorative panels on both sides
      const upperPanel = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.32, 1.38, 0.125), panelMat);
      upperPanel.position.set(cx, 2.28, 0);
      const lowerPanel = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.32, 0.96, 0.125), panelMat);
      lowerPanel.position.set(cx, 0.88, 0);
      leaf.add(upperPanel, lowerPanel);

      // Steel kickplate at bottom
      const kick = new THREE.Mesh(new THREE.BoxGeometry(leafW - 0.08, 0.22, 0.12), kickMat);
      kick.position.set(cx, 0.13, 0);
      leaf.add(kick);

      // Brass handles on both sides of the leaf
      const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.024, 0.024, 0.22, 10), brassMat);
      handle.position.set(dir * (leafW - 0.18), 1.15, 0.11);
      const handleBack = handle.clone();
      handleBack.position.z = -0.11;
      leaf.add(handle, handleBack);

      return leaf;
    };

    leftPivot.add(buildWoodLeaf(1));
    rightPivot.add(buildWoodLeaf(-1));
  }

  root.add(leftPivot, rightPivot);
  return { root, leftPivot, rightPivot };
}

export function createSingleLeafDoorModel(
  width = 2.7,
  height = 3.4,
  hingeSide: -1 | 1 = -1,
  woodTextures?: Pick<TextureLibrary, 'woodDesk' | 'woodDeskNormal' | 'woodDeskRough'>,
): InteractiveDoorRig {
  const root = new THREE.Group();
  const leftPivot = new THREE.Group();
  const rightPivot = new THREE.Group();
  leftPivot.position.x = hingeSide * (width * 0.5 - 0.05);

  const woodMat = new THREE.MeshStandardMaterial({
    color: woodTextures ? 0xffffff : 0x7c4a26,
    roughness: 0.56,
    metalness: 0.06,
  });
  const panelMat = new THREE.MeshStandardMaterial({
    color: woodTextures ? 0xffffff : 0x623719,
    roughness: 0.62,
    metalness: 0.04,
  });
  if (woodTextures) {
    for (const material of [woodMat, panelMat]) {
      material.map = woodTextures.woodDesk;
      material.normalMap = woodTextures.woodDeskNormal;
      material.roughnessMap = woodTextures.woodDeskRough;
      material.needsUpdate = true;
    }
  }
  const brassMat = new THREE.MeshStandardMaterial({
    color: 0xeab308,
    metalness: 0.88,
    roughness: 0.24,
  });
  const leafWidth = width - 0.1;
  const centerX = -hingeSide * leafWidth * 0.5;
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(leafWidth, height - 0.08, 0.1),
    woodMat,
  );
  body.position.set(centerX, (height - 0.08) * 0.5 + 0.02, 0);
  body.castShadow = true;
  body.receiveShadow = true;
  leftPivot.add(body);

  for (const [panelY, panelHeight] of [[2.28, 1.38], [0.88, 0.96]]) {
    const panel = new THREE.Mesh(
      new THREE.BoxGeometry(leafWidth - 0.28, panelHeight, 0.125),
      panelMat,
    );
    panel.position.set(centerX, panelY, 0);
    leftPivot.add(panel);
  }

  const handle = new THREE.Mesh(
    new THREE.SphereGeometry(0.065, 10, 8),
    brassMat,
  );
  handle.position.set(centerX + hingeSide * (leafWidth * 0.5 - 0.18), 1.15, 0.09);
  leftPivot.add(handle);

  root.add(leftPivot, rightPivot);
  return { root, leftPivot, rightPivot };
}

/**
 * Additive glowing crescent slash arc mesh for 1v1 punch, kick, scale & special VFX trails.
 */
export function createSlashArc(colorHex: number, radius = 1.25): THREE.Mesh {
  const geo = new THREE.RingGeometry(radius * 0.62, radius, 20, 1, -Math.PI * 0.42, Math.PI * 0.84);
  const mat = new THREE.MeshBasicMaterial({
    color: colorHex,
    transparent: true,
    opacity: 0.92,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 6;
  return mesh;
}

/**
 * Brushed stainless-steel 3-seater waiting bench for the corridor wall outside Principal Office.
 */
export function createSteelWaitingBench(): THREE.Group {
  const g = new THREE.Group();
  const steelMat = new THREE.MeshPhysicalMaterial({
    color: 0xd4dde8,
    metalness: 0.92,
    roughness: 0.24,
    clearcoat: 0.35,
  });
  const darkFrameMat = new THREE.MeshStandardMaterial({
    color: 0x334155,
    metalness: 0.72,
    roughness: 0.38,
  });

  // Main horizontal support beam
  const beam = new THREE.Mesh(new THREE.BoxGeometry(2.15, 0.08, 0.1), darkFrameMat);
  beam.position.set(0, 0.38, 0);
  g.add(beam);

  // Two A-frame tubular leg stands with rubber feet
  [-0.92, 0.92].forEach((lx) => {
    const legF = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.42, 10), steelMat);
    legF.position.set(lx, 0.21, 0.2);
    legF.rotation.x = -0.18;
    const legB = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.028, 0.42, 10), steelMat);
    legB.position.set(lx, 0.21, -0.2);
    legB.rotation.x = 0.18;
    const cross = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.56), darkFrameMat);
    cross.position.set(lx, 0.03, 0);
    // Curved steel armrest loop
    const armTop = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.04, 0.48), steelMat);
    armTop.position.set(lx, 0.64, 0.02);
    const armPost = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.022, 0.24, 8), steelMat);
    armPost.position.set(lx, 0.52, 0.2);
    g.add(legF, legB, cross, armTop, armPost);
  });

  // Three contoured brushed-steel individual seats + backrests
  [-0.64, 0, 0.64].forEach((sx) => {
    const seatPan = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.045, 0.46), steelMat);
    seatPan.position.set(sx, 0.45, 0.02);
    seatPan.castShadow = true;
    seatPan.receiveShadow = true;

    const backPan = new THREE.Mesh(new THREE.BoxGeometry(0.56, 0.44, 0.04), steelMat);
    backPan.position.set(sx, 0.72, -0.22);
    backPan.rotation.x = -0.14;
    backPan.castShadow = true;

    // Decorative punched-slot strip accent across seat & backrest
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.015, 0.24), darkFrameMat);
    strip.position.set(sx, 0.474, 0.02);
    const backStrip = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.16, 0.048), darkFrameMat);
    backStrip.position.set(sx, 0.74, -0.22);
    backStrip.rotation.x = -0.14;

    g.add(seatPan, backPan, strip, backStrip);
  });

  return g;
}

/**
 * Plush 3-seater reception sofa placed right beside the Campus Gate in the North Corridor.
 */
export function createReceptionSofa(): THREE.Group {
  const g = new THREE.Group();
  const leatherMat = new THREE.MeshPhysicalMaterial({
    color: 0x7f1d1d,
    roughness: 0.48,
    metalness: 0.06,
    sheen: 0.35,
    sheenColor: new THREE.Color(0xb91c1c),
  });
  const pillowMat = new THREE.MeshPhysicalMaterial({
    color: 0xd99b26,
    roughness: 0.68,
    sheen: 0.45,
  });
  const woodMat = new THREE.MeshStandardMaterial({
    color: 0x4a2e19,
    roughness: 0.5,
    metalness: 0.08,
  });

  // Low walnut base frame & 4 sturdy legs
  const base = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.16, 0.86), woodMat);
  base.position.set(0, 0.2, 0);
  base.castShadow = true;
  base.receiveShadow = true;
  g.add(base);
  [[-1.08, -0.32], [1.08, -0.32], [-1.08, 0.32], [1.08, 0.32]].forEach(([lx, lz]) => {
    const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.036, 0.026, 0.14, 10), woodMat);
    leg.position.set(lx, 0.07, lz);
    g.add(leg);
  });

  // Backrest frame + 3 plush tufted back cushions
  const backFrame = new THREE.Mesh(new THREE.BoxGeometry(2.48, 0.72, 0.18), leatherMat);
  backFrame.position.set(0, 0.62, -0.34);
  backFrame.castShadow = true;
  g.add(backFrame);

  [-0.72, 0, 0.72].forEach((cx) => {
    const seat = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.2, 0.68), leatherMat);
    seat.position.set(cx, 0.38, 0.04);
    seat.castShadow = true;
    seat.receiveShadow = true;

    const back = new THREE.Mesh(new THREE.BoxGeometry(0.68, 0.48, 0.16), leatherMat);
    back.position.set(cx, 0.68, -0.2);
    back.rotation.x = -0.1;
    back.castShadow = true;
    g.add(seat, back);
  });

  // Wide padded armrests with polished wood caps
  [-1.16, 1.16].forEach((ax) => {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.46, 0.84), leatherMat);
    arm.position.set(ax, 0.48, 0);
    arm.castShadow = true;
    const cap = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.045, 0.86), woodMat);
    cap.position.set(ax, 0.72, 0);
    g.add(arm, cap);
  });

  // Two golden accent throw pillows on either end
  [-0.92, 0.92].forEach((px, i) => {
    const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.3, 0.11), pillowMat);
    pillow.position.set(px, 0.62, -0.02);
    pillow.rotation.set(-0.22, i === 0 ? 0.35 : -0.35, i === 0 ? 0.12 : -0.12);
    g.add(pillow);
  });

  return g;
}
