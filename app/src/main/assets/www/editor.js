// The design editor: live preview on top, four tabs below (Layers, Properties, Schedule, Widget).
'use strict';

const TYPE_NAMES = {
  text: 'Текст', rect: 'Фигура', oval: 'Круг', image: 'Фото', bar: 'Полоса', ring: 'Кольцо',
};
const TYPE_ICONS = { text: 'T', rect: '▭', oval: '◯', image: '🖼', bar: '▬', ring: '◔' };

const SOURCES = [
  ['battery', 'Заряд батареи'], ['day', 'Сколько дня прошло'], ['week', 'Сколько недели прошло'],
  ['month', 'Сколько месяца прошло'], ['year', 'Сколько года прошло'], ['value', 'Своё число'],
];

const CODES = [
  ['{time}', 'время'], ['{hh}', 'часы'], ['{mm}', 'минуты'], ['{date}', 'число и месяц'], ['{Day}', 'день недели'],
  ['{dy}', 'день кратко'], ['{dd}', 'число'], ['{MM}', 'месяц числом'], ['{Month}', 'месяц'], ['{yyyy}', 'год'],
  ['{battery}', 'заряд, %'], ['{charging}', '⚡ при зарядке'], ['{greeting}', 'приветствие'],
  ['{temp}', 'температура'], ['{feels}', 'ощущается'], ['{weather}', 'небо словами'], ['{wicon}', 'значок погоды'],
  ['{tmax}', 'макс. за день'], ['{tmin}', 'мин. за день'], ['{wind}', 'ветер, м/с'], ['{humidity}', 'влажность, %'], ['{city}', 'город'],
  ['{alarm}', 'ближайший будильник'],
  ['{day%}', '% дня прошло'], ['{week%}', '% недели'], ['{month%}', '% месяца'], ['{year%}', '% года'],
  ['{daysleft:2027-01-01}', 'дней до даты'],
];

const PHOTO_EVERY = [[1, '1 минуту'], [5, '5 минут'], [15, '15 минут'], [30, '30 минут'], [60, '1 час'], [180, '3 часа'], [360, '6 часов'], [1440, '1 день']];

// ---------- open ----------

function openDesign(id) {
  loadDesigns();
  const d = S.designs.find((x) => x.id === id);
  if (d) openEditor(d); else showGallery();
}

function openEditor(d) {
  S.screen = 'editor';
  S.cur = clone(d);
  S.cur.tap = S.cur.tap || { action: 'editor' };
  S.cur.layers = Array.isArray(S.cur.layers) ? S.cur.layers : [];
  S.sel = -1;
  S.undo = [];
  S.redo = [];
  S.sim = null;
  S.weekOffset = 0;
  S.tab = 'layers';
  const config = S.start.mode === 'config';
  $('#app').innerHTML =
    '<div class="sticky">' +
    '<div class="ebar">' +
    '<button class="ib" data-act="back" aria-label="Назад к галерее">←</button>' +
    '<input class="dname" id="dname" maxlength="40" value="' + esc(S.cur.name) + '" aria-label="Название">' +
    '<button class="ib" data-act="undo" aria-label="Отменить">↶</button>' +
    '<button class="ib" data-act="redo" aria-label="Вернуть">↷</button>' +
    '</div>' +
    '<div class="stagewrap bg' + S.stageBg + '" id="stagewrap">' +
    '<button class="simchip" id="simchip" data-act="sim">🕒 Сейчас</button>' +
    '<canvas id="stage"></canvas>' +
    '<button class="bgbtn" data-act="bg" aria-label="Сменить фон под виджетом">◐</button>' +
    '<div class="banner hidden" id="banner"></div>' +
    '</div>' +
    (S.prefs.dragHint ? '' : '<p class="coach" id="coach">Нажми на элемент — изменить. Тяни — подвинуть. Кружок в углу — размер.</p>') +
    '<nav class="tabs">' +
    '<button data-tab="layers"><i>☰</i>Слои</button>' +
    '<button data-tab="props"><i>✎</i>Свойства</button>' +
    '<button data-tab="schedule"><i>⏱</i>Расписание<em class="dot hidden" id="schdot"></em></button>' +
    '<button data-tab="widget"><i>⚙</i>Виджет</button>' +
    '</nav></div>' +
    '<div class="panel" id="tab-body"></div>' +
    '<div class="bottombar"><span id="savestate" class="saved">✓ Сохранено</span>' +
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
  renderTab();
  updateTabBadges();
  updateUndoButtons();
  updateSimChip();
}

function setTab(tab) {
  if (S.tab === tab && $('#tab-body').childElementCount) return;
  S.tab = tab;
  renderTab();
  window.scrollTo(0, 0);
}

