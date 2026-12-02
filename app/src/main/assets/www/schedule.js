// Schedules: "when" editor for layers and rules, the Schedule tab with its week chart, and the time preview.
'use strict';

const DESIGN_COLORS = ['#8b7cff', '#22d3ee', '#f97316', '#22c55e', '#ec4899', '#facc15', '#60a5fa', '#f43f5e', '#a3e635', '#c084fc'];

function newWhen() {
  return { on: 'week', days: [0, 1, 2, 3, 4], allDay: false, from: '09:00', to: '18:00' };
}

function lookupDesign(id) {
  if (S.cur && id === S.cur.id) return S.cur;
  return S.designs.find((x) => x.id === id) || null;
}

function designName(id) {
  const d = lookupDesign(id);
  return d ? (d.name || 'Без названия') : 'Удалённый дизайн';
}

// ---------- the "when" editor (used for layers and for rules) ----------

function whenEditorHtml(w, scope) {
  const on = w.on === 'dates' ? 'dates' : 'week';
  let h = '<div class="wed" data-when="' + scope + '">';
  h += '<div class="seg full">' +
    '<button data-w-on="week"' + (on === 'week' ? ' class="on"' : '') + '>По дням недели</button>' +
    '<button data-w-on="dates"' + (on === 'dates' ? ' class="on"' : '') + '>По датам</button></div>';

  if (on === 'week') {
    const days = Array.isArray(w.days) ? w.days : [0, 1, 2, 3, 4, 5, 6];
    h += '<div class="days">' + DAYS_SHORT.map((d, i) =>
      '<button class="day' + (days.indexOf(i) >= 0 ? ' on' : '') + (i >= 5 ? ' we' : '') + '" data-wd="' + i + '">' + cap(d) + '</button>').join('') + '</div>';
    h += '<div class="row wrap qd">' +
      '<button class="chip sm" data-wq="all">Каждый день</button>' +
      '<button class="chip sm" data-wq="work">Будни</button>' +
      '<button class="chip sm" data-wq="end">Выходные</button></div>';
  } else {
    h += '<div class="pair">' +
      F.field('С', '<input type="date" data-w="date1" value="' + esc(w.date1 || '') + '">') +
      F.field('По (можно не заполнять)', '<input type="date" data-w="date2" value="' + esc(w.date2 || '') + '">') + '</div>';
    h += '<label class="tg"><input type="checkbox" data-w="yearly"' + (w.yearly ? ' checked' : '') + '><span></span>Повторять каждый год</label>';
  }

  h += '<div class="wtime"><label class="tg"><input type="checkbox" data-w="allDay"' + (w.allDay !== false ? ' checked' : '') + '><span></span>Весь день</label></div>';
  if (w.allDay === false) {
    h += '<div class="pair">' +
      F.field('С', '<input type="time" data-w="from" value="' + esc(fmtHM(parseHM(w.from))) + '">') +
      F.field('До', '<input type="time" data-w="to" value="' + esc(fmtHM(parseHM(w.to))) + '">') + '</div>';
    if (parseHM(w.from) > parseHM(w.to)) h += '<p class="hint">Через полночь: например, 22:00–06:00 — с вечера до утра.</p>';
  }
  if (on === 'week' && Array.isArray(w.days) && !w.days.length) h += '<p class="hint warn">Выбери хотя бы один день.</p>';
  h += '<p class="wsum">⏱ ' + esc(whenSummary(w)) + '</p>';
  h += '</div>';
  return h;
}

function whenTarget(scope) {
  if (scope === 'layer') {
    const l = S.cur && S.cur.layers[S.sel];
    return l ? l.when : null;
  }
  if (scope === 'rule') return S.editRule ? S.editRule.when : null;
  return null;
}

function whenRedraw(box, scope) {
  const w = whenTarget(scope);
  if (!w || !box) return;
  box.outerHTML = whenEditorHtml(w, scope);
  whenAfterChange(scope);
}

