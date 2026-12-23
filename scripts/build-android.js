'use strict';

/**
 * Build the Orbit Calculator Android APK without Gradle.
 *
 * It uses the Android SDK command-line tools directly:
 *   aapt2 -> javac -> d8 -> zipalign -> apksigner
 *
 * Requirements:
 *   - JDK 17+ (java, javac, keytool on PATH)
 *   - Android SDK (ANDROID_HOME, ANDROID_SDK_ROOT, or the default install path)
 *     with build-tools and at least one platforms/android-* package
 *   - Python 3 (used only to add classes.dex to the APK zip)
 *
 * Usage: npm run build:android
 */

const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { spawnSync } = require('node:child_process');

const ROOT = path.resolve(__dirname, '..');
const ANDROID_DIR = path.join(ROOT, 'android');
const BUILD_DIR = path.join(ANDROID_DIR, 'build');
const RELEASE_DIR = path.join(ROOT, 'release');
const OUT_APK = path.join(RELEASE_DIR, 'Orbit-Calculator-1.0.0.apk');
const KEYSTORE = path.join(ANDROID_DIR, 'orbit-release.keystore');
const KEY_ALIAS = 'orbit';
const KEY_PASS = process.env.ORBIT_KEY_PASSWORD;
const MIN_SDK = '24';
const TARGET_SDK = '34';
const IS_WIN = process.platform === 'win32';
const EXE = IS_WIN ? '.exe' : '';

function log(message) {
  console.log(`[android] ${message}`);
}

