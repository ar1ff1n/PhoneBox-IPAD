'use strict';
// Weather from Open-Meteo (free, no key). Fetched by the PC, not the iPad:
// iOS 10 no longer trusts the certificates many modern HTTPS APIs use.
const config = require('./config');

const REFRESH_MS = 15 * 60 * 1000;
let latest = { configured: false };
let timer = null;
let onUpdate = () => {};

async function getJson(url) {
  const res = await fetch(url, { signal: AbortSignal.timeout(10000) });
  if (!res.ok) throw new Error('HTTP ' + res.status);
  return res.json();
}

async function locate() {
  const w = config.weather;
  if (typeof w.lat === 'number' && typeof w.lon === 'number') return { lat: w.lat, lon: w.lon, name: w.city || '' };
  if (!w.city) return null;
  const g = await getJson('https://geocoding-api.open-meteo.com/v1/search?count=1&format=json&name=' + encodeURIComponent(w.city));
  const hit = g.results && g.results[0];
  if (!hit) throw new Error('City not found: ' + w.city);
  w.lat = hit.latitude;
  w.lon = hit.longitude;
  w.city = hit.name;
  config.save();
  return { lat: w.lat, lon: w.lon, name: hit.name };
}

async function refresh() {
  try {
    const loc = await locate();
    if (!loc) { latest = { configured: false }; onUpdate(latest); return; }
    const imperial = config.weather.units === 'imperial';
    const url = 'https://api.open-meteo.com/v1/forecast?latitude=' + loc.lat + '&longitude=' + loc.lon +
      '&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day' +
      '&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,sunrise,sunset' +
      '&timezone=auto&forecast_days=5' +
      (imperial ? '&temperature_unit=fahrenheit&wind_speed_unit=mph' : '');
    const d = await getJson(url);
    const c = d.current;
    // Air quality is a separate Open-Meteo API; the card works without it.
    let air = null;
    try {
      const a = await getJson('https://air-quality-api.open-meteo.com/v1/air-quality?latitude=' + loc.lat +
        '&longitude=' + loc.lon + '&current=us_aqi,european_aqi,pm2_5,pm10&timezone=auto');
      if (a.current) air = { usAqi: a.current.us_aqi, euAqi: a.current.european_aqi, pm25: a.current.pm2_5, pm10: a.current.pm10 };
    } catch (e) { /* optional */ }
    // "2026-11-18T07:12" is local time at the location: keep just HH:MM.
    const hhmm = (s) => (typeof s === 'string' && s.length >= 16 ? s.slice(11, 16) : null);
    latest = {
      configured: true,
      place: loc.name,
      units: imperial ? 'imperial' : 'metric',
      current: {
        temp: Math.round(c.temperature_2m),
        feels: Math.round(c.apparent_temperature),
        humidity: c.relative_humidity_2m,
        wind: Math.round(c.wind_speed_10m),
        code: c.weather_code,
        isDay: c.is_day === 1
      },
      daily: d.daily.time.map((date, i) => ({
        date,
        code: d.daily.weather_code[i],
        max: Math.round(d.daily.temperature_2m_max[i]),
        min: Math.round(d.daily.temperature_2m_min[i]),
        rain: d.daily.precipitation_probability_max ? d.daily.precipitation_probability_max[i] : null
      })),
      sun: d.daily.sunrise ? { rise: hhmm(d.daily.sunrise[0]), set: hhmm(d.daily.sunset[0]) } : null,
      air,
      updated: Date.now()
    };
  } catch (e) {
    console.error('[weather]', e.message);
    latest = Object.assign({}, latest, { error: e.message });
  }
  onUpdate(latest);
}

function schedule() {
  clearTimeout(timer);
  timer = setTimeout(async () => { await refresh(); schedule(); }, REFRESH_MS);
}

function start(cb) {
  onUpdate = cb;
  refresh().then(schedule);
}

async function setCity(city) {
  config.weather.city = String(city || '').trim().slice(0, 80);
  config.weather.lat = null;
  config.weather.lon = null;
  config.save();
  await refresh();
  schedule();
  return latest;
}

module.exports = { start, setCity, get: () => latest };
