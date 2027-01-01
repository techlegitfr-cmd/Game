import * as THREE from 'three';
import { AnimAction } from './types';

/**
 * Shared articulated humanoid skeleton interface used by both Student and Teacher rigs.
 * Local forward direction is +Z; Y is up; ground contact is y = 0.
 */
export interface ArticulatedHumanoid {
  bodyRoot: THREE.Object3D;
  hips: THREE.Object3D;
  torso: THREE.Object3D;
  head: THREE.Object3D;
  leftArm: THREE.Object3D;
  leftElbow: THREE.Object3D;
  rightArm: THREE.Object3D;
  rightElbow: THREE.Object3D;
  leftLeg: THREE.Object3D;
  leftKnee: THREE.Object3D;
  rightLeg: THREE.Object3D;
  rightKnee: THREE.Object3D;
}

export interface AnimParams {
  action: AnimAction;
  /** Continuously advancing phase for looping gaits (walk / run / crouch) */
  cycle: number;
  /** Elapsed time inside a one-shot action (jab, cross, kick, special, dodge, hit, ko) */
  actionTime: number;
  /** Total duration of current one-shot action */
  actionDur: number;
  /** Global clock time for subtle idle breathing */
  time: number;
  /** Delta time for smooth exponential damping (0.016 default) */
  dt: number;
  /** Subtle head pitch / yaw look offset */
  headYaw?: number;
  headPitch?: number;
}

function damp(cur: number, target: number, lambda: number, dt: number): number {
  return THREE.MathUtils.damp(cur, target, lambda, dt);
}

/**
 * Drives realistic biped kinematics with hip bob, torso counter-twist, knee flexion,
 * elbow pump, seated posture, and crisp combat choreography.
 */
