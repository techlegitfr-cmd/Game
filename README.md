# Hus Hus Hus

Hus Hus Hus is a standalone Android 3D game. The APK bundles the Three.js game and its assets locally in a Capacitor Android WebView; it does not depend on a hosted website or a network connection to play. The school layout, 3D Game Kit characters, teacher patrols, classroom doors, exploration, and fight mode are part of the bundled game.

The Android launcher uses [`icon101.png`](./icon101.png) for its regular, round, and adaptive icons at every supported screen density. The app launches in landscape and hides Android system UI for an immersive game view.

## Build an Android APK with GitHub Actions

Push to `main`, open a pull request, push a `v*` tag, or run **Build Android APK** manually from the repository's Actions tab. Download the `hus-hus-hus-android-debug-apk` artifact from the successful run. It is a debug APK for testing, not a signed release.

## Build locally

Install Node.js 24, Java 21, and the Android SDK configured for API 36. Then run:

```sh
npm ci
npm run test
npm run build
npx cap sync android
cd android
./gradlew assembleDebug
```

The APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

For browser development only, run `npm run dev`. The APK itself always uses the locally bundled game.
