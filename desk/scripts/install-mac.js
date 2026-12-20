#!/usr/bin/env node
// Makes Desk.app in your Applications folder, so you can open Desk from
// Spotlight, Launchpad or the Dock instead of Terminal.
//
// Desk.app is a thin wrapper: it runs the code in this folder. After a
// `git pull`, just quit and reopen Desk. Run this again only if you move
// this folder or the Electron version changes.
'use strict';
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

if (process.platform !== 'darwin') { console.error('This only works on a Mac.'); process.exit(1); }

const here = path.resolve(__dirname, '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'pipe', ...opts });
const src = path.join(here, 'node_modules', 'electron', 'dist', 'Electron.app');
if (!fs.existsSync(src)) { console.error('Run "npm install" in the desk folder first.'); process.exit(1); }

// /Applications if we can write there, otherwise ~/Applications.
let appsDir = '/Applications';
try { fs.accessSync(appsDir, fs.constants.W_OK); } catch { appsDir = path.join(os.homedir(), 'Applications'); fs.mkdirSync(appsDir, { recursive: true }); }
const dest = path.join(appsDir, 'Desk.app');

// Quit a running copy first.
if (fs.existsSync(dest)) { try { run('osascript', ['-e', `tell application "${dest}" to quit`]); } catch {} }

console.log(`Making ${dest}…`);
fs.rmSync(dest, { recursive: true, force: true });
run('ditto', [src, dest]);                         // ditto keeps the framework symlinks intact

// The app's own code: a few lines that start Desk from this folder.
const pkg = require(path.join(here, 'package.json'));
const appDir = path.join(dest, 'Contents', 'Resources', 'app');
fs.mkdirSync(appDir, { recursive: true });
fs.writeFileSync(path.join(appDir, 'package.json'), JSON.stringify({
  name: pkg.name, productName: pkg.productName, version: pkg.version, main: 'main.js', private: true,
}, null, 2));
fs.writeFileSync(path.join(appDir, 'main.js'), `// Made by scripts/install-mac.js. Runs Desk from your mcp_server folder.
const fs = require('fs');
process.env.DESK_APP = '1';
const main = ${JSON.stringify(path.join(here, 'main.js'))};
if (fs.existsSync(main)) require(main);
else {
  const { app, dialog } = require('electron');
  app.whenReady().then(() => {
    dialog.showErrorBox('Desk', 'Desk can\\'t find its folder at ' + main + '. If you moved it, open Terminal in the new desk folder and run: npm run install-app');
    app.quit();
  });
}
`);

// Name, identity and icon.
const plist = path.join(dest, 'Contents', 'Info.plist');
const set = (key, value) => run('plutil', ['-replace', key, '-string', value, plist]);
set('CFBundleName', 'Desk');
set('CFBundleDisplayName', 'Desk');
set('CFBundleIdentifier', 'app.desk.mac');
set('CFBundleIconFile', 'desk.icns');
set('CFBundleShortVersionString', pkg.version);
set('NSLocationUsageDescription', 'Desk shows the weather where you are.');
set('NSLocationWhenInUseUsageDescription', 'Desk shows the weather where you are.');

const iconset = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-')) + '/desk.iconset';
fs.mkdirSync(iconset);
const png = path.join(here, 'build', 'icon.png');
for (const s of [16, 32, 128, 256, 512]) {
  run('sips', ['-z', String(s), String(s), png, '--out', path.join(iconset, `icon_${s}x${s}.png`)]);
  run('sips', ['-z', String(s * 2), String(s * 2), png, '--out', path.join(iconset, `icon_${s}x${s}@2x.png`)]);
}
run('iconutil', ['-c', 'icns', iconset, '-o', path.join(dest, 'Contents', 'Resources', 'desk.icns')]);
fs.rmSync(path.dirname(iconset), { recursive: true, force: true });

// Sign it for this Mac only, so macOS runs it and remembers its permissions.
run('codesign', ['--force', '--deep', '--sign', '-', dest]);
try { run('touch', [dest]); run('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', dest]); } catch {}

console.log(`Done. Opening Desk…

  Desk is now in ${appsDir}. Open it any time with Spotlight (⌘Space, type Desk),
  or right-click its Dock icon > Options > Keep in Dock.
  It opens when you log in. Switch that off in the Desk menu > Open at Login.
  Updates: git pull, then quit Desk (⌘Q) and open it again. No need to rerun this.
`);
run('open', [dest]);
