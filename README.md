# Orbit Calculator

Orbit Calculator is an offline exact-math calculator for Windows and Android.
It has Standard, Algebra, and Calculus modes, step-by-step solutions, a
calculation history, and a Study section with lessons and Practice problems.

The full source code is in this repository. The Windows app is built with
Electron. The Android app uses the same web bundle inside a WebView.

## Features

- **Standard:** exact fractions, decimals, radicals, powers, factorials,
  permutations, combinations, logarithms, and trigonometry.
- **Algebra:** solve equations, simplify, factor, expand, and substitute.
  Results include complex roots, inequalities, and systems.
- **Calculus:** derivatives (up to order 10), indefinite and definite
  integrals, and limits with left, right, or two-sided direction.
- **Steps:** every result shows a short step summary.
- **History:** each entry stores both a Simplified and a Raw snapshot. Click an
  entry to recall the expression and its fields.
- **Study:** short lessons (Standard, Algebra, Calculus), post-lesson
  challenges, and Practice with self-check answers, equivalent forms, and a
  non-repeating problem generator. Progress is saved on the device.
- **Offline:** the app makes no network requests. The Android build has no
  INTERNET permission. The web page blocks connections with
  `connect-src 'none'`.

## Platforms

| Platform | Build output | How to build |
| --- | --- | --- |
| Windows (portable exe) | `release/Orbit-Calculator-1.0.0-portable.exe` | `npm run dist` |
| Android (APK) | `release/Orbit-Calculator-1.0.0.apk` | `npm run build:android` |

## Project layout

```
electron/          Electron main process, preload, and smoke test
src/engine/        Math engine (parser, algebra, calculus, study generators)
src/renderer/      UI code, HTML, and CSS (desktop + responsive mobile layout)
android/           Android WebView wrapper (manifest, Java activity, icons)
scripts/           Build scripts (renderer, Windows shortcut, Android APK, icons)
tests/             Node unit tests
build/             App icon sources
```

## Development

Requirements: Node.js 20+ (tested on Node 26) and npm.

```bash
npm install          # install dependencies
npm test             # run the unit tests (Node test runner)
npm run start        # build the UI bundle and open the desktop app
```

### Windows build

```bash
npm run dist         # builds the renderer, then the portable exe with electron-builder
```

The portable exe is written to `release/`. It is not code-signed, so Windows
SmartScreen can show a warning on first run.

### Android build

Requirements:

- JDK 17 or newer (`java`, `javac`, `keytool` on PATH)
- Android SDK with `build-tools` and one `platforms/android-*` package
  (`ANDROID_HOME` or the default install path)
- Python 3 (only used to add `classes.dex` to the APK zip)

```bash
npm run build:android
```

The script `scripts/build-android.js` uses the SDK command-line tools directly
(`aapt2`, `javac`, `d8`, `zipalign`, `apksigner`). It copies the built web app
from `dist/renderer` into the APK as `assets/www`, so the phone app runs the
same engine and Study content as the PC app. The CSS has a mobile layout for
screens 860 px wide and below. The APK is written to
`release/Orbit-Calculator-1.0.0.apk`.

Android manifest details: package `com.orbitcalculator.app`, minimum Android 7.0
(API 24), target SDK 34. The app requests no permissions.

#### Android signing

The signing keystore is kept outside Git. To build a signed APK, place your
keystore at android/orbit-release.keystore and set ORBIT_KEY_PASSWORD to its
password in your local environment. The script expects the alias orbit.

If the file is missing, the script creates a new keystore. Keep a secure backup
of the key used for published releases. A new key cannot normally update an
existing app signed with a different key.
## Verification

```bash
npm test                                        # unit tests for the engine and study keys
npm run build:renderer
npx electron . --smoke-test=smoke-out           # desktop UI smoke test (needs a display)
```

The smoke test checks all modes, History recall (including integral bounds and
limit direction), Study lessons and Practice, and checks that no console or
runtime errors occur.

## License

MIT. See [LICENSE](LICENSE).
