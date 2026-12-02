// Виджет-студия: gallery of designs and the layer editor.
'use strict';

// ---------- bridge to Android (with a stand-in for testing in a desktop browser) ----------

const A = window.Android || makeMock();

function makeMock() {
  const ls = window.localStorage;
  const all = () => JSON.parse(ls.getItem('designs') || '[]');
  const put = (arr) => ls.setItem('designs', JSON.stringify(arr));
  return {
    start: () => JSON.stringify({ mode: new URLSearchParams(location.search).get('mode') || 'main', widgetId: 7, is24: true }),
    listDesigns: () => JSON.stringify(all().sort((a, b) => (b.created || 0) - (a.created || 0))),
    saveDesign: (json) => {
      const d = JSON.parse(json);
      const arr = all().filter((x) => x.id !== d.id);
      if (!d.created) d.created = Date.now();
      arr.push(d); put(arr); return true;
    },
    deleteDesign: (id) => put(all().filter((x) => x.id !== id)),
    battery: () => JSON.stringify({ level: 76, charging: true }),
    pickImage: () => setTimeout(() => App.onImage(null), 10),
    listApps: () => JSON.stringify([{ pkg: 'com.android.chrome', label: 'Chrome' }, { pkg: 'com.spotify.music', label: 'Spotify' }, { pkg: 'org.telegram.messenger', label: 'Telegram' }]),
    pinWidget: () => true,
    usage: () => '{}',
    choose: (id) => console.log('choose', id),
    renderPng: () => '',
    copyText: (t) => { window.__clip = t; },
    pasteText: () => window.__clip || '',
    exactAlarms: () => true,
    openAlarmSettings: () => {},
    toast: (m) => toast(m),
  };
}

// ---------- state ----------

const S = {
  start: {},
  designs: [],
  usage: {},
  screen: 'gallery',
  cur: null,          // design being edited
  sel: -1,            // index of the selected layer, -1 = the design itself
  undo: [],
  redo: [],
  lastUndo: 0,
  stageBg: 0,
  saveTimer: 0,
  drag: null,
  guides: null,
  pendingImage: null,
  apps: null,
};

const TYPE_NAMES = {
  text: 'Текст', rect: 'Прямоугольник', oval: 'Круг', image: 'Картинка', bar: 'Полоса', ring: 'Кольцо',
};
const TYPE_ICONS = { text: 'T', rect: '▭', oval: '◯', image: '🖼', bar: '▬', ring: '◔' };

const SOURCES = [
  ['battery', 'Батарея'], ['day', 'День'], ['week', 'Неделя'], ['month', 'Месяц'], ['year', 'Год'], ['value', 'Своё число'],
];

const SWATCHES = ['#ffffff', '#000000', '#94a3b8', '#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#1e1b4b'];

const CODES = [
  ['{time}', 'время'], ['{hh}', 'часы'], ['{mm}', 'минуты'], ['{date}', 'число и месяц'], ['{Day}', 'день недели'],
  ['{dy}', 'день кратко'], ['{dd}', 'число'], ['{MM}', 'месяц числом'], ['{Month}', 'месяц'], ['{yyyy}', 'год'],
  ['{battery}', 'заряд, %'], ['{charging}', '⚡ при зарядке'], ['{greeting}', 'приветствие'],
  ['{day%}', '% дня прошло'], ['{week%}', '% недели'], ['{month%}', '% месяца'], ['{year%}', '% года'],
  ['{daysleft:2027-01-01}', 'дней до даты'],
];

// ---------- helpers ----------

const $ = (sel, root) => (root || document).querySelector(sel);
const $$ = (sel, root) => Array.from((root || document).querySelectorAll(sel));
const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clone = (o) => JSON.parse(JSON.stringify(o));
const uid = () => 'd' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const round1 = (n) => Math.round(n * 10) / 10;

function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.add('hidden'), 2200);
}

function jsonCall(fn, def) {
  try { const r = fn(); return r ? JSON.parse(r) : def; } catch (e) { console.warn(e); return def; }
}

function refreshBattery() {
  const b = jsonCall(() => A.battery(), null);
  if (b) { Live.battery = b.level; Live.charging = !!b.charging; }
}

function loadDesigns() {
  S.designs = jsonCall(() => A.listDesigns(), []);
  S.usage = jsonCall(() => A.usage(), {});
}

function sizeLabel(d) {
  const s = SIZES.find((z) => z.w === d.w && z.h === d.h);
  return s ? s.label : Math.round(d.w) + '×' + Math.round(d.h);
}

function drawThumb(canvas, d, maxW, maxH) {
  const dpr = window.devicePixelRatio || 1;
  const k = Math.min(maxW / d.w, maxH / d.h);
  canvas.style.width = d.w * k + 'px';
  canvas.style.height = d.h * k + 'px';
  canvas.width = Math.ceil(d.w * k * dpr);
  canvas.height = Math.ceil(d.h * k * dpr);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawDesign(ctx, d, k * dpr);
}

// ---------- modal ----------

function openModal(html, cls) {
  const m = $('#modal');
  m.innerHTML = '<div class="sheet ' + (cls || '') + '">' + html + '</div>';
  m.classList.remove('hidden');
  return m;
}
function closeModal() {
  const m = $('#modal');
  m.classList.add('hidden');
  m.innerHTML = '';
}
function modalOpen() { return !$('#modal').classList.contains('hidden'); }

function confirmBox(text, okLabel, onOk) {
  openModal(
    '<p class="ctext">' + esc(text) + '</p>' +
    '<div class="row end"><button class="btn" data-m="cancel">Отмена</button>' +
    '<button class="btn danger" data-m="ok">' + esc(okLabel) + '</button></div>'
  );
  $('#modal').onclick = (e) => {
    const b = e.target.closest('[data-m]');
    if (e.target.id === 'modal' || (b && b.dataset.m === 'cancel')) closeModal();
    else if (b && b.dataset.m === 'ok') { closeModal(); onOk(); }
  };
}

// ---------- gallery ----------

