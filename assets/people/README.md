# Bundled character models

`arjun.glb`, `kabir.glb`, and `rohan.glb` are male characters; `ananya.glb`, `meera.glb`, and `zoya.glb` are female characters. They are rigged Microsoft Rocketbox assets copied from [Yadavbalbir/3d-game-kit](https://github.com/Yadavbalbir/3d-game-kit). Each contains its textured materials and the `idle`, `walk`, `run`, and `sit` animation clips.

All six bundled models are loaded before the game becomes playable. The player, teachers, and classmates use skinned clones of these Kit characters from their first visible frame; procedural humanoids are not shown as temporary substitutes. The player and teachers also get a lightweight wind- and motion-reactive uniform tie simulation. The Kit does not include separate combat, crouch, or facial-expression clips.

The Kit repository does not include packaged sound effects or visual-effect assets. The game uses its existing synthesized audio and Three.js particle/slash effects alongside the Kit characters.

The Microsoft Rocketbox and Three.js notices are included in the built web app and APK at [`/licenses/3d-assets.txt`](../../public/licenses/3d-assets.txt). The original kit repository is kept locally for reference and excluded from this game's Git changes; only the character assets used by this game are bundled here.
