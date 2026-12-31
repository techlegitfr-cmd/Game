# Hus Hus Hus

Hus Hus Hus is being ported to a native Godot 4.5.1 Android game. The APK is exported from [`native/`](./native/) and runs the Godot 3D engine directly; it does not embed a website or use an Android WebView. The older TypeScript/Three.js source at the repository root is retained as a gameplay reference and is not included in the native APK.

The native build includes the school layout, local 3D player/teacher/student models, touch movement and camera controls, exploration, teacher patrol/chase, seats, lockers, doors, pickups, teacher interrogation with a three-strike limit, and a selectable three-opponent fight mode with health, stamina, blocking, dodging, and heavy attacks. Original audio/voice lines, save persistence, and some presentation/VFX still need to be ported.

On desktop, use **WASD** to move, **Shift** to sprint, **Ctrl** to crouch, right-click and move the mouse to look, **V** to switch cameras, **E** to interact, and **F** to attack. On Android, drag the left half to move and the right half to look; use the on-screen buttons for actions.

## Build an Android APK with GitHub Actions

Push to `main`, open a pull request, push a `v*` tag, or run **Build Android APK** manually from the repository's Actions tab. Download the `hus-hus-hus-android-debug-apk` artifact from the successful run. It is a debug APK for testing, not a signed release.

## Run the native project locally

Install Godot 4.5.1, open [`native/project.godot`](./native/project.godot), and run the project. The game assets and school-map data are bundled under `native/`; Rocketbox asset license notices are in [`native/licenses/`](./native/licenses/).

The source map data is exported to `native/data/school_map.json`. After changing `map.ts`, regenerate it with `npm run export:native-map`.
