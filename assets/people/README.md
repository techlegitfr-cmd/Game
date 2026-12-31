# Bundled character models

`arjun.glb`, `kabir.glb`, and `rohan.glb` are male characters; `ananya.glb`, `meera.glb`, and `zoya.glb` are female characters. They are rigged Microsoft Rocketbox assets copied from [Yadavbalbir/3d-game-kit](https://github.com/Yadavbalbir/3d-game-kit). Each includes idle, walk, run, and sit animation clips.

The game shares the loaded model and animation data, then creates skinned clones for the player, teachers, and classmates. Custom procedural character rigs remain available for actions that have no matching clip, including crouching and combat moves.

The Microsoft Rocketbox and Three.js notices are included in the built web app and APK at [`/licenses/3d-assets.txt`](../../public/licenses/3d-assets.txt). The original kit repository is kept locally for reference and excluded from this game's Git changes; only the character assets used by this game are bundled here.