function renderTab() {
  $$('.tabs [data-tab]').forEach((b) => b.classList.toggle('on', b.dataset.tab === S.tab));
  switch (S.tab) {
    case 'layers': renderLayers(); break;
    case 'props': renderProps(); break;
    case 'schedule': renderScheduleTab(); break;
    case 'widget': renderWidgetTab(); break;
  }
}

function updateTabBadges() {
  const dot = $('#schdot');
  if (dot) dot.classList.toggle('hidden', !hasSchedule(S.cur) && !S.cur.layers.some((l) => l.when));
}

function updateUndoButtons() {
  const u = $('[data-act="undo"]'), r = $('[data-act="redo"]');
  if (u) u.disabled = !S.undo.length;
  if (r) r.disabled = !S.redo.length;
}

// ---------- stage ----------

let stageScale = 1;

function drawStage() {
  const c = $('#stage');
  if (!c || !S.cur) return;
  const wrap = $('#stagewrap');
  const d = S.cur;
  const availW = Math.max(120, wrap.clientWidth - 28);
  const availH = Math.max(110, Math.min(window.innerHeight * 0.27, 260));
  stageScale = Math.min(availW / d.w, availH / d.h);
  const dpr = window.devicePixelRatio || 1;
  const cssW = d.w * stageScale, cssH = d.h * stageScale;
  c.style.width = cssW + 'px';
  c.style.height = cssH + 'px';
  const pw = Math.ceil(cssW * dpr), ph = Math.ceil(cssH * dpr);
  if (c.width !== pw) c.width = pw;
  if (c.height !== ph) c.height = ph;
  const ctx = c.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, c.width, c.height);
  const P = stageScale * dpr;
  const now = previewNow();
  drawDesign(ctx, d, P, now, { ghost: S.sel });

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
    if (!l.locked) {
      ctx.fillStyle = '#8b7cff';
      ctx.strokeStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(x + w, y + h, 9 / stageScale, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  }
  updateBanner(now);
}

/** Tells when the schedule would put a different design on the widget at the previewed moment. */
function updateBanner(now) {
  const b = $('#banner');
  if (!b) return;
  const msgs = [];
  const r = resolveDesign(S.cur, now, lookupDesign);
  if (r.design && r.design.id !== S.cur.id) {
    msgs.push('⏱ ' + (S.sim ? 'В это время' : 'Сейчас') + ' виджет покажет <b>«' + esc(r.design.name) + '»</b>' +
      ' <button class="lnk" data-act="open-other" data-id="' + esc(r.design.id) + '">Открыть</button>');
  }
  const l = S.cur.layers[S.sel];
  if (l && !l.hidden && !whenMatches(l.when || null, now)) msgs.push('Выбранный слой в это время скрыт по расписанию');
  b.innerHTML = msgs.join('<br>');
  b.classList.toggle('hidden', !msgs.length);
}

// ----- gestures: tap to select, drag to move, corner handle to resize -----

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

function inside(l, p) {
  const q = toLocal(l, p);
  const x = +l.x || 0, y = +l.y || 0, w = +l.w || 1, h = +l.h || 1;
  const pad = 6 / stageScale;
  return q.x >= x - pad && q.x <= x + w + pad && q.y >= y - pad && q.y <= y + h + pad;
}

function hitLayer(p) {
  const layers = S.cur.layers;
  const now = previewNow();
  // the selected layer wins while it is under the finger, so overlapping layers stay easy to move
  const sel = layers[S.sel];
  if (sel && !sel.hidden && !sel.locked && inside(sel, p)) return S.sel;
  for (let i = layers.length - 1; i >= 0; i--) {
    const l = layers[i];
    if (!layerShown(l, now) || l.locked) continue;
    if (inside(l, p)) return i;
  }
  return -1;
}

function onStageDown(e) {
  const p = stagePoint(e);
  const sel = S.cur.layers[S.sel];
  if (sel && !sel.locked) {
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
    if (S.sel !== -1) { S.sel = -1; drawStage(); if (S.tab === 'props' || S.tab === 'layers') renderTab(); }
    return;
  }
  if (i !== S.sel) {
    S.sel = i;
    S.tab = 'props';
    renderTab();
  }
  const l = S.cur.layers[i];
  pushUndo(true);
  S.drag = { mode: 'move', i, start: p, x: +l.x || 0, y: +l.y || 0, moved: false };
  e.target.setPointerCapture(e.pointerId);
  drawStage();
}

