#!/usr/bin/env node
/**
 * Configures and validates the generated Capacitor Android project so that:
 * 1. AndroidManifest.xml declares RECORD_AUDIO, MODIFY_AUDIO_SETTINGS, CAMERA,
 *    legacy storage permissions (Android <= 10), requestLegacyExternalStorage,
 *    optional hardware features, and Android 11+ <queries> for Speech Recognition,
 *    TTS, Share, and Browser intents.
 * 2. res/xml/file_paths.xml covers cache, files, external-files, and external roots
 *    so FileProvider sharing works reliably for Excel, PDF, Word, PNG, CSV, and JSON.
 * 3. NativeVoicePlugin.java, NativeFileExportPlugin.java, and MainActivity.java are
 *    installed into the app package and registered before super.onCreate().
 * 4. capacitor.plugins.json and capacitor.settings.gradle (when present) are verified
 *    to include @capacitor/filesystem, @capacitor/share, and @capacitor/browser.
 */

import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const androidDir = process.env.ANDROID_PROJECT_DIR
  ? path.resolve(rootDir, process.env.ANDROID_PROJECT_DIR)
  : path.join(rootDir, 'android');

const capConfigPath = path.join(rootDir, 'capacitor.config.json');
let appId = 'com.magex.readings';
if (fs.existsSync(capConfigPath)) {
  try {
    const cfg = JSON.parse(fs.readFileSync(capConfigPath, 'utf8'));
    if (typeof cfg.appId === 'string' && cfg.appId.trim()) {
      appId = cfg.appId.trim();
    }
  } catch (err) {
    console.warn('[configure-android] Could not parse capacitor.config.json:', err.message);
  }
}

const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
if (!fs.existsSync(manifestPath)) {
  console.error(`[configure-android] ERROR: AndroidManifest.xml not found at ${manifestPath}`);
  process.exit(1);
}

let manifest = fs.readFileSync(manifestPath, 'utf8');

// Enable requestLegacyExternalStorage="true" on <application> for Android 10 compatibility
if (!manifest.includes('android:requestLegacyExternalStorage')) {
  manifest = manifest.replace(
    /<application\b/,
    '<application\n        android:requestLegacyExternalStorage="true"'
  );
}

const requiredPermissionTags = [
  {
    key: 'android.permission.INTERNET',
    xml: '    <uses-permission android:name="android.permission.INTERNET" />',
  },
  {
    key: 'android.permission.ACCESS_NETWORK_STATE',
    xml: '    <uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />',
  },
  {
    key: 'android.permission.RECORD_AUDIO',
    xml: '    <uses-permission android:name="android.permission.RECORD_AUDIO" />',
  },
  {
    key: 'android.permission.MODIFY_AUDIO_SETTINGS',
    xml: '    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />',
  },
  {
    key: 'android.permission.CAMERA',
    xml: '    <uses-permission android:name="android.permission.CAMERA" />',
  },
  {
    key: 'android.permission.READ_EXTERNAL_STORAGE',
    xml: '    <uses-permission android:name="android.permission.READ_EXTERNAL_STORAGE" android:maxSdkVersion="32" />',
  },
  {
    key: 'android.permission.WRITE_EXTERNAL_STORAGE',
    xml: '    <uses-permission android:name="android.permission.WRITE_EXTERNAL_STORAGE" android:maxSdkVersion="29" />',
  },
];

const requiredFeatures = [
  'android.hardware.microphone',
  'android.hardware.camera',
];

const linesToInject = [];

for (const perm of requiredPermissionTags) {
  if (!manifest.includes(perm.key)) {
    linesToInject.push(perm.xml);
  }
}

for (const feature of requiredFeatures) {
  if (!manifest.includes(feature)) {
    linesToInject.push(
      `    <uses-feature android:name="${feature}" android:required="false" />`
    );
  }
}

if (linesToInject.length > 0) {
  manifest = manifest.replace(
    /<\/manifest>/,
    `\n    <!-- Permissions & optional hardware features for Voice Notes, Camera & File Exports -->\n${linesToInject.join('\n')}\n</manifest>`
  );
}

// Android 11+ (API 30+) package visibility <queries> for SpeechRecognizer, TTS, Share & Browser
const queryIntents = [
  {
    key: 'android.speech.RecognitionService',
    xml: `        <intent>\n            <action android:name="android.speech.RecognitionService" />\n        </intent>`,
  },
  {
    key: 'android.intent.action.TTS_SERVICE',
    xml: `        <intent>\n            <action android:name="android.intent.action.TTS_SERVICE" />\n        </intent>`,
  },
  {
    key: 'android.intent.action.SEND',
    xml: `        <intent>\n            <action android:name="android.intent.action.SEND" />\n            <data android:mimeType="*/*" />\n        </intent>`,
  },
  {
    key: 'android.intent.action.VIEW',
    xml: `        <intent>\n            <action android:name="android.intent.action.VIEW" />\n            <data android:scheme="https" />\n        </intent>`,
  },
];

const missingQueryIntents = queryIntents
  .filter((q) => !manifest.includes(q.key))
  .map((q) => q.xml);

if (missingQueryIntents.length > 0) {
  if (/<queries>[\s\S]*?<\/queries>/.test(manifest)) {
    manifest = manifest.replace(
      /<\/queries>/,
      `${missingQueryIntents.join('\n')}\n    </queries>`
    );
  } else {
    manifest = manifest.replace(
      /<\/manifest>/,
      `\n    <queries>\n${missingQueryIntents.join('\n')}\n    </queries>\n</manifest>`
    );
  }
}