function showGallery() {
  S.screen = 'gallery';
  S.cur = null;
  loadDesigns();
  const config = S.start.mode === 'config';
  const cards = S.designs.map((d) => {
    const n = S.usage[d.id] || 0;
    const cur = config && S.start.current === d.id;
    return '<div class="card' + (cur ? ' current' : '') + '" data-id="' + esc(d.id) + '">' +
      '<div class="thumb checker"><canvas data-thumb="' + esc(d.id) + '"></canvas></div>' +
      '<div class="meta"><b>' + esc(d.name || 'Без названия') + '</b>' +
      '<small>' + sizeLabel(d) + (n ? ' · на экране: ' + n : '') + (cur ? ' · сейчас' : '') + '</small></div></div>';
  }).join('');

  const alarms = A.exactAlarms ? A.exactAlarms() : true;
  $('#app').innerHTML =
    '<header class="top"><h1>' + (config ? 'Какой дизайн показать?' : 'Виджет-студия') + '</h1>' +
    (config ? '<p class="sub">Нажми на дизайн — виджет сразу его покажет</p>' : '<p class="sub">Рисуй виджеты слоями и ставь их на экран</p>') +
    '</header>' +
    '<div class="grid">' +
    '<button class="card new" data-act="new"><span class="plus">＋</span><span>Новый виджет</span></button>' +
    cards + '</div>' +
    (S.designs.length ? '' : '<p class="empty">Пока нет ни одного дизайна. Начни с шаблона — его можно переделать как угодно.</p>') +
    (alarms ? '' :
      '<div class="note warn"><b>Часы могут отставать</b><p>Разреши приложению точные будильники, чтобы время на виджетах менялось ровно в начале минуты.</p>' +
      '<button class="btn" data-act="alarms">Разрешить</button></div>') +
    (config ? '' :
      '<div class="note"><b>Как поставить виджет</b><p>Открой дизайн и нажми «Поставить на экран». Или долго держи палец на пустом месте рабочего стола → Виджеты → Виджет-студия, и выбери дизайн.</p>' +
      '<p>Размер виджета на экране меняется рамкой — дизайн подстроится, сохранив пропорции.</p></div>');

  $$('canvas[data-thumb]').forEach((c) => {
    const d = S.designs.find((x) => x.id === c.dataset.thumb);
    if (d) drawThumb(c, d, 150, 110);
  });
}

function redrawThumbs() {
  $$('canvas[data-thumb]').forEach((c) => {
    const d = S.designs.find((x) => x.id === c.dataset.thumb);
    if (d) drawThumb(c, d, 150, 110);
  });
  $$('canvas[data-tpl]').forEach((c) => drawThumb(c, TEMPLATES[+c.dataset.tpl], 140, 90));
}

function showNewSheet() {
  const tpls = TEMPLATES.map((t, i) =>
    '<button class="tpl" data-tpl="' + i + '"><div class="thumb checker"><canvas data-tpl="' + i + '"></canvas></div><span>' + esc(t.name) + '</span></button>'
  ).join('');
  const sizes = SIZES.map((z) => '<button class="chip" data-blank="' + z.label + '">' + z.label + '</button>').join('');
  openModal(
    '<h2>Новый виджет</h2>' +
    '<h3>С нуля, размер в клетках экрана</h3><div class="chips">' + sizes + '</div>' +
    '<h3>Или из шаблона</h3><div class="tpls">' + tpls + '</div>' +
    '<button class="btn wide ghost" data-paste="1">Вставить код дизайна из буфера</button>',
    'tall'
  );
  $$('canvas[data-tpl]').forEach((c) => drawThumb(c, TEMPLATES[+c.dataset.tpl], 140, 90));
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const t = e.target.closest('[data-tpl]');
    const b = e.target.closest('[data-blank]');
    const p = e.target.closest('[data-paste]');
    if (t) {
      const tpl = clone(TEMPLATES[+t.dataset.tpl]);
      createDesign(tpl);
    } else if (b) {
      const z = SIZES.find((s) => s.label === b.dataset.blank);
      createDesign({
        name: 'Мой виджет ' + (S.designs.length + 1), w: z.w, h: z.h,
        layers: [{ type: 'rect', name: 'Фон', x: 0, y: 0, w: z.w, h: z.h, radius: 24, fill: '#1f2937ff' }],
      });
    } else if (p) {
      const d = parseCode(A.pasteText());
      if (!d) return toast('В буфере нет кода дизайна');
      createDesign(d);
    }
  };
}

function parseCode(text) {
  try {
    const d = JSON.parse(String(text || '').trim());
    if (!d || !Array.isArray(d.layers)) return null;
    d.w = Number(d.w) || 350;
    d.h = Number(d.h) || 170;
    return d;
  } catch (e) {
    return null;
  }
}

function createDesign(base) {
  const d = clone(base);
  d.id = uid();
  d.created = Date.now();
  d.name = d.name || 'Мой виджет';
  d.tap = d.tap || { action: 'editor' };
  A.saveDesign(JSON.stringify(d));
  closeModal();
  loadDesigns();
  openEditor(d);
}

// ---------- editor ----------

function openDesign(id) {
  loadDesigns();
  const d = S.designs.find((x) => x.id === id);
  if (d) openEditor(d); else showGallery();
}

function openEditor(d) {
  S.screen = 'editor';
  S.cur = clone(d);
  S.cur.tap = S.cur.tap || { action: 'editor' };
  S.sel = -1;
  S.undo = [];
  S.redo = [];
  const config = S.start.mode === 'config';
  $('#app').innerHTML =
    '<div class="sticky">' +
    '<div class="ebar">' +
    '<button class="ib" data-act="back" aria-label="Назад">←</button>' +
    '<input class="dname" id="dname" maxlength="40" value="' + esc(S.cur.name) + '">' +
    '<button class="ib" data-act="undo" aria-label="Отменить">↶</button>' +
    '<button class="ib" data-act="redo" aria-label="Вернуть">↷</button>' +
    '<button class="ib" data-act="menu" aria-label="Ещё">⋯</button>' +
    '</div>' +
    '<div class="stagewrap bg' + S.stageBg + '" id="stagewrap"><canvas id="stage"></canvas>' +
    '<button class="bgbtn" data-act="bg" aria-label="Фон под виджетом">◐</button></div>' +
    '<div class="addbar">' +
    '<button data-add="text"><b>T</b>Текст</button>' +
    '<button data-add="clock"><b>🕒</b>Часы</button>' +
    '<button data-add="date"><b>📅</b>Дата</button>' +
    '<button data-add="rect"><b>▭</b>Фигура</button>' +
    '<button data-add="oval"><b>◯</b>Круг</button>' +
    '<button data-add="image"><b>🖼</b>Фото</button>' +
    '<button data-add="bar"><b>▬</b>Полоса</button>' +
    '<button data-add="ring"><b>◔</b>Кольцо</button>' +
    '</div></div>' +
    '<div class="panel"><div id="layers"></div><div id="props"></div></div>' +
    '<div class="bottombar"><span id="savestate" class="saved">Сохранено</span>' +
    (config
      ? '<button class="btn primary" data-act="choose">Показать на виджете</button>'
      : '<button class="btn primary" data-act="pin">Поставить на экран</button>') +
    '</div>';

  const stage = $('#stage');
  stage.addEventListener('pointerdown', onStageDown);
  stage.addEventListener('pointermove', onStageMove);
  stage.addEventListener('pointerup', onStageUp);
  stage.addEventListener('pointercancel', onStageUp);
  $('#dname').addEventListener('input', (e) => { pushUndo(); S.cur.name = e.target.value; scheduleSave(); });

  renderAll();
}

