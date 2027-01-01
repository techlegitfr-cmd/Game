import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import test from 'node:test';

const avatarIds = ['ananya', 'arjun', 'kabir', 'meera', 'rohan', 'zoya'] as const;
const animations = ['idle', 'walk', 'run', 'sit'].map((name) => ({
  name,
  clone: () => ({ name, tracks: [] }),
}));

function loadAvatarApi(loadAsync: (url: string) => Promise<unknown>) {
  const source = readFileSync(fileURLToPath(new URL('../KitCharacterAvatar.ts', import.meta.url)), 'utf8');
  const start = source.indexOf('const avatarAssets:');
  assert.ok(start >= 0, 'Could not find avatar asset loader');

  const javascript = transformSync(source.slice(start), { loader: 'ts', format: 'cjs' }).code;
  const module = { exports: {} as Record<string, unknown> };
  class TestGLTFLoader {
    loadAsync = loadAsync;
  }
  new Function(
    'exports',
    'module',
    'GLTFLoader',
    ...avatarIds.map((id) => `${id}Url`),
    'THREE',
    'clone',
    'requiredMotions',
    javascript,
  )(
    module.exports,
    module,
    TestGLTFLoader,
    ...avatarIds,
    {},
    (value: unknown) => value,
    ['idle', 'walk', 'run', 'sit'],
  );
  return module.exports.KitCharacterAvatar as {
    preload(ids?: readonly (typeof avatarIds)[number][]): Promise<void>;
    preloadAll(): Promise<void>;
  };
}

test('preload deduplicates concurrent and repeated avatar requests', async () => {
  const loaded: string[] = [];
  let releaseLoads!: () => void;
  const loadGate = new Promise<void>((resolve) => {
    releaseLoads = resolve;
  });
  let notifyAllStarted!: () => void;
  const allStarted = new Promise<void>((resolve) => {
    notifyAllStarted = resolve;
  });
  const Avatar = loadAvatarApi(async (url) => {
    loaded.push(url);
    if (loaded.length === avatarIds.length) notifyAllStarted();
    await loadGate;
    return { animations };
  });

  const preloadAll = Avatar.preloadAll();
  const preloadSome = Avatar.preload(['ananya', 'ananya', 'rohan']);
  await allStarted;
  assert.deepEqual(loaded, [...avatarIds]);

  releaseLoads();
  await Promise.all([preloadAll, preloadSome]);
});

test('preload surfaces loader errors and allows a failed avatar to retry', async () => {
  const loadError = new Error('GLB load failed');
  let kabirAttempts = 0;
  const Avatar = loadAvatarApi(async (url) => {
    if (url === 'kabir' && kabirAttempts++ === 0) throw loadError;
    return { animations };
  });

  await assert.rejects(Avatar.preloadAll(), (error) => error === loadError);
  await Avatar.preload(['kabir']);
  assert.equal(kabirAttempts, 2);
});

test('preload rejects a character missing a required locomotion animation', async () => {
  let attempts = 0;
  const Avatar = loadAvatarApi(async () => ({
    animations: attempts++ === 0 ? animations.filter((clip) => clip.name !== 'walk') : animations,
  }));

  await assert.rejects(Avatar.preload(['meera']), /missing its "walk" animation/);
  await Avatar.preload(['meera']);
  assert.equal(attempts, 2);
});