function snap(value, size, targets, thr, out) {
  for (const t of targets) {
    for (const off of [0, size / 2, size]) {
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
    if (S.tab === 'props') refreshPositionFields();
    if (!S.prefs.dragHint) {
      S.prefs.dragHint = true;
      savePrefs();
      const c = $('#coach');
      if (c) c.remove();
    }
  } else if (dr) {
    S.undo.pop(); // nothing changed
    updateUndoButtons();
  }
  drawStage();
}

function refreshPositionFields() {
  const l = S.cur.layers[S.sel];
  if (!l) return;
  ['x', 'y', 'w', 'h'].forEach((k) => {
    const el = $('#tab-body input[data-k="' + k + '"]');
    if (el) el.value = round1(+l[k] || 0);
  });
}

// ---------- Layers tab ----------

function layerPreview(l) {
  if (l.type === 'text') return liveText(l.text, previewNow()).replace(/\n/g, ' ').slice(0, 30);
  if (l.type === 'bar' || l.type === 'ring') return (SOURCES.find((s) => s[0] === (l.source || 'battery')) || [0, ''])[1];
  if (l.type === 'image') {
    const n = Array.isArray(l.srcs) ? l.srcs.length : (l.src ? 1 : 0);
    return n > 1 ? 'слайдшоу, ' + n + ' фото' : n ? '1 фото' : 'фото не выбрано';
  }
  return '';
}

function renderLayers() {
  if (S.tab !== 'layers') return;
  const box = $('#tab-body');
  const L = S.cur.layers;
  const now = previewNow();
  let html = '<button class="btn wide addbtn" data-act="add">＋ Добавить элемент</button>';
  if (!L.length) html += '<div class="empty-state"><div class="big">🧩</div><b>Пока пусто</b><p>Добавь текст, часы, фото или фигуру — и собери из них свой виджет.</p></div>';
  for (let i = L.length - 1; i >= 0; i--) {
    const l = L[i];
    const scheduledOut = !l.hidden && !whenMatches(l.when || null, now);
    html += '<div class="lrow' + (i === S.sel ? ' sel' : '') + (l.hidden ? ' off' : '') + (scheduledOut ? ' later' : '') + '" data-layer="' + i + '">' +
      '<button class="eye" data-eye="' + i + '" aria-label="' + (l.hidden ? 'Показать' : 'Скрыть') + '">' + (l.hidden ? '🙈' : '👁') + '</button>' +
      '<span class="ticon t-' + l.type + '">' + (TYPE_ICONS[l.type] || '?') + '</span>' +
      '<div class="lmain"><b>' + esc(l.name || TYPE_NAMES[l.type]) + '</b><small>' + esc(layerPreview(l)) +
      (scheduledOut ? ' · сейчас скрыт' : '') + '</small></div>' +
      (l.when ? '<span class="mini" title="' + esc(whenSummary(l.when)) + '">⏱</span>' : '') +
      (l.locked ? '<span class="mini">🔒</span>' : '') +
      '<span class="chev">›</span></div>';
  }
  if (L.length) html += '<p class="hint center">Верхний в списке — поверх остальных. Нажми на слой, чтобы изменить его.</p>';
  box.innerHTML = html;
}

// ---------- Properties tab ----------

function fillBlock(l) {
  let h = F.field('Цвет', F.color('fill', l.fill || '#ffffffff'));
  h += F.toggle('grad', !!l.grad, 'Градиент из двух цветов');
  if (l.grad) {
    h += F.field('Второй цвет', F.color('fill2', l.fill2 || '#000000ff'));
    h += F.field('Направление', F.range('angle', 0, 360, 5, +l.angle || 0, '°'));
  }
  return h;
}

function renderProps() {
  if (S.tab !== 'props') return;
  const box = $('#tab-body');
  const l = S.cur.layers[S.sel];
  if (!l) {
    box.innerHTML = '<div class="empty-state"><div class="big">👆</div><b>Выбери, что изменить</b>' +
      '<p>Нажми на элемент на превью или выбери слой в списке.</p><button class="btn" data-tab="layers">Открыть слои</button></div>';
    return;
  }
  box.innerHTML = layerProps(l);
}

function layerProps(l) {
  const i = S.sel;
  let h = '<div class="phead"><span class="ticon t-' + l.type + '">' + (TYPE_ICONS[l.type] || '') + '</span>' +
    '<input class="lname-in" data-k="name" data-t="str" value="' + esc(l.name || '') + '" placeholder="' + esc(TYPE_NAMES[l.type]) + '" aria-label="Название слоя">' +
    '<div class="tools">' +
    '<button class="ib" data-act="up" aria-label="Выше других"' + (i >= S.cur.layers.length - 1 ? ' disabled' : '') + '>⬆</button>' +
    '<button class="ib" data-act="down" aria-label="Ниже других"' + (i <= 0 ? ' disabled' : '') + '>⬇</button>' +
    '<button class="ib" data-act="dup" aria-label="Копия слоя">⧉</button>' +
    '<button class="ib danger" data-act="del" aria-label="Удалить слой">🗑</button></div></div>';

  if (l.type === 'text') {
    h += F.section('content', 'Текст',
      '<textarea data-k="text" data-t="str" rows="2">' + esc(l.text || '') + '</textarea>' +
      '<p class="hint">Коды в фигурных скобках сами превращаются во время, дату, погоду. Нажми, чтобы вставить:</p>' +
      '<div class="codes">' + ['{time}', '{date}', '{Day}', '{battery}%', '{temp}°', '{greeting}'].map((c) =>
        '<button class="chip sm code" data-code="' + esc(c) + '">' + esc(c) + '</button>').join('') +
      '<button class="chip sm" data-act="codes">Все значения…</button>' +
      '<button class="chip sm" data-act="emoji">⭐ Значок</button></div>');
    h += F.section('font', 'Шрифт',
      F.field('Размер', F.range('size', 6, 220, 1, +l.size || 24)) +
      F.field('Начертание', F.select('font', [
        ['sans-serif', 'Обычный'], ['condensed', 'Узкий'], ['serif', 'С засечками'], ['monospace', 'Моноширинный'],
        ['cursive', 'Рукописный'], ['casual', 'Весёлый'],
      ], l.font || 'sans-serif')) +
      F.field('Толщина', F.range('weight', 100, 900, 100, +l.weight || 400)) +
      F.field('Выравнивание', F.seg('align', [['left', '⇤ Слева'], ['center', '↔ Центр'], ['right', 'Справа ⇥']], l.align || 'center', 'full')) +
      F.field('По высоте', F.seg('valign', [['top', 'Сверху'], ['center', 'Посередине'], ['bottom', 'Снизу']], l.valign || 'center', 'full')) +
      '<div class="row wrap">' + F.toggle('italic', !!l.italic, 'Курсив') + F.toggle('shadow', !!l.shadow, 'Тень') + '</div>' +
      F.field('Расстояние между буквами', F.range('spacing', -0.1, 0.6, 0.01, +l.spacing || 0)) +
      F.field('Расстояние между строками', F.range('lh', 0.7, 2.5, 0.05, l.lh == null ? 1.2 : +l.lh)));
    h += F.section('color', 'Цвет', fillBlock(l));
  } else if (l.type === 'rect' || l.type === 'oval') {
    h += F.section('color', 'Заливка', fillBlock(l));
    let shape = '';
    if (l.type === 'rect') shape += F.field('Скругление углов', F.range('radius', 0, 200, 1, +l.radius || 0));
    shape += F.field('Обводка', F.range('strokeW', 0, 30, 0.5, +l.strokeW || 0));
    if (+l.strokeW > 0) shape += F.field('Цвет обводки', F.color('stroke', l.stroke || '#ffffffff'));
    h += F.section('shape', 'Форма', shape);
  } else if (l.type === 'image') {
    const list = Array.isArray(l.srcs) && l.srcs.length ? l.srcs : (l.src ? [l.src] : []);
    let ph = '<div class="photos">' + list.map((n, k) =>
      '<div class="ph"><img src="' + esc(imageUrl(n)) + '" alt=""><button data-ph-del="' + k + '" aria-label="Убрать фото">✕</button></div>').join('') +
      '<button class="ph add" data-act="img-add"><b>＋</b>' + (list.length ? 'Ещё фото' : 'Выбрать фото') + '</button></div>';
    if (list.length > 1) {
      ph += F.field('Менять фото каждые', F.select('every', PHOTO_EVERY.map(([v, t]) => [String(v), t]), String(Math.floor(num(l.every, 60)))));
      ph += '<p class="hint">Фото идут по кругу — получается слайдшоу на рабочем столе.</p>';
    } else {
      ph += '<p class="hint">Добавь несколько фото — они будут сменять друг друга.</p>';
    }
    h += F.section('photo', 'Фото', ph);
    h += F.section('shape', 'Вид',
      F.field('Как вписать', F.seg('fit', [['cover', 'Заполнить'], ['contain', 'Целиком'], ['stretch', 'Растянуть']], l.fit || 'cover', 'full')) +
      F.field('Скругление углов', F.range('radius', 0, 200, 1, +l.radius || 0)));
  } else if (l.type === 'bar' || l.type === 'ring') {
    let pr = F.field('Что показывает', F.select('source', SOURCES, l.source || 'battery'));
    if (l.source === 'value') pr += F.field('Значение', F.range('value', 0, 100, 1, l.value == null ? 50 : +l.value, '%'));
    if (l.type === 'ring') {
      pr += F.field('Толщина', F.range('thick', 1, 60, 0.5, +l.thick || 10));
      pr += F.field('Откуда начинается', F.range('start', -180, 180, 5, l.start == null ? -90 : +l.start, '°'));
      pr += F.toggle('roundCap', l.roundCap !== false, 'Круглые концы');
    } else {
      pr += F.field('Скругление', F.range('radius', 0, 100, 1, l.radius == null ? 999 : Math.min(100, +l.radius)));
      pr += F.toggle('vertical', !!l.vertical, 'Вертикальная');
    }
    h += F.section('progress', 'Прогресс', pr);
    h += F.section('color', 'Цвет', fillBlock(l) + F.field('Цвет пустой части', F.color('track', l.track || '#ffffff33')));
  }

  h += F.section('pos', 'Положение и размер',
    '<div class="pair">' + F.field('X (слева)', F.num('x', l.x)) + F.field('Y (сверху)', F.num('y', l.y)) + '</div>' +
    '<div class="pair">' + F.field('Ширина', F.num('w', l.w)) + F.field('Высота', F.num('h', l.h)) + '</div>' +
    '<div class="row wrap">' +
    '<button class="btn sm" data-act="centerh">По центру ↔</button>' +
    '<button class="btn sm" data-act="centerv">По центру ↕</button>' +
    '<button class="btn sm" data-act="fill">На весь виджет</button>' +
    (l.type === 'text' ? '<button class="btn sm" data-act="fittext">Рамка по тексту</button>' : '') + '</div>' +
    F.field('Поворот', F.range('rot', -180, 180, 1, +l.rot || 0, '°')) +
    F.field('Непрозрачность', F.range('opacity', 0, 1, 0.01, l.opacity == null ? 1 : +l.opacity)) +
    F.toggle('locked', !!l.locked, 'Закрепить — не двигать пальцем на превью'), { badge: '' });

  h += F.section('when', '⏱ Когда показывать',
    F.seg('when', [['always', 'Всегда'], ['sched', 'По расписанию']], l.when ? 'sched' : 'always', 'full') +
    (l.when ? whenEditorHtml(l.when, 'layer') :
      '<p class="hint">Например: «Пора на пробежку» — только по вторникам и четвергам с 18 до 20, или луна — только ночью.</p>'),
    { badge: l.when ? whenSummary(l.when) : '' });
  return h;
}

// keys whose change needs the panel rebuilt (other controls appear or disappear)
const REBUILD = ['grad', 'source', 'tap.action', 'fit'];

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
    if (key === 'every') value = Number(value);
    l[key] = value;
  }
  drawStage();
  scheduleSave();
  if (REBUILD.includes(key) && !(opts && opts.live)) renderTab();
}

