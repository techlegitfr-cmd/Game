import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import { ClothSim } from './cloth';
import type { AnimAction } from './types';
import ananyaUrl from './assets/people/ananya.glb?url';
import arjunUrl from './assets/people/arjun.glb?url';
import kabirUrl from './assets/people/kabir.glb?url';
import meeraUrl from './assets/people/meera.glb?url';
import rohanUrl from './assets/people/rohan.glb?url';
import zoyaUrl from './assets/people/zoya.glb?url';

export type KitAvatarMotion = 'idle' | 'walk' | 'run' | 'sit';
export type KitAvatarId = 'ananya' | 'arjun' | 'kabir' | 'meera' | 'rohan' | 'zoya';
const requiredMotions: readonly KitAvatarMotion[] = ['idle', 'walk', 'run', 'sit'];

type FightPose = {
  action: AnimAction;
  actionTime: number;
  actionDuration: number;
  cycle: number;
};

const combatBoneNames = [
  'Bip01 Head',
  'Bip01 Spine',
  'Bip01 Spine1',
  'Bip01 Spine2',
  'Bip01 Pelvis',
  'Bip01 L UpperArm',
  'Bip01 L Forearm',
  'Bip01 R UpperArm',
  'Bip01 R Forearm',
  'Bip01 L Thigh',
  'Bip01 L Calf',
  'Bip01 R Thigh',
  'Bip01 R Calf',
] as const;

const avatarAssets: Record<KitAvatarId, string> = {
  ananya: ananyaUrl,
  arjun: arjunUrl,
  kabir: kabirUrl,
  meera: meeraUrl,
  rohan: rohanUrl,
  zoya: zoyaUrl,
};
const loader = new GLTFLoader();
const templates = new Map<KitAvatarId, Promise<GLTF>>();

function loadTemplate(id: KitAvatarId): Promise<GLTF> {
  let template = templates.get(id);
  if (!template) {
    template = Promise.resolve().then(() => loader.loadAsync(avatarAssets[id])).then((gltf) => {
      gltf.animations = gltf.animations.map((source) => {
        const clip = source.clone();
        if (clip.name === 'idle' || clip.name === 'sit') {
          clip.duration = Math.min(clip.duration, 2.9);
        }
        for (const track of clip.tracks) {
          if (track.name !== `${id}.position`) continue;
          for (let i = 0; i < track.values.length; i += 3) {
            track.values[i] = 0;
            track.values[i + 2] = 0;
          }
        }
        return clip;
      });
      for (const motion of requiredMotions) {
        if (!gltf.animations.some((clip) => clip.name === motion)) {
          throw new Error(`The bundled ${id} character model is missing its "${motion}" animation.`);
        }
      }
      return gltf;
    });
    templates.set(id, template);
    void template.catch(() => {
      if (templates.get(id) === template) templates.delete(id);
    });
  }
  return template;
}

function preloadTemplates(ids: readonly KitAvatarId[] = Object.keys(avatarAssets) as KitAvatarId[]): Promise<void> {
  return Promise.all([...new Set(ids)].map(loadTemplate)).then(() => undefined);
}

export class KitCharacterAvatar {
  readonly root: THREE.Group;
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions: Record<KitAvatarMotion, THREE.AnimationAction>;
  private activeMotion: KitAvatarMotion = 'idle';
  private motionTimeScale = 1;
  private animationTime = 0;
  private fightPose: FightPose | null = null;
  private readonly combatBones = new Map<string, { bone: THREE.Bone; rest: THREE.Quaternion }>();
  private uniformTie: ClothSim | null = null;
  private uniformTieMaterial: THREE.MeshPhysicalMaterial | null = null;