fs.writeFileSync(manifestPath, manifest, 'utf8');
console.log(`[configure-android] Updated ${manifestPath}`);

// Ensure res/xml/file_paths.xml covers all roots needed by FileProvider (Share & NativeFileExport)
const filePathsXmlDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'xml');
fs.mkdirSync(filePathsXmlDir, { recursive: true });
const filePathsXmlPath = path.join(filePathsXmlDir, 'file_paths.xml');
const canonicalFilePathsXml = `<?xml version="1.0" encoding="utf-8"?>
<paths xmlns:android="http://schemas.android.com/apk/res/android">
    <external-path name="my_images" path="." />
    <external-files-path name="my_external_files" path="." />
    <external-cache-path name="my_external_cache" path="." />
    <cache-path name="my_cache_images" path="." />
    <files-path name="my_files" path="." />
</paths>
`;
fs.writeFileSync(filePathsXmlPath, canonicalFilePathsXml, 'utf8');
console.log(`[configure-android] Updated ${filePathsXmlPath}`);

// Install native Java files into android/app/src/main/java/<appId-path>/
const packageSegments = appId.split('.').filter(Boolean);
const javaTargetDir = path.join(androidDir, 'app', 'src', 'main', 'java', ...packageSegments);
fs.mkdirSync(javaTargetDir, { recursive: true });

const nativeSrcDir = path.join(rootDir, 'android-native');
const javaFiles = [
  'NativeVoicePlugin.java',
  'NativeFileExportPlugin.java',
  'MainActivity.java',
];

for (const fileName of javaFiles) {
  const srcPath = path.join(nativeSrcDir, fileName);
  if (!fs.existsSync(srcPath)) {
    console.error(`[configure-android] ERROR: Missing native source file ${srcPath}`);
    process.exit(1);
  }
  let code = fs.readFileSync(srcPath, 'utf8');
  code = code.replace(/^package\s+[\w.]+;/m, `package ${appId};`);
  const dstPath = path.join(javaTargetDir, fileName);
  fs.writeFileSync(dstPath, code, 'utf8');
  console.log(`[configure-android] Installed ${dstPath}`);
}

// Verification checks so CI never produces an APK missing plugins or permissions
const verifiedManifest = fs.readFileSync(manifestPath, 'utf8');
const mainActivityCode = fs.readFileSync(path.join(javaTargetDir, 'MainActivity.java'), 'utf8');
const filePathsContent = fs.readFileSync(filePathsXmlPath, 'utf8');

const checks = [
  ['RECORD_AUDIO permission', verifiedManifest.includes('android.permission.RECORD_AUDIO')],
  ['MODIFY_AUDIO_SETTINGS permission', verifiedManifest.includes('android.permission.MODIFY_AUDIO_SETTINGS')],
  ['CAMERA permission', verifiedManifest.includes('android.permission.CAMERA')],
  ['WRITE_EXTERNAL_STORAGE (maxSdk 29)', verifiedManifest.includes('android.permission.WRITE_EXTERNAL_STORAGE')],
  ['requestLegacyExternalStorage', verifiedManifest.includes('android:requestLegacyExternalStorage="true"')],
  ['RecognitionService query', verifiedManifest.includes('android.speech.RecognitionService')],
  ['FileProvider cache-path', filePathsContent.includes('<cache-path')],
  ['NativeVoicePlugin.java', fs.existsSync(path.join(javaTargetDir, 'NativeVoicePlugin.java'))],
  ['NativeFileExportPlugin.java', fs.existsSync(path.join(javaTargetDir, 'NativeFileExportPlugin.java'))],
  ['MainActivity registers NativeVoicePlugin', mainActivityCode.includes('registerPlugin(NativeVoicePlugin.class)')],
  ['MainActivity registers NativeFileExportPlugin', mainActivityCode.includes('registerPlugin(NativeFileExportPlugin.class)')],
];

// When running on a real synced Capacitor Android project, verify all official plugins synced properly
const capPluginsJsonPath = path.join(
  androidDir,
  'app',
  'src',
  'main',
  'assets',
  'capacitor.plugins.json'
);
if (fs.existsSync(capPluginsJsonPath)) {
  const pluginsJson = fs.readFileSync(capPluginsJsonPath, 'utf8');
  checks.push(
    ['capacitor.plugins.json includes @capacitor/filesystem', pluginsJson.includes('@capacitor/filesystem')],
    ['capacitor.plugins.json includes @capacitor/share', pluginsJson.includes('@capacitor/share')],
    ['capacitor.plugins.json includes @capacitor/browser', pluginsJson.includes('@capacitor/browser')]
  );
}

const capSettingsGradlePath = path.join(androidDir, 'capacitor.settings.gradle');
if (fs.existsSync(capSettingsGradlePath)) {
  const settingsGradle = fs.readFileSync(capSettingsGradlePath, 'utf8');
  checks.push(
    ['capacitor.settings.gradle includes capacitor-filesystem', settingsGradle.includes('capacitor-filesystem')],
    ['capacitor.settings.gradle includes capacitor-share', settingsGradle.includes('capacitor-share')],
    ['capacitor.settings.gradle includes capacitor-browser', settingsGradle.includes('capacitor-browser')]
  );
}

let failed = false;
for (const [label, ok] of checks) {
  if (!ok) {
    console.error(`[configure-android] VERIFICATION FAILED: ${label}`);
    failed = true;
  } else {
    console.log(`[configure-android] Verified: ${label}`);
  }
}

if (failed) {
  process.exit(1);
}
console.log('[configure-android] All Android permissions, FileProvider paths, and Capacitor plugins verified successfully.');