function onPropsInput(e) {
  const t = e.target;
  const isChange = e.type === 'change';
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
    if (out) out.textContent = round1(v) + (out.dataset.suffix || '');
  }
  if (k === 'strokeW') {
    setProp(k, v, { live: true });
    // the stroke colour appears once the stroke is wider than zero; rebuild when the slider is let go
    if (isChange && (v > 0) !== !!$('#tab-body [data-ck="stroke"]')) renderTab();
    return;
  }
  if (t.type === 'text' || t.tagName === 'TEXTAREA' || t.type === 'number') {
    if (isChange) return; // already applied while typing
    setProp(k, v, { live: true });
    return;
  }
  if (t.type === 'checkbox' && !isChange) return; // checkboxes act on change
  if (t.tagName === 'SELECT' && !isChange) return;
  setProp(k, v, { live: t.type === 'range' && !isChange });
}

function insertCode(code) {
  const ta = $('#tab-body textarea[data-k="text"]');
  if (!ta) return;
  const s = ta.selectionStart != null ? ta.selectionStart : ta.value.length;
  const e = ta.selectionEnd != null ? ta.selectionEnd : ta.value.length;
  ta.value = ta.value.slice(0, s) + code + ta.value.slice(e);
  ta.selectionStart = ta.selectionEnd = s + code.length;
  setProp('text', ta.value);
  if (/\{(temp|feels|weather|wicon|tmax|tmin|wind|humidity|city)/.test(code) && !Live.place) {
    toast('Выбери город — тогда появится погода');
    showWeatherSheet();
  }
}

function showCodes() {
  const now = previewNow();
  openModal(
    '<h2>Живые значения</h2><p class="hint">Вставь код в текст — на виджете он сам заменится и будет обновляться каждую минуту.</p>' +
    '<div class="codelist">' + CODES.map(([c, what]) =>
      '<button class="coderow" data-ins="' + esc(c) + '"><code>' + esc(c) + '</code><span>' + esc(what) + '</span><b>' + esc(liveText(c, now) || '—') + '</b></button>').join('') +
    '</div><p class="hint">В {daysleft:ГГГГ-ММ-ДД} подставь свою дату. Погода появится, когда выберешь город.</p>',
    'tall'
  );
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-ins]');
    if (b) { closeModal(); insertCode(b.dataset.ins); }
  };
}

