# PadBox media/volume helper. Long-lived: reads one command per line on stdin,
# writes one JSON line per command on stdout. Started and owned by media.js.
#   state | art | playpause | next | prev | setvol <0..1> | mute
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8

Add-Type -TypeDefinition @"
using System;
using System.Runtime.InteropServices;

[ComImport, Guid("5CDF2C82-841E-4546-9722-0CF74078229A"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int _RegisterControlChangeNotify(); int _UnregisterControlChangeNotify();
    int _GetChannelCount(); int _SetMasterVolumeLevel();
    int SetMasterVolumeLevelScalar(float level, ref Guid ctx);
    int _GetMasterVolumeLevel();
    int GetMasterVolumeLevelScalar(out float level);
    int _SetChannelVolumeLevel(); int _SetChannelVolumeLevelScalar();
    int _GetChannelVolumeLevel(); int _GetChannelVolumeLevelScalar();
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool mute, ref Guid ctx);
    int GetMute([MarshalAs(UnmanagedType.Bool)] out bool mute);
}
[ComImport, Guid("D666063F-1587-4E43-81F1-B948E807363F"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid iid, int clsCtx, IntPtr activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object iface);
}
[ComImport, Guid("A95664D2-9614-4F35-A746-DE8DB63617E6"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int _EnumAudioEndpoints();
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice device);
}
[ComImport, Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorCom { }

public static class PadAudio {
    static IAudioEndpointVolume Endpoint() {
        var en = (IMMDeviceEnumerator)(new MMDeviceEnumeratorCom());
        IMMDevice dev;
        Marshal.ThrowExceptionForHR(en.GetDefaultAudioEndpoint(0, 1, out dev)); // eRender, eMultimedia
        Guid iid = typeof(IAudioEndpointVolume).GUID;
        object o;
        Marshal.ThrowExceptionForHR(dev.Activate(ref iid, 23, IntPtr.Zero, out o)); // CLSCTX_ALL
        return (IAudioEndpointVolume)o;
    }
    public static float GetVolume() { float v; Marshal.ThrowExceptionForHR(Endpoint().GetMasterVolumeLevelScalar(out v)); return v; }
    public static void SetVolume(float v) { Guid g = Guid.Empty; Marshal.ThrowExceptionForHR(Endpoint().SetMasterVolumeLevelScalar(Math.Max(0f, Math.Min(1f, v)), ref g)); }
    public static bool GetMute() { bool m; Marshal.ThrowExceptionForHR(Endpoint().GetMute(out m)); return m; }
    public static void SetMute(bool m) { Guid g = Guid.Empty; Marshal.ThrowExceptionForHR(Endpoint().SetMute(m, ref g)); }

    [DllImport("user32.dll")] static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);
    public static void Key(byte vk) { keybd_event(vk, 0, 1, UIntPtr.Zero); keybd_event(vk, 0, 3, UIntPtr.Zero); }
}
"@

# --- WinRT media session plumbing (Windows 10 1809+) ---
$script:hasMedia = $false
$script:mgr = $null
try {
    Add-Type -AssemblyName System.Runtime.WindowsRuntime
    $null = [Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager, Windows.Media.Control, ContentType = WindowsRuntime]
    $null = [Windows.Storage.Streams.IRandomAccessStreamWithContentType, Windows.Storage.Streams, ContentType = WindowsRuntime]
    $script:asTask = ([System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
        $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and
        $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1' })[0]
    $script:hasMedia = $true
} catch { }

function Await($op, [Type]$type) {
    $task = $script:asTask.MakeGenericMethod($type).Invoke($null, @($op))
    if (-not $task.Wait(3000)) { throw 'WinRT call timed out' }
    return $task.Result
}

function Get-Session {
    if (-not $script:hasMedia) { return $null }
    if (-not $script:mgr) {
        $script:mgr = Await ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager]::RequestAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionManager])
    }
    return $script:mgr.GetCurrentSession()
}

function Get-Props($s) {
    return Await ($s.TryGetMediaPropertiesAsync()) ([Windows.Media.Control.GlobalSystemMediaTransportControlsSessionMediaProperties])
}

