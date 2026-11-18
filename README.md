# PadBox

Turn an old **iPad 4** (or any iPad stuck on iOS 10) into a desk panel for your Windows PC: a big clock,
weather, Now Playing with media and volume controls, live PC stats, and your Claude Code sessions.

Inspired by [PhoneBox](https://github.com/ersinkoc/phonebox), which does this for old Android phones.
PadBox is a separate, much smaller project written for the iPad's limits.

## How it works

```
 iPad 4 (Safari, full screen)                    Windows PC
 ┌──────────────────────────┐   Wi-Fi / LAN    ┌──────────────────────────────┐
 │ public/  (ES5 web panel) │ ◄──────────────► │ server/  (Node.js agent)     │
 │  swipe: Home·System·AI   │  HTTP + SSE      │  stats    systeminformation  │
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

## Using it

| Page | What's on it |
|---|---|
| **Home** | Clock (tap it to dim the screen at night), weather (tap to set your city), Now Playing with previous / play-pause / next, volume slider and mute, CPU / RAM / GPU meters and a one-line Claude Code summary |
| **System** | CPU, memory, GPU and network charts (last 60 s), per-core load, disks |
| **Claude Code** | Recent sessions with status (*Working*, *Thinking*, *Needs you*, *Your turn*, *Idle*), project, branch, model, current tool and token use; today's totals |

Swipe left and right or tap the dots to change pages. The panel remembers the last page.

**Claude Code status** is read from the local transcripts and is a best guess: *Needs you* means a tool call
has been pending for over 90 seconds, which is usually a permission prompt.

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
server/index.js    HTTP server, pairing, SSE stream, control endpoints
server/stats.js    CPU / RAM / GPU / network / disks
server/media.js    talks to helper.ps1 (Now Playing, media keys, volume)
server/helper.ps1  WinRT media session + Core Audio, one long-lived PowerShell process
server/weather.js  Open-Meteo
server/claude.js   incremental parser for Claude Code transcripts
public/            the iPad panel (index.html, style.css, app.js, icons)
scripts/           ES5 check, icon generator
```

## Platform notes

Media and volume use Windows APIs (Windows 10 1809 or later). On macOS or Linux the agent still runs and
serves stats, weather and Claude Code sessions; the media card says media control needs Windows.
GPU load comes from `nvidia-smi` on NVIDIA cards; CPU temperature usually needs admin rights on Windows
and is hidden when unavailable.

## License

MIT
