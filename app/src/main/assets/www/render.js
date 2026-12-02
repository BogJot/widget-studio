// Drawing a design on a canvas, live values and schedules.
// Mirrors Renderer.kt, Live.kt, When.kt and Weather.kt — keep both sides in step.
'use strict';

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const DAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const DAYS_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

const Live = {
  battery: 80,
  charging: false,
  is24: true,
  alarm: '',
  weather: {},   // {temp, feels, tmax, tmin, humidity, wind, code, isDay, updated}
  place: null,   // {name, label, lat, lon}
};

function two(n) { return String(n).padStart(2, '0'); }
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }
function num(v, def) { const n = Number(v); return Number.isFinite(n) ? n : def; }

function clockText(H, M) {
  return Live.is24 ? two(H) + ':' + two(M) : (H % 12 === 0 ? 12 : H % 12) + ':' + two(M);
}

/** Emoji and words for a WMO weather code. Same table in Weather.kt (info). */
function weatherInfo(code, isDay) {
  const c = Number(code);
  if (c === 0) return [isDay ? '☀️' : '🌙', 'Ясно'];
  if (c === 1) return [isDay ? '🌤️' : '🌙', 'Малооблачно'];
  if (c === 2) return ['⛅', 'Облачно'];
  if (c === 3) return ['☁️', 'Пасмурно'];
  if (c === 45 || c === 48) return ['🌫️', 'Туман'];
  if (c >= 51 && c <= 57) return ['🌦️', 'Морось'];
  if (c >= 61 && c <= 67) return ['🌧️', 'Дождь'];
  if (c >= 71 && c <= 77) return ['🌨️', 'Снег'];
  if (c >= 80 && c <= 82) return ['🌧️', 'Ливень'];
  if (c === 85 || c === 86) return ['🌨️', 'Снегопад'];
  if (c >= 95) return ['⛈️', 'Гроза'];
  return ['🌡️', '–'];
}

function weatherNumber(key) {
  const w = Live.weather || {};
  if (w[key] == null || !Number.isFinite(Number(w[key]))) return '–';
  return String(Math.round(Number(w[key])));
}

function hasWeather() {
  const w = Live.weather || {};
  return w.code != null;
}

function liveValue(key, arg, now) {
  const H = now.getHours(), M = now.getMinutes();
  const h12 = H % 12 === 0 ? 12 : H % 12;
  const wd = (now.getDay() + 6) % 7;
  const mo = now.getMonth();
  switch (key) {
    case 'time': return clockText(H, M);
    case 'hh': return Live.is24 ? two(H) : two(h12);
    case 'h': return String(Live.is24 ? H : h12);
    case 'mm': return two(M);
    case 'ampm': return H < 12 ? 'AM' : 'PM';
    case 'date': return now.getDate() + ' ' + MONTHS_GEN[mo];
    case 'd': return String(now.getDate());
    case 'dd': return two(now.getDate());
    case 'MM': return two(mo + 1);
    case 'yyyy': return String(now.getFullYear());
    case 'yy': return two(now.getFullYear() % 100);
    case 'month': return MONTHS[mo];
    case 'Month': return cap(MONTHS[mo]);
    case 'mon': return MONTHS[mo].slice(0, 3);
    case 'day': return DAYS[wd];
    case 'Day': return cap(DAYS[wd]);
    case 'dy': return DAYS_SHORT[wd];
    case 'Dy': return cap(DAYS_SHORT[wd]);
    case 'battery': return String(Live.battery);
    case 'charging': return Live.charging ? '⚡' : '';
    case 'greeting':
      if (H >= 5 && H <= 11) return 'Доброе утро';
      if (H >= 12 && H <= 16) return 'Добрый день';
      if (H >= 17 && H <= 22) return 'Добрый вечер';
      return 'Доброй ночи';
    case 'daysleft': {
      const m = /^\s*(\d{4})-(\d{2})-(\d{2})\s*$/.exec(arg || '');
      if (!m) return '?';
      const target = Date.UTC(+m[1], +m[2] - 1, +m[3]);
      const today = Date.UTC(now.getFullYear(), mo, now.getDate());
      return String(Math.round((target - today) / 864e5));
    }
    case 'day%': case 'week%': case 'month%': case 'year%':
      return String(Math.round(progressOf(key.slice(0, -1), 0, now) * 100));
    case 'temp': case 'feels': case 'tmax': case 'tmin': case 'humidity': case 'wind':
      return weatherNumber(key);
    case 'weather': return hasWeather() ? weatherInfo(Live.weather.code, Live.weather.isDay !== 0)[1] : '–';
    case 'wicon': return hasWeather() ? weatherInfo(Live.weather.code, Live.weather.isDay !== 0)[0] : '';
    case 'city': return Live.place && Live.place.name ? Live.place.name : '–';
    case 'alarm': return Live.alarm || '';
  }
  return null;
}