function whenAfterChange(scope) {
  if (scope === 'layer') {
    drawStage();
    renderLayers();
    const sum = $('#props details[data-sec="when"] .badge');
    const l = S.cur.layers[S.sel];
    if (sum && l && l.when) sum.textContent = whenSummary(l.when);
  } else if (scope === 'rule') {
    const sum = $('#rulesum');
    if (sum && S.editRule) sum.textContent = whenSummary(S.editRule.when);
  }
  scheduleSave();
}

/** Clicks inside a "when" editor. Returns true when handled. */
function whenClick(t) {
  const box = t.closest('[data-when]');
  if (!box) return false;
  const scope = box.dataset.when;
  const w = whenTarget(scope);
  if (!w) return false;
  let b;
  if ((b = t.closest('[data-w-on]'))) {
    pushUndo(true);
    w.on = b.dataset.wOn;
    if (w.on === 'dates' && !parseYMD(w.date1)) w.date1 = ymd(new Date());
  } else if ((b = t.closest('[data-wd]'))) {
    pushUndo(true);
    const i = +b.dataset.wd;
    if (!Array.isArray(w.days)) w.days = [0, 1, 2, 3, 4, 5, 6];
    const at = w.days.indexOf(i);
    if (at >= 0) w.days.splice(at, 1); else w.days.push(i);
    w.days.sort();
  } else if ((b = t.closest('[data-wq]'))) {
    pushUndo(true);
    w.days = b.dataset.wq === 'work' ? [0, 1, 2, 3, 4] : b.dataset.wq === 'end' ? [5, 6] : [0, 1, 2, 3, 4, 5, 6];
  } else {
    return false;
  }
  whenRedraw(box, scope);
  return true;
}

/** Inputs inside a "when" editor. Returns true when handled. */
function whenInput(t, isChange) {
  const box = t.closest('[data-when]');
  if (!box || !t.dataset.w) return false;
  // checkboxes act once, on change; a control replaced by a redraw sends nothing more
  if (!t.isConnected || (t.type === 'checkbox' && !isChange)) return true;
  const scope = box.dataset.when;
  const w = whenTarget(scope);
  if (!w) return true;
  const k = t.dataset.w;
  pushUndo();
  if (k === 'allDay') {
    w.allDay = t.checked;
    if (!t.checked && !w.from) { w.from = '09:00'; w.to = '18:00'; }
  } else if (k === 'yearly') {
    w.yearly = t.checked;
  } else {
    w[k] = t.value;
  }
  if (k === 'allDay' || k === 'yearly' || isChange) whenRedraw(box, scope);
  else whenAfterChange(scope);
  return true;
}

// ---------- Schedule tab ----------

function weekStart(offset) {
  const now = new Date();
  const wd = (now.getDay() + 6) % 7;
  return new Date(now.getFullYear(), now.getMonth(), now.getDate() - wd + 7 * (offset || 0));
}

function weekLabel(offset) {
  const a = weekStart(offset);
  const b = new Date(a.getFullYear(), a.getMonth(), a.getDate() + 6);
  const ma = MONTHS_GEN[a.getMonth()].slice(0, 3), mb = MONTHS_GEN[b.getMonth()].slice(0, 3);
  const span = a.getMonth() === b.getMonth() ? a.getDate() + '–' + b.getDate() + ' ' + mb : a.getDate() + ' ' + ma + ' – ' + b.getDate() + ' ' + mb;
  return (offset === 0 ? 'Эта неделя · ' : '') + span;
}

function schedule() {
  if (!S.cur.schedule) S.cur.schedule = { rules: [], rotate: { on: false, every: 10, unit: 'min', designs: [S.cur.id] } };
  const s = S.cur.schedule;
  if (!Array.isArray(s.rules)) s.rules = [];
  if (!s.rotate) s.rotate = { on: false, every: 10, unit: 'min', designs: [S.cur.id] };
  if (!Array.isArray(s.rotate.designs)) s.rotate.designs = [S.cur.id];
  return s;
}

function hasSchedule(d) {
  const s = d && d.schedule;
  return !!(s && ((Array.isArray(s.rules) && s.rules.some((r) => r && !r.off)) || (s.rotate && s.rotate.on)));
}