function renderAll() {
  drawStage();
  renderLayers();
  renderProps();
  updateUndoButtons();
}

function updateUndoButtons() {
  const u = $('[data-act="undo"]'), r = $('[data-act="redo"]');
  if (u) u.disabled = !S.undo.length;
  if (r) r.disabled = !S.redo.length;
}

let stageScale = 1;

function drawStage() {
  const c = $('#stage');
  if (!c || !S.cur) return;
  const wrap = $('#stagewrap');
  const d = S.cur;
  const availW = Math.max(120, wrap.clientWidth - 28);
  const availH = Math.max(110, Math.min(window.innerHeight * 0.34, 340));
  stageScale = Math.min(availW / d.w, availH / d.h);
  const dpr = window.devicePixelRatio || 1;
  const cssW = d.w * stageScale, cssH = d.h * stageScale;
  if (c.style.width !== cssW + 'px') c.style.width = cssW + 'px';
  if (c.style.height !== cssH + 'px') c.style.height = cssH + 'px';
  const pw = Math.ceil(cssW * dpr), ph = Math.ceil(cssH * dpr);
  if (c.width !== pw) c.width = pw;
  if (c.height !== ph) c.height = ph;
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, c.width, c.height);
  const P = stageScale * dpr;
  drawDesign(ctx, d, P);

  // widget edge
  ctx.save();
  ctx.setTransform(P, 0, 0, P, 0, 0);
  ctx.lineWidth = 1 / stageScale;
  ctx.setLineDash([4 / stageScale, 4 / stageScale]);
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.strokeRect(0, 0, d.w, d.h);
  ctx.restore();

  // guides while dragging
  if (S.guides) {
    ctx.save();
    ctx.setTransform(P, 0, 0, P, 0, 0);
    ctx.strokeStyle = '#ff3df5';
    ctx.lineWidth = 1 / stageScale;
    ctx.setLineDash([]);
    for (const gx of S.guides.v) { ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, d.h); ctx.stroke(); }
    for (const gy of S.guides.h) { ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(d.w, gy); ctx.stroke(); }
    ctx.restore();
  }

  // selection frame and resize handle
  const l = d.layers[S.sel];
  if (l) {
    ctx.save();
    ctx.setTransform(P, 0, 0, P, 0, 0);
    const x = +l.x || 0, y = +l.y || 0, w = +l.w || 1, h = +l.h || 1;
    if (l.rot) {
      ctx.translate(x + w / 2, y + h / 2);
      ctx.rotate(l.rot * Math.PI / 180);
      ctx.translate(-(x + w / 2), -(y + h / 2));
    }
    ctx.lineWidth = 2 / stageScale;
    ctx.setLineDash([6 / stageScale, 4 / stageScale]);
    ctx.strokeStyle = '#8b7cff';
    ctx.strokeRect(x, y, w, h);
    ctx.setLineDash([]);
    ctx.fillStyle = '#8b7cff';
    ctx.strokeStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(x + w, y + h, 9 / stageScale, 0, Math.PI * 2);
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
}

// ----- stage gestures: tap to select, drag to move, corner handle to resize -----

function stagePoint(e) {
  const r = $('#stage').getBoundingClientRect();
  return { x: (e.clientX - r.left) / stageScale, y: (e.clientY - r.top) / stageScale };
}

function toLocal(l, p) {
  const x = +l.x || 0, y = +l.y || 0, w = +l.w || 1, h = +l.h || 1;
  if (!l.rot) return p;
  const cx = x + w / 2, cy = y + h / 2, a = -l.rot * Math.PI / 180;
  const dx = p.x - cx, dy = p.y - cy;
  return { x: cx + dx * Math.cos(a) - dy * Math.sin(a), y: cy + dx * Math.sin(a) + dy * Math.cos(a) };
}

function hitLayer(p) {
  const layers = S.cur.layers;
  // the selected layer wins while it is under the finger, so overlapping layers stay easy to move
  const sel = layers[S.sel];
  if (sel && !sel.hidden && inside(sel, p)) return S.sel;
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (l.hidden || l.locked) continue;
    if (inside(l, p)) return i;
  }
  return -1;
}

function inside(l, p) {
  const q = toLocal(l, p);
  const x = +l.x || 0, y = +l.y || 0, w = +l.w || 1, h = +l.h || 1;
  const pad = 6 / stageScale;
  return q.x >= x - pad && q.x <= x + w + pad && q.y >= y - pad && q.y <= y + h + pad;
}

function onStageDown(e) {
  const p = stagePoint(e);
  const sel = S.cur.layers[S.sel];
  if (sel) {
    const q = toLocal(sel, p);
    const hx = (+sel.x || 0) + (+sel.w || 1), hy = (+sel.y || 0) + (+sel.h || 1);
    if (Math.hypot(q.x - hx, q.y - hy) < 22 / stageScale) {
      pushUndo(true);
      S.drag = { mode: 'resize', i: S.sel, start: q, w: +sel.w || 1, h: +sel.h || 1, moved: false };
      e.target.setPointerCapture(e.pointerId);
      return;
    }
  }
  const i = hitLayer(p);
  if (i < 0) {
    if (S.sel !== -1) { S.sel = -1; renderLayers(); renderProps(); drawStage(); }
    return;
  }
  if (i !== S.sel) { S.sel = i; renderLayers(); renderProps(); }
  const l = S.cur.layers[i];
  pushUndo(true);
  S.drag = { mode: 'move', i, start: p, x: +l.x || 0, y: +l.y || 0, moved: false };
  e.target.setPointerCapture(e.pointerId);
  drawStage();
}

function snap(value, size, targets, thr, out) {
  // try the layer's left, middle and right (or top, middle, bottom) against the targets
  for (const t of targets) {
    for (const [off, k] of [[0, 0], [size / 2, 1], [size, 2]]) {
      if (Math.abs(value + off - t) < thr) { out.push(t); return t - off; }
    }
  }
  return value;
}