function liveText(template, now) {
  now = now || new Date();
  return String(template || '').replace(/\{([A-Za-z]+%?)(?::([^}]*))?\}/g, (all, key, arg) => {
    const v = liveValue(key, arg || '', now);
    return v === null ? all : v;
  });
}

function daysInMonth(d) { return new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate(); }
function dayOfYear(d) {
  return Math.round((Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) - Date.UTC(d.getFullYear(), 0, 1)) / 864e5) + 1;
}
function daysInYear(d) { const y = d.getFullYear(); return (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0 ? 366 : 365; }

function progressOf(source, fixed, now) {
  now = now || new Date();
  const minOfDay = now.getHours() * 60 + now.getMinutes();
  const wd = (now.getDay() + 6) % 7;
  let p;
  switch (source) {
    case 'battery': p = Live.battery / 100; break;
    case 'day': p = minOfDay / 1440; break;
    case 'week': p = (wd * 1440 + minOfDay) / (7 * 1440); break;
    case 'month': p = ((now.getDate() - 1) * 1440 + minOfDay) / (daysInMonth(now) * 1440); break;
    case 'year': p = ((dayOfYear(now) - 1) * 1440 + minOfDay) / (daysInYear(now) * 1440); break;
    default: p = (Number(fixed) || 0) / 100;
  }
  return Math.min(1, Math.max(0, p));
}

// ----- schedules (When.kt) -----

function parseHM(s) {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(s || '').trim());
  if (!m) return 0;
  return Math.min(1439, Math.max(0, (+m[1]) * 60 + (+m[2])));
}

function parseYMD(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || '').trim());
  return m ? { y: +m[1], m: +m[2], d: +m[3] } : null;
}

/** Does rule w hold at moment now? No rule = always. A 22:00–06:00 window belongs to the day it starts on. */
function whenMatches(w, now) {
  if (!w) return true;
  const minute = now.getHours() * 60 + now.getMinutes();
  let day = now;
  if (w.allDay === false) {
    const from = parseHM(w.from), to = parseHM(w.to);
    if (from < to) {
      if (minute < from || minute >= to) return false;
    } else if (from > to) {
      if (minute >= from) {
        // evening part: today
      } else if (minute < to) {
        day = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1, 12);
      } else {
        return false;
      }
    }
  }
  return whenDayMatches(w, day);
}

function whenDayMatches(w, day) {
  if (w.on === 'dates') {
    const d1 = parseYMD(w.date1);
    if (!d1) return false;
    const d2 = parseYMD(w.date2) || d1;
    const y = day.getFullYear(), m = day.getMonth() + 1, d = day.getDate();
    if (w.yearly) {
      const x = m * 100 + d, s = d1.m * 100 + d1.d, e = d2.m * 100 + d2.d;
      return s <= e ? (x >= s && x <= e) : (x >= s || x <= e);
    }
    const x = y * 10000 + m * 100 + d;
    const s = d1.y * 10000 + d1.m * 100 + d1.d, e = d2.y * 10000 + d2.m * 100 + d2.d;
    return s <= e ? (x >= s && x <= e) : (x >= e && x <= s);
  }
  if (!Array.isArray(w.days)) return true;
  return w.days.indexOf((day.getDay() + 6) % 7) >= 0;
}

