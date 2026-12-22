# PadBox hotspot control: turns Windows Mobile Hotspot on or off so the iPad can
# join this PC directly. Prints one JSON line.
#   powershell -File hotspot.ps1 status|on|off [-Secret]
# -Secret adds the hotspot password, for the Connect iPad window only.
param([string]$Command = 'status', [switch]$Secret)

$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

function Out-Json($o) { [Console]::Out.WriteLine(($o | ConvertTo-Json -Compress)) }

try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Networking.Connectivity.NetworkInformation, Windows.Networking.Connectivity, ContentType = WindowsRuntime]
    $null = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager, Windows.Networking.NetworkOperators, ContentType = WindowsRuntime]
} catch {
    Out-Json @{ ok = $false; available = $false; error = 'Mobile hotspot needs Windows 10 or 11.' }
    exit 0
}

$asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
    $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
    $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]

function Await($op, [Type]$type, [int]$ms) {
    $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $task.Wait($ms)) { throw 'Windows took too long to answer.' }
    return $task.Result
}

$TM = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringManager]
$NI = [Windows.Networking.Connectivity.NetworkInformation]

# The hotspot shares a connection: the internet one if there is one, otherwise any that allows it.
function Get-Manager {
    $profiles = @()
    $inet = $NI::GetInternetConnectionProfile()
    if ($inet) { $profiles += $inet }
    $profiles += @($NI::GetConnectionProfiles())
    foreach ($p in $profiles) {
        if (-not $p) { continue }
        try {
            if ($TM::GetTetheringCapabilityFromConnectionProfile($p).ToString() -eq 'Enabled') {
                return @{ mgr = $TM::CreateFromConnectionProfile($p); shared = $p.ProfileName }
            }
        } catch { }
    }
    return $null
}

function Get-Status($m, $shared) {
    $cfg = $m.GetCurrentAccessPointConfiguration()
    $o = [ordered]@{
        ok        = $true
        available = $true
        state     = $m.TetheringOperationalState.ToString()
        on        = ($m.TetheringOperationalState.ToString() -eq 'On')
        ssid      = $cfg.Ssid
        clients   = [int]$m.ClientCount
        max       = [int]$m.MaxClientCount
        shared    = $shared
        ip        = '192.168.137.1'
    }
    if ($Secret) { $o.password = $cfg.Passphrase }
    return $o
}

try {
    $h = Get-Manager
    if (-not $h) {
        Out-Json @{ ok = $false; available = $false; error = 'This PC cannot run a hotspot right now. Connect it to Wi-Fi or Ethernet first, and check that Mobile hotspot is allowed in Settings.' }
        exit 0
    }
    $m = $h.mgr
    $state = $m.TetheringOperationalState.ToString()
    $rt = [Windows.Networking.NetworkOperators.NetworkOperatorTetheringOperationResult]

    if ($Command -eq 'on' -and $state -ne 'On') {
        $r = Await ($m.StartTetheringAsync()) $rt 30000
        if ($r.Status.ToString() -ne 'Success') {
            $msg = if ($r.AdditionalErrorMessage) { $r.AdditionalErrorMessage } else { $r.Status.ToString() }
            Out-Json @{ ok = $false; available = $true; error = "Windows could not start the hotspot: $msg" }
            exit 0
        }
    } elseif ($Command -eq 'off' -and $state -ne 'Off') {
        $r = Await ($m.StopTetheringAsync()) $rt 30000
        if ($r.Status.ToString() -ne 'Success') {
            Out-Json @{ ok = $false; available = $true; error = "Windows could not stop the hotspot: $($r.Status)" }
            exit 0
        }
    } elseif ($Command -notin @('status', 'on', 'off')) {
        Out-Json @{ ok = $false; error = "Unknown command '$Command'. Use status, on or off." }
        exit 0
    }

    Out-Json (Get-Status $m $h.shared)
} catch {
    Out-Json @{ ok = $false; available = $true; error = $_.Exception.Message }
}