function onStageMove(e) {
  const dr = S.drag;
  if (!dr) return;
  const l = S.cur.layers[dr.i];
  if (!l) return;
  const p = stagePoint(e);
  const d = S.cur;
  if (dr.mode === 'move') {
    const dx = p.x - dr.start.x, dy = p.y - dr.start.y;
    if (!dr.moved && Math.hypot(dx, dy) * stageScale < 3) return;
    dr.moved = true;
    const thr = 7 / stageScale;
    const gv = [], gh = [];
    l.x = round1(snap(dr.x + dx, +l.w || 1, [0, d.w / 2, d.w], thr, gv));
    l.y = round1(snap(dr.y + dy, +l.h || 1, [0, d.h / 2, d.h], thr, gh));
    S.guides = { v: gv, h: gh };
  } else {
    const q = toLocal(l, p);
    dr.moved = true;
    l.w = Math.max(4, round1(dr.w + (q.x - dr.start.x)));
    l.h = Math.max(4, round1(dr.h + (q.y - dr.start.y)));
  }
  drawStage();
}

function onStageUp() {
  const dr = S.drag;
  S.drag = null;
  S.guides = null;
  if (dr && dr.moved) {
    scheduleSave();
    renderProps();
  } else if (dr) {
    S.undo.pop(); // nothing changed
    updateUndoButtons();
  }
  drawStage();
}

// ----- layers list -----

function layerPreview(l) {
  if (l.type === 'text') return liveText(l.text).replace(/\n/g, ' ').slice(0, 28);
  if (l.type === 'bar' || l.type === 'ring') return (SOURCES.find((s) => s[0] === (l.source || 'battery')) || [0, ''])[1];
  return '';
}

function renderLayers() {
  const box = $('#layers');
  if (!box) return;
  const L = S.cur.layers;
  let html = '<div class="lhead"><span>Слои</span><button class="lnk' + (S.sel === -1 ? ' on' : '') + '" data-act="design">Настройки виджета</button></div>';
  if (!L.length) html += '<p class="hint">Добавь слой кнопками выше</p>';
  for (let i = L.length - 1; i >= 0; i--) {
    const l = L[i];
    html += '<div class="lrow' + (i === S.sel ? ' sel' : '') + (l.hidden ? ' off' : '') + '" data-layer="' + i + '">' +
      '<button class="eye" data-eye="' + i + '" aria-label="Скрыть или показать">' + (l.hidden ? '◌' : '◉') + '</button>' +
      '<span class="ticon">' + (TYPE_ICONS[l.type] || '?') + '</span>' +
      '<span class="lname">' + esc(l.name || TYPE_NAMES[l.type]) + '</span>' +
      '<small>' + esc(layerPreview(l)) + '</small></div>';
  }
  box.innerHTML = html;
}

// ----- properties -----

function hexParts(c) {
  const s = normColor(c, '#ffffffff').slice(1);
  let rgb, a = 'ff';
  if (s.length === 3) rgb = s.split('').map((ch) => ch + ch).join('');
  else { rgb = s.slice(0, 6); if (s.length === 8) a = s.slice(6, 8); }
  return { rgb: '#' + rgb.toLowerCase(), a: parseInt(a, 16) };
}

const F = {
  field: (label, inner, cls) => '<div class="f ' + (cls || '') + '"><span class="fl">' + label + '</span>' + inner + '</div>',
  range: (k, min, max, step, v, suffix) =>
    '<div class="rng"><input type="range" data-k="' + k + '" data-t="num" min="' + min + '" max="' + max + '" step="' + step + '" value="' + v + '">' +
    '<output>' + round1(v) + (suffix || '') + '</output></div>',
  num: (k, v) => '<input type="number" inputmode="decimal" data-k="' + k + '" data-t="num" value="' + round1(+v || 0) + '">',
  text: (k, v, ph) => '<input type="text" data-k="' + k + '" data-t="str" value="' + esc(v) + '" placeholder="' + esc(ph || '') + '">',
  toggle: (k, v, label) => '<label class="tg"><input type="checkbox" data-k="' + k + '" data-t="bool"' + (v ? ' checked' : '') + '><span></span>' + label + '</label>',
  seg: (k, opts, v) => '<div class="seg">' + opts.map(([val, lab]) =>
    '<button data-seg="' + k + '" data-v="' + val + '"' + (String(v) === String(val) ? ' class="on"' : '') + '>' + lab + '</button>').join('') + '</div>',
  select: (k, opts, v) => '<select data-k="' + k + '" data-t="str">' + opts.map(([val, lab]) =>
    '<option value="' + esc(val) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(lab) + '</option>').join('') + '</select>',
  color: (k, v) => {
    const p = hexParts(v);
    return '<div class="clr" data-ck="' + k + '">' +
      '<input type="color" data-part="rgb" value="' + p.rgb + '">' +
      '<div class="alpha"><span>Прозр.</span><input type="range" data-part="a" min="0" max="255" step="1" value="' + p.a + '"></div>' +
      '</div><div class="sws">' + SWATCHES.map((s) => '<button class="sw" data-sw="' + k + '" data-c="' + s + '" style="background:' + s + '"></button>').join('') + '</div>';
  },
};

function fillBlock(l, label) {
  let h = F.field(label || 'Цвет', F.color('fill', l.fill || '#ffffffff'));
  h += F.field('', F.toggle('grad', !!l.grad, 'Градиент'));
  if (l.grad) {
    h += F.field('Второй цвет', F.color('fill2', l.fill2 || '#000000ff'));
    h += F.field('Угол', F.range('angle', 0, 360, 5, +l.angle || 0, '°'));
  }
  return h;
}

function renderProps() {
  const box = $('#props');
  if (!box) return;
  const l = S.cur.layers[S.sel];
  box.innerHTML = l ? layerProps(l) : designProps();
}

