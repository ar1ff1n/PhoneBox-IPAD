/* PadBox panel. Plain ES5 on purpose: it must run unmodified in iOS 10 Safari
   (iPad 4). No let/const, arrow functions, template literals, fetch or
   Promise-only APIs. `npm run check` enforces the syntax part. */
(function () {
  'use strict';

  // ------------------------------------------------------------------ utils
  function $(id) { return document.getElementById(id); }
  function text(el, s) { if (el.textContent !== s) el.textContent = s; }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }
  function store(k, v) {
    try { if (v === undefined) return window.localStorage.getItem(k); window.localStorage.setItem(k, v); } catch (e) { /* private mode */ }
    return null;
  }
  function bytes(n, perSec) {
    if (n == null) return '--';
    var u = ['B', 'KB', 'MB', 'GB', 'TB'], i = 0;
    while (n >= 1000 && i < u.length - 1) { n /= 1024; i++; }
    return (n >= 100 || i === 0 ? Math.round(n) : n.toFixed(1)) + ' ' + u[i] + (perSec ? '/s' : '');
  }
  function tokens(n) {
    if (!n) return '0';
    if (n >= 1e9) return (n / 1e9).toFixed(1) + 'B';
    if (n >= 1e6) return (n / 1e6).toFixed(1) + 'M';
    if (n >= 1e3) return (n / 1e3).toFixed(n >= 1e5 ? 0 : 1) + 'k';
    return String(n);
  }
  function ago(ms) {
    var s = Math.max(0, Math.round(ms / 1000));
    if (s < 60) return 'just now';
    if (s < 3600) return Math.floor(s / 60) + 'm ago';
    if (s < 86400) return Math.floor(s / 3600) + 'h ' + Math.floor((s % 3600) / 60) + 'm ago';
    return Math.floor(s / 86400) + 'd ago';
  }
  function mmss(ms) {
    var s = Math.max(0, Math.floor(ms / 1000));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
    return (h ? h + ':' + pad(m) : m) + ':' + pad(s % 60);
  }
  function pct(v) { return v == null ? '--' : Math.round(v) + '%'; }

  // ------------------------------------------------------------------ token & requests
  var TOKEN = (function () {
    var m = /[?&]t=([^&#]+)/.exec(window.location.search);
    if (m) { store('padbox.t', decodeURIComponent(m[1])); return decodeURIComponent(m[1]); }
    return store('padbox.t') || '';
  })();

  function api(path) { return path + (path.indexOf('?') < 0 ? '?' : '&') + 't=' + encodeURIComponent(TOKEN); }

  function request(method, path, body, cb) {
    var x = new XMLHttpRequest();
    x.open(method, api(path), true);
    x.timeout = 10000;
    x.onreadystatechange = function () {
      if (x.readyState !== 4) return;
      var data = null;
      try { data = JSON.parse(x.responseText); } catch (e) { /* not json */ }
      if (cb) cb(x.status, data);
    };
    if (body) {
      x.setRequestHeader('Content-Type', 'application/json');
      x.send(JSON.stringify(body));
    } else {
      x.send();
    }
  }

  // ------------------------------------------------------------------ pages & swipe
  var pagesEl = $('pages');
  var pages = pagesEl.getElementsByClassName('page');
  var dotsEl = $('dots');
  var page = Math.min(pages.length - 1, Math.max(0, parseInt(store('padbox.page'), 10) || 0));
  var width = 0;

  function layoutPages() {
    width = $('viewport').clientWidth;
    for (var i = 0; i < pages.length; i++) pages[i].style.left = (i * width) + 'px';
    setOffset(-page * width, false);
  }
  function setOffset(x, anim) {
    pagesEl.className = anim ? 'anim' : '';
    var t = 'translate3d(' + x + 'px,0,0)';
    pagesEl.style.webkitTransform = t;
    pagesEl.style.transform = t;
  }
  function goTo(i) {
    page = Math.max(0, Math.min(pages.length - 1, i));
    store('padbox.page', String(page));
    setOffset(-page * width, true);
    var dots = dotsEl.children;
    for (var d = 0; d < dots.length; d++) dots[d].className = d === page ? 'on' : '';
    renderVisible();
  }
  for (var di = 0; di < pages.length; di++) {
    (function (i) {
      var s = document.createElement('span');
      s.addEventListener('click', function () { goTo(i); });
      dotsEl.appendChild(s);
    })(di);
  }

  var touch = null;
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1 || e.target.tagName === 'INPUT') { touch = null; return; }
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dir: null };
  }, false);
  document.addEventListener('touchmove', function (e) {
    // No rubber-banding or page scrolling: this is a fixed panel.
    if (e.target.tagName !== 'INPUT') e.preventDefault();
    if (!touch) return;
    var dx = e.touches[0].clientX - touch.x, dy = e.touches[0].clientY - touch.y;
    if (!touch.dir && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) touch.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    if (touch.dir === 'h') {
      var edge = (page === 0 && dx > 0) || (page === pages.length - 1 && dx < 0);
      touch.dx = dx;
      setOffset(-page * width + (edge ? dx / 3 : dx), false);
    }
  }, false);
  document.addEventListener('touchend', function () {
    if (!touch || touch.dir !== 'h') { touch = null; return; }
    var dx = touch.dx || 0, fast = Math.abs(dx) / Math.max(1, Date.now() - touch.t) > 0.4;
    touch = null;
    if (dx < -width / 4 || (fast && dx < -30)) goTo(page + 1);
    else if (dx > width / 4 || (fast && dx > 30)) goTo(page - 1);
    else goTo(page);
  }, false);
  document.addEventListener('keydown', function (e) {   // handy when testing on a desktop
    if (e.keyCode === 39) goTo(page + 1);
    if (e.keyCode === 37) goTo(page - 1);
  }, false);

  // ------------------------------------------------------------------ clock & dim
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  function tickClock() {
    var d = new Date();
    text($('hhmm'), pad(d.getHours()) + ':' + pad(d.getMinutes()));
    text($('ss'), pad(d.getSeconds()));
    text($('date'), DAYS[d.getDay()] + ', ' + d.getDate() + ' ' + MONTHS[d.getMonth()]);
  }
  $('clock').addEventListener('click', function () {
    var dim = $('dim');
    dim.className = dim.className === 'on' ? '' : 'on';
    store('padbox.dim', dim.className);
  }, false);
  if (store('padbox.dim') === 'on') $('dim').className = 'on';

  // ------------------------------------------------------------------ charts
  function sizeCanvas(c) {
    var r = window.devicePixelRatio || 1, w = c.parentNode.clientWidth, h = c.parentNode.clientHeight;
    if (c.width !== Math.round(w * r) || c.height !== Math.round(h * r)) {
      c.width = Math.round(w * r);
      c.height = Math.round(h * r);
    }
    var ctx = c.getContext('2d');
    ctx.setTransform(r, 0, 0, r, 0, 0);
    ctx.clearRect(0, 0, w, h);
    return { ctx: ctx, w: w, h: h };
  }
  // series: [{ data: [...], color: '#hex' }]; fixed max (e.g. 100) or auto-scale.
  function chart(canvas, series, max) {
    var s = sizeCanvas(canvas), ctx = s.ctx, w = s.w, h = s.h, i, j;
    if (!w || !h) return;
    var top = max || 1;
    if (!max) {
      for (i = 0; i < series.length; i++) for (j = 0; j < series[i].data.length; j++) top = Math.max(top, series[i].data[j] || 0);
      top *= 1.15;
    }
    ctx.strokeStyle = '#232938';
    ctx.lineWidth = 1;
    for (i = 1; i < 4; i++) {
      ctx.beginPath(); ctx.moveTo(0, Math.round(h * i / 4) + 0.5); ctx.lineTo(w, Math.round(h * i / 4) + 0.5); ctx.stroke();
    }
    for (i = 0; i < series.length; i++) {
      var d = series[i].data, n = 60, step = w / (n - 1), start = n - d.length;
      if (d.length < 2) continue;
      ctx.beginPath();
      var first = true, lastX = 0, firstX = 0;
      for (j = 0; j < d.length; j++) {
        if (d[j] == null) continue;
        var x = (start + j) * step, y = h - 2 - (d[j] / top) * (h - 4);
        if (first) { ctx.moveTo(x, y); firstX = x; first = false; } else ctx.lineTo(x, y);
        lastX = x;
      }
      if (first) continue;
      ctx.strokeStyle = series[i].color;
      ctx.lineWidth = 2;
      ctx.lineJoin = 'round';
      ctx.stroke();
      if (series.length === 1) {
        ctx.lineTo(lastX, h); ctx.lineTo(firstX, h); ctx.closePath();
        ctx.globalAlpha = 0.14; ctx.fillStyle = series[i].color; ctx.fill(); ctx.globalAlpha = 1;
      }
    }
  }

  // ------------------------------------------------------------------ state
  var S = { stats: null, media: null, weather: null, claude: null };
  var mediaAt = 0;      // when the media state arrived (for the progress bar)
  var claudeAt = 0;

  function renderVisible() {
    if (page === 1) renderSystem();
    if (page === 2) renderClaude();
  }

  // ------------------------------------------------------------------ home: weather
  var WMO = {
    0: ['Clear', '☀️', '🌙'], 1: ['Mostly clear', '🌤', '🌙'], 2: ['Partly cloudy', '⛅', '☁️'], 3: ['Overcast', '☁️', '☁️'],
    45: ['Fog', '🌫', '🌫'], 48: ['Freezing fog', '🌫', '🌫'],
    51: ['Light drizzle', '🌦', '🌧'], 53: ['Drizzle', '🌦', '🌧'], 55: ['Heavy drizzle', '🌧', '🌧'],
    56: ['Freezing drizzle', '🌧', '🌧'], 57: ['Freezing drizzle', '🌧', '🌧'],
    61: ['Light rain', '🌦', '🌧'], 63: ['Rain', '🌧', '🌧'], 65: ['Heavy rain', '🌧', '🌧'],
    66: ['Freezing rain', '🌧', '🌧'], 67: ['Freezing rain', '🌧', '🌧'],
    71: ['Light snow', '🌨', '🌨'], 73: ['Snow', '🌨', '🌨'], 75: ['Heavy snow', '❄️', '❄️'], 77: ['Snow grains', '🌨', '🌨'],
    80: ['Showers', '🌦', '🌧'], 81: ['Showers', '🌧', '🌧'], 82: ['Violent showers', '⛈', '⛈'],
    85: ['Snow showers', '🌨', '🌨'], 86: ['Snow showers', '🌨', '🌨'],
    95: ['Thunderstorm', '⛈', '⛈'], 96: ['Thunderstorm, hail', '⛈', '⛈'], 99: ['Thunderstorm, hail', '⛈', '⛈']
  };
  function wmo(code, day) {
    var w = WMO[code] || ['—', '🌡', '🌡'];
    return { label: w[0], icon: day === false ? w[2] : w[1] };
  }
  function renderWeather() {
    var w = S.weather, el = $('weather');
    if (!w) return;
    if (!w.configured) {
      el.innerHTML = '<div class="w-setup"><b>Weather</b><br>' + (w.error ? esc(w.error) + '<br>' : '') + 'Tap here to set your city</div>';
      return;
    }
    var c = w.current, now = wmo(c.code, c.isDay), deg = '°', wind = w.units === 'imperial' ? ' mph' : ' km/h';
    var html = '<div class="w-now"><div class="w-icon">' + now.icon + '</div><div class="w-temp">' + c.temp + deg + '</div>' +
      '<div class="w-desc"><b>' + esc(now.label) + '</b><br>' + esc(w.place) + '<br>Feels ' + c.feels + deg +
      ' · ' + c.humidity + '% · ' + c.wind + wind + '</div></div><div class="w-days">';
    for (var i = 0; i < w.daily.length; i++) {
      var d = w.daily[i], p = d.date.split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
      html += '<div class="w-day"><div class="d">' + (i === 0 ? 'Today' : DAYS[dt.getDay()].slice(0, 3)) + '</div>' +
        '<div class="i">' + wmo(d.code).icon + '</div><div class="t">' + d.max + deg + ' <span>' + d.min + deg + '</span></div></div>';
    }
    el.innerHTML = html + '</div>';
  }
  $('weather').addEventListener('click', function () {
    var city = window.prompt('City for the weather (e.g. "Kuala Lumpur"):', (S.weather && S.weather.place) || '');
    if (city === null) return;
    $('weather').innerHTML = '<div class="muted">Looking up ' + esc(city) + '…</div>';
    request('POST', '/api/weather/city', { city: city }, function (status, data) {
      if (data) { S.weather = data; renderWeather(); }
    });
  }, false);

  // ------------------------------------------------------------------ home: media & volume
  var volDragUntil = 0, artKey = null, volTimer = null;
  var APPS = { spotify: 'Spotify', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', zunemusic: 'Media Player', vlc: 'VLC', foobar: 'foobar2000', music: 'Music' };
  function appName(id) {
    var low = String(id || '').toLowerCase();
    for (var k in APPS) if (APPS.hasOwnProperty(k) && low.indexOf(k) >= 0) return APPS[k];
    return String(id || '').replace(/\.exe$/i, '').split(/[\\!_.]/).pop();
  }
  function renderMedia() {
    var st = S.media, m = st && st.media;
    if (!st) return;
    if (!st.available) { text($('np-title'), 'Media control needs Windows'); return; }
    text($('np-title'), m ? (m.title || 'Unknown title') : 'Nothing playing');
    text($('np-artist'), m ? (m.artist || m.album || '') : '');
    text($('np-app'), m ? appName(m.app) : '');
    text($('btn-play'), m && m.status === 'Playing' ? '❚❚' : '▶');
    var art = $('art');
    if (st.artKey !== artKey) {
      artKey = st.artKey;
      art.style.backgroundImage = artKey ? 'url(' + api('/api/art?k=' + artKey) + ')' : '';
      art.className = artKey ? 'art has' : 'art';
    }
    var v = st.volume;
    if (v && Date.now() > volDragUntil) {
      $('vol').value = Math.round(v.level * 100);
      text($('vol-val'), v.muted ? 'Mute' : Math.round(v.level * 100) + '%');
      text($('btn-mute'), v.muted ? '🔇' : '🔊');
      $('media').className = v.muted ? 'card media muted-on' : 'card media';
    }
    tickProgress();
  }
  function tickProgress() {
    var m = S.media && S.media.media;
    if (!m || !m.durationMs) {
      $('np-bar').style.width = '0';
      text($('np-pos'), ''); text($('np-dur'), '');
      return;
    }
    var pos = m.positionMs + (m.status === 'Playing' ? Date.now() - mediaAt : 0);
    pos = Math.min(pos, m.durationMs);
    $('np-bar').style.width = (pos / m.durationMs * 100).toFixed(2) + '%';
    text($('np-pos'), mmss(pos));
    text($('np-dur'), mmss(m.durationMs));
  }
  var buttons = document.querySelectorAll('[data-act]');
  for (var bi = 0; bi < buttons.length; bi++) {
    buttons[bi].addEventListener('click', function () {
      request('POST', '/api/media/' + this.getAttribute('data-act'), {}, null);
    }, false);
  }
  function sendVolume() {
    volTimer = null;
    request('POST', '/api/media/volume', { level: $('vol').value / 100 }, null);
  }
  $('vol').addEventListener('input', function () {
    volDragUntil = Date.now() + 1500;
    text($('vol-val'), this.value + '%');
    if (!volTimer) volTimer = setTimeout(sendVolume, 150);
  }, false);
  $('vol').addEventListener('change', function () {
    volDragUntil = Date.now() + 1500;
    if (volTimer) clearTimeout(volTimer);
    sendVolume();
  }, false);

  // ------------------------------------------------------------------ home: mini meters
  function meter(id, v) {
    $(id).style.width = (v == null ? 0 : Math.max(0, Math.min(100, v))) + '%';
    $(id).style.background = v >= 90 ? 'var(--red)' : v >= 70 ? 'var(--amber)' : '';
    text($(id + '-v'), pct(v));
  }
  function renderMini() {
    var s = S.stats;
    if (s) {
      meter('mini-cpu', s.cpu.load);
      meter('mini-ram', s.ram.pct);
      meter('mini-gpu', s.gpu ? s.gpu.load : null);
    }
    var c = S.claude, el = $('mini-claude');
    if (!c || !c.available) { el.innerHTML = ''; return; }
    var top = c.sessions[0];
    el.innerHTML = 'Claude Code: <b>' + c.active + '</b> active' +
      (top && top.status !== 'idle' ? ' · ' + esc(top.title) + ' — ' + STATUS[top.status] : '') +
      ' · <b>' + tokens(c.today ? c.today.out : 0) + '</b> out today';
  }

  // ------------------------------------------------------------------ system page
  function renderSystem() {
    var s = S.stats;
    if (!s || page !== 1) return;
    text($('sys-host'), s.host);
    text($('sys-os'), s.os);
    var up = s.uptime;
    text($('sys-uptime'), 'Up ' + (up >= 86400 ? Math.floor(up / 86400) + 'd ' : '') + Math.floor((up % 86400) / 3600) + 'h ' + Math.floor((up % 3600) / 60) + 'm');

    text($('cpu-v'), pct(s.cpu.load));
    text($('cpu-name'), s.cpuName + (s.cpu.temp ? ' · ' + Math.round(s.cpu.temp) + '°C' : ''));
    chart($('c-cpu'), [{ data: s.history.cpu, color: '#6aa8ff' }], 100);
    var cores = '';
    for (var i = 0; i < s.cpu.cores.length; i++) cores += '<i style="height:' + Math.max(2, s.cpu.cores[i]) + '%"></i>';
    $('cores').innerHTML = cores;

    text($('ram-v'), pct(s.ram.pct));
    text($('ram-detail'), bytes(s.ram.used) + ' of ' + bytes(s.ram.total));
    chart($('c-ram'), [{ data: s.history.ram, color: '#b48cff' }], 100);

    if (s.gpu) {
      text($('gpu-v'), pct(s.gpu.load));
      text($('gpu-detail'), s.gpu.name + (s.gpu.load == null ? ' · load not reported by this GPU' : '') +
        (s.gpu.temp ? ' · ' + Math.round(s.gpu.temp) + '°C' : '') +
        (s.gpu.memUsed != null && s.gpu.memTotal ? ' · ' + bytes(s.gpu.memUsed * 1048576) + ' / ' + bytes(s.gpu.memTotal * 1048576) : ''));
    } else {
      text($('gpu-v'), '--');
      text($('gpu-detail'), 'No GPU load data (NVIDIA cards report it via nvidia-smi)');
    }
    chart($('c-gpu'), [{ data: s.history.gpu, color: '#4ad295' }], 100);

    text($('rx-v'), '↓ ' + bytes(s.net.rx, true));
    text($('tx-v'), '↑ ' + bytes(s.net.tx, true));
    chart($('c-net'), [{ data: s.history.rx, color: '#4ad295' }, { data: s.history.tx, color: '#b48cff' }]);

    var html = '';
    for (var d = 0; d < s.disks.length && d < 4; d++) {
      var k = s.disks[d], col = k.pct >= 90 ? 'var(--red)' : k.pct >= 75 ? 'var(--amber)' : 'var(--accent)';
      html += '<div class="disk"><div class="dh">' + esc(k.mount) + ' <span>' + bytes(k.size - k.used) + ' free</span></div>' +
        '<div class="m-track"><div class="m-fill" style="width:' + k.pct + '%;background:' + col + '"></div></div></div>';
    }
    $('disks').innerHTML = html || '<div class="muted">Reading disks…</div>';
  }

  // ------------------------------------------------------------------ claude page
  var STATUS = { working: 'Working', thinking: 'Thinking', waiting: 'Needs you', yourturn: 'Your turn', idle: 'Idle' };
  function renderClaude() {
    var c = S.claude;
    if (!c || page !== 2) return;
    var list = $('cl-list');
    if (!c.available) {
      list.innerHTML = '<div class="cl-empty">No Claude Code data found on this PC.<br>Sessions appear here once you use Claude Code.</div>';
      $('cl-totals').innerHTML = '';
      return;
    }
    var t = c.today || {};
    $('cl-totals').innerHTML = '<span>Active<b>' + c.active + '</b></span><span>Messages today<b>' + (t.messages || 0) +
      '</b></span><span>Output today<b>' + tokens(t.out) + '</b></span><span>Cache read<b>' + tokens(t.cacheRead) + '</b></span>';
    if (!c.sessions.length) {
      list.innerHTML = '<div class="cl-empty">No sessions in the last day.</div>';
      return;
    }
    var skew = Date.now() - claudeAt;   // age is measured on the PC's clock, then advanced locally
    var html = '';
    for (var i = 0; i < c.sessions.length; i++) {
      var s = c.sessions[i];
      var doing = s.status === 'yourturn' ? 'Finished — waiting for your reply'
        : s.status === 'waiting' ? '<b>' + esc(s.tool || 'Tool') + '</b> may need approval' + (s.detail ? ': ' + esc(s.detail) : '')
        : s.tool && s.status !== 'idle' ? '<b>' + esc(s.tool) + '</b>' + (s.detail ? ' ' + esc(s.detail) : '')
        : s.status === 'thinking' ? 'Thinking…' : '';
      html += '<div class="card cl-card ' + s.status + '">' +
        '<div class="cl-row"><div class="cl-name">' + esc(s.title) + '</div><div class="pill">' + STATUS[s.status] + '</div></div>' +
        '<div class="cl-meta">' + esc(s.project) + (s.branch ? ' · ' + esc(s.branch) : '') + (s.model ? ' · ' + esc(s.model) : '') + '</div>' +
        '<div class="cl-doing">' + doing + '</div>' +
        '<div class="cl-foot">' + ago(c.now - s.lastActivity + skew) + ' · ' + tokens(s.tokens.out) + ' out · ' +
        tokens(s.tokens.in + s.tokens.cacheRead + s.tokens.cacheWrite) + ' in</div></div>';
    }
    list.innerHTML = html;
  }

  // ------------------------------------------------------------------ data in
  var build = null;
  function apply(kind, data) {
    if (kind === 'hello') {
      if (build && data.build !== build) { window.location.reload(); return; }
      build = data.build;
      return;
    }
    S[kind] = data;
    if (kind === 'media') { mediaAt = Date.now(); renderMedia(); }
    if (kind === 'weather') renderWeather();
    if (kind === 'stats') { renderMini(); renderSystem(); }
    if (kind === 'claude') { claudeAt = Date.now(); renderMini(); renderClaude(); }
  }

  var conn = $('conn');
  function setConn(ok, msg) {
    conn.className = ok ? 'conn ok' : 'conn';
    text(conn, ok ? '' : msg || 'Reconnecting…');
  }

  var es = null, pollTimer = null, lastData = 0, failures = 0;
  function onEvent(kind) {
    return function (e) {
      lastData = Date.now();
      failures = 0;
      setConn(true);
      try { apply(kind, JSON.parse(e.data)); } catch (err) { /* ignore bad frame */ }
    };
  }
  function openStream() {
    if (es) { es.close(); es = null; }
    if (!window.EventSource || failures > 4) { poll(); return; }
    es = new EventSource(api('/api/stream'));
    var kinds = ['hello', 'stats', 'media', 'weather', 'claude'];
    for (var i = 0; i < kinds.length; i++) es.addEventListener(kinds[i], onEvent(kinds[i]), false);
    es.onerror = function () {
      failures++;
      setConn(false);
      if (failures > 4) { es.close(); es = null; poll(); }
    };
  }
  // Fallback for networks/proxies that break event streams.
  function poll() {
    clearTimeout(pollTimer);
    request('GET', '/api/state', null, function (status, data) {
      if (status === 401) { $('pair').className = 'overlay'; return; }
      if (status === 200 && data) {
        lastData = Date.now();
        setConn(true, '');
        apply('hello', data.hello);
        var kinds = ['stats', 'media', 'weather', 'claude'];
        for (var i = 0; i < kinds.length; i++) if (data[kinds[i]]) apply(kinds[i], data[kinds[i]]);
      } else setConn(false);
      if (!es) pollTimer = setTimeout(poll, 2000);
    });
  }

  // Watchdog: iOS suspends pages in the background and sometimes leaves a dead stream.
  setInterval(function () {
    if (es && Date.now() - lastData > 20000) { setConn(false); failures = 0; openStream(); }
  }, 5000);
  document.addEventListener('visibilitychange', function () {
    if (!document.hidden && Date.now() - lastData > 5000) { failures = 0; openStream(); }
  }, false);

  // ------------------------------------------------------------------ start
  layoutPages();
  goTo(page);
  window.addEventListener('resize', function () { layoutPages(); renderVisible(); }, false);
  window.addEventListener('orientationchange', function () { setTimeout(function () { layoutPages(); renderVisible(); }, 300); }, false);
  tickClock();
  setInterval(function () { tickClock(); tickProgress(); }, 1000);
  setInterval(renderClaude, 30000);   // keep the "x minutes ago" labels fresh

  if (!TOKEN) {
    $('pair').className = 'overlay';
    return;
  }
  // One plain request first: it tells a missing pairing (401) apart from a network problem.
  request('GET', '/api/state', null, function (status, data) {
    if (status === 401) { $('pair').className = 'overlay'; return; }
    if (status === 200 && data) {
      apply('hello', data.hello);
      var kinds = ['stats', 'media', 'weather', 'claude'];
      for (var i = 0; i < kinds.length; i++) if (data[kinds[i]]) apply(kinds[i], data[kinds[i]]);
    }
    openStream();
  });
})();
