import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import type { GLTF } from 'three/addons/loaders/GLTFLoader.js';
import { clone } from 'three/addons/utils/SkeletonUtils.js';
import ananyaUrl from './assets/people/ananya.glb?url';
import arjunUrl from './assets/people/arjun.glb?url';
import kabirUrl from './assets/people/kabir.glb?url';
import meeraUrl from './assets/people/meera.glb?url';
import rohanUrl from './assets/people/rohan.glb?url';
import zoyaUrl from './assets/people/zoya.glb?url';

export type KitAvatarMotion = 'idle' | 'walk' | 'run' | 'sit';
export type KitAvatarId = 'ananya' | 'arjun' | 'kabir' | 'meera' | 'rohan' | 'zoya';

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

  private constructor(
    root: THREE.Group,
    animations: THREE.AnimationClip[],
    castShadows: boolean,
    scale: number,
  ) {
    this.root = root;
    root.scale.multiplyScalar(scale);
    root.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.castShadow = castShadows;
      object.receiveShadow = castShadows;
    });

    this.mixer = new THREE.AnimationMixer(root);
    const clips = new Map(animations.map((clip) => [clip.name, clip]));

    this.actions = {
      idle: this.createAction(clips, 'idle', THREE.LoopPingPong),
      walk: this.createAction(clips, 'walk', THREE.LoopRepeat),
      run: this.createAction(clips, 'run', THREE.LoopRepeat),
      sit: this.createAction(clips, 'sit', THREE.LoopPingPong),
    };
    this.actions.idle.play();
  }

  static async load(id: KitAvatarId, castShadows: boolean, scale = 1): Promise<KitCharacterAvatar> {
    const gltf = await loadTemplate(id);
    return new KitCharacterAvatar(clone(gltf.scene) as THREE.Group, gltf.animations, castShadows, scale);
  }

  static preload(ids?: readonly KitAvatarId[]): Promise<void> {
    return preloadTemplates(ids);
  }

  static preloadAll(): Promise<void> {
    return preloadTemplates();
  }

  setMotion(motion: KitAvatarMotion, timeScale: number): void {
    const next = this.actions[motion];
    next.timeScale = timeScale;
    if (motion === this.activeMotion) return;

    const previous = this.actions[this.activeMotion];
    next.reset().setEffectiveTimeScale(timeScale).setEffectiveWeight(1).play();
    next.crossFadeFrom(previous, 0.18, false);
    this.activeMotion = motion;
  }

  update(deltaSeconds: number): void {
    this.mixer.update(deltaSeconds);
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
}
