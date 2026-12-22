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

const SERVICE_SCRIPT_XML = "for t in &quot;$@&quot;; do\n  q=$(/usr/bin/osascript -l JavaScript -e 'function run(a){return encodeURIComponent(a[0])}' &quot;$t&quot;)\n  /usr/bin/open &quot;desk://todo?text=$q&quot;\ndone";

// The "Add to Desk To-do" Quick Action: an Automator service that hands the
// selected text to Desk through a desk://todo link.
const SERVICE_INFO = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>NSServices</key>
	<array>
		<dict>
			<key>NSMenuItem</key>
			<dict><key>default</key><string>Add to Desk To-do</string></dict>
			<key>NSMessage</key>
			<string>runWorkflowAsService</string>
			<key>NSSendTypes</key>
			<array><string>public.utf8-plain-text</string></array>
		</dict>
	</array>
</dict>
</plist>
`;
const SERVICE_WORKFLOW = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
	<key>AMApplicationBuild</key><string>523</string>
	<key>AMApplicationVersion</key><string>2.10</string>
	<key>AMDocumentVersion</key><string>2</string>
	<key>actions</key>
	<array>
		<dict>
			<key>action</key>
			<dict>
				<key>AMAccepts</key>
				<dict>
					<key>Container</key><string>List</string>
					<key>Optional</key><true/>
					<key>Types</key><array><string>com.apple.cocoa.string</string></array>
				</dict>
				<key>AMActionVersion</key><string>2.0.3</string>
				<key>AMApplication</key><array><string>Automator</string></array>
				<key>AMParameterProperties</key>
				<dict>
					<key>COMMAND_STRING</key><dict/>
					<key>CheckedForUserDefaultShell</key><dict/>
					<key>inputMethod</key><dict/>
					<key>shell</key><dict/>
					<key>source</key><dict/>
				</dict>
				<key>AMProvides</key>
				<dict>
					<key>Container</key><string>List</string>
					<key>Types</key><array><string>com.apple.cocoa.string</string></array>
				</dict>
				<key>ActionBundlePath</key><string>/System/Library/Automator/Run Shell Script.action</string>
				<key>ActionName</key><string>Run Shell Script</string>
				<key>ActionParameters</key>
				<dict>
					<key>COMMAND_STRING</key>
					<string>__SCRIPT__</string>
					<key>CheckedForUserDefaultShell</key><true/>
					<key>inputMethod</key><integer>1</integer>
					<key>shell</key><string>/bin/zsh</string>
					<key>source</key><string></string>
				</dict>
				<key>BundleIdentifier</key><string>com.apple.RunShellScript</string>
				<key>CFBundleVersion</key><string>2.0.3</string>
				<key>CanShowSelectedItemsWhenRun</key><false/>
				<key>CanShowWhenRun</key><true/>
				<key>Category</key><array><string>AMCategoryUtilities</string></array>
				<key>Class Name</key><string>RunShellScriptAction</string>
				<key>InputUUID</key><string>0D6F1F4E-7C1B-4C35-9C3E-1A2B3C4D5E61</string>
				<key>Keywords</key><array><string>Shell</string><string>Script</string></array>
				<key>OutputUUID</key><string>0D6F1F4E-7C1B-4C35-9C3E-1A2B3C4D5E62</string>
				<key>UUID</key><string>0D6F1F4E-7C1B-4C35-9C3E-1A2B3C4D5E63</string>
				<key>UnlocalizedApplications</key><array><string>Automator</string></array>
				<key>arguments</key>
				<dict>
					<key>0</key>
					<dict>
						<key>default value</key><integer>0</integer>
						<key>name</key><string>inputMethod</string>
						<key>required</key><string>0</string>
						<key>type</key><string>0</string>
						<key>uuid</key><string>0</string>
					</dict>
					<key>1</key>
					<dict>
						<key>default value</key><string></string>
						<key>name</key><string>source</string>
						<key>required</key><string>0</string>
						<key>type</key><string>0</string>
						<key>uuid</key><string>1</string>
					</dict>
					<key>2</key>
					<dict>
						<key>default value</key><false/>
						<key>name</key><string>CheckedForUserDefaultShell</string>
						<key>required</key><string>0</string>
						<key>type</key><string>0</string>
						<key>uuid</key><string>2</string>
					</dict>
					<key>3</key>
					<dict>
						<key>default value</key><string></string>
						<key>name</key><string>COMMAND_STRING</string>
						<key>required</key><string>0</string>
						<key>type</key><string>0</string>
						<key>uuid</key><string>3</string>
					</dict>
					<key>4</key>
					<dict>
						<key>default value</key><string>/bin/sh</string>
						<key>name</key><string>shell</string>
						<key>required</key><string>0</string>
						<key>type</key><string>0</string>
						<key>uuid</key><string>4</string>
					</dict>
				</dict>
				<key>isViewVisible</key><integer>1</integer>
				<key>location</key><string>309.000000:253.000000</string>
				<key>nibPath</key><string>/System/Library/Automator/Run Shell Script.action/Contents/Resources/Base.lproj/main.nib</string>
			</dict>
			<key>isViewVisible</key><integer>1</integer>
		</dict>
	</array>
	<key>connectors</key><dict/>
	<key>workflowMetaData</key>
	<dict>
		<key>applicationBundleIDsByPath</key><dict/>
		<key>applicationPaths</key><array/>
		<key>inputTypeIdentifier</key><string>com.apple.Automator.text</string>
		<key>outputTypeIdentifier</key><string>com.apple.Automator.nothing</string>
		<key>presentationMode</key><integer>11</integer>
		<key>processesInput</key><integer>0</integer>
		<key>serviceInputTypeIdentifier</key><string>com.apple.Automator.text</string>
		<key>serviceOutputTypeIdentifier</key><string>com.apple.Automator.nothing</string>
		<key>serviceProcessesInput</key><integer>0</integer>
		<key>systemImageName</key><string>NSActionTemplate</string>
		<key>useAutomaticInputType</key><integer>0</integer>
		<key>workflowTypeIdentifier</key><string>com.apple.Automator.servicesMenu</string>
	</dict>
</dict>
</plist>
`.replace('__SCRIPT__', SERVICE_SCRIPT_XML);

