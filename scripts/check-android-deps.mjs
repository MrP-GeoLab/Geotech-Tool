#!/usr/bin/env node
/**
 * Pre-build Android readiness & regression guard.
 * Ensures Capacitor plugins, native Java bridges, export routing, and CI workflow
 * can NEVER drift or omit required Android plugins/permissions again.
 */

import fs from 'node:fs';
import path from 'node:path';

const rootDir = process.cwd();
const failures = [];
const passes = [];

function check(label, condition, fixHint = '') {
  if (condition) {
    passes.push(label);
    console.log(`[android-guard] PASS: ${label}`);
  } else {
    const msg = fixHint ? `${label} — ${fixHint}` : label;
    failures.push(msg);
    console.error(`[android-guard] FAIL: ${msg}`);
  }
}

// 1. Verify package.json declares all required Capacitor plugins on the same major version
const pkgPath = path.join(rootDir, 'package.json');
const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
const deps = { ...(pkg.dependencies || {}) };
const requiredCapPkgs = [
  '@capacitor/core',
  '@capacitor/filesystem',
  '@capacitor/share',
  '@capacitor/browser',
];

const majors = new Set();
for (const name of requiredCapPkgs) {
  const ver = deps[name];
  check(
    `package.json dependencies includes ${name}`,
    typeof ver === 'string' && ver.length > 0,
    `Run npm install ${name}`
  );
  if (typeof ver === 'string') {
    const m = ver.match(/\d+/);
    if (m) majors.add(m[0]);
  }
}
check(
  'All @capacitor/* dependencies share the same major version',
  majors.size === 1,
  `Found mismatched majors: ${Array.from(majors).join(', ')}`
);

// 2. Verify capacitor.config.json uses HTTPS androidScheme
const capCfgPath = path.join(rootDir, 'capacitor.config.json');
const capCfg = JSON.parse(fs.readFileSync(capCfgPath, 'utf8'));
check(
  'capacitor.config.json sets server.androidScheme = "https"',
  capCfg?.server?.androidScheme === 'https',
  'Set "server": { "androidScheme": "https" } in capacitor.config.json'
);

// 3. Verify native Android Java plugins & MainActivity registration
const mainActivityPath = path.join(rootDir, 'android-native', 'MainActivity.java');
const voicePluginPath = path.join(rootDir, 'android-native', 'NativeVoicePlugin.java');
const exportPluginPath = path.join(rootDir, 'android-native', 'NativeFileExportPlugin.java');

check('android-native/MainActivity.java exists', fs.existsSync(mainActivityPath));
check('android-native/NativeVoicePlugin.java exists', fs.existsSync(voicePluginPath));
check('android-native/NativeFileExportPlugin.java exists', fs.existsSync(exportPluginPath));

if (fs.existsSync(mainActivityPath)) {
  const mainSrc = fs.readFileSync(mainActivityPath, 'utf8');
  const voiceIdx = mainSrc.indexOf('registerPlugin(NativeVoicePlugin.class)');
  const exportIdx = mainSrc.indexOf('registerPlugin(NativeFileExportPlugin.class)');
  const superIdx = mainSrc.indexOf('super.onCreate(savedInstanceState)');
  check(
    'MainActivity registers NativeVoicePlugin before super.onCreate()',
    voiceIdx >= 0 && superIdx > voiceIdx
  );
  check(
    'MainActivity registers NativeFileExportPlugin before super.onCreate()',
    exportIdx >= 0 && superIdx > exportIdx
  );
}

// 4. Verify GitHub Actions Android workflow enforces safeguards and never uses --no-save for plugins
const workflowPath = path.join(rootDir, '.github', 'workflows', 'build-android.yml');
if (fs.existsSync(workflowPath)) {
  const wf = fs.readFileSync(workflowPath, 'utf8');
  check(
    'build-android.yml does not use --no-save with @capacitor plugins',
    !/--no-save[^\n]*@capacitor/.test(wf),
    'Remove --no-save so npx cap sync android always discovers plugins'
  );
  check(
    'build-android.yml runs scripts/check-android-deps.mjs',
    wf.includes('scripts/check-android-deps.mjs')
  );
  check(
    'build-android.yml runs scripts/configure-android.mjs',
    wf.includes('scripts/configure-android.mjs')
  );
  check(
    'build-android.yml runs scripts/verify-android-apk.mjs',
    wf.includes('scripts/verify-android-apk.mjs')
  );
}

// 5. Verify no component in src/ bypasses saveOrShareFile with raw a.download
function walkSrc(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkSrc(full, out);
    } else if (/\.(ts|tsx)$/.test(entry.name)) {
      out.push(full);
    }
  }
  return out;
}

const rawDownloadViolations = [];
const srcFiles = walkSrc(path.join(rootDir, 'src'));
for (const file of srcFiles) {
  const rel = path.relative(rootDir, file).replace(/\\/g, '/');
  if (rel === 'src/utils/fileExport.ts') continue;
  const content = fs.readFileSync(file, 'utf8');
  if (/\.download\s*=/.test(content)) {
    rawDownloadViolations.push(rel);
  }
}
check(
  'All file exports route through saveOrShareFile (no raw .download = outside fileExport.ts)',
  rawDownloadViolations.length === 0,
  `Route these files through saveOrShareFile: ${rawDownloadViolations.join(', ')}`
);

if (failures.length > 0) {
  console.error(`\n[android-guard] ${failures.length} check(s) failed.`);
  process.exit(1);
}

console.log(`\n[android-guard] All ${passes.length} Android readiness checks passed.`);