function run(cmd, args, options = {}) {
  log(`> ${cmd} ${args.map(arg => KEY_PASS ? String(arg).split(KEY_PASS).join('[redacted]') : String(arg)).join(' ')}`);
  const result = spawnSync(cmd, args, { stdio: 'inherit', cwd: ANDROID_DIR, ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${cmd} exited with code ${result.status}`);
}

function findSdk() {
  const localAppData = process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local');
  const candidates = [
    process.env.ANDROID_HOME,
    process.env.ANDROID_SDK_ROOT,
    path.join(localAppData, 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (
      fs.existsSync(path.join(candidate, 'platforms')) &&
      fs.existsSync(path.join(candidate, 'build-tools'))
    ) {
      return candidate;
    }
  }
  throw new Error(
    'Android SDK not found. Set ANDROID_HOME to an Android SDK folder that has platforms/ and build-tools/.',
  );
}

function versionParts(name) {
  return name
    .replace(/^android-/, '')
    .split('.')
    .map((part) => parseInt(part, 10) || 0);
}

function pickNewest(dir, prefix) {
  const entries = fs.readdirSync(dir).filter((name) => name.startsWith(prefix));
  entries.sort((a, b) => {
    const pa = versionParts(a);
    const pb = versionParts(b);
    for (let i = 0; i < Math.max(pa.length, pb.length); i += 1) {
      const diff = (pa[i] || 0) - (pb[i] || 0);
      if (diff !== 0) return diff;
    }
    return a.localeCompare(b);
  });
  return entries[entries.length - 1];
}

function findPython() {
  for (const cmd of ['python', 'python3', 'py']) {
    const probe = spawnSync(cmd, ['--version'], { stdio: 'ignore' });
    if (!probe.error && probe.status === 0) return cmd;
  }
  throw new Error('Python 3 not found on PATH (needed to add classes.dex to the APK).');
}

function walk(dir, base = dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full, base, out);
    else out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

function main() {
  const rendererDir = path.join(ROOT, 'dist', 'renderer');
  if (!fs.existsSync(path.join(rendererDir, 'index.html'))) {
    log('Renderer build is missing. Building it now...');
    run(process.execPath, [path.join(ROOT, 'scripts', 'build-renderer.js')], { cwd: ROOT });
  }

  const sdk = findSdk();
  const buildToolsRoot = path.join(sdk, 'build-tools');
  const buildTools = path.join(buildToolsRoot, pickNewest(buildToolsRoot, ''));
  const platformsRoot = path.join(sdk, 'platforms');
  const platform = path.join(platformsRoot, pickNewest(platformsRoot, 'android-'));
  const androidJar = path.join(platform, 'android.jar');
  const aapt2 = path.join(buildTools, `aapt2${EXE}`);
  const zipalign = path.join(buildTools, `zipalign${EXE}`);
  const d8Jar = path.join(buildTools, 'lib', 'd8.jar');
  const apksignerJar = path.join(buildTools, 'lib', 'apksigner.jar');
  for (const tool of [androidJar, aapt2, zipalign, d8Jar, apksignerJar]) {
    if (!fs.existsSync(tool)) throw new Error(`Missing Android tool: ${tool}`);
  }
  log(`SDK: ${sdk}`);
  log(`Build tools: ${path.basename(buildTools)}, platform: ${path.basename(platform)}`);
  const python = findPython();

  fs.rmSync(BUILD_DIR, { recursive: true, force: true });
  const genDir = path.join(BUILD_DIR, 'gen');
  const classesDir = path.join(BUILD_DIR, 'classes');
  const dexDir = path.join(BUILD_DIR, 'dex');
  const assetsDir = path.join(BUILD_DIR, 'assets');
  const wwwDir = path.join(assetsDir, 'www');
  for (const dir of [genDir, classesDir, dexDir, wwwDir]) fs.mkdirSync(dir, { recursive: true });

  // 1. Copy the built web app into assets/www.
  fs.cpSync(rendererDir, wwwDir, { recursive: true });

  // 2. Android WebView loads from file:///android_asset. Chromium treats file
  //    URLs as opaque origins, so allow file: explicitly in the CSP. Network is
  //    still blocked with connect-src 'none'.
  const htmlFile = path.join(wwwDir, 'index.html');
  const original = fs.readFileSync(htmlFile, 'utf8');
  const patched = original.replace(
    "default-src 'self'; script-src 'self' 'unsafe-eval'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'none';",
    "default-src 'self' file:; script-src 'self' 'unsafe-eval' file:; style-src 'self' 'unsafe-inline' file:; font-src 'self' data: file:; img-src 'self' data: file:; connect-src 'none';",
  );
  if (patched === original) throw new Error('Could not patch the Content-Security-Policy in index.html.');
  fs.writeFileSync(htmlFile, patched);
  log(`Copied web app (${walk(wwwDir).length} files) into assets/www`);

  // 3. Compile resources and link the base APK (manifest + resources + assets).
  const resZip = path.join(BUILD_DIR, 'res.zip');
  const unsignedApk = path.join(BUILD_DIR, 'app-unsigned.apk');
  run(aapt2, ['compile', '--dir', path.join(ANDROID_DIR, 'res'), '-o', resZip]);
  run(aapt2, [
    'link',
    '-o', unsignedApk,
    '-I', androidJar,
    '--manifest', path.join(ANDROID_DIR, 'AndroidManifest.xml'),
    '-R', resZip,
    '--java', genDir,
    '-A', assetsDir,
    '--min-sdk-version', MIN_SDK,
    '--target-sdk-version', TARGET_SDK,
    '--auto-add-overlay',
  ]);

  // 4. Compile Java sources.
  const rJava = path.join(genDir, 'com', 'orbitcalculator', 'app', 'R.java');
  const mainJava = path.join(ANDROID_DIR, 'src', 'com', 'orbitcalculator', 'app', 'MainActivity.java');
  run('javac', [
    '--release', '8',
    '-encoding', 'UTF-8',
    '-classpath', androidJar,
    '-d', classesDir,
    rJava,
    mainJava,
  ]);

  // 5. Convert class files to classes.dex.
  const classFiles = walk(classesDir)
    .filter((file) => file.endsWith('.class'))
    .map((file) => path.join(classesDir, file));
  run('java', [
    '-Xmx1g',
    '-cp', d8Jar,
    'com.android.tools.r8.D8',
    '--release',
    '--lib', androidJar,
    '--min-api', MIN_SDK,
    '--output', dexDir,
    ...classFiles,
  ]);

  // 6. Add classes.dex to the APK, align, sign, verify.
  const withDexApk = path.join(BUILD_DIR, 'app-with-dex.apk');
  run(python, [path.join(ROOT, 'scripts', 'add-dex-to-apk.py'), unsignedApk, withDexApk, path.join(dexDir, 'classes.dex')]);

  const alignedApk = path.join(BUILD_DIR, 'app-aligned.apk');
  run(zipalign, ['-f', '-p', '4', withDexApk, alignedApk]);

  if (!KEY_PASS) throw new Error('Set ORBIT_KEY_PASSWORD to sign the Android build.');
  if (!fs.existsSync(KEYSTORE)) {
    log('Keystore missing. Generating the open-source release key...');
    run('keytool', [
      '-genkeypair', '-v',
      '-keystore', KEYSTORE,
      '-alias', KEY_ALIAS,
      '-keyalg', 'RSA',
      '-keysize', '2048',
      '-validity', '10000',
      '-storetype', 'PKCS12',
      '-storepass', KEY_PASS,
      '-keypass', KEY_PASS,
      '-dname', 'CN=Orbit Calculator, OU=Open Source, O=Orbit Calculator, C=PH',
    ]);
  }

  const signedApk = path.join(BUILD_DIR, 'app-signed.apk');
  run('java', [
    '-jar', apksignerJar,
    'sign',
    '--ks', KEYSTORE,
    '--ks-key-alias', KEY_ALIAS,
    '--ks-pass', `pass:${KEY_PASS}`,
    '--key-pass', `pass:${KEY_PASS}`,
    '--out', signedApk,
    alignedApk,
  ]);
  run('java', ['-jar', apksignerJar, 'verify', '--verbose', '--print-certs', signedApk]);
  run(aapt2, ['dump', 'badging', signedApk]);

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  fs.copyFileSync(signedApk, OUT_APK);
  const sizeMb = (fs.statSync(OUT_APK).size / (1024 * 1024)).toFixed(2);
  log(`APK ready: ${OUT_APK} (${sizeMb} MB)`);
  fs.rmSync(BUILD_DIR, { recursive: true, force: true });
}

try {
  main();
} catch (error) {
  console.error(`[android] Build failed: ${error && error.message ? error.message : error}`);
  process.exit(1);
}