function showEmojiSheet(onPick) {
  openModal(
    '<h2>Значок</h2><div class="emojis">' + EMOJI.map((e) => '<button data-emo="' + e + '">' + e + '</button>').join('') + '</div>' +
    '<p class="hint">Любой другой эмодзи можно вставить с клавиатуры прямо в текст.</p>',
    'tall'
  );
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-emo]');
    if (b) { closeModal(); onPick(b.dataset.emo); }
  };
}

// ---------- Widget tab ----------

function renderWidgetTab() {
  if (S.tab !== 'widget') return;
  const d = S.cur;
  const tap = d.tap || { action: 'editor' };
  let tapBody = F.select('tap.action', [
    ['editor', 'Открыть этот дизайн в студии'], ['app', 'Открыть приложение'], ['url', 'Открыть ссылку'], ['none', 'Ничего не делать'],
  ], tap.action || 'editor');
  if (tap.action === 'app') tapBody += F.field('Приложение', '<button class="btn wide" data-act="pickapp">' + esc(tap.label || 'Выбрать…') + '</button>');
  else if (tap.action === 'url') tapBody += F.field('Ссылка', F.text('tap.url', tap.url || '', 'https://…'));
  tapBody += '<p class="hint">Работает всегда — даже когда по расписанию показан другой дизайн.</p>';

  $('#tab-body').innerHTML =
    F.section('size', 'Размер',
      '<div class="chips">' + SIZES.map((z) =>
        '<button class="chip' + (z.w === d.w && z.h === d.h ? ' on' : '') + '" data-size="' + z.label + '">' + z.label + '</button>').join('') + '</div>' +
      '<p class="hint">Размер в клетках рабочего стола. Слои растянутся вместе с виджетом.</p>' +
      '<div class="pair">' + F.field('Ширина, dp', F.num('d.w', d.w)) + F.field('Высота, dp', F.num('d.h', d.h)) + '</div>' +
      '<p class="hint">Ширина и высота вручную меняют только холст, слои остаются на месте.</p>') +
    F.section('tap', 'Нажатие на виджет', tapBody) +
    F.section('more', 'Ещё',
      '<button class="mi" data-act="check">🔍 Проверить, как нарисует телефон</button>' +
      '<button class="mi" data-act="copy">⧉ Сделать копию дизайна</button>' +
      '<button class="mi" data-act="export">📋 Скопировать код дизайна</button>' +
      '<button class="mi" data-act="import">📥 Заменить кодом из буфера</button>' +
      '<button class="mi danger" data-act="delete-design">🗑 Удалить дизайн</button>');
}