export function updateHumanoidAnimation(rig: ArticulatedHumanoid, p: AnimParams): void {
  const { action, cycle, actionTime, actionDur, time, dt } = p;
  const u = actionDur > 0.0001 ? Math.min(1, Math.max(0, actionTime / actionDur)) : 0;
  const k = Math.min(26, action === 'walk' || action === 'run' || action === 'idle' || action === 'sit' || action === 'write' || action === 'read' || action === 'chat' || action === 'raiseHand' || action === 'crouch' ? 14 : 24);

  // Default target pose (natural relaxed standing height: hips at y = 0.9)
  let bodyY = 0;
  let bodyRotX = 0;
  let bodyRotZ = 0;

  let hipsY = 0.9;
  let hipsRotX = 0;
  let hipsRotY = 0;
  let hipsRotZ = 0;

  let torsoRotX = 0;
  let torsoRotY = 0;
  let torsoRotZ = 0;

  let headRotX = p.headPitch ?? 0;
  let headRotY = p.headYaw ?? 0;
  let headRotZ = 0;

  let lArmX = 0.06;
  let lArmZ = 0.08;
  let lElbowX = -0.18;

  let rArmX = 0.06;
  let rArmZ = -0.08;
  let rElbowX = -0.18;

  let lLegX = -0.04;
  let lLegZ = 0;
  let lKneeX = 0.08;

  let rLegX = 0.04;
  let rLegZ = 0;
  let rKneeX = 0.08;

  switch (action) {
    case 'idle': {
      const br = Math.sin(time * 2.1);
      const sway = Math.sin(time * 1.15);
      hipsY = 0.9 + br * 0.012;
      hipsRotY = sway * 0.03;
      torsoRotX = 0.025 + br * 0.02;
      torsoRotY = -sway * 0.03;
      headRotX += -br * 0.018;
      lArmX = 0.05 + br * 0.025;
      rArmX = 0.05 - br * 0.025;
      lArmZ = 0.1 + br * 0.015;
      rArmZ = -0.1 - br * 0.015;
      lElbowX = -0.22 - br * 0.04;
      rElbowX = -0.22 - br * 0.04;
      lLegX = -0.03;
      rLegX = 0.03;
      lKneeX = 0.06;
      rKneeX = 0.06;
      break;
    }

    case 'walk': {
      const s = Math.sin(cycle);
      const c = Math.cos(cycle);
      // Realistic double-frequency vertical bob (lowest at passing/contact, highest at mid-stance)
      hipsY = 0.89 + Math.abs(c) * 0.042;
      hipsRotY = s * 0.14;
      hipsRotZ = c * 0.035;

      torsoRotX = 0.06;
      torsoRotY = -s * 0.18;
      torsoRotZ = -c * 0.025;
      headRotX += -0.04;
      headRotY += s * 0.04;

      // Thighs swing opposite with natural hip stride
      lLegX = -s * 0.56;
      rLegX = s * 0.56;

      // Knees bend sharply on the forward swing recovery & slightly cushion on contact
      lKneeX = Math.max(0.06, Math.max(0, -c) * 0.85 + Math.max(0, s) * 0.25);
      rKneeX = Math.max(0.06, Math.max(0, c) * 0.85 + Math.max(0, -s) * 0.25);

      // Opposite arm swing with natural elbow flexion increasing on forward swing
      lArmX = s * 0.52;
      rArmX = -s * 0.52;
      lArmZ = 0.08;
      rArmZ = -0.08;
      lElbowX = -0.28 - Math.max(0, -s) * 0.48;
      rElbowX = -0.28 - Math.max(0, s) * 0.48;
      break;
    }

    case 'run': {
      const s = Math.sin(cycle);
      const c = Math.cos(cycle);
      hipsY = 0.87 + Math.abs(c) * 0.095;
      hipsRotY = s * 0.22;
      hipsRotZ = c * 0.055;

      // Athletic forward sprint lean + dynamic counter-rotation
      torsoRotX = 0.26;
      torsoRotY = -s * 0.28;
      headRotX += -0.18;

      lLegX = -s * 0.92 - 0.1;
      rLegX = s * 0.92 - 0.1;

      // High athletic knee drive & heel kickback
      lKneeX = Math.max(0.16, (Math.max(0, -c) * 1.32) + Math.max(0, s) * 0.35);
      rKneeX = Math.max(0.16, (Math.max(0, c) * 1.32) + Math.max(0, -s) * 0.35);

      // Strong bent-elbow sprint pump
      lArmX = s * 0.96 - 0.15;
      rArmX = -s * 0.96 - 0.15;
      lArmZ = 0.14;
      rArmZ = -0.14;
      lElbowX = -1.25 - Math.max(0, -s) * 0.28;
      rElbowX = -1.25 - Math.max(0, s) * 0.28;
      break;
    }

    case 'crouch': {
      const s = Math.sin(cycle);
      const c = Math.cos(cycle);
      const moving = Math.abs(s) > 0.001 || Math.abs(c) > 0.001 ? 1 : 0;
      hipsY = 0.62 + (moving ? Math.abs(c) * 0.025 : Math.sin(time * 2) * 0.01);
      torsoRotX = 0.38;
      torsoRotY = -s * 0.1;
      headRotX += -0.32;

      lLegX = -0.62 - s * 0.28;
      rLegX = -0.62 + s * 0.28;
      lKneeX = 0.92 + Math.max(0, -c) * 0.25;
      rKneeX = 0.92 + Math.max(0, c) * 0.25;

      lArmX = -0.22 + s * 0.2;
      rArmX = -0.22 - s * 0.2;
      lElbowX = -0.78;
      rElbowX = -0.78;
      break;
    }

    case 'sit': {
      const br = Math.sin(time * 1.8);
      hipsY = 0.56;
      torsoRotX = 0.08 + br * 0.02;
      headRotX += 0.02 - br * 0.015;
      // Thighs straight forward (-90 deg), shins straight down (+90 deg)
      lLegX = -1.52;
      rLegX = -1.52;
      lLegZ = -0.06;
      rLegZ = 0.06;
      lKneeX = 1.48;
      rKneeX = 1.48;
      // Forearms resting neatly forward on desk/lap
      lArmX = -0.68;
      rArmX = -0.68;
      lArmZ = 0.12;
      rArmZ = -0.12;
      lElbowX = -0.92;
      rElbowX = -0.92;
      break;
    }

    case 'write': {
      const s = Math.sin(cycle * 2.4);
      hipsY = 0.56;
      torsoRotX = 0.06;
      headRotX += 0.14 + Math.abs(s) * 0.035;
      lLegX = -1.52;
      rLegX = -1.52;
      lKneeX = 1.48;
      rKneeX = 1.48;
      lArmX = -0.62;
      rArmX = -0.78 + s * 0.08;
      lArmZ = 0.12;
      rArmZ = -0.12;
      lElbowX = -0.9;
      rElbowX = -0.78 + Math.abs(s) * 0.08;
      break;
    }

    case 'read': {
      hipsY = 0.56;
      torsoRotX = 0.12;
      headRotX += 0.2 + Math.sin(cycle) * 0.025;
      lLegX = -1.52;
      rLegX = -1.52;
      lKneeX = 1.48;
      rKneeX = 1.48;
      lArmX = -0.74;
      rArmX = -0.74;
      lArmZ = 0.18;
      rArmZ = -0.18;
      lElbowX = -0.72;
      rElbowX = -0.72;
      break;
    }

    case 'chat': {
      const s = Math.sin(cycle);
      hipsY = 0.56;
      hipsRotY = s * 0.025;
      torsoRotX = 0.07;
      headRotX += Math.sin(cycle * 1.7) * 0.06;
      headRotY += s * 0.28;
      lLegX = -1.52;
      rLegX = -1.52;
      lKneeX = 1.48;
      rKneeX = 1.48;
      lArmX = -0.64;
      rArmX = -0.4 + Math.max(0, s) * 0.12;
      lArmZ = 0.12;
      rArmZ = -0.12 - Math.max(0, s) * 0.08;
      lElbowX = -0.9;
      rElbowX = -0.55;
      break;
    }

    case 'raiseHand': {
      hipsY = 0.56;
      torsoRotX = 0.08;
      headRotX += -0.08;
      lLegX = -1.52;
      rLegX = -1.52;
      lKneeX = 1.48;
      rKneeX = 1.48;
      lArmX = -0.68;
      rArmX = -2.35 + Math.sin(cycle) * 0.04;
      lArmZ = 0.12;
      rArmZ = -0.16;
      lElbowX = -0.9;
      rElbowX = -0.16;
      break;
    }

    case 'block': {
      hipsY = 0.82;
      hipsRotY = 0.24;
      torsoRotX = 0.18;
      torsoRotY = -0.18;
      headRotX = 0.12;
      // Tight boxing high guard covering chin & face
      lArmX = -1.35;
      lArmZ = -0.24;
      lElbowX = -1.75;
      rArmX = -1.32;
      rArmZ = 0.24;
      rElbowX = -1.78;
      lLegX = -0.3;
      rLegX = 0.24;
      lKneeX = 0.36;
      rKneeX = 0.3;
      break;
    }

    case 'dodge': {
      const arc = Math.sin(u * Math.PI);
      hipsY = 0.72 - arc * 0.08;
      torsoRotX = 0.34;
      bodyRotZ = arc * 0.32;
      lArmX = -0.7;
      rArmX = -0.7;
      lElbowX = -1.1;
      rElbowX = -1.1;
      lLegX = -0.45;
      rLegX = 0.45;
      lKneeX = 0.65;
      rKneeX = 0.55;
      break;
    }

    case 'jab': {
      // Fast snap left straight punch: windup 0..0.22, extend 0.22..0.52, retract 0.52..1
      const snap = u < 0.22 ? -(u / 0.22) * 0.35 : u < 0.52 ? (u - 0.22) / 0.3 : 1 - (u - 0.52) / 0.48;
      hipsY = 0.85;
      hipsRotY = -0.22 + snap * 0.35;
      torsoRotX = 0.12 + Math.max(0, snap) * 0.14;
      torsoRotY = -0.18 + snap * 0.55;
      headRotY = -torsoRotY * 0.65;

      lArmX = -1.45 * Math.max(0, snap) - 0.65 * (1 - Math.max(0, snap));
      lArmZ = 0.12;
      lElbowX = -0.12 - (1 - Math.max(0, snap)) * 1.35;

      // Guard hand stays tight at chin
      rArmX = -1.15;
      rArmZ = 0.22;
      rElbowX = -1.65;

      lLegX = -0.26;
      rLegX = 0.26;
      lKneeX = 0.26;
      rKneeX = 0.22;
      break;
    }

    case 'cross': {
      // Heavy right cross / scale strike: deep windup 0..0.34, explosive snap 0.34..0.6, follow-through 0.6..1
      let ext = 0;
      if (u < 0.34) ext = -Math.sin((u / 0.34) * (Math.PI * 0.5)) * 0.85;
      else if (u < 0.56) ext = THREE.MathUtils.lerp(-0.85, 1.0, (u - 0.34) / 0.22);
      else ext = 1.0 - ((u - 0.56) / 0.44);

      hipsY = 0.82;
      hipsRotY = 0.22 - ext * 0.48;
      torsoRotX = 0.16 + Math.max(0, ext) * 0.22;
      torsoRotY = 0.2 - ext * 0.78;
      headRotY = -torsoRotY * 0.55;

      rArmX = -1.52 * Math.max(0, ext) + (ext < 0 ? -0.45 + ext * 1.25 : -0.75 * (1 - ext));
      rArmZ = ext < 0 ? -0.35 : -0.05;
      rElbowX = ext < 0 ? -1.15 : -0.1 - (1 - ext) * 1.15;

      lArmX = -1.1;
      lArmZ = -0.18;
      lElbowX = -1.55;

      lLegX = -0.34;
      rLegX = 0.34;
      lKneeX = 0.34;
      rKneeX = 0.22;
      break;
    }

    case 'kick': {
      // Dynamic push/roundhouse right kick with counterbalance lean!
      let ext = 0;
      if (u < 0.26) ext = -Math.sin((u / 0.26) * (Math.PI * 0.5)) * 0.5;
      else if (u < 0.55) ext = THREE.MathUtils.lerp(-0.5, 1.0, (u - 0.26) / 0.29);
      else ext = 1.0 - (u - 0.55) / 0.45;

      hipsY = 0.86 + Math.max(0, ext) * 0.06;
      torsoRotX = -Math.max(0, ext) * 0.36;
      torsoRotY = ext * 0.32;

      rLegX = ext > 0 ? -1.48 * ext : 0.35 * Math.abs(ext);
      rKneeX = ext > 0 ? (1 - ext) * 1.15 + 0.08 : 0.9;

      lLegX = 0.14;
      lKneeX = 0.18;

      lArmX = -0.75 + ext * 0.4;
      rArmX = -0.35 + ext * 0.7;
      lArmZ = 0.36;
      rArmZ = -0.36;
      lElbowX = -0.9;
      rElbowX = -0.6;
      break;
    }

    case 'special': {
      // Backbencher Leaping Duster Slam / Boss Shockwave Strike!
      if (u < 0.42) {
        const w = u / 0.42;
        bodyY = Math.sin(w * Math.PI * 0.8) * 0.85;
        hipsY = 0.9;
        torsoRotX = -0.38 * w;
        lArmX = -2.6 * w;
        rArmX = -2.6 * w;
        lElbowX = -0.25;
        rElbowX = -0.25;
        lLegX = -0.55 * w;
        rLegX = -0.35 * w;
        lKneeX = 0.9 * w;
        rKneeX = 0.8 * w;
      } else {
        const slam = Math.min(1, (u - 0.42) / 0.22);
        const rec = u > 0.64 ? (u - 0.64) / 0.36 : 0;
        bodyY = (1 - slam) * 0.45;
        hipsY = THREE.MathUtils.lerp(0.68, 0.9, rec);
        torsoRotX = THREE.MathUtils.lerp(0.62, 0.06, rec);
        lArmX = THREE.MathUtils.lerp(-0.45, -0.1, rec);
        rArmX = THREE.MathUtils.lerp(-0.45, -0.1, rec);
        lElbowX = -0.4;
        rElbowX = -0.4;
        lLegX = THREE.MathUtils.lerp(-0.65, -0.04, rec);
        rLegX = THREE.MathUtils.lerp(0.32, 0.04, rec);
        lKneeX = THREE.MathUtils.lerp(0.95, 0.08, rec);
        rKneeX = THREE.MathUtils.lerp(0.55, 0.08, rec);
      }
      break;
    }

    case 'hit': {
      const f = Math.sin(u * Math.PI);
      hipsY = 0.86;
      torsoRotX = -0.38 * f;
      torsoRotZ = (Math.sin(u * 9) * 0.14) * f;
      headRotX = -0.42 * f;
      lArmX = -0.55 * f;
      rArmX = -0.55 * f;
      lArmZ = 0.45 * f;
      rArmZ = -0.45 * f;
      lElbowX = -0.7;
      rElbowX = -0.7;
      lLegX = 0.15 * f;
      rLegX = -0.22 * f;
      break;
    }

    case 'ko': {
      const fall = Math.min(1, u * 1.4);
      const ease = 1 - Math.pow(1 - fall, 2);
      bodyY = ease * 0.24;
      bodyRotX = -ease * (Math.PI * 0.49);
      hipsY = 0.86;
      lArmX = -0.4 * ease;
      rArmX = 0.2 * ease;
      lArmZ = 0.65 * ease;
      rArmZ = -0.65 * ease;
      lLegX = -0.18 * ease;
      rLegX = 0.12 * ease;
      lKneeX = 0.25 * ease;
      rKneeX = 0.4 * ease;
      break;
    }

    case 'victory': {
      const cheer = Math.sin(time * 6.5);
      hipsY = 0.9 + Math.abs(cheer) * 0.08;
      torsoRotX = -0.1;
      lArmX = -2.45 + cheer * 0.18;
      rArmX = -2.45 - cheer * 0.18;
      lArmZ = 0.35;
      rArmZ = -0.35;
      lElbowX = -0.35;
      rElbowX = -0.35;
      lLegX = -0.1;
      rLegX = 0.1;
      lKneeX = 0.15;
      rKneeX = 0.15;
      break;
    }
  }

  // Smooth exponential damping so every pose transitions seamlessly with zero popping
  rig.bodyRoot.position.y = damp(rig.bodyRoot.position.y, bodyY, k, dt);
  rig.bodyRoot.rotation.x = damp(rig.bodyRoot.rotation.x, bodyRotX, k, dt);
  rig.bodyRoot.rotation.z = damp(rig.bodyRoot.rotation.z, bodyRotZ, k, dt);

  rig.hips.position.y = damp(rig.hips.position.y, hipsY, k, dt);
  rig.hips.rotation.x = damp(rig.hips.rotation.x, hipsRotX, k, dt);
  rig.hips.rotation.y = damp(rig.hips.rotation.y, hipsRotY, k, dt);
  rig.hips.rotation.z = damp(rig.hips.rotation.z, hipsRotZ, k, dt);

  rig.torso.rotation.x = damp(rig.torso.rotation.x, torsoRotX, k, dt);
  rig.torso.rotation.y = damp(rig.torso.rotation.y, torsoRotY, k, dt);
  rig.torso.rotation.z = damp(rig.torso.rotation.z, torsoRotZ, k, dt);

  rig.head.rotation.x = damp(rig.head.rotation.x, headRotX, k, dt);
  rig.head.rotation.y = damp(rig.head.rotation.y, headRotY, k, dt);
  rig.head.rotation.z = damp(rig.head.rotation.z, headRotZ, k, dt);

  rig.leftArm.rotation.x = damp(rig.leftArm.rotation.x, lArmX, k, dt);
  rig.leftArm.rotation.z = damp(rig.leftArm.rotation.z, lArmZ, k, dt);
  rig.leftElbow.rotation.x = damp(rig.leftElbow.rotation.x, lElbowX, k, dt);

  rig.rightArm.rotation.x = damp(rig.rightArm.rotation.x, rArmX, k, dt);
  rig.rightArm.rotation.z = damp(rig.rightArm.rotation.z, rArmZ, k, dt);
  rig.rightElbow.rotation.x = damp(rig.rightElbow.rotation.x, rElbowX, k, dt);

  rig.leftLeg.rotation.x = damp(rig.leftLeg.rotation.x, lLegX, k, dt);
  rig.leftLeg.rotation.z = damp(rig.leftLeg.rotation.z, lLegZ, k, dt);
  rig.leftKnee.rotation.x = damp(rig.leftKnee.rotation.x, lKneeX, k, dt);

  rig.rightLeg.rotation.x = damp(rig.rightLeg.rotation.x, rLegX, k, dt);
  rig.rightLeg.rotation.z = damp(rig.rightLeg.rotation.z, rLegZ, k, dt);
  rig.rightKnee.rotation.x = damp(rig.rightKnee.rotation.x, rKneeX, k, dt);
}
