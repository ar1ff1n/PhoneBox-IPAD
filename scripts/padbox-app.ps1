# PadBox for the PC: runs the agent with no console window, opens the dashboard in
# its own app window, and keeps a tray icon by the clock (open, hotspot, iPad address,
# start with Windows, quit). Started by the PadBox shortcut (npm run shortcuts).
param([string]$Node = '', [switch]$NoWindow)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$data = Join-Path $root 'data'
New-Item -ItemType Directory -Force $data | Out-Null
$logFile = Join-Path $data 'padbox.log'
$errFile = Join-Path $data 'padbox-error.log'

Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()

function Show-Error($msg) {
    [System.Windows.Forms.MessageBox]::Show($msg, 'PadBox', 'OK', 'Error') | Out-Null
}

# ------------------------------------------------------------------ config & agent
function Get-Config {
    $f = Join-Path $root 'config.json'
    if (-not (Test-Path $f)) { return $null }
    try { return Get-Content $f -Raw -Encoding UTF8 | ConvertFrom-Json } catch { return $null }
}

function Get-Port { $c = Get-Config; if ($c -and $c.port) { return [int]$c.port } else { return 8765 } }

function Invoke-Agent([string]$method, [string]$path) {
    $c = Get-Config
    if (-not $c) { return $null }
    try {
        $r = Invoke-WebRequest -UseBasicParsing -Method $method -TimeoutSec 50 -Headers @{ 'x-token' = $c.token } `
            -Uri ("http://127.0.0.1:{0}{1}" -f (Get-Port), $path)
        return $r.Content | ConvertFrom-Json
    } catch { return $null }
}

function Test-Agent { return [bool](Invoke-Agent 'GET' '/api/state') }

$script:agent = $null      # the node process, when this tray started it
$script:restarts = @()

function Start-Agent {
    if (-not $Node) { $cmd = Get-Command node -ErrorAction SilentlyContinue; if ($cmd) { $script:Node = $cmd.Source } }
    if (-not $Node -or -not (Test-Path $Node)) { Show-Error 'Node.js was not found. Install it from nodejs.org, then run "npm run shortcuts" in the PadBox folder again.'; exit 1 }
    $script:agent = Start-Process -FilePath $Node -ArgumentList ('"' + (Join-Path $root 'server\index.js') + '"') `
        -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput $logFile -RedirectStandardError $errFile
    for ($i = 0; $i -lt 40; $i++) {
        Start-Sleep -Milliseconds 250
        if ($script:agent.HasExited) { break }
        if (Test-Agent) { return $true }
    }
    $why = ''
    if (Test-Path $errFile) { $why = (Get-Content $errFile -Raw -ErrorAction SilentlyContinue) }
    if (-not $why -and (Test-Path $logFile)) { $why = (Get-Content $logFile -Raw -ErrorAction SilentlyContinue) }
    Show-Error ("PadBox did not start.`n`n" + ([string]$why).Trim())
    return $false
}

# ------------------------------------------------------------------ app window
# Edge (or Chrome) in app mode: its own window and taskbar button, no address bar.
# A separate browser profile keeps it apart from your normal browsing.
function Get-Browser {
    $paths = @(
        "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
        "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
        "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe")
    foreach ($p in $paths) { if ($p -and (Test-Path $p)) { return $p } }
    return $null
}

function Open-Window {
    $c = Get-Config
    if (-not $c) { return }
    $url = "http://localhost:{0}/?t={1}&app=pc" -f (Get-Port), $c.token
    $browser = Get-Browser
    if ($browser) {
        $profileDir = Join-Path $data 'app-window'
        # Lean window: no extensions, sync, background updates or spare page process.
        Start-Process -FilePath $browser -ArgumentList @("--app=$url", "--user-data-dir=`"$profileDir`"",
            '--window-size=1040,820', '--no-first-run', '--no-default-browser-check',
            '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update',
            '--disable-default-apps', '--no-pings', '--disable-breakpad', '--renderer-process-limit=1',
            '--disable-features=Translate,SpareRendererForSitePerProcess,msEdgeShopping,msEdgeSidebarV2,EdgeCollections,msUndersideButton')
    } else {
        Start-Process $url   # no Edge or Chrome: the default browser
    }
}

# ------------------------------------------------------------------ helpers for the menu
function Get-LanAddress {
    try {
        $cfg = Get-NetIPConfiguration | Where-Object { $_.IPv4DefaultGateway -and $_.NetAdapter.Status -eq 'Up' } | Select-Object -First 1
        if ($cfg) { return $cfg.IPv4Address[0].IPAddress }
    } catch { }
    return $null
}

$startupLnk = Join-Path ([Environment]::GetFolderPath('Startup')) 'PadBox.lnk'
function Set-StartWithWindows([bool]$on) {
    if ($on) {
        $s = (New-Object -ComObject WScript.Shell).CreateShortcut($startupLnk)
        $s.TargetPath = (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe')
        $s.Arguments = '-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "' + $PSCommandPath + '" -NoWindow -Node "' + $Node + '"'
        $s.WorkingDirectory = $root
        $s.WindowStyle = 7
        $s.IconLocation = (Join-Path $data 'padbox.ico') + ',0'
        $s.Description = 'PadBox: start in the tray when Windows starts'
        $s.Save()
    } elseif (Test-Path $startupLnk) {
        Remove-Item $startupLnk
    }
}

# ------------------------------------------------------------------ one tray per PC
$created = $false
$mutex = New-Object System.Threading.Mutex($true, 'Local\PadBoxTray', [ref]$created)
if (-not $created) {
    # Already running in the tray: just open another window.
    if (-not $NoWindow) { Open-Window }
    exit 0
}

if (-not (Test-Agent)) {
    if (-not (Start-Agent)) { exit 1 }
}
if (-not $NoWindow) { Open-Window }

# ------------------------------------------------------------------ tray icon
$png = Join-Path $root 'public\icon-180.png'
$bmp = New-Object System.Drawing.Bitmap ([System.Drawing.Image]::FromFile($png)), 32, 32
$icon = [System.Drawing.Icon]::FromHandle($bmp.GetHicon())

$tray = New-Object System.Windows.Forms.NotifyIcon
$tray.Icon = $icon
$tray.Text = 'PadBox'
$tray.Visible = $true

$menu = New-Object System.Windows.Forms.ContextMenuStrip
$miOpen = $menu.Items.Add('Open PadBox')
$miOpen.Font = New-Object System.Drawing.Font($miOpen.Font, [System.Drawing.FontStyle]::Bold)
$miHotspot = $menu.Items.Add('Hotspot for the iPad')
$miCopy = $menu.Items.Add('Copy iPad address')
$menu.Items.Add('-') | Out-Null
$miStartup = $menu.Items.Add('Start with Windows')
$miLog = $menu.Items.Add('Show log')
$menu.Items.Add('-') | Out-Null
$miQuit = $menu.Items.Add('Quit PadBox')
$tray.ContextMenuStrip = $menu

$menu.add_Opening({
    $st = Invoke-Agent 'GET' '/api/state'
    $h = if ($st) { $st.hotspot } else { $null }
    $miHotspot.Visible = [bool]($h -and $h.available)
    if ($h) {
        $miHotspot.Checked = [bool]$h.on
        $miHotspot.Text = if ($h.on) { "Hotspot for the iPad ($($h.ssid), $($h.clients) connected)" } else { 'Hotspot for the iPad' }
    }
    $miStartup.Checked = Test-Path $startupLnk
    $miQuit.Text = if ($script:agent) { 'Quit PadBox' } else { 'Close tray icon (PadBox runs in another window)' }
})

$miOpen.add_Click({ Open-Window })
$tray.add_MouseDoubleClick({ Open-Window })

$miHotspot.add_Click({
    $turnOn = -not $miHotspot.Checked
    $tray.ShowBalloonTip(3000, 'PadBox', $(if ($turnOn) { 'Turning the hotspot on…' } else { 'Turning the hotspot off…' }), 'Info')
    $r = Invoke-Agent 'POST' ('/api/hotspot/' + $(if ($turnOn) { 'on' } else { 'off' }))
    if ($r -and $r.ok) {
        $msg = if ($r.on) { "Hotspot `"$($r.ssid)`" is on. On the iPad, join it and open 192.168.137.1:$(Get-Port)" } else { 'Hotspot is off.' }
        $tray.ShowBalloonTip(5000, 'PadBox', $msg, 'Info')
    } else {
        $tray.ShowBalloonTip(6000, 'PadBox', $(if ($r) { $r.error } else { 'PadBox did not answer.' }), 'Warning')
    }
})

$miCopy.add_Click({
    $c = Get-Config
    $st = Invoke-Agent 'GET' '/api/state'
    $ip = if ($st -and $st.hotspot -and $st.hotspot.on) { '192.168.137.1' } else { Get-LanAddress }
    if (-not $ip -or -not $c) { $tray.ShowBalloonTip(4000, 'PadBox', 'No network address found.', 'Warning'); return }
    $url = "http://{0}:{1}/?t={2}" -f $ip, (Get-Port), $c.token
    [System.Windows.Forms.Clipboard]::SetText($url)
    $tray.ShowBalloonTip(4000, 'PadBox', "Copied $url", 'Info')
})

$miStartup.add_Click({
    try { Set-StartWithWindows (-not (Test-Path $startupLnk)) } catch { Show-Error $_.Exception.Message }
})

$miLog.add_Click({ if (Test-Path $logFile) { Start-Process notepad.exe -ArgumentList ('"' + $logFile + '"') } })

$miQuit.add_Click({
    $timer.Stop()
    if ($script:agent -and -not $script:agent.HasExited) { try { $script:agent.Kill() } catch { } }
    $tray.Visible = $false
    [System.Windows.Forms.Application]::Exit()
})

# Restart the agent if it crashes (at most 3 times a minute).
$timer = New-Object System.Windows.Forms.Timer
$timer.Interval = 5000
$timer.add_Tick({
    if (-not $script:agent -or -not $script:agent.HasExited) { return }
    $now = Get-Date
    $script:restarts = @($script:restarts | Where-Object { ($now - $_).TotalSeconds -lt 60 }) + $now
    if ($script:restarts.Count -gt 3) {
        $timer.Stop()
        $tray.ShowBalloonTip(8000, 'PadBox stopped', 'It keeps crashing. Open "Show log" from this icon to see why.', 'Error')
        $script:agent = $null
        return
    }
    $tray.ShowBalloonTip(3000, 'PadBox', 'PadBox stopped; restarting it.', 'Warning')
    Start-Agent | Out-Null
})
$timer.Start()

$tray.ShowBalloonTip(3000, 'PadBox', 'PadBox is running. Right-click this icon for options.', 'Info')
[System.Windows.Forms.Application]::Run()
$tray.Dispose()
$mutex.ReleaseMutex()