  private constructor(
    root: THREE.Group,
    animations: THREE.AnimationClip[],
    castShadows: boolean,
    scale: number,
    withDynamicCloth: boolean,
  ) {
    this.root = root;
    root.scale.multiplyScalar(scale);
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = castShadows;
      object.receiveShadow = castShadows;
    });

    this.mixer = new THREE.AnimationMixer(root);
    for (const name of combatBoneNames) {
      const bone = root.getObjectByName(name);
      if (bone instanceof THREE.Bone) {
        this.combatBones.set(name, { bone, rest: bone.quaternion.clone() });
      }
    }
    const clips = new Map(animations.map((clip) => [clip.name, clip]));

    this.actions = {
      idle: this.createAction(clips, 'idle', THREE.LoopPingPong),
      walk: this.createAction(clips, 'walk', THREE.LoopRepeat),
      run: this.createAction(clips, 'run', THREE.LoopRepeat),
      sit: this.createAction(clips, 'sit', THREE.LoopPingPong),
    };
    this.actions.idle.play();

    if (withDynamicCloth) {
      this.uniformTieMaterial = new THREE.MeshPhysicalMaterial({
        color: 0xb91c1c,
        roughness: 0.48,
        clearcoat: 0.2,
        side: THREE.DoubleSide,
      });
      this.uniformTie = new ClothSim({
        segX: 2,
        segY: 6,
        width: 0.105,
        height: 0.4,
        pinEdge: 'top',
        gravity: -8.8,
        damping: 0.96,
        iterations: 3,
        minLocalZ: -0.035,
        maxLocalZ: 0.12,
        phase: 0.8,
        windScale: 0.75,
        material: this.uniformTieMaterial,
        castShadow: castShadows,
      });
      this.uniformTie.mesh.position.set(0, 1.12, 0.13);
      root.add(this.uniformTie.mesh);
    }
  }

  static async load(
    id: KitAvatarId,
    castShadows: boolean,
    scale = 1,
    withDynamicCloth = false,
  ): Promise<KitCharacterAvatar> {
    const gltf = await loadTemplate(id);
    return new KitCharacterAvatar(
      clone(gltf.scene) as THREE.Group,
      gltf.animations,
      castShadows,
      scale,
      withDynamicCloth,
    );
  }

  static preload(ids?: readonly KitAvatarId[]): Promise<void> {
    return preloadTemplates(ids);
  }

  static preloadAll(): Promise<void> {
    return preloadTemplates();
  }

  setMotion(motion: KitAvatarMotion, timeScale: number): void {
    this.clearFightPose();
    this.motionTimeScale = THREE.MathUtils.clamp(timeScale, 0.5, 1.65);
    const next = this.actions[motion];
    next.timeScale = this.motionTimeScale;
    if (motion === this.activeMotion) return;

    const previous = this.actions[this.activeMotion];
    next.reset().setEffectiveTimeScale(this.motionTimeScale).setEffectiveWeight(1).play();
    next.crossFadeFrom(previous, 0.22, false);
    this.activeMotion = motion;
  }

  update(deltaSeconds: number): void {
    if (deltaSeconds <= 0) return;
    this.mixer.update(deltaSeconds);
    if (this.fightPose) this.applyFightPose(this.fightPose);
    if (this.uniformTie) {
      this.animationTime += deltaSeconds;
      const gaitSpeed =
        this.activeMotion === 'run'
          ? this.motionTimeScale * 1.4
          : this.activeMotion === 'walk'
            ? this.motionTimeScale * 0.8
            : this.activeMotion === 'sit'
              ? 0.08
              : 0.16;
      this.uniformTie.step(
        deltaSeconds,
        this.animationTime,
        Math.sin(this.animationTime * 1.6) * 0.22,
        0.18,
        -gaitSpeed * 0.8,
        0,
        0,
        -gaitSpeed * 0.55,
      );
    }
  }

  setFightPose(action: AnimAction, actionTime: number, actionDuration: number, cycle: number): void {
    if (!['jab', 'cross', 'kick', 'special', 'block', 'dodge', 'hit', 'ko', 'victory'].includes(action)) {
      this.clearFightPose();
      return;
    }
    if (this.activeMotion !== 'idle') this.setMotion('idle', 1);
    this.fightPose = { action, actionTime, actionDuration, cycle };
    this.applyFightPose(this.fightPose);
  }

  findBone(name: string): THREE.Bone | null {
    const object = this.root.getObjectByName(name);
    return object instanceof THREE.Bone ? object : null;
  }

  setCastShadows(enabled: boolean): void {
    this.root.traverse((object) => {
      if (object instanceof THREE.Mesh) {
        object.castShadow = enabled;
        object.receiveShadow = enabled;
      }
    });
  }

  dispose(): void {
    this.mixer.stopAllAction();
    this.uniformTie?.dispose();
    this.uniformTieMaterial?.dispose();
    this.root.removeFromParent();
    this.root.traverse((object) => {
      if (object instanceof THREE.SkinnedMesh) object.skeleton.dispose();
    });
  }

  private createAction(
    clips: Map<string, THREE.AnimationClip>,
    name: KitAvatarMotion,
    loop: THREE.AnimationActionLoopStyles,
  ): THREE.AnimationAction {
    const clip = clips.get(name);
    if (!clip) {
      throw new Error(`Character model is missing its "${name}" animation.`);
    }
    return this.mixer.clipAction(clip).setLoop(loop, Infinity);
  }

  private clearFightPose(): void {
    if (!this.fightPose) return;
    this.fightPose = null;
    for (const { bone, rest } of this.combatBones.values()) {
      bone.quaternion.copy(rest);
    }
  }

  private applyFightPose(pose: FightPose): void {
    const u = pose.actionDuration > 0
      ? THREE.MathUtils.clamp(pose.actionTime / pose.actionDuration, 0, 1)
      : 0;
    const extension = u < 0.24
      ? -Math.sin((u / 0.24) * Math.PI * 0.5) * 0.55
      : u < 0.58
        ? THREE.MathUtils.lerp(-0.55, 1, (u - 0.24) / 0.34)
        : 1 - (u - 0.58) / 0.42;
    const poseRotations = new Map<string, [number, number, number]>();
    const set = (name: string, x: number, y = 0, z = 0) => poseRotations.set(name, [x, y, z]);
    const guard = (raised: number) => {
      set('Bip01 L UpperArm', -1.05 * raised, 0, 0.22 * raised);
      set('Bip01 L Forearm', -1.15 * raised);
      set('Bip01 R UpperArm', -1.05 * raised, 0, -0.22 * raised);
      set('Bip01 R Forearm', -1.15 * raised);
    };

    switch (pose.action) {
      case 'jab':
        guard(1);
        set('Bip01 L UpperArm', -0.72 - Math.max(0, extension) * 0.8, 0, 0.08);
        set('Bip01 L Forearm', -0.95 * (1 - Math.max(0, extension)));
        set('Bip01 Spine', 0.08, 0.35 * extension);
        break;
      case 'cross':
        guard(1);
        set('Bip01 R UpperArm', -0.7 - Math.max(0, extension) * 0.9, 0, -0.08);
        set('Bip01 R Forearm', -0.95 * (1 - Math.max(0, extension)));
        set('Bip01 Spine', 0.12, -0.58 * extension);
        set('Bip01 Pelvis', 0, -0.22 * extension);
        break;
      case 'kick': {
        const kick = u < 0.34
          ? THREE.MathUtils.lerp(0, 1, u / 0.34)
          : u < 0.62
            ? 1
            : THREE.MathUtils.lerp(1, 0, (u - 0.62) / 0.38);
        guard(0.75);
        set('Bip01 Spine', -0.18 * kick, -0.16 * kick);
        set('Bip01 L Thigh', -0.42 * kick);
        set('Bip01 L Calf', 0.22 * kick);
        set('Bip01 R Thigh', -1.38 * kick);
        set('Bip01 R Calf', 0.28 * (1 - kick));
        break;
      }
      case 'special': {
        const slam = u < 0.5 ? -0.6 * (u / 0.5) : 1.0 - (u - 0.5) / 0.5;
        const lift = Math.sin(Math.min(1, u / 0.5) * Math.PI);
        set('Bip01 L UpperArm', -2.0 * Math.max(0, 1 - u), 0, 0.3);
        set('Bip01 R UpperArm', -2.0 * Math.max(0, 1 - u), 0, -0.3);
        set('Bip01 L Forearm', -0.35);
        set('Bip01 R Forearm', -0.35);
        set('Bip01 Spine', 0.5 * slam);
        set('Bip01 L Thigh', -0.45 * lift);
        set('Bip01 R Thigh', -0.35 * lift);
        set('Bip01 L Calf', 0.65 * lift);
        set('Bip01 R Calf', 0.55 * lift);
        break;
      }
      case 'block':
        guard(1);
        set('Bip01 Spine', 0.12);
        set('Bip01 L Thigh', -0.18);
        set('Bip01 R Thigh', -0.18);
        break;
      case 'dodge': {
        const dip = Math.sin(u * Math.PI);
        set('Bip01 Spine', 0.3, 0, 0.25 * dip);
        set('Bip01 Head', -0.2 * dip);
        set('Bip01 L UpperArm', -0.75);
        set('Bip01 R UpperArm', -0.75);
        set('Bip01 L Thigh', -0.35);
        set('Bip01 R Thigh', -0.35);
        set('Bip01 L Calf', 0.45);
        set('Bip01 R Calf', 0.45);
        break;
      }
      case 'hit':
        set('Bip01 Spine', -0.38 * Math.sin(u * Math.PI), 0, 0.18);
        set('Bip01 Head', -0.28);
        set('Bip01 L UpperArm', -0.5, 0, 0.4);
        set('Bip01 R UpperArm', -0.5, 0, -0.4);
        break;
      case 'ko': {
        const fall = THREE.MathUtils.smoothstep(u, 0, 0.72);
        set('Bip01 Spine', 0, 0, 1.35 * fall);
        set('Bip01 Head', -0.3 * fall);
        set('Bip01 L UpperArm', -0.7 * fall, 0, 0.7 * fall);
        set('Bip01 R UpperArm', -0.3 * fall, 0, -0.7 * fall);
        break;
      }
      case 'victory': {
        const cheer = Math.sin(pose.cycle * 6.5);
        set('Bip01 L UpperArm', -2.35 + cheer * 0.12, 0, 0.28);
        set('Bip01 R UpperArm', -2.35 - cheer * 0.12, 0, -0.28);
        set('Bip01 Spine', -0.08);
        set('Bip01 L Thigh', -0.12);
        set('Bip01 R Thigh', 0.12);
        break;
      }
    }

    const rotation = new THREE.Quaternion();
    for (const [name, entry] of this.combatBones) {
      const angles = poseRotations.get(name);
      if (!angles) {
        entry.bone.quaternion.copy(entry.rest);
        continue;
      }
      rotation.setFromEuler(new THREE.Euler(...angles, 'XYZ'));
      entry.bone.quaternion.copy(entry.rest).multiply(rotation);
    }
  }
}
