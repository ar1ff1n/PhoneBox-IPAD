/* PadBox panel. Plain ES5 on purpose: it must run unmodified in iOS 10 Safari
   (iPad 4). No let/const, arrow functions, template literals, fetch or
   Promise-only APIs. `npm run check` enforces it. */
(function () {
  'use strict';

  // ================================================================== utils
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
  function randId() { return Math.random().toString(36).slice(2, 10); }
  function within(el, test) {
    while (el && el !== document) { if (test(el)) return true; el = el.parentNode; }
    return false;
  }
  function isField(el) { return el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA'); }

  // ================================================================== token & requests
  var TOKEN = (function () {
    var m = /[?&]t=([^&#]+)/.exec(window.location.search);
    if (m) { store('padbox.t', decodeURIComponent(m[1])); return decodeURIComponent(m[1]); }
    return store('padbox.t') || '';
  })();

  function api(path) { return path + (path.indexOf('?') < 0 ? '?' : '&') + 't=' + encodeURIComponent(TOKEN); }

  function request(method, path, body, cb) {
    var x = new XMLHttpRequest();
    x.open(method, api(path), true);
    x.timeout = 15000;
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

  // ================================================================== sound
  // iOS only lets a page make sound after a touch, so the context is unlocked on the first tap.
  var audio = null;
  function unlockAudio() {
    if (audio) return;
    var Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    try {
      audio = new Ctx();
      var b = audio.createBuffer(1, 1, 22050), s = audio.createBufferSource();
      s.buffer = b; s.connect(audio.destination);
      if (s.start) s.start(0); else s.noteOn(0);
    } catch (e) { audio = null; }
  }
  document.addEventListener('touchend', unlockAudio, false);
  document.addEventListener('click', unlockAudio, false);

  function beep(freqs, len) {
    if (!audio) return;
    var t = audio.currentTime + 0.02;
    for (var i = 0; i < freqs.length; i++) {
      var o = audio.createOscillator(), g = audio.createGain();
      o.type = 'sine';
      o.frequency.value = freqs[i];
      o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.35, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + (len || 0.22));
      if (o.start) { o.start(t); o.stop(t + (len || 0.22) + 0.05); } else { o.noteOn(t); o.noteOff(t + (len || 0.22) + 0.05); }
      t += (len || 0.22) + 0.06;
    }
  }

  // ================================================================== toasts
  function toast(title, body, level, sound) {
    var el = document.createElement('div');
    el.className = 'toast ' + (level || 'info');
    el.innerHTML = (title ? '<b>' + esc(title) + '</b>' : '') + (body ? '<span>' + esc(body) + '</span>' : '');
    var box = $('toasts');
    box.insertBefore(el, box.firstChild);
    while (box.children.length > 4) box.removeChild(box.lastChild);
    setTimeout(function () { el.className += ' in'; }, 20);
    var remove = function () {
      el.className = el.className.replace(' in', '');
      setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 300);
    };
    el.addEventListener('click', remove, false);
    setTimeout(remove, level === 'error' ? 12000 : 8000);
    if (sound) beep(level === 'error' ? [440, 330] : [880, 1175]);
  }

  // ================================================================== pages & swipe
  var PAGE_IDS = ['home', 'deck', 'desk', 'system', 'claude'];
  var pagesEl = $('pages');
  var pages = pagesEl.getElementsByClassName('page');
  var dotsEl = $('dots');
  var page = Math.min(pages.length - 1, Math.max(0, parseInt(store('padbox.page'), 10) || 0));
  var width = 0;

  function pageId() { return PAGE_IDS[page]; }
  function layoutPages() {
    width = $('viewport').clientWidth;
    for (var i = 0; i < pages.length; i++) pages[i].style.left = (i * width) + 'px';
    setOffset(-page * width, false);
    layoutDeck();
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
    if (document.activeElement && isField(document.activeElement)) document.activeElement.blur();
    if (pageId() === 'system') watchProcs();
    renderVisible();
  }
  var PAGE_NAMES = ['Home', 'Deck', 'Desk', 'System', 'Claude'];
  for (var di = 0; di < pages.length; di++) {
    (function (i) {
      var s = document.createElement('span');
      s.textContent = PAGE_NAMES[i];
      s.addEventListener('click', function () { goTo(i); });
      dotsEl.appendChild(s);
    })(di);
  }

  var touch = null;
  function inModal(el) { return within(el, function (n) { return n.className && /\bmodal\b/.test(n.className); }); }
  function inScroll(el) { return within(el, function (n) { return n.className && /\bscroll\b/.test(n.className); }); }
  document.addEventListener('touchstart', function (e) {
    if (e.touches.length !== 1 || isField(e.target) || inModal(e.target)) { touch = null; return; }
    touch = { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now(), dir: null };
  }, false);
  document.addEventListener('touchmove', function (e) {
    // A fixed panel: no rubber-banding, except inside fields and scroll areas.
    if (!isField(e.target) && !inScroll(e.target)) e.preventDefault();
    if (!touch) return;
    var dx = e.touches[0].clientX - touch.x, dy = e.touches[0].clientY - touch.y;
    if (!touch.dir && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) touch.dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v';
    if (touch.dir === 'h') {
      e.preventDefault();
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
    if (isField(document.activeElement)) return;
    if (e.keyCode === 39) goTo(page + 1);
    if (e.keyCode === 37) goTo(page - 1);
  }, false);
  // iOS scrolls the whole page up for the keyboard; put it back afterwards.
  document.addEventListener('focusout', function () {
    setTimeout(function () { if (!isField(document.activeElement)) { window.scrollTo(0, 0); layoutPages(); } }, 50);
  }, false);

  // ================================================================== state
  var S = { stats: null, media: null, weather: null, claude: null, procs: null, deck: null, notes: null, approvals: [] };
  var mediaAt = 0, claudeAt = 0, approvalsAt = 0;
  var settings = { notifyFinished: true };

  function renderVisible() {
    var id = pageId();
    if (id === 'system') { renderSystem(); renderProcs(); }
    if (id === 'claude') renderClaude();
    if (id === 'desk') renderTimer();
  }

  // ================================================================== clock & dim
  var DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  // 60-tick seconds ruler under the clock: built once, then one class flip per tick.
  var ticks = [];
  (function () {
    var box = $('ticks'), html = '';
    for (var i = 0; i < 60; i++) html += '<i' + (i % 5 === 0 ? ' class="q"' : '') + '></i>';
    box.innerHTML = html;
    ticks = box.children;
  })();
  var lastSec = -1;
  function tickClock() {
    var d = new Date(), s = d.getSeconds();
    text($('hh'), pad(d.getHours()));
    text($('mm'), pad(d.getMinutes()));
    text($('ss'), pad(s));
    $('colon').className = s % 2 ? 'colon off' : 'colon';
    if (s !== lastSec) {
      // Light every tick up to now; reset at the top of the minute.
      for (var i = 0; i < 60; i++) {
        var want = (i % 5 === 0 ? 'q' : '') + (i <= s ? ' on' : '');
        if (ticks[i].className !== want) ticks[i].className = want;
      }
      lastSec = s;
    }
    var date = '<b>' + DAYS[d.getDay()].slice(0, 3) + '</b>' + d.getDate() + ' ' + MONTHS[d.getMonth()] + ' ' + d.getFullYear();
    if (date !== lastDate) { $('date').innerHTML = date; lastDate = date; }
  }
  var lastDate = '';
  $('clock').addEventListener('click', function () {
    var dim = $('dim');
    dim.className = dim.className === 'on' ? '' : 'on';
    store('padbox.dim', dim.className);
  }, false);
  if (store('padbox.dim') === 'on') $('dim').className = 'on';

  // ================================================================== charts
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
    ctx.strokeStyle = '#25241f';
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

  // ================================================================== home: weather, sun, moon, air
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
  // Moon phase from the mean synodic month, counted from a known new moon (6 Jan 2000 18:14 UTC).
  function moon(d) {
    var syn = 29.530588853, ref = Date.UTC(2000, 0, 6, 18, 14) / 864e5;
    var age = ((d.getTime() / 864e5 - ref) % syn + syn) % syn, f = age / syn;
    var i = Math.round(f * 8) % 8;
    return {
      icon: ['🌑', '🌒', '🌓', '🌔', '🌕', '🌖', '🌗', '🌘'][i],
      name: ['New moon', 'Waxing crescent', 'First quarter', 'Waxing gibbous', 'Full moon', 'Waning gibbous', 'Last quarter', 'Waning crescent'][i],
      lit: Math.round((1 - Math.cos(2 * Math.PI * f)) / 2 * 100)
    };
  }
  function aqi(v) {
    if (v == null) return null;
    var bands = [[50, 'Good', '#4ad295'], [100, 'Moderate', '#f3d34a'], [150, 'Unhealthy for some', '#f3a04a'],
      [200, 'Unhealthy', '#ff6b6b'], [300, 'Very unhealthy', '#b48cff'], [1e9, 'Hazardous', '#c0557a']];
    for (var i = 0; i < bands.length; i++) if (v <= bands[i][0]) return { label: bands[i][1], color: bands[i][2] };
    return null;
  }
  function renderWeather() {
    var w = S.weather, el = $('weather');
    if (!w) return;
    if (!w.configured) {
      el.innerHTML = '<div class="w-setup"><b>No city set</b>' + (w.error ? esc(w.error) + '<br>' : '') + '<em>Tap here</em> to choose one</div>';
      return;
    }
    var c = w.current, now = wmo(c.code, c.isDay), deg = '°', wind = w.units === 'imperial' ? ' mph' : ' km/h';
    var html = '<div class="w-now"><div class="w-icon">' + now.icon + '</div><div class="w-temp">' + c.temp + '<sup>' + deg + '</sup></div>' +
      '<div class="w-desc"><b>' + esc(now.label) + '</b><br>' + esc(w.place) + '<br>Feels ' + c.feels + deg +
      ' · ' + c.humidity + '% · ' + c.wind + wind + '</div></div><div class="w-extra">';
    if (w.sun && w.sun.rise) html += '<span>🌅 <b>' + esc(w.sun.rise) + '</b></span><span>🌇 <b>' + esc(w.sun.set) + '</b></span>';
    var m = moon(new Date());
    html += '<span>' + m.icon + ' ' + m.name + ' <b>' + m.lit + '%</b></span>';
    var q = w.air && aqi(w.air.usAqi);
    if (q) html += '<span>Air <b class="aqi" style="background:' + q.color + '">' + w.air.usAqi + '</b> ' + q.label + '</span>';
    html += '</div><div class="w-days">';
    for (var i = 0; i < w.daily.length; i++) {
      var d = w.daily[i], p = d.date.split('-'), dt = new Date(+p[0], +p[1] - 1, +p[2]);
      html += '<div class="w-day"><div class="d">' + (i === 0 ? 'Today' : DAYS[dt.getDay()].slice(0, 3)) + '</div>' +
        '<div class="i">' + wmo(d.code).icon + '</div><div class="t">' + d.max + deg + ' <span>' + d.min + deg + '</span></div></div>';
    }
    el.innerHTML = html + '</div>';
  }
  $('weather-card').addEventListener('click', function () {
    var city = window.prompt('City for the weather (e.g. "Kuala Lumpur"):', (S.weather && S.weather.place) || '');
    if (city === null) return;
    $('weather').innerHTML = '<div class="muted">Looking up ' + esc(city) + '…</div>';
    request('POST', '/api/weather/city', { city: city }, function (status, data) {
      if (data) { S.weather = data; renderWeather(); }
    });
  }, false);

  // ================================================================== home: media & volume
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

  // ================================================================== home: mini meters
  var STATUS = { working: 'Working', thinking: 'Thinking', waiting: 'Needs you', yourturn: 'Your turn', idle: 'Idle' };
  // Segmented LED meter: 24 cells, the top three turn red when lit.
  var SEGS = 24;
  function meter(id, v) {
    var el = $(id);
    if (el.children.length !== SEGS) {
      var html = '';
      for (var i = 0; i < SEGS; i++) html += '<i></i>';
      el.innerHTML = html;
    }
    var lit = v == null ? 0 : Math.round(Math.max(0, Math.min(100, v)) / 100 * SEGS);
    if (v > 0 && lit === 0) lit = 1;
    for (var j = 0; j < SEGS; j++) {
      var want = j < lit ? (j >= SEGS - 3 ? 'on hot' : 'on') : '';
      if (el.children[j].className !== want) el.children[j].className = want;
    }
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

  // ================================================================== deck
  function layoutDeck() {
    var tiles = $('deck').children, cols = window.innerHeight > window.innerWidth ? 3 : 4;
    var rows = Math.max(1, Math.ceil(tiles.length / cols));
    for (var i = 0; i < tiles.length; i++) tiles[i].style.height = 'calc(' + (100 / rows).toFixed(3) + '% - 14px)';
  }
  function renderDeck() {
    var list = S.deck || [], html = '';
    for (var i = 0; i < list.length; i++) {
      var b = list[i];
      html += '<button class="tile" data-i="' + i + '"' + (b.color ? ' style="background:' + esc(b.color) + '"' : '') + '>' +
        '<span class="tn">' + pad(i + 1) + '</span><span class="led"></span>' +
        '<span class="ti">' + esc(b.icon || '•') + '</span><span class="tl">' + esc(b.label) + '</span></button>';
    }
    $('deck').innerHTML = html || '<div class="cl-empty">No buttons yet. Add a "deck" list to config.json on the PC.</div>';
    layoutDeck();
  }
  $('deck').addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== this && !(el.getAttribute && el.getAttribute('data-i'))) el = el.parentNode;
    if (!el || el === this) return;
    var tile = el, base = 'tile';
    request('POST', '/api/deck/' + tile.getAttribute('data-i'), {}, function (status, data) {
      var ok = status === 200 && data && data.ok;
      tile.className = base + (ok ? ' ok' : ' err');
      setTimeout(function () { tile.className = base; }, 900);
      if (!ok) toast('Button failed', (data && data.error) || 'PC did not respond', 'error', false);
    });
  }, false);

  // ================================================================== desk: timers
  var POMO = { focus: 25, short: 5, long: 15, rounds: 4 };
  var PRESETS = [1, 3, 5, 10, 15, 20, 30, 45, 60];
  var T = (function () {
    var saved = null;
    try { saved = JSON.parse(store('padbox.timer')); } catch (e) { /* none */ }
    return saved || { mode: 'pomodoro', running: false, endAt: 0, remaining: null, startedAt: 0, elapsed: 0, timerMs: 5 * 60000, phase: 'focus', round: 1 };
  })();
  function saveTimer() { store('padbox.timer', JSON.stringify(T)); }
  function duration() {
    if (T.mode === 'pomodoro') return POMO[T.phase] * 60000;
    return T.timerMs;
  }
  function remaining() {
    if (T.running) return T.endAt - Date.now();
    return T.remaining == null ? duration() : T.remaining;
  }
  function elapsed() { return T.running ? Date.now() - T.startedAt : T.elapsed; }
  function phaseLabel() {
    return T.phase === 'focus' ? 'Focus · round ' + T.round + ' of ' + POMO.rounds : T.phase === 'short' ? 'Short break' : 'Long break';
  }
  function timerStart() {
    if (T.mode === 'stopwatch') T.startedAt = Date.now() - T.elapsed;
    else T.endAt = Date.now() + remaining();
    T.running = true;
    saveTimer(); renderTimer();
  }
  function timerPause() {
    if (T.mode === 'stopwatch') T.elapsed = Date.now() - T.startedAt;
    else T.remaining = Math.max(0, T.endAt - Date.now());
    T.running = false;
    saveTimer(); renderTimer();
  }
  function timerReset(full) {
    T.running = false; T.remaining = null; T.elapsed = 0;
    if (full && T.mode === 'pomodoro') { T.phase = 'focus'; T.round = 1; }
    saveTimer(); renderTimer();
  }
  function nextPhase() {
    if (T.phase === 'focus') T.phase = T.round % POMO.rounds === 0 ? 'long' : 'short';
    else { if (T.phase === 'long') T.round = 0; T.phase = 'focus'; T.round++; }
    T.running = false; T.remaining = null;
  }
  function timerDone() {
    var title;
    if (T.mode === 'pomodoro') {
      title = T.phase === 'focus' ? 'Focus done — take a break' : 'Break over — back to focus';
      nextPhase();
    } else {
      title = "Time's up";
      T.running = false; T.remaining = null;
    }
    saveTimer(); renderTimer();
    showAlarm(T.mode === 'pomodoro' ? '🍅' : '⏰', title);
  }
  function tickTimer() {
    if (T.running && T.mode !== 'stopwatch' && remaining() <= 0) { timerDone(); return; }
    if (pageId() === 'desk') renderTimer();
    var badge = '';
    if (T.mode === 'stopwatch' && (T.running || T.elapsed)) badge = '⏱ ' + mmss(elapsed());
    else if (T.mode !== 'stopwatch' && (T.running || T.remaining != null)) {
      badge = (T.mode === 'pomodoro' ? '🍅 ' + (T.phase === 'focus' ? 'Focus' : 'Break') : '⏳ Timer') + ' ' + mmss(remaining() + 999) + (T.running ? '' : ' (paused)');
    }
    text($('clock-timer'), badge);
  }
  function renderTimer() {
    var tabs = $('timer-tabs').children;
    for (var i = 0; i < tabs.length; i++) tabs[i].className = tabs[i].getAttribute('data-mode') === T.mode ? 'on' : '';
    var running = T.running;
    if (T.mode === 'stopwatch') {
      var e = elapsed();
      text($('t-display'), mmss(e) + (e < 3600000 ? '.' + Math.floor((e % 1000) / 100) : ''));
      text($('t-label'), running ? 'Running' : T.elapsed ? 'Paused' : 'Stopwatch');
      $('t-bar').style.width = '0';
    } else {
      var r = Math.max(0, remaining()), total = duration();
      text($('t-display'), mmss(r + 999));
      text($('t-label'), T.mode === 'pomodoro' ? phaseLabel() : (running ? 'Running' : T.remaining != null ? 'Paused' : 'Timer'));
      $('t-bar').style.width = (100 - r / total * 100).toFixed(1) + '%';
    }
    text($('t-start'), running ? 'Pause' : (T.remaining != null || T.elapsed ? 'Resume' : 'Start'));
    $('t-extra').style.visibility = T.mode === 'stopwatch' ? 'hidden' : 'visible';
    text($('t-extra'), T.mode === 'pomodoro' ? 'Skip' : '+1 min');
    var presets = '';
    if (T.mode === 'timer') {
      for (var p = 0; p < PRESETS.length; p++) {
        presets += '<button data-min="' + PRESETS[p] + '"' + (T.timerMs === PRESETS[p] * 60000 ? ' class="on"' : '') + '>' + PRESETS[p] + 'm</button>';
      }
    } else if (T.mode === 'pomodoro') {
      presets = '<div class="muted small">' + POMO.focus + ' min focus · ' + POMO.short + ' min break · ' + POMO.long + ' min after ' + POMO.rounds + ' rounds</div>';
    }
    if ($('t-presets').getAttribute('data-k') !== T.mode + T.timerMs) {
      $('t-presets').innerHTML = presets;
      $('t-presets').setAttribute('data-k', T.mode + T.timerMs);
    }
  }
  $('timer-tabs').addEventListener('click', function (e) {
    var m = e.target.getAttribute && e.target.getAttribute('data-mode');
    if (!m || m === T.mode) return;
    if (T.running && !window.confirm('Stop the running ' + T.mode + '?')) return;
    T.mode = m;
    timerReset(true);
  }, false);
  $('t-presets').addEventListener('click', function (e) {
    var min = e.target.getAttribute && e.target.getAttribute('data-min');
    if (!min) return;
    T.timerMs = Number(min) * 60000;
    timerReset(false);
  }, false);
  $('t-start').addEventListener('click', function () { if (T.running) timerPause(); else timerStart(); }, false);
  $('t-reset').addEventListener('click', function () { timerReset(true); }, false);
  $('t-extra').addEventListener('click', function () {
    if (T.mode === 'pomodoro') { nextPhase(); saveTimer(); renderTimer(); return; }
    if (T.running) T.endAt += 60000; else T.remaining = remaining() + 60000;
    saveTimer(); renderTimer();
  }, false);

  var alarmTimer = null;
  function showAlarm(icon, title) {
    text($('alarm-icon'), icon);
    text($('alarm-title'), title);
    $('alarm').className = 'modal alarm';
    var n = 0;
    clearInterval(alarmTimer);
    beep([988, 1319, 988, 1319], 0.18);
    alarmTimer = setInterval(function () {
      if (++n > 20) { stopAlarm(); return; }
      beep([988, 1319, 988, 1319], 0.18);
    }, 1800);
  }
  function stopAlarm() { clearInterval(alarmTimer); $('alarm').className = 'modal alarm hidden'; }
  $('alarm').addEventListener('click', stopAlarm, false);

  // ================================================================== desk: notes & checklist
  var notesTimer = null, notesSent = null, items = [];
  $('notes').addEventListener('input', function () {
    text($('notes-status'), 'Saving…');
    clearTimeout(notesTimer);
    notesTimer = setTimeout(function () {
      notesSent = $('notes').value;
      request('POST', '/api/notes', { text: notesSent }, function (status) {
        text($('notes-status'), status === 200 ? 'Saved on PC' : 'Not saved — PC offline?');
      });
    }, 700);
  }, false);
  function renderNotes() {
    var n = S.notes;
    if (!n) return;
    var ta = $('notes');
    // Never overwrite what's being typed; otherwise follow edits from other screens.
    if (document.activeElement !== ta && !notesTimer && ta.value !== n.text) ta.value = n.text;
    if (document.activeElement !== ta && notesTimer && n.text === notesSent) notesTimer = null;
    items = (n.checklist || []).slice();
    renderChecklist();
  }
  function renderChecklist() {
    var html = '';
    for (var i = 0; i < items.length; i++) {
      var it = items[i];
      html += '<div class="ck-item' + (it.done ? ' done' : '') + '" data-id="' + esc(it.id) + '">' +
        '<div class="ck-box">' + (it.done ? '✓' : '') + '</div><div class="ck-text">' + esc(it.text) + '</div>' +
        '<button class="ck-del" data-del="1" aria-label="Delete">×</button></div>';
    }
    $('ck-list').innerHTML = html || '<div class="ck-empty">Nothing on the list.</div>';
  }
  function saveChecklist() {
    renderChecklist();
    request('POST', '/api/checklist', { items: items }, function (status) {
      if (status !== 200) toast('Checklist not saved', 'Is the PC reachable?', 'error', false);
    });
  }
  $('ck-form').addEventListener('submit', function (e) {
    e.preventDefault();
    var v = $('ck-input').value.replace(/^\s+|\s+$/g, '');
    if (!v) return;
    items.push({ id: randId(), text: v, done: false });
    $('ck-input').value = '';
    saveChecklist();
  }, false);
  $('ck-list').addEventListener('click', function (e) {
    var el = e.target, del = el.getAttribute && el.getAttribute('data-del');
    while (el && el !== this && !(el.getAttribute && el.getAttribute('data-id'))) el = el.parentNode;
    if (!el || el === this) return;
    var id = el.getAttribute('data-id');
    for (var i = 0; i < items.length; i++) {
      if (items[i].id !== id) continue;
      if (del) items.splice(i, 1); else items[i].done = !items[i].done;
      break;
    }
    saveChecklist();
  }, false);
  $('cl-clear').addEventListener('click', function () {
    var keep = [];
    for (var i = 0; i < items.length; i++) if (!items[i].done) keep.push(items[i]);
    if (keep.length === items.length) return;
    items = keep;
    saveChecklist();
  }, false);

  // ================================================================== system page
  function renderSystem() {
    var s = S.stats;
    if (!s || pageId() !== 'system') return;
    text($('sys-host'), s.host);
    text($('sys-os'), s.os);
    var up = s.uptime;
    text($('sys-uptime'), 'Up ' + (up >= 86400 ? Math.floor(up / 86400) + 'd ' : '') + Math.floor((up % 86400) / 3600) + 'h ' + Math.floor((up % 3600) / 60) + 'm');

    text($('cpu-v'), pct(s.cpu.load));
    text($('cpu-name'), s.cpuName + (s.cpu.temp ? ' · ' + Math.round(s.cpu.temp) + '°C' : ''));
    chart($('c-cpu'), [{ data: s.history.cpu, color: '#ff6a2b' }], 100);
    var cores = '';
    for (var i = 0; i < s.cpu.cores.length; i++) cores += '<i style="height:' + Math.max(2, s.cpu.cores[i]) + '%"></i>';
    $('cores').innerHTML = cores;

    text($('ram-v'), pct(s.ram.pct));
    text($('ram-detail'), bytes(s.ram.used) + ' of ' + bytes(s.ram.total));
    chart($('c-ram'), [{ data: s.history.ram, color: '#d9cbb0' }], 100);

    if (s.gpu) {
      text($('gpu-v'), pct(s.gpu.load));
      text($('gpu-detail'), s.gpu.name + (s.gpu.load == null ? ' · load not reported by this GPU' : '') +
        (s.gpu.temp ? ' · ' + Math.round(s.gpu.temp) + '°C' : '') +
        (s.gpu.memUsed != null && s.gpu.memTotal ? ' · ' + bytes(s.gpu.memUsed * 1048576) + ' / ' + bytes(s.gpu.memTotal * 1048576) : ''));
    } else {
      text($('gpu-v'), '--');
      text($('gpu-detail'), 'No GPU load data (NVIDIA cards report it via nvidia-smi)');
    }
    chart($('c-gpu'), [{ data: s.history.gpu, color: '#7fd49b' }], 100);

    text($('rx-v'), '↓ ' + bytes(s.net.rx, true));
    text($('tx-v'), '↑ ' + bytes(s.net.tx, true));
    chart($('c-net'), [{ data: s.history.rx, color: '#7fd49b' }, { data: s.history.tx, color: '#8fb8ff' }]);

    var html = '';
    for (var d = 0; d < s.disks.length && d < 3; d++) {
      var k = s.disks[d], col = k.pct >= 90 ? 'var(--red)' : k.pct >= 75 ? 'var(--amber)' : 'var(--accent)';
      html += '<div class="disk"><div class="dh">' + esc(k.mount) + ' <span>' + bytes(k.size - k.used) + ' free</span></div>' +
        '<div class="m-track"><div class="m-fill" style="width:' + k.pct + '%;background:' + col + '"></div></div></div>';
    }
    $('disks').innerHTML = '<div class="mod"><span class="mod-n">12</span>Storage</div><div class="disk-row">' + (html || '<div class="muted">Reading disks…</div>') + '</div>';
  }

  // ---- mobile hotspot: lets the iPad join the PC directly, at a fixed address
  function renderHotspot() {
    var h = S.hotspot, btn = $('hs-btn');
    if (!h || !h.available) { btn.style.display = 'none'; return; }
    btn.style.display = '';
    btn.className = 'hs-btn' + (h.busy ? ' busy' : h.on ? ' on' : '');
    var label = h.busy ? 'Hotspot…' : !h.on ? 'Hotspot off' :
      'Hotspot · ' + h.clients + ' device' + (h.clients === 1 ? '' : 's');
    text($('hs-label'), label);
  }
  $('hs-btn').addEventListener('click', function () {
    var h = S.hotspot;
    if (!h || h.busy) return;
    var viaHotspot = window.location.hostname === h.ip;
    if (h.on) {
      var warn = viaHotspot ? '\nThis iPad is connected through it and will lose the panel until you turn it on again from the PC.' : '';
      if (!window.confirm('Turn off the hotspot "' + h.ssid + '"?' + warn)) return;
    } else if (!window.confirm('Turn on this PC\'s Wi-Fi hotspot "' + h.ssid + '"?\nThe iPad can then join it and open http://' + h.ip + ':' + window.location.port + '/')) {
      return;
    }
    var on = !h.on;
    request('POST', '/api/hotspot/' + (on ? 'on' : 'off'), {}, function (status, data) {
      if (data && data.ok) toast('Hotspot ' + (on ? 'on' : 'off'), on ? 'Join "' + data.ssid + '", then open ' + h.ip + ':' + window.location.port : '', 'success', false);
      else if (status) toast('Hotspot', (data && data.error) || 'PC did not respond', 'error', false);
    });
  }, false);

  // ---- top processes (sampled on the PC only while this page is open)
  var procsWatch = null;
  function watchProcs() {
    request('POST', '/api/procs/watch', {}, null);
    clearInterval(procsWatch);
    procsWatch = setInterval(function () {
      if (pageId() === 'system') request('POST', '/api/procs/watch', {}, null);
      else clearInterval(procsWatch);
    }, 10000);
  }
  function renderProcs() {
    var p = S.procs, el = $('procs');
    if (!p || pageId() !== 'system') return;
    if (!p.available) { el.innerHTML = '<div class="muted">Process list needs Windows.</div>'; return; }
    if (!p.list || !p.list.length) return;
    var html = '';
    for (var i = 0; i < p.list.length; i++) {
      var r = p.list[i];
      html += '<div class="pr-row' + (r.protected ? ' locked' : '') + (r.cpu >= 25 ? ' hot' : '') + '" data-name="' + esc(r.name) + '" data-n="' + r.count + '"' +
        (r.protected ? ' data-locked="1"' : '') + '><div class="pr-name">' + (r.protected ? '🔒 ' : '') + esc(r.name) +
        (r.count > 1 ? '<i>×' + r.count + '</i>' : '') + '</div><div class="pr-cpu">' + r.cpu.toFixed(r.cpu < 10 ? 1 : 0) + '%</div>' +
        '<div class="pr-mem">' + bytes(r.mem) + '</div></div>';
    }
    el.innerHTML = html;
  }
  $('procs').addEventListener('click', function (e) {
    var el = e.target;
    while (el && el !== this && !(el.getAttribute && el.getAttribute('data-name'))) el = el.parentNode;
    if (!el || el === this) return;
    var name = el.getAttribute('data-name'), n = el.getAttribute('data-n');
    if (el.getAttribute('data-locked')) { toast(name, 'Part of Windows: PadBox will not end it.', 'warning', false); return; }
    if (!window.confirm('End ' + name + (n > 1 ? ' (all ' + n + ' processes)' : '') + '?\nUnsaved work in it will be lost.')) return;
    request('POST', '/api/procs/end', { name: name }, function (status, data) {
      if (data && data.ok) toast('Ended ' + name, data.ended + ' process' + (data.ended > 1 ? 'es' : '') + (data.failed ? ', ' + data.failed + ' refused' : ''), 'success', false);
      else toast('Could not end ' + name, (data && data.error) || 'PC did not respond', 'error', false);
    });
  }, false);

  // ================================================================== claude page
  var lastStatus = {};
  function claudeNotifications(c) {
    for (var i = 0; i < c.sessions.length; i++) {
      var s = c.sessions[i], before = lastStatus[s.id];
      if (settings.notifyFinished && s.status === 'yourturn' && (before === 'working' || before === 'thinking' || before === 'waiting')) {
        toast('Claude finished', s.title, 'success', true);
      }
      lastStatus[s.id] = s.status;
    }
  }
  function renderClaude() {
    var c = S.claude;
    if (!c || pageId() !== 'claude') return;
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

  // ================================================================== permission prompts
  var answered = {}, shownPrompt = null;
  function pendingPrompts() {
    var out = [];
    for (var i = 0; i < S.approvals.length; i++) if (!answered[S.approvals[i].id]) out.push(S.approvals[i]);
    return out;
  }
  function renderPrompt() {
    var list = pendingPrompts(), box = $('prompt');
    if (!list.length) { box.className = 'modal hidden'; shownPrompt = null; return; }
    var a = list[0];
    if (shownPrompt !== a.id) {
      shownPrompt = a.id;
      text($('pr-project'), a.project);
      text($('pr-title'), a.title);
      text($('pr-desc'), a.description || '');
      text($('pr-detail'), a.detail || '');
      box.className = 'modal';
      beep([660, 880, 1100], 0.16);
    }
    text($('pr-more'), list.length > 1 ? '+' + (list.length - 1) + ' more' : '');
    tickPrompt();
  }
  function tickPrompt() {
    var list = pendingPrompts();
    if (!list.length) return;
    var a = list[0], left = a.remainingMs - (Date.now() - approvalsAt);
    if (left <= 0) { answered[a.id] = true; renderPrompt(); return; }
    $('pr-timebar').style.width = Math.max(0, left / a.timeoutMs * 100).toFixed(1) + '%';
  }
  function answer(decision) {
    var list = pendingPrompts();
    if (!list.length) return;
    var id = list[0].id;
    answered[id] = true;
    renderPrompt();
    request('POST', '/api/approvals/' + id, { decision: decision }, function (status, data) {
      if (!(data && data.ok)) toast('Too late', 'Claude Code is asking in the terminal instead.', 'warning', false);
    });
  }
  $('pr-allow').addEventListener('click', function () { answer('allow'); }, false);
  $('pr-deny').addEventListener('click', function () { answer('deny'); }, false);

  // ================================================================== data in
  var build = null;
  function apply(kind, data) {
    if (kind === 'hello') {
      if (build && data.build !== build) { window.location.reload(); return; }
      build = data.build;
      settings.notifyFinished = data.notifyFinished !== false;
      return;
    }
    if (kind === 'notify') { toast(data.title, data.text, data.level, data.sound); return; }
    if (kind === 'goto') { var i = PAGE_IDS.indexOf(data.page); if (i >= 0) goTo(i); return; }
    S[kind] = data;
    if (kind === 'media') { mediaAt = Date.now(); renderMedia(); }
    if (kind === 'weather') renderWeather();
    if (kind === 'stats') { renderMini(); renderSystem(); }
    if (kind === 'claude') { claudeAt = Date.now(); claudeNotifications(data); renderMini(); renderClaude(); }
    if (kind === 'procs') renderProcs();
    if (kind === 'hotspot') renderHotspot();
    if (kind === 'deck') renderDeck();
    if (kind === 'notes') renderNotes();
    if (kind === 'approvals') { approvalsAt = Date.now(); renderPrompt(); }
  }
  var KINDS = ['stats', 'media', 'weather', 'claude', 'procs', 'deck', 'notes', 'approvals', 'hotspot'];
  function applySnapshot(data) {
    apply('hello', data.hello);
    for (var i = 0; i < KINDS.length; i++) if (data[KINDS[i]]) apply(KINDS[i], data[KINDS[i]]);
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
    var kinds = ['hello', 'notify', 'goto'].concat(KINDS);
    for (var i = 0; i < kinds.length; i++) es.addEventListener(kinds[i], onEvent(kinds[i]), false);
    es.onerror = function () {
      failures++;
      setConn(false);
      if (failures > 4) { es.close(); es = null; poll(); }
    };
  }
  // Fallback for networks/proxies that break event streams (toasts and page switches need the stream).
  function poll() {
    clearTimeout(pollTimer);
    request('GET', '/api/state', null, function (status, data) {
      if (status === 401) { $('pair').className = 'overlay'; return; }
      if (status === 200 && data) {
        lastData = Date.now();
        setConn(true, '');
        applySnapshot(data);
      } else setConn(false);
      if (!es && !sleeping) pollTimer = setTimeout(poll, 2000);
    });
  }

  // Watchdog: iOS suspends pages in the background and sometimes leaves a dead stream.
  setInterval(function () {
    if (es && !sleeping && Date.now() - lastData > 20000) { setConn(false); failures = 0; openStream(); }
  }, 5000);

  // Out of sight for 30 s (PC window minimised or covered, iPad screen off): disconnect, so
  // the PC stops sampling stats, media and sessions when nobody is looking. Coming back
  // reconnects and the PC sends everything fresh.
  var sleeping = false, sleepTimer = null;
  document.addEventListener('visibilitychange', function () {
    clearTimeout(sleepTimer);
    if (document.hidden) {
      sleepTimer = setTimeout(function () {
        sleeping = true;
        clearTimeout(pollTimer);
        if (es) { es.close(); es = null; }
      }, 30000);
      return;
    }
    if (sleeping || Date.now() - lastData > 5000) { sleeping = false; failures = 0; openStream(); }
  }, false);

  // ================================================================== start
  // The PC app window (?app=pc): scale the panel as if the window were a 1024 x 768 iPad,
  // so it fills any window size evenly instead of leaving iPad-sized text on a big monitor.
  var PC = /[?&]app=pc(&|$)/.test(window.location.search);
  function fitWindow() {
    if (!PC) return;
    var z = Math.max(0.5, Math.min(window.innerWidth / 1024, window.innerHeight / 768));
    document.documentElement.style.zoom = String(Math.round(z * 1000) / 1000);
  }
  if (PC) document.documentElement.className += ' pc';
  fitWindow();
  layoutPages();
  goTo(page);
  renderTimer();
  window.addEventListener('resize', function () { fitWindow(); layoutPages(); renderVisible(); }, false);
  window.addEventListener('orientationchange', function () { setTimeout(function () { layoutPages(); renderVisible(); }, 300); }, false);
  tickClock();
  setInterval(function () { tickClock(); tickProgress(); tickPrompt(); }, 1000);
  setInterval(tickTimer, 250);
  setInterval(renderClaude, 30000);   // keep the "x minutes ago" labels fresh

  if (!TOKEN) {
    $('pair').className = 'overlay';
    return;
  }
  // One plain request first: it tells a missing pairing (401) apart from a network problem.
  request('GET', '/api/state', null, function (status, data) {
    if (status === 401) { $('pair').className = 'overlay'; return; }
    if (status === 200 && data) applySnapshot(data);
    openStream();
  });
})();
