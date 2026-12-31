# Hus Hus Hus

Hus Hus Hus is being ported to a native Godot 4.5.1 Android game. The APK is exported from [`native/`](./native/) and runs the Godot 3D engine directly; it does not embed a website or use an Android WebView. The older TypeScript/Three.js source at the repository root is retained as a gameplay reference and is not included in the native APK.

The native build preserves the school map and layout, and uses fitted 3D characters with imported animations from the 3D Game Kit assets. Textured school materials, campus lighting, a native main menu, synthesized sound effects, optional campus music, and configurable HUD/touch controls are included. Gameplay features include exploration, teacher patrol/chase, seats, lockers, doors, pickups, teacher interrogation with a three-strike limit, and a selectable three-opponent fight mode with health, stamina, blocking, dodging, and heavy attacks. Original voice lines and save persistence are not yet included.

On desktop, use **WASD** to move, **Shift** to sprint, **Ctrl** to crouch, right-click and move the mouse to look, **V** to cycle third-person/free-look/first-person views, **E** to interact, and **F** to attack. In free-look, the camera orbits without changing the player's heading. On Android, drag the left half to move and the right half to look; use the on-screen view button to cycle camera modes and the other buttons for actions.

Use the in-game **Settings** menu to adjust look sensitivity, HUD visibility/scale/position, and touch controls. Settings are stored locally on the device.

## Build an Android APK with GitHub Actions

Push to `main`, open a pull request, push a `v*` tag, or run **Build Android APK** manually from the repository's Actions tab. Download the `hus-hus-hus-android-debug-apk` artifact from the successful run. It is a debug APK for testing, not a signed release.

## Run the native project locally

Install Godot 4.5.1, open [`native/project.godot`](./native/project.godot), and run the project. The game assets and school-map data are bundled under `native/`; Rocketbox asset license notices are in [`native/licenses/`](./native/licenses/), and audio sources and licensing are documented in [`native/assets/audio/ASSET_SOURCES.txt`](./native/assets/audio/ASSET_SOURCES.txt).

The source map data is exported to `native/data/school_map.json`. After changing `map.ts`, regenerate it with `npm run export:native-map`.
