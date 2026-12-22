# PadBox

Turn an old **iPad 4** (or any iPad stuck on iOS 10) into a desk panel for your Windows PC: a big clock,
weather, Now Playing with media and volume controls, a shortcut deck, timers, notes, live PC stats and
processes, and your Claude Code sessions, including answering Claude Code's permission prompts from the iPad.

Inspired by [PhoneBox](https://github.com/ersinkoc/phonebox), which does this for old Android phones.
PadBox is a separate, much smaller project written for the iPad's limits.

## How it works

```
 iPad 4 (Safari, full screen)                    Windows PC
 ┌──────────────────────────┐   Wi-Fi / LAN    ┌──────────────────────────────┐
 │ public/  (ES5 web panel) │ ◄──────────────► │ server/  (Node.js agent)     │
 │  Home·Deck·Desk·Sys·AI   │  HTTP + SSE      │  stats    systeminformation  │
 └──────────────────────────┘  :8765           │  media    helper.ps1 (WinRT) │
                                               │  weather  Open-Meteo         │
                                               │  claude   ~/.claude/projects │
                                               └──────────────────────────────┘
```

- There is **no iPad app**. The PC serves the panel; Safari's *Add to Home Screen* runs it full screen.
  (Native iOS 10 apps need an old Xcode on a Mac, and the Android version's WebView approach maps
  directly onto Safari anyway.)
- Live data arrives over one server-sent-events stream, with plain polling as a fallback.
- The PC only samples while an iPad is watching.
- The PC fetches the weather, not the iPad: iOS 10 no longer trusts the certificates many modern APIs use.
- A pairing token (created in `config.json` on first run) keeps other devices on your Wi-Fi out.

## Quick start

On the PC (Node.js 18 or newer):

```powershell
npm install
npm start
```

The window prints an address like `http://192.168.1.20:8765/?t=abcd2345`. Windows Firewall asks to allow
Node.js the first time: allow it on **private** networks.

On the iPad:

1. Open that address in **Safari** (type it once, including the `?t=` part).
2. Tap **Share → Add to Home Screen**, then open **PadBox** from the home screen for full screen.
3. **Settings → Display & Brightness → Auto-Lock → Never**, and keep it on the charger.
   **Settings → General → Accessibility → Guided Access** stops accidental exits.

## PadBox as a PC app

The same dashboard also runs as an app on the PC itself:

```powershell
npm run shortcuts
```

This creates **PadBox** (desktop and Start menu) and **Connect iPad** (desktop). Opening **PadBox**:

- starts the agent in the background, with no console window (output goes to `data/padbox.log`);
- opens the dashboard in its own window: Edge (or Chrome) in app mode, with no address bar and its own
  taskbar button. It uses a separate browser profile in `data/app-window`, so it stays out of your normal
  browsing. The panel scales to fill whatever size you make the window;
- puts a **PadBox icon in the tray** by the clock. Double-click it to reopen the window. Right-click it for:
  **Hotspot for the iPad** (on/off, with the number of connected devices), **Copy iPad address**, **Start
  with Windows**, **Show log** and **Quit PadBox**.

Only one PadBox runs at a time: opening the shortcut again just opens another window. If the agent crashes,
the tray restarts it, giving up after 3 crashes in a minute. When PadBox is already running from `npm start`
or **Connect iPad**, the tray attaches to that copy, and quitting the tray leaves that copy running.
Closing the window leaves PadBox running for the iPad; quit it from the tray icon.

`npm run app` starts the same app from a terminal.

## Connect the iPad through the PC's hotspot (one click)

No router, or a Wi-Fi network that keeps devices apart? Let the PC run its own Wi-Fi hotspot and have the
iPad join that. Bluetooth can't do this job: Safari on iOS 10 has no Bluetooth access, and an iPad can't join
a network shared from a PC over Bluetooth.

```powershell
npm run shortcuts
```

This puts **Connect iPad** on the desktop (next to **PadBox**, see above). Double-click it to:

1. turn on Windows Mobile Hotspot, sharing the PC's current connection so weather still works;
2. show the hotspot's name and password;
3. start PadBox in that window, or tell an already running PadBox that the hotspot is on.

On its own hotspot the PC is always **`192.168.137.1`**, so the panel's address never changes:
`http://192.168.137.1:8765/?t=<token>`. Join the hotspot on the iPad once (Settings → Wi-Fi), add that
address to the Home Screen, and from then on the iPad rejoins by itself.

- The **Hotspot** button at the top of the **System** page shows how many devices are connected, and switches
  the hotspot off or on.
- Windows switches an empty hotspot off after a few minutes. While PadBox runs, it turns the hotspot back on
  if it turned the hotspot on in the first place. If the hotspot goes off while devices are connected, PadBox
  takes that as a deliberate switch-off and leaves it off.
- `npm run connect` is the same as the Connect iPad shortcut; `npm run hotspot:on` / `hotspot:off` only switch it.
- Set `hotspot.autoStart` in `config.json` to turn it on every time PadBox starts.
- Change the hotspot's name or password in Windows Settings → Network & internet → Mobile hotspot.

## Using it

| Page | What's on it |
|---|---|
| **Home** | Clock (tap it to dim the screen at night) with any running timer, weather with sunrise/sunset, moon phase and air quality (tap to set your city), Now Playing with previous / play-pause / next, volume slider and mute, CPU / RAM / GPU meters and a one-line Claude Code summary |
| **Deck** | Up to 16 big buttons that open apps, folders and websites, run programs or press key combos on the PC |
| **Desk** | Pomodoro (25/5, long break every 4 rounds), countdown timer and stopwatch with a full-screen alarm; a notepad and a checklist saved on the PC |
| **System** | CPU, memory, GPU and network charts (last 60 s), per-core load, disks, and the top apps by CPU with tap-to-end |
| **Claude Code** | Recent sessions with status (*Working*, *Thinking*, *Needs you*, *Your turn*, *Idle*), project, branch, model, current tool and token use; today's totals |

Swipe left and right or tap the dots to change pages. The panel remembers the last page.
On top of any page: notifications from webhooks, a "Claude finished" note when a session hands back to you,
and Claude Code permission prompts (see below).

**Sound** (alarms, notification chimes) starts working after your first tap on the panel, because iOS only
lets pages play sound after a touch. The iPad's mute switch also silences it.

**Claude Code status** is read from the local transcripts and is a best guess: *Needs you* means a tool call
has been pending for over 90 seconds, which is usually a permission prompt.

**Ending apps** asks for confirmation and ends every process with that name (e.g. all of `chrome`).
Windows' own processes (`svchost`, `explorer`, `csrss` and so on) are locked and can't be ended from the iPad.

## Shortcut deck

The deck lives in `config.json` under `"deck"` (12 useful Windows buttons are added on first run). The iPad
only sends a button's number, so it can run nothing that isn't in this file. Each button has a `label`, an
`icon` (an emoji; iOS 10 only has emoji up to Unicode 9, so newer ones show as boxes), an optional `color`,
and one action:

```json
"deck": [
  { "label": "Downloads", "icon": "⬇️", "open": "%USERPROFILE%\\Downloads" },
  { "label": "GitHub",    "icon": "🐙", "open": "https://github.com" },
  { "label": "Settings",  "icon": "⚙️", "open": "ms-settings:" },
  { "label": "Lock PC",   "icon": "🔒", "run": "rundll32.exe", "args": ["user32.dll,LockWorkStation"] },
  { "label": "VS Code",   "icon": "💻", "run": "code", "args": ["C:\\Projects\\padbox"] },
  { "label": "Mute mic",  "icon": "🎙", "keys": "win+alt+k", "color": "#3a2229" }
]
```

- `open`: a file, folder, URL or `ms-settings:` page, opened like a double-click. `%VARS%` are expanded.
- `run`: a program and its `args`, started directly (no shell).
- `keys`: a key combo such as `ctrl+shift+esc`, `win+d`, `alt+f4`, `ctrl+alt+t`, `f5`, `volumeup`, `playpause`.
  Windows ignores synthetic `win+l` and `ctrl+alt+del`; use the Lock PC `run` example instead.

Restart PadBox after editing. Mistakes (like an unknown key name) are printed when it starts.

## Notifications & page switching (webhooks)

Anything on the PC can push to the iPad: scripts, build tools, CI runners, schedulers.

```powershell
curl.exe -X POST http://127.0.0.1:8765/api/notify -d "Coffee is ready"
curl.exe -X POST http://127.0.0.1:8765/api/notify -H "Content-Type: application/json" -d '{\"title\":\"Build passed\",\"text\":\"main is green\",\"level\":\"success\"}'
curl.exe -X POST http://127.0.0.1:8765/api/goto/system
```

`level` is `info`, `success`, `warning` or `error`; add `"sound": false` for a silent one. Pages are `home`,
`deck`, `desk`, `system` and `claude`. Calls from the PC itself need no token; from other machines add
`?t=<token>`. Notifications aren't stored: a panel that is offline at that moment misses them.

## Claude Code permission prompts

PadBox can show Claude Code's *"Allow this command?"* prompts on the iPad, with **Allow** and **Deny**. It's
opt-in, because it adds a hook to your Claude Code settings:

```powershell
npm run hook:install     # adds a PermissionRequest hook to ~/.claude/settings.json (backup: settings.json.padbox.bak)
npm run hook:status
npm run hook:uninstall   # removes only PadBox's entry
```

Restart running Claude Code sessions after installing. The hook sends each prompt to PadBox on `127.0.0.1`
and waits. **Nothing is ever approved by default:** if PadBox isn't running, no iPad is connected, nobody answers
within `claude.promptTimeoutSec`, or you answer in the terminal first, Claude Code simply asks in the terminal as
usual. Questions (`AskUserQuestion`) always stay in the terminal. Set `claude.prompts` to `false` to switch the
feature off without uninstalling the hook.

## Configuration

`config.json` is created on first run:

| Key | Default | Meaning |
|---|---|---|
| `port` | `8765` | HTTP port (or set `PORT`) |
| `host` | `0.0.0.0` | Listen address; `127.0.0.1` for local testing only |
| `token` | random | Pairing token. Delete it and restart to make a new one (the iPad needs the new address) |
| `weather.city` | `""` | City name; also settable from the iPad |
| `weather.lat` / `lon` | `null` | Exact coordinates instead of a city |
| `weather.units` | `metric` | `metric` or `imperial` |
| `claude.dir` | `~/.claude/projects` | Where Claude Code keeps transcripts |
| `claude.windowHours` | `24` | How far back to list sessions |
| `claude.maxSessions` | `8` | Cards on the Claude page |
| `claude.prompts` | `true` | Show permission prompts on the iPad (needs `npm run hook:install`) |
| `claude.promptTimeoutSec` | `120` | How long a prompt waits on the iPad before falling back to the terminal. Run `npm run hook:install` again after changing it |
| `claude.notifyFinished` | `true` | "Claude finished" notification when a session hands back to you |
| `hotspot.autoStart` | `false` | Turn on the PC's Wi-Fi hotspot whenever PadBox starts |
| `deck` | 12 Windows shortcuts | Shortcut deck buttons (see above) |

Notes and the checklist are stored in `data/notes.json`.

## Development

```powershell
npm run check   # every file in public/ must parse as ES5 and avoid APIs iOS 10 lacks
npm run icon    # regenerate the home-screen icons
```

Open the panel on the PC at `http://127.0.0.1:8765/?t=<token>` in a 1024 × 768 window to see what the
iPad sees; the arrow keys change pages. Editing anything in `public/` reloads connected panels.

### iPad 4 / iOS 10.3.3 rules for `public/`

- ES5 only: `var`, `function`, `XMLHttpRequest`. No modules, `let`/`const`, arrow functions, `fetch`.
- Flexbox, not grid. No `backdrop-filter`, few shadows, canvases redrawn only when their page is shown.
- No service workers (iOS 11.3+), so no offline mode; the panel needs the PC.

### Layout

```
server/index.js      HTTP server, pairing, SSE stream, control endpoints, webhooks
server/stats.js      CPU / RAM / GPU / network / disks (Windows: through helper.ps1)
server/procs.js      top processes and ending them
server/media.js      talks to helper.ps1 (Now Playing, media keys, volume)
server/helper.ps1    WinRT media session, Core Audio, key presses, processes, network, GPU, disks, hotspot
                     status and Efficiency mode (one long-lived PowerShell)
server/deck.js       shortcut deck
server/notes.js      notes and checklist storage
server/approvals.js  Claude Code permission prompts
server/hotspot.js    Windows Mobile Hotspot on/off/status (runs hotspot.ps1)
server/weather.js    Open-Meteo forecast, sunrise/sunset, air quality
server/claude.js     incremental parser for Claude Code transcripts
public/              the iPad panel (index.html, style.css, app.js, icons)
scripts/             ES5 check, icon generator, Claude Code hook installer, shortcuts,
                     padbox-app.ps1 (PC app: tray + window), connect-ipad.js (hotspot + agent)
```

## Platform notes

Media, volume, key combos and the process list use Windows APIs (Windows 10 1809 or later). On macOS or Linux
the agent still runs and serves stats, weather, the deck's `open`/`run` buttons, timers, notes and Claude Code
sessions; the Windows-only parts say so on the panel.
On Windows, GPU load comes from Windows' own GPU counters, the same ones Task Manager uses, so it works for
Intel, AMD and NVIDIA. Elsewhere it comes from `systeminformation` (NVIDIA cards through `nvidia-smi`).
CPU temperature usually needs admin rights on Windows and is hidden when unavailable.

### Light on the PC

PadBox is built to stay out of the way:

- **No PowerShell windows in the background.** Everything PadBox reads from Windows (media, volume, network,
  GPU, disks, processes, hotspot status) goes through one long-lived helper. The agent starts a new process
  only when you switch the hotspot on or off, plus a few one-off checks at start-up.
- **Efficiency mode.** The agent and the helper run at below-normal priority with Windows' EcoQoS, like
  Task Manager's "Efficiency mode", so they use the efficient cores and never compete with your work. Set the
  environment variable `PADBOX_NO_ECO=1` to turn this off.
- **Sampling only while someone is watching.** A panel that is out of sight for 30 seconds (the PC window
  minimised or covered, the iPad's screen off) disconnects. With no panel connected the agent stops sampling
  stats, media and sessions. Looking at the panel again reconnects it at once.
- **Slower polling when idle.** Now Playing is checked every second while something plays and every 3 seconds
  otherwise; GPU every 2 seconds; disks every 30 seconds; processes only while the System page is open.
- **A lean app window.** The PC window runs Edge with extensions, sync, background updates and the spare
  page process turned off, in its own profile.

## License

MIT