function scheduleTabHtml() {
  const d = S.cur;
  const s = schedule();
  const others = S.designs.filter((x) => x.id !== d.id);
  let h = '<div class="intro"><b>Что показывать в разное время</b>' +
    '<p>Виджет может сам менять дизайн: утром — один, вечером — другой, в выходные — третий. Неделя повторяется по кругу.</p></div>';

  h += '<div class="tl"><div class="tlhead">' +
    '<button class="ib" data-act="wk-prev" aria-label="Прошлая неделя">‹</button>' +
    '<b id="wklabel">' + esc(weekLabel(S.weekOffset)) + '</b>' +
    '<button class="ib" data-act="wk-next" aria-label="Следующая неделя">›</button></div>' +
    '<canvas id="timeline"></canvas><div class="legend" id="legend"></div>' +
    '<p class="nowshown" id="nowshown"></p></div>';

  h += '<h3>Правила</h3>';
  if (!s.rules.length) {
    h += '<p class="hint">Пока правил нет — виджет всегда показывает «' + esc(d.name) + '».</p>';
  } else {
    h += '<p class="hint">Проверяются сверху вниз: сработает первое подходящее.</p>';
    s.rules.forEach((r, i) => {
      const t = lookupDesign(r.design);
      const sizeDiff = t && (t.w !== d.w || t.h !== d.h);
      h += '<div class="rule' + (r.off ? ' off' : '') + '" data-rule="' + i + '">' +
        '<div class="rnum">' + (i + 1) + '</div>' +
        '<div class="rthumb checker">' + (t ? '<canvas data-mini="' + esc(t.id) + '"></canvas>' : '') + '</div>' +
        '<div class="rbody"><b>' + esc(t ? (t.name || 'Без названия') : 'Удалённый дизайн') + (t && t.id === d.id ? ' (этот)' : '') + '</b>' +
        '<small>' + esc(whenSummary(r.when)) + '</small>' +
        (sizeDiff ? '<small class="warn">Другой размер — подстроится по пропорциям</small>' : '') + '</div>' +
        '<label class="tg sm" title="Включено"><input type="checkbox" data-rule-on="' + i + '"' + (r.off ? '' : ' checked') + '><span></span></label>' +
        '</div>';
    });
  }
  h += '<button class="btn wide add" data-act="rule-add">＋ Добавить правило</button>';
  if (!others.length) {
    h += '<p class="hint warn">Чтобы переключаться между дизайнами, нужен хотя бы ещё один. Создай его в галерее — или покажи по расписанию отдельные слои этого дизайна.</p>';
  }

  h += '<h3>В остальное время</h3>';
  h += '<div class="seg full">' +
    '<button data-rot="off"' + (!s.rotate.on ? ' class="on"' : '') + '>Этот дизайн</button>' +
    '<button data-rot="on"' + (s.rotate.on ? ' class="on"' : '') + '>Менять по кругу</button></div>';
  if (s.rotate.on) {
    h += '<div class="rot"><div class="row">Менять каждые ' +
      '<input type="number" inputmode="numeric" min="1" max="999" data-rot-k="every" value="' + Math.max(1, Math.floor(num(s.rotate.every, 10))) + '">' +
      '<select data-rot-k="unit">' + [['min', 'мин'], ['hour', 'ч'], ['day', 'дн']].map(([v, l]) =>
        '<option value="' + v + '"' + (s.rotate.unit === v ? ' selected' : '') + '>' + l + '</option>').join('') + '</select></div>';
    h += '<div class="rotlist">' + s.rotate.designs.map((id, i) => {
      const t = lookupDesign(id);
      return '<div class="rotrow"><span class="rnum">' + (i + 1) + '</span><div class="rthumb checker">' +
        (t ? '<canvas data-mini="' + esc(t.id) + '"></canvas>' : '') + '</div><b>' + esc(designName(id)) + (id === d.id ? ' (этот)' : '') + '</b>' +
        '<button class="ib" data-rot-del="' + i + '" aria-label="Убрать">✕</button></div>';
    }).join('') + '</div>';
    h += '<button class="btn wide add" data-act="rot-add">＋ Добавить дизайн в круг</button>';
    h += '<p class="hint">Дизайны идут по очереди и начинаются заново. Правила выше важнее круга.</p></div>';
  }

  h += '<div class="note small"><b>Слои по расписанию</b><p>Можно не делать отдельные дизайны: выбери слой → вкладка «Свойства» → «Когда показывать». Например, луна только ночью.</p></div>';
  return h;
}