/** Which of n items is up when they take turns every periodMin minutes, counted on local time. */
function cycleIndex(now, periodMin, n) {
  if (n <= 1) return 0;
  const p = Math.max(1, Math.floor(periodMin));
  const localMin = Math.floor((now.getTime() - now.getTimezoneOffset() * 60000) / 60000);
  const k = Math.floor(localMin / p);
  return ((k % n) + n) % n;
}

/** The design a widget shows at `now`: first matching rule, else the round, else the design itself. */
function resolveDesign(d, now, lookup) {
  const sch = d && d.schedule;
  if (!sch) return { design: d, via: 'self' };
  const get = (id) => (!id ? null : id === d.id ? d : lookup(id));
  const rules = Array.isArray(sch.rules) ? sch.rules : [];
  for (let i = 0; i < rules.length; i++) {
    const r = rules[i];
    if (!r || r.off) continue;
    if (!whenMatches(r.when || null, now)) continue;
    const t = get(r.design);
    if (!t) continue;
    return { design: t, via: 'rule', index: i };
  }
  const rot = sch.rotate;
  if (rot && rot.on) {
    const list = (Array.isArray(rot.designs) ? rot.designs : []).map(get).filter(Boolean);
    if (list.length) {
      const unit = rot.unit === 'hour' ? 60 : rot.unit === 'day' ? 1440 : 1;
      const k = cycleIndex(now, Math.max(1, Math.floor(num(rot.every, 10))) * unit, list.length);
      return { design: list[k], via: 'rotate', index: k };
    }
  }
  return { design: d, via: 'self' };
}

// ----- drawing -----

const ImageCache = {};
let onImageLoaded = null;

function imageUrl(name) { return (window.IMG_BASE || '/img/') + encodeURIComponent(name); }

function getImage(name) {
  if (!name) return null;
  let e = ImageCache[name];
  if (!e) {
    const img = new Image();
    e = ImageCache[name] = { img, ok: false };
    img.onload = () => { e.ok = true; if (onImageLoaded) onImageLoaded(); };
    img.src = imageUrl(name);
  }
  return e.ok ? e.img : null;
}

function gradientLine(angle, x, y, w, h) {
  const r = angle * Math.PI / 180, dx = Math.cos(r), dy = Math.sin(r);
  const half = (Math.abs(w * dx) + Math.abs(h * dy)) / 2;
  const cx = x + w / 2, cy = y + h / 2;
  return [cx - dx * half, cy - dy * half, cx + dx * half, cy + dy * half];
}

function normColor(c, def) {
  if (typeof c !== 'string') return def;
  const s = c.trim();
  return /^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(s) ? s : def;
}

function fillStyle(ctx, l, x, y, w, h, key) {
  const c1 = normColor(l[key || 'fill'], '#ffffffff');
  if (!l.grad) return c1;
  const g = gradientLine(num(l.angle, 0), x, y, w, h);
  const lg = ctx.createLinearGradient(g[0], g[1], g[2], g[3]);
  lg.addColorStop(0, c1);
  lg.addColorStop(1, normColor(l.fill2, '#000000ff'));
  return lg;
}

function roundRectPath(ctx, x, y, w, h, r) {
  r = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.arcTo(x + w, y, x + w, y + r, r);
  ctx.lineTo(x + w, y + h - r);
  ctx.arcTo(x + w, y + h, x + w - r, y + h, r);
  ctx.lineTo(x + r, y + h);
  ctx.arcTo(x, y + h, x, y + h - r, r);
  ctx.lineTo(x, y + r);
  ctx.arcTo(x, y, x + r, y, r);
  ctx.closePath();
}

const FONT_FAMILIES = {
  'sans-serif': 'sans-serif',
  serif: 'serif',
  monospace: 'monospace',
  condensed: '"sans-serif-condensed", "Roboto Condensed", "Arial Narrow", sans-serif',
  cursive: 'cursive',
  casual: 'casual, "Comic Sans MS", cursive',
};

/** Is layer l on the widget at moment now (not hidden, and its "when" holds)? */
function layerShown(l, now) {
  return !l.hidden && whenMatches(l.when || null, now);
}

/**
 * Draws design d onto ctx; s = canvas pixels per dp.
 * opts.ghost = index of a layer to draw faintly even when its schedule hides it (the selected one in the editor).
 */
