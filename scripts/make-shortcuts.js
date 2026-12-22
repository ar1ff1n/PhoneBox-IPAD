'use strict';
// Creates the Windows shortcuts (npm run shortcuts):
//   PadBox (desktop + Start menu): scripts/padbox-app.ps1, the PC app
//   Connect iPad (desktop):        scripts/connect-ipad.js, hotspot on, then PadBox
const fs = require('fs');
const path = require('path');
const { execFileSync } = require('child_process');

if (process.platform !== 'win32') { console.log('Desktop shortcuts are for Windows. Run: npm run connect'); process.exit(0); }

const root = path.join(__dirname, '..');
const png = path.join(root, 'public', 'icon-180.png');
const ico = path.join(root, 'data', 'padbox.ico');

// An .ico can hold a PNG as-is (Windows Vista and later): 6-byte header + one 16-byte entry.
fs.mkdirSync(path.dirname(ico), { recursive: true });
const data = fs.readFileSync(png);
const head = Buffer.alloc(22);
head.writeUInt16LE(0, 0); head.writeUInt16LE(1, 2); head.writeUInt16LE(1, 4);
head.writeUInt8(180, 6); head.writeUInt8(180, 7);  // width, height
head.writeUInt16LE(1, 10); head.writeUInt16LE(32, 12); // planes, bits per pixel
head.writeUInt32LE(data.length, 14); head.writeUInt32LE(22, 18);
fs.writeFileSync(ico, Buffer.concat([head, data]));

// Values go in through environment variables, so paths with spaces or quotes are safe.
// PadBox: the PC app (tray + window). Connect iPad: hotspot on, then PadBox in a console.
const ps = `
$ErrorActionPreference = 'Stop'
$desk = [Environment]::GetFolderPath('Desktop')
$menu = [Environment]::GetFolderPath('Programs')
$sh = New-Object -ComObject WScript.Shell
$ps = $env:PB_PS
function Make($dir, $name, $target, $arguments, $style, $desc) {
  $lnk = Join-Path $dir $name
  $s = $sh.CreateShortcut($lnk)
  $s.TargetPath = $target
  $s.Arguments = $arguments
  $s.WorkingDirectory = $env:PB_ROOT
  $s.IconLocation = $env:PB_ICO + ',0'
  $s.WindowStyle = $style
  $s.Description = $desc
  $s.Save()
  $lnk
}
$app = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $env:PB_APP + '" -Node "' + $env:PB_NODE + '"'
Make $desk 'PadBox.lnk' $ps $app 7 'PadBox dashboard for this PC and the iPad'
Make $menu 'PadBox.lnk' $ps $app 7 'PadBox dashboard for this PC and the iPad'
Make $desk 'Connect iPad.lnk' $env:PB_NODE ('"' + $env:PB_SCRIPT + '"') 1 'Turn on the PC hotspot and start PadBox for the iPad'`;
const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
  env: Object.assign({}, process.env, {
    PB_NODE: process.execPath, PB_ROOT: root, PB_ICO: ico,
    PB_PS: path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe'),
    PB_APP: path.join(root, 'scripts', 'padbox-app.ps1'),
    PB_SCRIPT: path.join(root, 'scripts', 'connect-ipad.js')
  }),
  encoding: 'utf8'
}).trim();
for (const l of out.split(/\r?\n/)) console.log('Created: ' + l);
console.log('');
console.log('PadBox:       the dashboard in its own window, plus a tray icon by the clock.');
console.log('Connect iPad: turns on the hotspot for the iPad and starts PadBox.');