function renderScheduleTab() {
  const box = $('#tab-body');
  if (!box) return;
  box.innerHTML = scheduleTabHtml();
  $$('canvas[data-mini]', box).forEach((c) => {
    const t = lookupDesign(c.dataset.mini);
    if (t) drawThumb(c, t, 52, 40);
  });
  drawTimeline();
}

function drawTimeline() {
  const c = $('#timeline');
  if (!c) return;
  const d = S.cur;
  const dpr = window.devicePixelRatio || 1;
  const W = Math.max(200, c.parentElement.clientWidth - 24);
  const labelW = 26, top = 18, rowH = 24, gap = 4;
  const H = top + 7 * rowH + 2;
  c.style.width = W + 'px';
  c.style.height = H + 'px';
  c.width = Math.round(W * dpr);
  c.height = Math.round(H * dpr);
  const ctx = c.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, W, H);

  const monday = weekStart(S.weekOffset);
  const colors = {};
  const order = [];
  const colorFor = (id) => {
    if (!colors[id]) {
      colors[id] = id === d.id ? DESIGN_COLORS[0] : DESIGN_COLORS[1 + (order.filter((x) => x !== d.id).length % (DESIGN_COLORS.length - 1))];
      order.push(id);
    }
    return colors[id];
  };
  colorFor(d.id);

  // a round shorter than an hour would look like noise in 15-minute cells: draw it as stripes
  const rot = (d.schedule && d.schedule.rotate) || {};
  const unitMin = rot.unit === 'hour' ? 60 : rot.unit === 'day' ? 1440 : 1;
  const periodMin = Math.max(1, Math.floor(num(rot.every, 10))) * unitMin;
  let stripes = null;
  if (rot.on && periodMin < 60) {
    const ids = (Array.isArray(rot.designs) ? rot.designs : []).filter((id) => lookupDesign(id));
    if (ids.length > 1) {
      const pc = document.createElement('canvas');
      pc.width = ids.length * 4;
      pc.height = 1;
      const px = pc.getContext('2d');
      ids.forEach((id, k) => { px.fillStyle = colorFor(id); px.fillRect(k * 4, 0, 4, 1); });
      stripes = ctx.createPattern(pc, 'repeat');
    }
  }

  const slotW = (W - labelW) / 96;
  ctx.font = '600 11px system-ui, sans-serif';
  ctx.textBaseline = 'middle';
  for (let day = 0; day < 7; day++) {
    const y = top + day * rowH;
    ctx.fillStyle = day >= 5 ? '#f0abfc' : '#9aa3b2';
    ctx.textAlign = 'left';
    ctx.fillText(cap(DAYS_SHORT[day]), 0, y + (rowH - gap) / 2);
    for (let slot = 0; slot < 96; slot++) {
      const t = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + day, 0, slot * 15);
      const r = resolveDesign(d, t, lookupDesign);
      ctx.fillStyle = r.via === 'rotate' && stripes ? stripes : colorFor(r.design.id);
      ctx.fillRect(labelW + slot * slotW, y, Math.ceil(slotW) + 0.5, rowH - gap);
    }
  }
  // hour marks
  ctx.fillStyle = '#9aa3b2';
  ctx.font = '10px system-ui, sans-serif';
  ctx.textAlign = 'center';
  for (let hr = 0; hr <= 24; hr += 6) {
    const x = labelW + hr * 4 * slotW;
    ctx.fillText(String(hr), Math.min(W - 8, Math.max(labelW + 6, x)), 8);
    ctx.fillStyle = 'rgba(15,17,21,0.55)';
    if (hr > 0 && hr < 24) ctx.fillRect(x - 0.5, top, 1, 7 * rowH - gap);
    ctx.fillStyle = '#9aa3b2';
  }
  // now
  const now = new Date();
  const dayIdx = Math.floor((new Date(now.getFullYear(), now.getMonth(), now.getDate()) - monday) / 864e5 + 0.5);
  if (dayIdx >= 0 && dayIdx < 7) {
    const x = labelW + (now.getHours() * 60 + now.getMinutes()) / 15 * slotW;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(x - 1, top + dayIdx * rowH - 2, 2, rowH - gap + 4);
  }

  const legend = $('#legend');
  if (legend) {
    legend.innerHTML = order.map((id) =>
      '<span><i style="background:' + colors[id] + '"></i>' + esc(designName(id)) + (id === d.id ? ' (этот)' : '') + '</span>').join('') +
      (stripes ? '<span>▥ полоски — по кругу каждые ' + periodMin + ' мин</span>' : '');
  }
  updateNowShown();
}