function drawDesign(ctx, d, s, now, opts) {
  now = now || new Date();
  ctx.save();
  ctx.scale(s, s);
  const layers = d.layers || [];
  for (let i = 0; i < layers.length; i++) {
    const l = layers[i];
    if (l.hidden) continue;
    let alpha = 1;
    if (!whenMatches(l.when || null, now)) {
      if (opts && opts.ghost === i) alpha = 0.28; else continue;
    }
    try { drawLayer(ctx, l, s, now, alpha); } catch (e) { console.warn(e); }
  }
  ctx.restore();
}

function drawLayer(ctx, l, s, now, alphaMul) {
  const x = num(l.x, 0), y = num(l.y, 0);
  const w = Math.max(1, num(l.w, 100)), h = Math.max(1, num(l.h, 100));
  const rot = num(l.rot, 0);
  const op = Math.min(1, Math.max(0, num(l.opacity, 1)));
  if (op <= 0) return;
  ctx.save();
  if (rot) {
    ctx.translate(x + w / 2, y + h / 2);
    ctx.rotate(rot * Math.PI / 180);
    ctx.translate(-(x + w / 2), -(y + h / 2));
  }
  ctx.globalAlpha = op * (alphaMul == null ? 1 : alphaMul);
  switch (l.type) {
    case 'rect': drawShape(ctx, l, x, y, w, h, false); break;
    case 'oval': drawShape(ctx, l, x, y, w, h, true); break;
    case 'text': drawText(ctx, l, x, y, w, h, s, now); break;
    case 'image': drawImage(ctx, l, x, y, w, h, now); break;
    case 'bar': drawBar(ctx, l, x, y, w, h, now); break;
    case 'ring': drawRing(ctx, l, x, y, w, h, now); break;
  }
  ctx.restore();
}

function drawShape(ctx, l, x, y, w, h, oval) {
  const r = Math.min(Math.max(0, num(l.radius, 0)), w / 2, h / 2);
  ctx.fillStyle = fillStyle(ctx, l, x, y, w, h);
  if (oval) {
    ctx.beginPath();
    ctx.ellipse(x + w / 2, y + h / 2, w / 2, h / 2, 0, 0, Math.PI * 2);
  } else {
    roundRectPath(ctx, x, y, w, h, r);
  }
  ctx.fill();
  const sw = num(l.strokeW, 0);
  if (sw > 0) {
    ctx.lineWidth = sw;
    ctx.strokeStyle = normColor(l.stroke, '#ffffffff');
    if (oval) {
      ctx.beginPath();
      ctx.ellipse(x + w / 2, y + h / 2, Math.max(0, w / 2 - sw / 2), Math.max(0, h / 2 - sw / 2), 0, 0, Math.PI * 2);
    } else {
      roundRectPath(ctx, x + sw / 2, y + sw / 2, w - sw, h - sw, Math.max(0, r - sw / 2));
    }
    ctx.stroke();
  }
}

function fontFor(l, size) {
  const weight = Math.min(900, Math.max(100, Math.round(num(l.weight, 400) / 100) * 100));
  const fam = FONT_FAMILIES[l.font] || 'sans-serif';
  return (l.italic ? 'italic ' : '') + weight + ' ' + size + 'px ' + fam;
}

function drawText(ctx, l, x, y, w, h, s, now) {
  const text = liveText(l.text, now);
  if (!text) return;
  const size = Math.min(1000, Math.max(1, num(l.size, 24)));
  ctx.font = fontFor(l, size);
  try { ctx.letterSpacing = (num(l.spacing, 0) * size) + 'px'; } catch (e) { /* old WebView */ }
  ctx.fillStyle = fillStyle(ctx, l, x, y, w, h);
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  if (l.shadow) {
    ctx.shadowColor = 'rgba(0,0,0,0.53)';
    ctx.shadowBlur = (size * 0.12 + 1) * 1.2 * s;
    ctx.shadowOffsetX = 0;
    ctx.shadowOffsetY = (size * 0.04 + 0.5) * s;
  }
  const lines = text.split('\n');
  const lineH = size * num(l.lh, 1.2);
  const total = lines.length * lineH;
  const top = l.valign === 'top' ? y : l.valign === 'bottom' ? y + h - total : y + (h - total) / 2;
  const probe = ctx.measureText('Hgу');
  const asc = probe.fontBoundingBoxAscent != null ? probe.fontBoundingBoxAscent : size * 0.93;
  const desc = probe.fontBoundingBoxDescent != null ? probe.fontBoundingBoxDescent : size * 0.24;
  lines.forEach((line, i) => {
    const cy = top + i * lineH + lineH / 2;
    const base = cy + (asc - desc) / 2;
    const tw = ctx.measureText(line).width;
    const tx = l.align === 'left' ? x : l.align === 'right' ? x + w - tw : x + (w - tw) / 2;
    ctx.fillText(line, tx, base);
  });
}