function designProps() {
  const d = S.cur;
  const tap = d.tap || { action: 'editor' };
  let h = '<h3>Виджет</h3>';
  h += F.field('Размер', '<div class="chips">' + SIZES.map((z) =>
    '<button class="chip' + (z.w === d.w && z.h === d.h ? ' on' : '') + '" data-size="' + z.label + '">' + z.label + '</button>').join('') + '</div>');
  h += '<div class="pair">' + F.field('Ширина, dp', F.num('d.w', d.w)) + F.field('Высота, dp', F.num('d.h', d.h)) + '</div>';
  h += '<p class="hint">Кнопки размера растягивают и слои. Ширина и высота вручную меняют только холст.</p>';
  h += '<h3>Нажатие на виджет</h3>';
  h += F.field('Что делать', F.select('tap.action', [
    ['editor', 'Открыть этот дизайн в студии'], ['app', 'Открыть приложение'], ['url', 'Открыть ссылку'], ['none', 'Ничего'],
  ], tap.action || 'editor'));
  if (tap.action === 'app') {
    h += F.field('Приложение', '<button class="btn wide" data-act="pickapp">' + esc(tap.label || 'Выбрать…') + '</button>');
  } else if (tap.action === 'url') {
    h += F.field('Ссылка', F.text('tap.url', tap.url || '', 'https://…'));
  }
  return h;
}

function layerProps(l) {
  const i = S.sel;
  let h = '<div class="phead"><h3>' + (TYPE_ICONS[l.type] || '') + ' ' + esc(l.name || TYPE_NAMES[l.type]) + '</h3>' +
    '<div class="tools">' +
    '<button class="ib" data-act="up" aria-label="Выше"' + (i >= S.cur.layers.length - 1 ? ' disabled' : '') + '>⬆</button>' +
    '<button class="ib" data-act="down" aria-label="Ниже"' + (i <= 0 ? ' disabled' : '') + '>⬇</button>' +
    '<button class="ib" data-act="dup" aria-label="Копия">⧉</button>' +
    '<button class="ib danger" data-act="del" aria-label="Удалить">🗑</button></div></div>';

  if (l.type === 'text') {
    h += F.field('Текст', '<textarea data-k="text" data-t="str" rows="2">' + esc(l.text || '') + '</textarea>' +
      '<div class="codes">' + ['{time}', '{date}', '{Day}', '{battery}%', '{greeting}', '{day%}%'].map((c) =>
        '<button class="chip sm" data-code="' + esc(c) + '">' + esc(c) + '</button>').join('') +
      '<button class="chip sm" data-act="codes">ещё…</button></div>');
    h += F.field('Размер', F.range('size', 6, 220, 1, +l.size || 24));
    h += F.field('Шрифт', F.select('font', [
      ['sans-serif', 'Обычный'], ['condensed', 'Узкий'], ['serif', 'С засечками'], ['monospace', 'Моноширинный'],
      ['cursive', 'Рукописный'], ['casual', 'Весёлый'],
    ], l.font || 'sans-serif'));
    h += F.field('Толщина', F.range('weight', 100, 900, 100, +l.weight || 400));
    h += F.field('Выравнивание', F.seg('align', [['left', '⇤'], ['center', '↔'], ['right', '⇥']], l.align || 'center') +
      F.seg('valign', [['top', '⤒'], ['center', '↕'], ['bottom', '⤓']], l.valign || 'center'));
    h += F.field('Межбуквенный', F.range('spacing', -0.1, 0.6, 0.01, +l.spacing || 0));
    h += F.field('Межстрочный', F.range('lh', 0.7, 2.5, 0.05, l.lh == null ? 1.2 : +l.lh));
    h += F.field('', F.toggle('italic', !!l.italic, 'Курсив') + F.toggle('shadow', !!l.shadow, 'Тень'));
    h += fillBlock(l);
    h += F.field('', '<button class="btn" data-act="fittext">Рамка по тексту</button>');
  } else if (l.type === 'rect' || l.type === 'oval') {
    h += fillBlock(l, 'Заливка');
    if (l.type === 'rect') h += F.field('Скругление', F.range('radius', 0, 200, 1, +l.radius || 0));
    h += F.field('Обводка', F.range('strokeW', 0, 30, 0.5, +l.strokeW || 0));
    if (+l.strokeW > 0) h += F.field('Цвет обводки', F.color('stroke', l.stroke || '#ffffffff'));
  } else if (l.type === 'image') {
    h += F.field('Картинка', '<button class="btn wide" data-act="replaceimg">' + (l.src ? 'Заменить фото' : 'Выбрать фото') + '</button>');
    h += F.field('Вписать', F.seg('fit', [['cover', 'Заполнить'], ['contain', 'Целиком'], ['stretch', 'Растянуть']], l.fit || 'cover'));
    h += F.field('Скругление', F.range('radius', 0, 200, 1, +l.radius || 0));
  } else if (l.type === 'bar' || l.type === 'ring') {
    h += F.field('Показывает', F.select('source', SOURCES, l.source || 'battery'));
    if (l.source === 'value') h += F.field('Значение', F.range('value', 0, 100, 1, l.value == null ? 50 : +l.value, '%'));
    if (l.type === 'ring') {
      h += F.field('Толщина', F.range('thick', 1, 60, 0.5, +l.thick || 10));
      h += F.field('Начало, °', F.range('start', -180, 180, 5, l.start == null ? -90 : +l.start));
      h += F.field('', F.toggle('roundCap', l.roundCap !== false, 'Круглые концы'));
    } else {
      h += F.field('Скругление', F.range('radius', 0, 100, 1, l.radius == null ? 999 : Math.min(100, +l.radius)));
      h += F.field('', F.toggle('vertical', !!l.vertical, 'Вертикальная'));
    }
    h += fillBlock(l, 'Цвет заполнения');
    h += F.field('Цвет фона', F.color('track', l.track || '#ffffff33'));
  }

  h += '<h3>Положение</h3>';
  h += '<div class="pair">' + F.field('X', F.num('x', l.x)) + F.field('Y', F.num('y', l.y)) + '</div>';
  h += '<div class="pair">' + F.field('Ширина', F.num('w', l.w)) + F.field('Высота', F.num('h', l.h)) + '</div>';
  h += F.field('', '<div class="row wrap">' +
    '<button class="btn sm" data-act="centerh">По центру ↔</button>' +
    '<button class="btn sm" data-act="centerv">По центру ↕</button>' +
    '<button class="btn sm" data-act="fill">На весь виджет</button></div>');
  h += F.field('Поворот', F.range('rot', -180, 180, 1, +l.rot || 0, '°'));
  h += F.field('Непрозрачность', F.range('opacity', 0, 1, 0.01, l.opacity == null ? 1 : +l.opacity));
  h += F.field('Название слоя', F.text('name', l.name || '', TYPE_NAMES[l.type]));
  return h;
}

// keys whose change needs the panel rebuilt (other controls appear or disappear)
const REBUILD = ['grad', 'source', 'strokeW', 'tap.action', 'fit'];