// ---------- adding and arranging layers ----------

function showAddSheet() {
  openModal(
    '<h2>Добавить элемент</h2><div class="addgrid">' + ADD_ITEMS.map(([k, ic, t, hint]) =>
      '<button class="addtile" data-add="' + k + '"><b>' + ic + '</b><span>' + t + '</span><small>' + hint + '</small></button>').join('') + '</div>',
    'tall'
  );
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-add]');
    if (!b) return;
    closeModal();
    if (b.dataset.add === 'icon') showEmojiSheet((emo) => addLayer('icon', emo));
    else addLayer(b.dataset.add);
  };
}

function addLayer(kind, extra) {
  const d = S.cur;
  const W = d.w, H = d.h;
  const m = Math.min(W, H);
  let l;
  switch (kind) {
    case 'text': l = { type: 'text', name: 'Текст', text: 'Привет', size: Math.round(m * 0.18), w: W * 0.8, h: m * 0.3 }; break;
    case 'clock': l = { type: 'text', name: 'Часы', text: '{time}', size: Math.round(m * 0.4), weight: 300, w: W * 0.9, h: m * 0.5 }; break;
    case 'date': l = { type: 'text', name: 'Дата', text: '{Day}, {date}', size: Math.round(m * 0.12), w: W * 0.9, h: m * 0.2 }; break;
    case 'weather': l = { type: 'text', name: 'Погода', text: '{wicon} {temp}°', size: Math.round(m * 0.24), w: W * 0.8, h: m * 0.36 }; break;
    case 'alarm': l = { type: 'text', name: 'Будильник', text: '⏰ {alarm}', size: Math.round(m * 0.16), w: W * 0.8, h: m * 0.26 }; break;
    case 'icon': l = { type: 'text', name: 'Значок', text: extra || '⭐', size: Math.round(m * 0.35), w: m * 0.5, h: m * 0.5 }; break;
    case 'rect': l = { type: 'rect', name: 'Фигура', w: m * 0.5, h: m * 0.5, radius: 16, fill: '#8b7cffff' }; break;
    case 'oval': l = { type: 'oval', name: 'Круг', w: m * 0.5, h: m * 0.5, fill: '#22d3eeff' }; break;
    case 'bar': l = { type: 'bar', name: 'Полоса', source: 'battery', w: W * 0.8, h: Math.max(6, m * 0.08), radius: 999, fill: '#34d399ff', track: '#ffffff26' }; break;
    case 'ring': l = { type: 'ring', name: 'Кольцо', source: 'battery', w: m * 0.7, h: m * 0.7, thick: Math.max(4, m * 0.07), fill: '#facc15ff', track: '#ffffff26' }; break;
    case 'image': l = { type: 'image', name: 'Фото', src: '', srcs: [], every: 60, fit: 'cover', w: m * 0.7, h: m * 0.7, radius: 16 }; break;
    default: return;
  }
  if (l.type === 'text' && !l.fill) l.fill = '#ffffffff';
  l.w = round1(l.w); l.h = round1(l.h);
  l.x = round1((W - l.w) / 2);
  l.y = round1((H - l.h) / 2);
  pushUndo(true);
  d.layers.push(l);
  S.sel = d.layers.length - 1;
  S.tab = 'props';
  renderAll();
  scheduleSave();
  if (kind === 'image') pickPhoto();
  if (kind === 'weather' && !Live.place) {
    toast('Выбери город — тогда появится погода');
    showWeatherSheet();
  }
}

