// Drawing a design on a canvas. Mirrors Renderer.kt and Live.kt — keep both in step.
'use strict';

const MONTHS = ['январь', 'февраль', 'март', 'апрель', 'май', 'июнь', 'июль', 'август', 'сентябрь', 'октябрь', 'ноябрь', 'декабрь'];
const MONTHS_GEN = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
const DAYS = ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'];
const DAYS_SHORT = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];

const Live = {
  battery: 80,
  charging: false,
  is24: true,
};

function two(n) { return String(n).padStart(2, '0'); }
function cap(s) { return s ? s[0].toUpperCase() + s.slice(1) : s; }

function liveValue(key, arg, now) {
  const H = now.getHours(), M = now.getMinutes();
  const h12 = H % 12 === 0 ? 12 : H % 12;
  const wd = (now.getDay() + 6) % 7;
  const mo = now.getMonth();
  switch (key) {
    case 'time': return Live.is24 ? two(H) + ':' + two(M) : h12 + ':' + two(M);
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

// ----- drawing -----

const ImageCache = {};
let onImageLoaded = null;

function getImage(name) {
  if (!name) return null;
  let e = ImageCache[name];
  if (!e) {
    const img = new Image();
    e = ImageCache[name] = { img, ok: false };
    img.onload = () => { e.ok = true; if (onImageLoaded) onImageLoaded(); };
    img.src = (window.IMG_BASE || '/img/') + encodeURIComponent(name);
  }
  return e.ok ? e.img : null;
}

function num(v, def) { const n = Number(v); return Number.isFinite(n) ? n : def; }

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

/** Draws design d onto ctx; s = canvas pixels per dp. */
function drawDesign(ctx, d, s, now) {
  now = now || new Date();
  ctx.save();
  ctx.scale(s, s);
  for (const l of d.layers || []) {
    if (l.hidden) continue;
    try { drawLayer(ctx, l, s, now); } catch (e) { console.warn(e); }
  }
  ctx.restore();
}

function drawLayer(ctx, l, s, now) {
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
  ctx.globalAlpha = op;
  switch (l.type) {
    case 'rect': drawShape(ctx, l, x, y, w, h, false); break;
    case 'oval': drawShape(ctx, l, x, y, w, h, true); break;
    case 'text': drawText(ctx, l, x, y, w, h, s, now); break;
    case 'image': drawImage(ctx, l, x, y, w, h); break;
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

function drawImage(ctx, l, x, y, w, h) {
  const img = getImage(l.src);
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