function Get-State {
    $out = [ordered]@{ ok = $true; media = $null; volume = $null }
    try { $out.volume = [ordered]@{ level = [math]::Round([PadAudio]::GetVolume(), 3); muted = [PadAudio]::GetMute() } } catch { }
    try {
        $s = Get-Session
        if ($s) {
            $p = Get-Props $s
            $pb = $s.GetPlaybackInfo()
            $tl = $s.GetTimelineProperties()
            $out.media = [ordered]@{
                title      = [string]$p.Title
                artist     = [string]$p.Artist
                album      = [string]$p.AlbumTitle
                app        = [string]$s.SourceAppUserModelId
                status     = [string]$pb.PlaybackStatus
                positionMs = [long]$tl.Position.TotalMilliseconds
                durationMs = [long]($tl.EndTime - $tl.StartTime).TotalMilliseconds
                updatedAt  = [long]$tl.LastUpdatedTime.ToUnixTimeMilliseconds()
                hasArt     = ($null -ne $p.Thumbnail)
                canNext    = [bool]$pb.Controls.IsNextEnabled
                canPrev    = [bool]$pb.Controls.IsPreviousEnabled
            }
        }
    } catch { $script:mgr = $null }
    return $out
}

function Get-Art {
    $s = Get-Session
    if (-not $s) { return @{ ok = $true; art = $null } }
    $p = Get-Props $s
    if (-not $p.Thumbnail) { return @{ ok = $true; art = $null } }
    $ras = Await ($p.Thumbnail.OpenReadAsync()) ([Windows.Storage.Streams.IRandomAccessStreamWithContentType])
    $stream = [System.IO.WindowsRuntimeStreamExtensions]::AsStreamForRead($ras)
    $ms = New-Object System.IO.MemoryStream
    $stream.CopyTo($ms)
    $stream.Dispose()
    return @{ ok = $true; art = [Convert]::ToBase64String($ms.ToArray()) }
}

function Invoke-Media([string]$what) {
    $keys = @{ playpause = 0xB3; next = 0xB0; prev = 0xB1 }
    $s = $null
    try { $s = Get-Session } catch { }
    if ($s) {
        $op = switch ($what) {
            'playpause' { $s.TryTogglePlayPauseAsync() }
            'next'      { $s.TrySkipNextAsync() }
            'prev'      { $s.TrySkipPreviousAsync() }
        }
        if (Await $op ([bool])) { return @{ ok = $true } }
    }
    [PadAudio]::Key([byte]$keys[$what])   # fall back to a media key press
    return @{ ok = $true; via = 'key' }
}

# Total bytes on physical adapters that are up. Pure .NET, so it is instant
# (WMI-based counters can take a minute on some PCs). Virtual switches are
# skipped because they would count the same traffic twice.
function Get-Net {
    $rx = [long]0; $tx = [long]0
    foreach ($n in [System.Net.NetworkInformation.NetworkInterface]::GetAllNetworkInterfaces()) {
        if ($n.OperationalStatus -ne 'Up') { continue }
        if ($n.NetworkInterfaceType -eq 'Loopback' -or $n.NetworkInterfaceType -eq 'Tunnel') { continue }
        if (($n.Description + ' ' + $n.Name) -match 'Hyper-V|vEthernet|VMware|VirtualBox|Loopback|Bluetooth|WSL') { continue }
        try {
            $s = $n.GetIPStatistics()
            $rx += $s.BytesReceived; $tx += $s.BytesSent
        } catch { }
    }
    return @{ ok = $true; rx = $rx; tx = $tx; at = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds() }
}

[Console]::Out.WriteLine('{"ok":true,"ready":true}')
[Console]::Out.Flush()

while ($true) {
    $line = [Console]::In.ReadLine()
    if ($null -eq $line) { break }
    $parts = $line.Trim().Split(' ')
    try {
        switch ($parts[0]) {
            'state'     { $r = Get-State }
            'net'       { $r = Get-Net }
            'art'       { $r = Get-Art }
            'playpause' { $r = Invoke-Media 'playpause' }
            'next'      { $r = Invoke-Media 'next' }
            'prev'      { $r = Invoke-Media 'prev' }
            'setvol'    {
                [PadAudio]::SetVolume([float]::Parse($parts[1], [Globalization.CultureInfo]::InvariantCulture))
                if ([PadAudio]::GetMute()) { [PadAudio]::SetMute($false) }
                $r = @{ ok = $true }
            }
            'mute'      { [PadAudio]::SetMute(-not [PadAudio]::GetMute()); $r = @{ ok = $true } }
            default     { $r = @{ ok = $false; error = 'unknown command' } }
        }
    } catch {
        $r = @{ ok = $false; error = $_.Exception.Message }
    }
    [Console]::Out.WriteLine(($r | ConvertTo-Json -Compress -Depth 4))
    [Console]::Out.Flush()
}