function pickPhoto() {
  S.pendingImage = { i: S.sel };
  A.pickImage();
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
  const lines = liveText(l.text, previewNow()).split('\n');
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
    const wasRound = (l.type === 'ring' || l.type === 'oval') && Math.abs((+l.w || 1) - (+l.h || 1)) < 0.5;
    l.x = round1((+l.x || 0) * kx); l.w = round1((+l.w || 1) * kx);
    l.y = round1((+l.y || 0) * ky); l.h = round1((+l.h || 1) * ky);
    if (l.size) l.size = round1(l.size * k);
    if (l.thick) l.thick = round1(l.thick * k);
    if (l.radius && l.radius < 999) l.radius = round1(l.radius * k);
    if (wasRound) {
      // keep circles round
      const side = Math.min(l.w, l.h), cx = l.x + l.w / 2, cy = l.y + l.h / 2;
      l.w = l.h = side; l.x = round1(cx - side / 2); l.y = round1(cy - side / 2);
    }
  }
  d.w = z.w; d.h = z.h;
  renderAll();
  scheduleSave();
}

// ---------- undo, saving ----------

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
  el.textContent = saved ? '✓ Сохранено' : 'Сохраняю…';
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
  const i = S.designs.findIndex((x) => x.id === S.cur.id);
  if (i >= 0) S.designs[i] = clone(S.cur);
  setSaveState(true);
}

// ---------- widget actions ----------

function showRealRender() {
  saveNow();
  let png = '';
  try { png = A.renderPng(JSON.stringify(S.cur), S.sim ? String(S.sim) : ''); } catch (e) { png = ''; }
  openModal(
    '<h2>Так нарисует телефон</h2><p class="hint">' + esc(S.sim ? simLabel().replace('🕒 ', '') : 'Прямо сейчас') + '. Расписание дизайна здесь не учитывается — только этот дизайн.</p>' +
    '<div class="real checker">' + (png ? '<img src="' + png + '" alt="">' : '<p class="hint">Проверка работает только в телефоне</p>') + '</div>' +
    '<button class="btn wide primary" data-m="ok">Понятно</button>'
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
  $('#modal').oninput = (e) => { if (e.target.id === 'appq') draw(e.target.value); };
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-pkg]');
    if (!b) return;
    const app = S.apps.find((a) => a.pkg === b.dataset.pkg);
    pushUndo(true);
    S.cur.tap = { action: 'app', pkg: app.pkg, label: app.label };
    closeModal();
    renderTab();
    scheduleSave();
  };
}

function pin() {
  saveNow();
  let ok = false;
  try { ok = A.pinWidget(S.cur.id); } catch (e) { ok = false; }
  if (ok) {
    toast('Подтверди добавление в окне телефона');
  } else {
    infoBox('Добавь вручную',
      '<p class="ctext">Долго держи палец на пустом месте рабочего стола → <b>Виджеты</b> → <b>Виджет-студия</b> → перетащи на экран и выбери «' + esc(S.cur.name) + '».</p>');
  }
}

function widgetAction(what) {
  switch (what) {
    case 'check': return showRealRender();
    case 'copy': {
      saveNow();
      const d = clone(S.cur);
      d.name = (d.name || 'Виджет') + ' (копия)';
      delete d.created;
      createDesign(d);
      toast('Это копия — оригинал остался в галерее');
      return;
    }
    case 'export':
      A.copyText(JSON.stringify(S.cur));
      toast('Код скопирован — его можно отправить другу');
      return;
    case 'import': {
      const d = parseCode(A.pasteText());
      if (!d) return toast('В буфере нет кода дизайна');
      pushUndo(true);
      d.id = S.cur.id; d.created = S.cur.created;
      S.cur = d;
      S.sel = -1;
      $('#dname').value = d.name || '';
      renderAll();
      scheduleSave();
      return;
    }
    case 'delete-design': {
      const n = S.usage[S.cur.id] || 0;
      confirmBox('Удалить «' + S.cur.name + '»?' + (n ? ' Виджеты на экране с ним переключатся на другой дизайн.' : ''), 'Удалить', () => {
        clearTimeout(S.saveTimer);
        A.deleteDesign(S.cur.id);
        S.cur = null;
        showGallery();
      });
    }
  }
}