if (process.platform !== 'darwin') { console.error('This only works on a Mac.'); process.exit(1); }

const here = path.resolve(__dirname, '..');
const run = (cmd, args, opts = {}) => execFileSync(cmd, args, { stdio: 'pipe', ...opts });
const src = path.join(here, 'node_modules', 'electron', 'dist', 'Electron.app');
const electronDir = path.join(here, 'node_modules', 'electron');
if (!fs.existsSync(electronDir)) { console.error('Run "npm install" in the desk folder first.'); process.exit(1); }

// Check this Mac can run it before touching the Desk that's installed now.
const macOS = run('sw_vers', ['-productVersion']).toString().trim();
if (parseInt(macOS, 10) < 13) { console.error(`Desk now needs macOS 13 or later, and this Mac has ${macOS}. Your current Desk hasn't been changed.`); process.exit(1); }

// Electron no longer downloads its app during "npm install", so fetch it here.
const wantElectron = require(path.join(electronDir, 'package.json')).version;
const haveElectron = () => { try { return fs.readFileSync(path.join(electronDir, 'dist', 'version'), 'utf8').trim().replace(/^v/, ''); } catch { return ''; } };
if (haveElectron() !== wantElectron || !fs.existsSync(src)) {
  const [major, minor] = process.versions.node.split('.').map(Number);
  if (major < 22 || (major === 22 && minor < 12)) {
    console.error(`Desk's update needs Node 22.12 or later, and you have ${process.versions.node}. Get the current one from https://nodejs.org, then run this again. Your current Desk hasn't been changed.`);
    process.exit(1);
  }
  console.log(`Downloading Electron ${wantElectron}…`);
  try { run(process.execPath, [path.join(electronDir, 'install.js')], { stdio: 'inherit' }); } catch { /* checked below */ }
  if (haveElectron() !== wantElectron || !fs.existsSync(src)) { console.error('Couldn\'t download Electron. Check your connection and run this again. Your current Desk hasn\'t been changed.'); process.exit(1); }
}

// /Applications if we can write there, otherwise ~/Applications.
let appsDir = '/Applications';
try { fs.accessSync(appsDir, fs.constants.W_OK); } catch { appsDir = path.join(os.homedir(), 'Applications'); fs.mkdirSync(appsDir, { recursive: true }); }
const dest = path.join(appsDir, 'Desk.app');

// Quit a running copy first.
if (fs.existsSync(dest)) { try { run('osascript', ['-e', `tell application "${dest}" to quit`]); } catch {} }