/** One photo, or several taking turns every `every` minutes (a slideshow). */
function imageNameAt(l, now) {
  if (Array.isArray(l.srcs) && l.srcs.length) {
    return l.srcs[cycleIndex(now, Math.max(1, Math.floor(num(l.every, 60))), l.srcs.length)];
  }
  return l.src;
}

function drawImage(ctx, l, x, y, w, h, now) {
  const img = getImage(imageNameAt(l, now || new Date()));
  if (!img) {
    // placeholder until a picture is chosen or loaded
    ctx.fillStyle = 'rgba(255,255,255,0.12)';
    roundRectPath(ctx, x, y, w, h, num(l.radius, 0));
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.font = Math.max(8, Math.min(w, h) * 0.3) + 'px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('🖼', x + w / 2, y + h / 2);
    return;
  }
  const bw = img.naturalWidth, bh = img.naturalHeight;
  let sx = 0, sy = 0, sw = bw, sh = bh, dx = x, dy = y, dw = w, dh = h;
  if (l.fit === 'contain') {
    const k = Math.min(w / bw, h / bh);
    dw = bw * k; dh = bh * k; dx = x + (w - dw) / 2; dy = y + (h - dh) / 2;
  } else if (l.fit !== 'stretch') {
    const k = Math.max(w / bw, h / bh);
    sw = w / k; sh = h / k; sx = (bw - sw) / 2; sy = (bh - sh) / 2;
  }
  ctx.save();
  roundRectPath(ctx, dx, dy, dw, dh, num(l.radius, 0));
  ctx.clip();
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, sx, sy, sw, sh, dx, dy, dw, dh);
  ctx.restore();
}

function drawBar(ctx, l, x, y, w, h, now) {
  const p = progressOf(l.source || 'battery', num(l.value, 50), now);
  roundRectPath(ctx, x, y, w, h, num(l.radius, 999));
  ctx.fillStyle = normColor(l.track, '#ffffff33');
  ctx.fill();
  if (p <= 0) return;
  ctx.save();
  roundRectPath(ctx, x, y, w, h, num(l.radius, 999));
  ctx.clip();
  ctx.fillStyle = fillStyle(ctx, l, x, y, w, h);
  if (l.vertical) ctx.fillRect(x, y + h * (1 - p), w, h * p);
  else ctx.fillRect(x, y, w * p, h);
  ctx.restore();
}

function drawRing(ctx, l, x, y, w, h, now) {
  const p = progressOf(l.source || 'battery', num(l.value, 50), now);
  const t = Math.min(Math.max(0.5, num(l.thick, 10)), Math.min(w, h) / 2);
  const cx = x + w / 2, cy = y + h / 2, rx = Math.max(0.1, w / 2 - t / 2), ry = Math.max(0.1, h / 2 - t / 2);
  ctx.lineWidth = t;
  ctx.strokeStyle = normColor(l.track, '#ffffff33');
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
  ctx.stroke();
  if (p <= 0) return;
  const start = num(l.start, -90) * Math.PI / 180;
  ctx.strokeStyle = fillStyle(ctx, l, x, y, w, h);
  ctx.lineCap = l.roundCap === false ? 'butt' : 'round';
  ctx.beginPath();
  ctx.ellipse(cx, cy, rx, ry, 0, start, start + Math.PI * 2 * p);
  ctx.stroke();
}