function setProp(key, value, opts) {
  pushUndo();
  const d = S.cur;
  if (key.startsWith('d.')) {
    const k = key.slice(2);
    d[k] = (k === 'w' || k === 'h') ? Math.min(1000, Math.max(20, value || 20)) : value;
  } else if (key.startsWith('tap.')) {
    d.tap = d.tap || {};
    d.tap[key.slice(4)] = value;
  } else {
    const l = d.layers[S.sel];
    if (!l) return;
    l[key] = value;
  }
  drawStage();
  scheduleSave();
  if (key === 'text' || key === 'name' || key === 'source') renderLayers();
  if (REBUILD.includes(key) && !(opts && opts.live)) {
    // strokeW rebuilds only when the stroke colour appears or disappears
    if (key !== 'strokeW' || (opts && opts.edge)) renderProps();
  }
}

function onPropsInput(e) {
  const t = e.target;
  const live = e.type === 'input';
  if (t.dataset.part) {
    const box = t.closest('.clr');
    const rgb = $('[data-part="rgb"]', box).value;
    const a = Number($('[data-part="a"]', box).value);
    setProp(box.dataset.ck, rgb + a.toString(16).padStart(2, '0'));
    return;
  }
  const k = t.dataset.k;
  if (!k) return;
  let v;
  switch (t.dataset.t) {
    case 'num': v = Number(t.value); if (!Number.isFinite(v)) return; break;
    case 'bool': v = t.checked; break;
    default: v = t.value;
  }
  if (t.type === 'range') {
    const out = t.parentElement.querySelector('output');
    if (out) out.textContent = round1(v) + (out.textContent.match(/[°%]$/) || [''])[0];
  }
  if (k === 'strokeW') {
    const l = S.cur.layers[S.sel];
    const was = l && +l.strokeW > 0;
    setProp(k, v, { edge: was !== v > 0 });
    return;
  }
  if (t.type === 'range' && REBUILD.includes(k)) { setProp(k, v, { live }); return; }
  if (t.type === 'text' || t.tagName === 'TEXTAREA' || t.type === 'number') {
    if (e.type === 'change') return; // already applied on input
    setProp(k, v, { live: true });
    return;
  }
  setProp(k, v);
}

function insertCode(code) {
  const ta = $('#props textarea[data-k="text"]');
  if (!ta) return;
  const s = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
  const e = ta.selectionEnd != null ? ta.selectionEnd : ta.value.length;
  ta.value = ta.value.slice(0, s) + code + ta.value.slice(e);
  ta.focus();
  ta.selectionStart = ta.selectionEnd = s + code.length;
  setProp('text', ta.value);
}

function showCodes() {
  const now = new Date();
  openModal(
    '<h2>Живые значения</h2><p class="hint">Вставь код в текст — на виджете он сам заменится и будет обновляться каждую минуту.</p>' +
    '<div class="codelist">' + CODES.map(([c, what]) =>
      '<button class="coderow" data-ins="' + esc(c) + '"><code>' + esc(c) + '</code><span>' + esc(what) + '</span><b>' + esc(liveText(c, now)) + '</b></button>').join('') +
    '</div><p class="hint">В {daysleft:ГГГГ-ММ-ДД} подставь свою дату.</p>',
    'tall'
  );
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-ins]');
    if (b) { closeModal(); insertCode(b.dataset.ins); }
  };
}

// ----- adding and arranging layers -----

function addLayer(kind) {
  const d = S.cur;
  const W = d.w, H = d.h;
  const m = Math.min(W, H);
  let l;
  switch (kind) {
    case 'text': l = { type: 'text', name: 'Текст', text: 'Привет', size: Math.round(m * 0.18), w: W * 0.8, h: m * 0.3 }; break;
    case 'clock': l = { type: 'text', name: 'Часы', text: '{time}', size: Math.round(m * 0.4), weight: 300, w: W * 0.9, h: m * 0.5 }; break;
    case 'date': l = { type: 'text', name: 'Дата', text: '{Day}, {date}', size: Math.round(m * 0.12), w: W * 0.9, h: m * 0.2 }; break;
    case 'rect': l = { type: 'rect', name: 'Фигура', w: m * 0.5, h: m * 0.5, radius: 16, fill: '#8b7cffff' }; break;
    case 'oval': l = { type: 'oval', name: 'Круг', w: m * 0.5, h: m * 0.5, fill: '#22d3eeff' }; break;
    case 'bar': l = { type: 'bar', name: 'Полоса', source: 'battery', w: W * 0.8, h: Math.max(6, m * 0.08), radius: 999, fill: '#34d399ff', track: '#ffffff26' }; break;
    case 'ring': l = { type: 'ring', name: 'Кольцо', source: 'battery', w: m * 0.7, h: m * 0.7, thick: Math.max(4, m * 0.07), fill: '#facc15ff', track: '#ffffff26' }; break;
    case 'image': l = { type: 'image', name: 'Фото', src: '', fit: 'cover', w: m * 0.7, h: m * 0.7, radius: 16 }; break;
    default: return;
  }
  if (!l.fill && l.type === 'text') l.fill = '#ffffffff';
  l.w = round1(l.w); l.h = round1(l.h);
  l.x = round1((W - l.w) / 2);
  l.y = round1((H - l.h) / 2);
  pushUndo(true);
  d.layers.push(l);
  S.sel = d.layers.length - 1;
  renderAll();
  scheduleSave();
  if (kind === 'image') { S.pendingImage = { i: S.sel }; A.pickImage(); }
}

function moveLayer(delta) {
  const L = S.cur.layers, i = S.sel, j = i + delta;
  if (i < 0 || j < 0 || j >= L.length) return;
  pushUndo(true);
  [L[i], L[j]] = [L[j], L[i]];
  S.sel = j;
  renderAll();
  scheduleSave();
}

function fitText() {
  const l = S.cur.layers[S.sel];
  if (!l || l.type !== 'text') return;
  const c = document.createElement('canvas').getContext('2d');
  const size = +l.size || 24;
  c.font = fontFor(l, size);
  try { c.letterSpacing = ((+l.spacing || 0) * size) + 'px'; } catch (e) { /* old WebView */ }
  const lines = liveText(l.text).split('\n');
  const w = Math.max(...lines.map((s) => c.measureText(s).width)) + size * 0.2;
  const h = lines.length * size * (l.lh == null ? 1.2 : +l.lh);
  pushUndo(true);
  const cx = (+l.x || 0) + (+l.w || 0) / 2, cy = (+l.y || 0) + (+l.h || 0) / 2;
  l.w = round1(w); l.h = round1(h);
  l.x = round1(cx - l.w / 2); l.y = round1(cy - l.h / 2);
  renderAll();
  scheduleSave();
}

