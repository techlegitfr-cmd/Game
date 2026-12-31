# Hus Hus Hus

Hus Hus Hus is a standalone 3D school parody game. The Android APK packages the game and its assets locally; it does not load the game from a website and does not need an internet connection to start or play.

## Run Locally

**Prerequisites:** Node.js

1. Install dependencies: `npm install`
2. Start the browser development server: `npm run dev`

## 3D character assets

The player, teachers, and seated classmates use rigged Microsoft Rocketbox GLB models with idle, walk, run, and sit animations. See [assets/people/README.md](./assets/people/README.md) for asset details. Required character and Three.js license notices ship in the web app and APK at `/licenses/3d-assets.txt`. Custom character rigs provide fallback motion for crouching and combat actions.

## Build an Android APK with GitHub Actions

Push to `main`, open a pull request, push a `v*` tag, or run **Build Android APK** manually from the repository's Actions tab. When the workflow finishes, download the `hus-hus-hus-android-apk` artifact from that run. It contains a debug APK for installing and testing; a signed release APK is not produced.

The app runs in landscape orientation. The game uses bundled character models and local app assets, system fonts, and synthesized sound effects. Optional character voice lines use Android's available text-to-speech voices; voice availability depends on the device, but is not required to play.
