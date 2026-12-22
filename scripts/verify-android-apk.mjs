#!/usr/bin/env node
/**
 * Post-build Android APK binary inspector.
 * Inspects the compiled .apk archive right after Gradle finishes so GitHub Actions
 * can NEVER publish a broken APK missing Capacitor plugins, native classes, or permissions.
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const apkPath = process.argv[2];
if (!apkPath || !fs.existsSync(apkPath)) {
  console.error(`[verify-apk] ERROR: APK file not found: ${apkPath || '(no path given)'}`);
  process.exit(1);
}

const failures = [];
function check(label, ok, detail = '') {
  if (ok) {
    console.log(`[verify-apk] PASS: ${label}`);
  } else {
    const msg = detail ? `${label} (${detail})` : label;
    failures.push(msg);
    console.error(`[verify-apk] FAIL: ${msg}`);
  }
}

console.log(`[verify-apk] Inspecting APK: ${apkPath}`);

// 1. List APK ZIP entries
const zipListing = execFileSync('unzip', ['-Z1', apkPath], {
  encoding: 'utf8',
  maxBuffer: 20 * 1024 * 1024,
});
const entries = new Set(
  zipListing
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean)
);

check('APK contains AndroidManifest.xml', entries.has('AndroidManifest.xml'));
check('APK contains web bundle assets/public/index.html', entries.has('assets/public/index.html'));
check(
  'APK contains assets/capacitor.plugins.json',
  entries.has('assets/capacitor.plugins.json')
);
check(
  'APK contains compiled DEX bytecode',
  Array.from(entries).some((e) => /^classes\d*\.dex$/.test(e))
);

// 2. Inspect assets/capacitor.plugins.json inside APK
if (entries.has('assets/capacitor.plugins.json')) {
  const pluginsRaw = execFileSync('unzip', ['-p', apkPath, 'assets/capacitor.plugins.json'], {
    encoding: 'utf8',
  });
  check(
    'APK capacitor.plugins.json includes @capacitor/filesystem',
    pluginsRaw.includes('@capacitor/filesystem')
  );
  check(
    'APK capacitor.plugins.json includes @capacitor/share',
    pluginsRaw.includes('@capacitor/share')
  );
  check(
    'APK capacitor.plugins.json includes @capacitor/browser',
    pluginsRaw.includes('@capacitor/browser')
  );
}

// 3. Verify compiled DEX files inside APK contain all required native & Capacitor plugin classes
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'verify-apk-'));
try {
  const dexEntries = Array.from(entries).filter((e) => /^classes\d*\.dex$/.test(e));
  let allDexLatin1 = '';
  for (const dexName of dexEntries) {
    const buf = execFileSync('unzip', ['-p', apkPath, dexName], {
      maxBuffer: 100 * 1024 * 1024,
    });
    allDexLatin1 += buf.toString('latin1');
  }

  const requiredDexSymbols = [
    ['NativeVoicePlugin compiled in APK DEX', 'NativeVoicePlugin'],
    ['NativeFileExportPlugin compiled in APK DEX', 'NativeFileExportPlugin'],
    ['FilesystemPlugin compiled in APK DEX', 'FilesystemPlugin'],
    ['SharePlugin compiled in APK DEX', 'SharePlugin'],
    ['BrowserPlugin compiled in APK DEX', 'BrowserPlugin'],
  ];
  for (const [label, symbol] of requiredDexSymbols) {
    check(label, allDexLatin1.includes(symbol), `Missing symbol ${symbol}`);
  }

  // 4. Verify AndroidManifest.xml permissions using aapt2 (from Android SDK on CI) if available
  const sdkRoot = process.env.ANDROID_HOME || process.env.ANDROID_SDK_ROOT || '';
  let aapt2Path = '';
  if (sdkRoot && fs.existsSync(path.join(sdkRoot, 'build-tools'))) {
    const versions = fs
      .readdirSync(path.join(sdkRoot, 'build-tools'))
      .sort()
      .reverse();
    for (const v of versions) {
      const candidate = path.join(sdkRoot, 'build-tools', v, 'aapt2');
      if (fs.existsSync(candidate)) {
        aapt2Path = candidate;
        break;
      }
    }
  }

  if (aapt2Path) {
    const permsOut = execFileSync(aapt2Path, ['dump', 'permissions', apkPath], {
      encoding: 'utf8',
    });
    check(
      'APK manifest declares RECORD_AUDIO permission',
      permsOut.includes('android.permission.RECORD_AUDIO')
    );
    check(
      'APK manifest declares CAMERA permission',
      permsOut.includes('android.permission.CAMERA')
    );
    check(
      'APK manifest declares INTERNET permission',
      permsOut.includes('android.permission.INTERNET')
    );
  } else {
    // Fallback: inspect raw binary AndroidManifest.xml UTF-16LE / UTF-8 strings
    const manifestBuf = execFileSync('unzip', ['-p', apkPath, 'AndroidManifest.xml'], {
      maxBuffer: 5 * 1024 * 1024,
    });
    const manifestUtf16 = manifestBuf.toString('utf16le');
    const manifestUtf8 = manifestBuf.toString('utf8');
    const hasStr = (s) => manifestUtf16.includes(s) || manifestUtf8.includes(s);
    check('APK manifest declares RECORD_AUDIO permission', hasStr('RECORD_AUDIO'));
    check('APK manifest declares CAMERA permission', hasStr('CAMERA'));
    check('APK manifest declares INTERNET permission', hasStr('INTERNET'));
  }
} finally {
  fs.rmSync(tmpDir, { recursive: true, force: true });
}

if (failures.length > 0) {
  console.error(`\n[verify-apk] BLOCKED RELEASE: ${failures.length} APK check(s) failed.`);
  process.exit(1);
}

console.log('\n[verify-apk] APK binary verified — all Capacitor plugins, native bridges & permissions present.');