function updateNowShown() {
  const el = $('#nowshown');
  if (!el || !S.cur) return;
  const at = previewNow();
  const r = resolveDesign(S.cur, at, lookupDesign);
  const label = S.sim ? 'В выбранное время' : 'Сейчас';
  const why = r.via === 'rule' ? ' — по правилу ' + (r.index + 1) : r.via === 'rotate' ? ' — по кругу' : '';
  el.innerHTML = label + ' на виджете: <b>«' + esc(r.design.name || 'Без названия') + '»</b>' + esc(why);
}

// ----- rule sheet -----

function openRuleSheet(i) {
  const s = schedule();
  const r = s.rules[i];
  if (!r) return;
  pushUndo(true);
  if (!r.when) r.when = newWhen();
  S.editRule = r;
  S.editRuleIndex = i;
  const list = [S.cur].concat(S.designs.filter((x) => x.id !== S.cur.id));
  const choices = list.map((t) =>
    '<button class="pick' + (t.id === r.design ? ' on' : '') + '" data-pick="' + esc(t.id) + '">' +
    '<div class="thumb checker"><canvas data-mini="' + esc(t.id) + '"></canvas></div>' +
    '<span>' + esc(t.name || 'Без названия') + (t.id === S.cur.id ? ' (этот)' : '') + '</span></button>').join('');
  openModal(
    '<h2>Правило ' + (i + 1) + '</h2>' +
    '<h3>Показывать дизайн</h3><div class="picks">' + choices + '</div>' +
    '<h3>Когда</h3>' + whenEditorHtml(r.when, 'rule') +
    '<p class="rulesum">Итог: <b id="rulesum">' + esc(whenSummary(r.when)) + '</b> → «' + '<span id="ruletarget">' + esc(designName(r.design)) + '</span>»</p>' +
    '<div class="row wrap">' +
    '<button class="btn sm" data-rm="up"' + (i === 0 ? ' disabled' : '') + '>⬆ Выше</button>' +
    '<button class="btn sm" data-rm="down"' + (i >= s.rules.length - 1 ? ' disabled' : '') + '>⬇ Ниже</button>' +
    '<button class="btn sm danger-text" data-rm="del">Удалить правило</button></div>' +
    '<button class="btn wide primary" data-rm="ok">Готово</button>',
    'tall',
    () => { S.editRule = null; if (S.tab === 'schedule') renderScheduleTab(); scheduleSave(); }
  );
  $$('#modal canvas[data-mini]').forEach((c) => {
    const t = lookupDesign(c.dataset.mini);
    if (t) drawThumb(c, t, 120, 80);
  });
  const m = $('#modal');
  m.onclick = (e) => {
    const t = e.target;
    if (t.id === 'modal') return closeModal();
    if (whenClick(t)) return;
    const p = t.closest('[data-pick]');
    if (p) {
      r.design = p.dataset.pick;
      $$('#modal [data-pick]').forEach((b) => b.classList.toggle('on', b === p));
      $('#ruletarget').textContent = designName(r.design);
      scheduleSave();
      return;
    }
    const b = t.closest('[data-rm]');
    if (!b || b.disabled) return;
    const a = b.dataset.rm;
    if (a === 'ok') return closeModal();
    if (a === 'del') {
      s.rules.splice(i, 1);
      closeModal();
      toast('Правило удалено — ↶ вернёт его');
      return;
    }
    const j = a === 'up' ? i - 1 : i + 1;
    if (j < 0 || j >= s.rules.length) return;
    [s.rules[i], s.rules[j]] = [s.rules[j], s.rules[i]];
    closeModal();
    openRuleSheet(j);
  };
  m.oninput = (e) => whenInput(e.target, false);
  m.onchange = (e) => whenInput(e.target, true);
}