function applySizePreset(label) {
  const z = SIZES.find((s) => s.label === label);
  const d = S.cur;
  if (!z || (z.w === d.w && z.h === d.h)) return;
  pushUndo(true);
  const kx = z.w / d.w, ky = z.h / d.h, k = Math.min(kx, ky);
  for (const l of d.layers) {
    l.x = round1((+l.x || 0) * kx); l.w = round1((+l.w || 1) * kx);
    l.y = round1((+l.y || 0) * ky); l.h = round1((+l.h || 1) * ky);
    if (l.size) l.size = round1(l.size * k);
    if (l.thick) l.thick = round1(l.thick * k);
    if (l.radius && l.radius < 999) l.radius = round1(l.radius * k);
    if (l.type === 'ring' || l.type === 'oval') {
      // keep circles round
      const side = Math.min(l.w, l.h), cx = l.x + l.w / 2, cy = l.y + l.h / 2;
      if (Math.abs(l.w - l.h) > 0.5 && Math.abs(kx - ky) > 0.01 && Math.abs((l.w / kx) - (l.h / ky)) < 0.5) {
        l.w = l.h = side; l.x = round1(cx - side / 2); l.y = round1(cy - side / 2);
      }
    }
  }
  d.w = z.w; d.h = z.h;
  renderAll();
  scheduleSave();
}

// ----- undo, saving -----

function pushUndo(force) {
  if (!S.cur) return;
  const now = Date.now();
  if (!force && now - S.lastUndo < 900) return;
  S.lastUndo = now;
  S.undo.push(JSON.stringify(S.cur));
  if (S.undo.length > 80) S.undo.shift();
  S.redo = [];
  updateUndoButtons();
}

function undoRedo(from, to) {
  if (!from.length) return;
  to.push(JSON.stringify(S.cur));
  S.cur = JSON.parse(from.pop());
  S.lastUndo = 0;
  if (S.sel >= S.cur.layers.length) S.sel = -1;
  $('#dname').value = S.cur.name || '';
  renderAll();
  scheduleSave();
}

function setSaveState(saved) {
  const el = $('#savestate');
  if (!el) return;
  el.textContent = saved ? 'Сохранено' : 'Сохраняю…';
  el.className = saved ? 'saved' : 'saving';
}

function scheduleSave() {
  setSaveState(false);
  clearTimeout(S.saveTimer);
  S.saveTimer = setTimeout(saveNow, 500);
}

function saveNow() {
  clearTimeout(S.saveTimer);
  S.saveTimer = 0;
  if (!S.cur) return;
  const ok = A.saveDesign(JSON.stringify(S.cur));
  if (ok === false) toast('Не получилось сохранить');
  setSaveState(true);
}

// ----- menu and pickers -----

function showMenu() {
  openModal(
    '<h2>' + esc(S.cur.name) + '</h2>' +
    '<button class="mi" data-mi="check">Проверить, как будет на экране</button>' +
    '<button class="mi" data-mi="codes">Живые значения: время, дата, батарея…</button>' +
    '<button class="mi" data-mi="copy">Дублировать дизайн</button>' +
    '<button class="mi" data-mi="export">Скопировать код дизайна</button>' +
    '<button class="mi" data-mi="import">Заменить кодом из буфера</button>' +
    '<button class="mi danger" data-mi="delete">Удалить дизайн</button>'
  );
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-mi]');
    if (!b) return;
    const what = b.dataset.mi;
    closeModal();
    if (what === 'check') showRealRender();
    else if (what === 'codes') showCodes();
    else if (what === 'copy') {
      saveNow();
      const d = clone(S.cur);
      d.name = (d.name || 'Виджет') + ' (копия)';
      delete d.created;
      createDesign(d);
      toast('Это копия — оригинал остался в галерее');
    } else if (what === 'export') {
      A.copyText(JSON.stringify(S.cur));
      toast('Код скопирован — его можно отправить другу');
    } else if (what === 'import') {
      const d = parseCode(A.pasteText());
      if (!d) return toast('В буфере нет кода дизайна');
      pushUndo(true);
      d.id = S.cur.id; d.created = S.cur.created;
      S.cur = d;
      S.sel = -1;
      $('#dname').value = d.name || '';
      renderAll();
      scheduleSave();
    } else if (what === 'delete') {
      const n = S.usage[S.cur.id] || 0;
      confirmBox('Удалить «' + S.cur.name + '»?' + (n ? ' Виджеты на экране с ним переключатся на другой дизайн.' : ''), 'Удалить', () => {
        clearTimeout(S.saveTimer);
        A.deleteDesign(S.cur.id);
        S.cur = null;
        showGallery();
      });
    }
  };
}

function showRealRender() {
  saveNow();
  const png = A.renderPng(JSON.stringify(S.cur));
  openModal(
    '<h2>Так нарисует виджет</h2><div class="real checker">' +
    (png ? '<img src="' + png + '" alt="">' : '<p class="hint">Проверка работает только в телефоне</p>') +
    '</div><button class="btn wide" data-m="ok">Понятно</button>'
  );
  $('#modal').onclick = (e) => { if (e.target.id === 'modal' || e.target.closest('[data-m]')) closeModal(); };
}

function showAppPicker() {
  if (!S.apps) S.apps = jsonCall(() => A.listApps(), []);
  openModal(
    '<h2>Какое приложение открыть</h2><input type="search" id="appq" placeholder="Поиск">' +
    '<div class="applist" id="applist"></div>',
    'tall'
  );
  const draw = (q) => {
    q = (q || '').toLowerCase();
    $('#applist').innerHTML = S.apps.filter((a) => !q || a.label.toLowerCase().includes(q))
      .map((a) => '<button class="mi" data-pkg="' + esc(a.pkg) + '">' + esc(a.label) + '</button>').join('');
  };
  draw('');
  $('#appq').addEventListener('input', (e) => draw(e.target.value));
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-pkg]');
    if (!b) return;
    const app = S.apps.find((a) => a.pkg === b.dataset.pkg);
    pushUndo(true);
    S.cur.tap = { action: 'app', pkg: app.pkg, label: app.label };
    closeModal();
    renderProps();
    scheduleSave();
  };
}