// ---------- clicks inside the editor ----------

function editorClick(t) {
  const tab = t.closest('[data-tab]');
  if (tab) { setTab(tab.dataset.tab); return true; }

  const eye = t.closest('[data-eye]');
  if (eye) {
    const l = S.cur.layers[+eye.dataset.eye];
    pushUndo(true);
    l.hidden = !l.hidden;
    renderLayers(); drawStage(); scheduleSave();
    return true;
  }

  const row = t.closest('[data-layer]');
  if (row) {
    S.sel = +row.dataset.layer;
    setTab('props');
    drawStage();
    return true;
  }

  const seg = t.closest('[data-seg]');
  if (seg) {
    const k = seg.dataset.seg;
    if (k === 'when') {
      const l = S.cur.layers[S.sel];
      if (!l) return true;
      pushUndo(true);
      if (seg.dataset.v === 'sched') { if (!l.when) l.when = newWhen(); } else delete l.when;
      renderTab(); drawStage(); updateTabBadges(); scheduleSave();
      return true;
    }
    setProp(k, seg.dataset.v);
    $$('[data-seg="' + k + '"]').forEach((b) => b.classList.toggle('on', b === seg));
    return true;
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
    return true;
  }

  const code = t.closest('[data-code]');
  if (code) { insertCode(code.dataset.code); return true; }

  const size = t.closest('[data-size]');
  if (size) { applySizePreset(size.dataset.size); return true; }

  const phDel = t.closest('[data-ph-del]');
  if (phDel) {
    const l = S.cur.layers[S.sel];
    if (!l) return true;
    pushUndo(true);
    const list = Array.isArray(l.srcs) && l.srcs.length ? l.srcs : (l.src ? [l.src] : []);
    list.splice(+phDel.dataset.phDel, 1);
    l.srcs = list;
    l.src = list[0] || '';
    renderTab(); renderLayersIfVisible(); drawStage(); scheduleSave();
    return true;
  }

  const act = t.closest('[data-act]');
  if (!act || act.disabled) return false;
  const l = S.cur.layers[S.sel];
  switch (act.dataset.act) {
    case 'back': App.back(); return true;
    case 'undo': undoRedo(S.undo, S.redo); return true;
    case 'redo': undoRedo(S.redo, S.undo); return true;
    case 'bg':
      S.stageBg = (S.stageBg + 1) % 4;
      $('#stagewrap').className = 'stagewrap bg' + S.stageBg;
      return true;
    case 'sim': openTimeSheet(); return true;
    case 'sim-reset': resetSim(); return true;
    case 'open-other': saveNow(); openDesign(act.dataset.id); return true;
    case 'add': showAddSheet(); return true;
    case 'pin': pin(); return true;
    case 'choose': saveNow(); A.choose(S.cur.id); return true;
    case 'pickapp': showAppPicker(); return true;
    case 'codes': showCodes(); return true;
    case 'emoji': showEmojiSheet((emo) => insertCode(emo)); return true;
    case 'up': moveLayer(1); return true;
    case 'down': moveLayer(-1); return true;
    case 'fittext': fitText(); return true;
    case 'img-add': pickPhoto(); return true;
    case 'check': case 'copy': case 'export': case 'import': case 'delete-design':
      widgetAction(act.dataset.act); return true;
    case 'dup': {
      if (!l) return true;
      pushUndo(true);
      const c = clone(l);
      c.x = round1((+c.x || 0) + 8); c.y = round1((+c.y || 0) + 8);
      S.cur.layers.splice(S.sel + 1, 0, c);
      S.sel += 1;
      renderAll(); scheduleSave();
      return true;
    }
    case 'del': {
      if (!l) return true;
      pushUndo(true);
      S.cur.layers.splice(S.sel, 1);
      S.sel = -1;
      S.tab = 'layers';
      renderAll(); scheduleSave();
      toast('Слой удалён — ↶ вернёт его');
      return true;
    }
    case 'centerh': if (l) { pushUndo(true); l.x = round1((S.cur.w - l.w) / 2); refreshPositionFields(); drawStage(); scheduleSave(); } return true;
    case 'centerv': if (l) { pushUndo(true); l.y = round1((S.cur.h - l.h) / 2); refreshPositionFields(); drawStage(); scheduleSave(); } return true;
    case 'fill': if (l) { pushUndo(true); l.x = 0; l.y = 0; l.w = S.cur.w; l.h = S.cur.h; l.rot = 0; renderTab(); drawStage(); scheduleSave(); } return true;
  }
  return false;
}

function renderLayersIfVisible() { if (S.tab === 'layers') renderLayers(); }