function addRule() {
  const s = schedule();
  const other = S.designs.find((x) => x.id !== S.cur.id);
  pushUndo(true);
  s.rules.push({ design: other ? other.id : S.cur.id, when: newWhen() });
  renderScheduleTab();
  updateTabBadges();
  openRuleSheet(s.rules.length - 1);
}

function pickDesignSheet(title, onPick) {
  const list = [S.cur].concat(S.designs.filter((x) => x.id !== S.cur.id));
  openModal(
    '<h2>' + esc(title) + '</h2><div class="picks">' + list.map((t) =>
      '<button class="pick" data-pick="' + esc(t.id) + '"><div class="thumb checker"><canvas data-mini="' + esc(t.id) + '"></canvas></div>' +
      '<span>' + esc(t.name || 'Без названия') + (t.id === S.cur.id ? ' (этот)' : '') + '</span></button>').join('') + '</div>',
    'tall'
  );
  $$('#modal canvas[data-mini]').forEach((c) => {
    const t = lookupDesign(c.dataset.mini);
    if (t) drawThumb(c, t, 120, 80);
  });
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const p = e.target.closest('[data-pick]');
    if (p) { closeModal(); onPick(p.dataset.pick); }
  };
}

/** Clicks on the Schedule tab. Returns true when handled. */
function scheduleClick(t) {
  if (!t.closest('#tab-body') || S.tab !== 'schedule') return false;
  const s = schedule();
  let b;
  if (t.closest('.rule .tg')) return true; // the on/off switch is handled on change, not as a tap on the rule
  if ((b = t.closest('[data-rule]'))) { openRuleSheet(+b.dataset.rule); return true; }
  if ((b = t.closest('[data-rot]'))) {
    pushUndo(true);
    s.rotate.on = b.dataset.rot === 'on';
    if (s.rotate.on && s.rotate.designs.length < 2) {
      const other = S.designs.find((x) => x.id !== S.cur.id && s.rotate.designs.indexOf(x.id) < 0);
      if (other) s.rotate.designs.push(other.id);
    }
    renderScheduleTab(); updateTabBadges(); scheduleSave();
    return true;
  }
  if ((b = t.closest('[data-rot-del]'))) {
    pushUndo(true);
    s.rotate.designs.splice(+b.dataset.rotDel, 1);
    renderScheduleTab(); scheduleSave();
    return true;
  }
  const act = t.closest('[data-act]');
  if (!act) return false;
  switch (act.dataset.act) {
    case 'rule-add': addRule(); return true;
    case 'rot-add':
      pickDesignSheet('Добавить в круг', (id) => {
        pushUndo(true);
        s.rotate.designs.push(id);
        renderScheduleTab(); scheduleSave();
      });
      return true;
    case 'wk-prev': S.weekOffset -= 1; $('#wklabel').textContent = weekLabel(S.weekOffset); drawTimeline(); return true;
    case 'wk-next': S.weekOffset += 1; $('#wklabel').textContent = weekLabel(S.weekOffset); drawTimeline(); return true;
  }
  return false;
}

/** Inputs on the Schedule tab. Returns true when handled. */
function scheduleInput(t, isChange) {
  if (!t.closest('#tab-body') || S.tab !== 'schedule') return false;
  const s = schedule();
  if (t.dataset.ruleOn != null) {
    if (!isChange) return true;
    pushUndo(true);
    const r = s.rules[+t.dataset.ruleOn];
    if (r) r.off = !t.checked;
    t.closest('.rule').classList.toggle('off', !t.checked);
    drawTimeline(); updateTabBadges(); scheduleSave();
    return true;
  }
  if (t.dataset.rotK) {
    pushUndo();
    if (t.dataset.rotK === 'every') {
      const v = Math.floor(Number(t.value));
      if (!Number.isFinite(v) || v < 1) return true;
      s.rotate.every = Math.min(999, v);
    } else {
      s.rotate.unit = t.value;
    }
    drawTimeline(); scheduleSave();
    return true;
  }
  return false;
}