function pin() {
  saveNow();
  let ok = false;
  try { ok = A.pinWidget(S.cur.id); } catch (e) { ok = false; }
  if (ok) {
    toast('Подтверди добавление в окне лаунчера');
  } else {
    openModal(
      '<h2>Добавь вручную</h2><p class="ctext">Долго держи палец на пустом месте рабочего стола → <b>Виджеты</b> → <b>Виджет-студия</b> → перетащи на экран и выбери «' + esc(S.cur.name) + '».</p>' +
      '<button class="btn wide" data-m="ok">Понятно</button>'
    );
    $('#modal').onclick = (e) => { if (e.target.id === 'modal' || e.target.closest('[data-m]')) closeModal(); };
  }
}

// ---------- events ----------

document.addEventListener('click', (e) => {
  if (modalOpen() && e.target.closest('#modal')) return; // modals handle their own clicks
  const t = e.target;

  const card = t.closest('.card[data-id]');
  if (card && S.screen === 'gallery') {
    if (S.start.mode === 'config') A.choose(card.dataset.id);
    else openDesign(card.dataset.id);
    return;
  }

  const add = t.closest('[data-add]');
  if (add) return addLayer(add.dataset.add);

  const eye = t.closest('[data-eye]');
  if (eye) {
    const l = S.cur.layers[+eye.dataset.eye];
    pushUndo(true);
    l.hidden = !l.hidden;
    renderLayers(); drawStage(); scheduleSave();
    return;
  }

  const row = t.closest('[data-layer]');
  if (row) {
    const i = +row.dataset.layer;
    S.sel = S.sel === i ? -1 : i;
    renderLayers(); renderProps(); drawStage();
    return;
  }

  const seg = t.closest('[data-seg]');
  if (seg) {
    setProp(seg.dataset.seg, seg.dataset.v);
    $$('[data-seg="' + seg.dataset.seg + '"]').forEach((b) => b.classList.toggle('on', b === seg));
    if (REBUILD.includes(seg.dataset.seg)) renderProps();
    return;
  }

  const sw = t.closest('[data-sw]');
  if (sw) {
    const box = sw.parentElement.previousElementSibling;
    const a = box ? Number($('[data-part="a"]', box).value) : 255;
    const c = sw.dataset.c + (a === 0 ? 255 : a).toString(16).padStart(2, '0');
    setProp(sw.dataset.sw, c);
    if (box) {
      $('[data-part="rgb"]', box).value = sw.dataset.c;
      if (a === 0) $('[data-part="a"]', box).value = 255;
    }
    return;
  }

  const code = t.closest('[data-code]');
  if (code) return insertCode(code.dataset.code);

  const size = t.closest('[data-size]');
  if (size) return applySizePreset(size.dataset.size);

  const act = t.closest('[data-act]');
  if (!act || act.disabled) return;
  const l = S.cur && S.cur.layers[S.sel];
  switch (act.dataset.act) {
    case 'new': return showNewSheet();
    case 'alarms': return A.openAlarmSettings();
    case 'back': return App.back();
    case 'undo': return undoRedo(S.undo, S.redo);
    case 'redo': return undoRedo(S.redo, S.undo);
    case 'menu': return showMenu();
    case 'bg':
      S.stageBg = (S.stageBg + 1) % 4;
      $('#stagewrap').className = 'stagewrap bg' + S.stageBg;
      return;
    case 'design': S.sel = -1; renderLayers(); renderProps(); drawStage(); return;
    case 'pin': return pin();
    case 'choose': saveNow(); return A.choose(S.cur.id);
    case 'pickapp': return showAppPicker();
    case 'codes': return showCodes();
    case 'up': return moveLayer(1);
    case 'down': return moveLayer(-1);
    case 'fittext': return fitText();
    case 'replaceimg': S.pendingImage = { i: S.sel }; return A.pickImage();
    case 'dup': {
      if (!l) return;
      pushUndo(true);
      const c = clone(l);
      c.x = round1((+c.x || 0) + 8); c.y = round1((+c.y || 0) + 8);
      S.cur.layers.splice(S.sel + 1, 0, c);
      S.sel += 1;
      renderAll(); scheduleSave();
      return;
    }
    case 'del': {
      if (!l) return;
      pushUndo(true);
      S.cur.layers.splice(S.sel, 1);
      S.sel = -1;
      renderAll(); scheduleSave();
      toast('Слой удалён — ↶ вернёт его');
      return;
    }
    case 'centerh': if (l) { pushUndo(true); l.x = round1((S.cur.w - l.w) / 2); renderProps(); drawStage(); scheduleSave(); } return;
    case 'centerv': if (l) { pushUndo(true); l.y = round1((S.cur.h - l.h) / 2); renderProps(); drawStage(); scheduleSave(); } return;
    case 'fill': if (l) { pushUndo(true); l.x = 0; l.y = 0; l.w = S.cur.w; l.h = S.cur.h; l.rot = 0; renderProps(); drawStage(); scheduleSave(); } return;
  }
});

document.addEventListener('input', (e) => { if (e.target.closest('#props')) onPropsInput(e); });
document.addEventListener('change', (e) => { if (e.target.closest('#props')) onPropsInput(e); });

window.addEventListener('resize', () => { if (S.screen === 'editor') drawStage(); });

onImageLoaded = () => {
  if (S.screen === 'editor') drawStage(); else redrawThumbs();
};

// ---------- called from Android ----------

const App = window.App = {
  back() {
    if (modalOpen()) { closeModal(); return true; }
    if (S.screen === 'editor') {
      saveNow();
      showGallery();
      return true;
    }
    return false;
  },
  onResume() {
    refreshBattery();
    if (S.screen === 'gallery') showGallery(); else drawStage();
  },
  onImage(name) {
    const p = S.pendingImage;
    S.pendingImage = null;
    if (!S.cur || !p) return;
    const l = S.cur.layers[p.i];
    if (!name) {
      if (l && l.type === 'image' && !l.src) toast('Фото не выбрано — нажми «Выбрать фото» в свойствах слоя');
      return;
    }
    if (!l || l.type !== 'image') return;
    pushUndo(true);
    l.src = name;
    renderProps(); drawStage(); scheduleSave();
  },
  openDesign(id) {
    closeModal();
    if (S.screen === 'editor') saveNow();
    openDesign(id);
  },
};

// ---------- start ----------

(function init() {
  S.start = jsonCall(() => A.start(), {}) || {};
  Live.is24 = S.start.is24 !== false;
  refreshBattery();
  if (S.start.open) openDesign(S.start.open);
  else showGallery();
  // keep clocks and battery in the editor current
  setInterval(() => {
    refreshBattery();
    if (S.screen === 'editor' && !S.drag) drawStage();
    else if (S.screen === 'gallery') redrawThumbs();
  }, 20000);
})();