// What macOS checks its approvals against, to compare with the new copy below.
const requirement = () => { try { return run('codesign', ['-d', '-r-', dest]).toString().split('\n').find((l) => l.includes('=>'))?.trim() || ''; } catch { return ''; } };
const wasSigned = fs.existsSync(dest) ? requirement() : '';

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
set('NSMicrophoneUsageDescription', 'Desk uses your microphone for Teams, Zoom and Meet calls you join inside Desk.');
set('NSAudioCaptureUsageDescription', 'Desk uses this to share your Mac\'s sound when you share your screen on a call.');
set('NSCameraUsageDescription', 'Desk uses your camera for Teams, Zoom and Meet calls you join inside Desk.');
// desk:// links, used by the "Add to Desk To-do" Quick Action below.
run('plutil', ['-replace', 'CFBundleURLTypes', '-json', JSON.stringify([{ CFBundleURLName: 'Desk', CFBundleURLSchemes: ['desk'] }]), plist]);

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
// A throwaway ("ad hoc") signature changes with every install, and macOS
// then treats Desk as a new app and asks for Accessibility and the rest
// again. So Desk makes its own signing certificate once, keeps it in your
// login keychain, and signs every install with it.
const IDENTITY = 'Desk Local Signing';
function signingIdentity() {
  const has = () => { try { return run('security', ['find-identity', '-p', 'codesigning']).toString().includes(IDENTITY); } catch { return false; } };
  if (has()) return IDENTITY;
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'desk-sign-'));
  try {
    const conf = path.join(tmp, 'c.cnf');
    fs.writeFileSync(conf, `[req]
distinguished_name=dn
x509_extensions=ext
prompt=no
[dn]
CN=${IDENTITY}
[ext]
basicConstraints=critical,CA:false
keyUsage=critical,digitalSignature
extendedKeyUsage=critical,codeSigning
`);
    const ossl = fs.existsSync('/usr/bin/openssl') ? '/usr/bin/openssl' : 'openssl';   // macOS's own, whose files Keychain can read
    run(ossl, ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '3650', '-config', conf,
      '-keyout', path.join(tmp, 'k.pem'), '-out', path.join(tmp, 'c.pem')]);
    run(ossl, ['pkcs12', '-export', '-inkey', path.join(tmp, 'k.pem'), '-in', path.join(tmp, 'c.pem'),
      '-out', path.join(tmp, 'd.p12'), '-passout', 'pass:desk', '-name', IDENTITY]);
    run('security', ['import', path.join(tmp, 'd.p12'), '-k', path.join(os.homedir(), 'Library', 'Keychains', 'login.keychain-db'),
      '-P', 'desk', '-T', '/usr/bin/codesign']);
    return has() ? IDENTITY : null;
  } catch (e) {
    console.warn('Couldn\'t make a signing certificate, so macOS may ask for permissions again after updates:', e.message);
    return null;
  } finally { fs.rmSync(tmp, { recursive: true, force: true }); }
}
const identity = signingIdentity();
try {
  run('codesign', ['--force', '--deep', '--sign', identity || '-', dest]);
} catch (e) {
  console.warn('Signing with the Desk certificate failed, using a one-off signature instead:', e.message);
  run('codesign', ['--force', '--deep', '--sign', '-', dest]);
}
const nowSigned = requirement();
if (nowSigned.includes('certificate')) console.log('Signed with your Desk certificate, so permissions stick across updates.');
if (wasSigned && nowSigned && wasSigned !== nowSigned) {
  // Approvals given to the old signature look switched on but don't count, so clear them.
  for (const service of ['Accessibility', 'AppleEvents']) { try { run('/usr/bin/tccutil', ['reset', service, 'app.desk.mac']); } catch {} }
  console.log('Desk\'s signature changed, so macOS will ask you to approve moving windows once more.');
}
try { run('touch', [dest]); run('/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister', ['-f', dest]); } catch {}

// "Add to Desk To-do" in every app's right-click > Services menu.
try {
  const wf = path.join(os.homedir(), 'Library', 'Services', 'Add to Desk To-do.workflow');
  fs.rmSync(wf, { recursive: true, force: true });
  fs.mkdirSync(path.join(wf, 'Contents'), { recursive: true });
  fs.writeFileSync(path.join(wf, 'Contents', 'Info.plist'), SERVICE_INFO);
  fs.writeFileSync(path.join(wf, 'Contents', 'document.wflow'), SERVICE_WORKFLOW);
  try { run('/System/Library/CoreServices/pbs', ['-flush']); } catch {}
  try { run('/System/Library/CoreServices/pbs', ['-update']); } catch {}
} catch (e) { console.warn('Couldn\'t add the Services menu item:', e.message); }

console.log(`Done. Opening Desk…

  Desk is now in ${appsDir}. Open it any time with Spotlight (⌘Space, type Desk),
  or right-click its Dock icon > Options > Keep in Dock.
  It opens when you log in. Switch that off in the Desk menu > Open at Login.
  Updates: git pull, then quit Desk (⌘Q) and open it again. No need to rerun this.
  In any app: select text, right-click > Services > Add to Desk To-do.
`);
run('open', [dest]);