// ---------- time preview ("what will it look like on Friday at 9?") ----------

function previewNow() {
  return S.sim ? new Date(S.sim) : new Date();
}

function simLabel() {
  if (!S.sim) return '🕒 Сейчас';
  const d = new Date(S.sim);
  return '🕒 ' + cap(DAYS_SHORT[(d.getDay() + 6) % 7]) + ', ' + d.getDate() + ' ' + MONTHS_GEN[d.getMonth()].slice(0, 3) + ', ' + fmtHM(d.getHours() * 60 + d.getMinutes());
}

function updateSimChip() {
  const chip = $('#simchip');
  if (!chip) return;
  chip.classList.toggle('on', !!S.sim);
  chip.innerHTML = esc(simLabel()) + (S.sim ? ' <b data-act="sim-reset" aria-label="Вернуть текущее время">✕</b>' : '');
}

function openTimeSheet() {
  const base = previewNow();
  const monday = weekStart(0);
  const minutes = base.getHours() * 60 + base.getMinutes();
  openModal(
    '<h2>Посмотреть в другое время</h2>' +
    '<p class="hint">Превью покажет виджет таким, каким он будет в этот момент: с расписанием, временем и датой.</p>' +
    '<div class="days">' + DAYS_SHORT.map((dn, i) => {
      const day = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i);
      const on = ymd(day) === ymd(base);
      return '<button class="day' + (on ? ' on' : '') + (i >= 5 ? ' we' : '') + '" data-simday="' + ymd(day) + '">' + cap(dn) + '<small>' + day.getDate() + '</small></button>';
    }).join('') + '</div>' +
    F.field('Дата', '<input type="date" id="simdate" value="' + ymd(base) + '">') +
    F.field('Время', '<div class="rng"><input type="range" id="simtime" min="0" max="1435" step="5" value="' + minutes + '"><output id="simout">' + fmtHM(minutes) + '</output></div>') +
    '<div class="row wrap qd">' + [['07:00', 'Утро'], ['13:00', 'День'], ['19:00', 'Вечер'], ['23:30', 'Ночь']].map(([t, l]) =>
      '<button class="chip sm" data-simt="' + t + '">' + l + ' ' + t + '</button>').join('') + '</div>' +
    '<div class="row end"><button class="btn" data-sim="reset">Вернуть «сейчас»</button><button class="btn primary" data-sim="ok">Готово</button></div>',
    'see-through'
  );
  const apply = () => {
    const ds = parseYMD($('#simdate').value) || parseYMD(ymd(new Date()));
    const mins = +$('#simtime').value;
    $('#simout').textContent = fmtHM(mins);
    S.sim = new Date(ds.y, ds.m - 1, ds.d, Math.floor(mins / 60), mins % 60).getTime();
    $$('#modal [data-simday]').forEach((b) => b.classList.toggle('on', b.dataset.simday === $('#simdate').value));
    updateSimChip();
    drawStage();
    if (S.tab === 'schedule') updateNowShown();
  };
  const m = $('#modal');
  m.oninput = apply;
  m.onchange = apply;
  m.onclick = (e) => {
    const t = e.target;
    if (t.id === 'modal') return closeModal();
    let b;
    if ((b = t.closest('[data-simday]'))) { $('#simdate').value = b.dataset.simday; apply(); return; }
    if ((b = t.closest('[data-simt]'))) { $('#simtime').value = parseHM(b.dataset.simt); apply(); return; }
    if ((b = t.closest('[data-sim]'))) {
      if (b.dataset.sim === 'reset') resetSim();
      closeModal();
    }
  };
}

function resetSim() {
  S.sim = null;
  updateSimChip();
  drawStage();
  if (S.tab === 'schedule') updateNowShown();
}
