// Виджет-студия: start-up, the gallery, weather settings, and calls from Android.
'use strict';

// ---------- bridge to Android (with a stand-in for testing in a desktop browser) ----------

const A = window.Android || makeMock();

function makeMock() {
  const ls = window.localStorage;
  const all = () => JSON.parse(ls.getItem('designs') || '[]');
  const put = (arr) => ls.setItem('designs', JSON.stringify(arr));
  const weather = () => JSON.parse(ls.getItem('weather') || '{"place":null,"data":{}}');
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
    battery: () => JSON.stringify({ level: 76, charging: true, alarm: '07:30' }),
    pickImage: () => setTimeout(() => App.onImage(window.__nextImage || null), 10),
    listApps: () => JSON.stringify([{ pkg: 'com.android.chrome', label: 'Chrome' }, { pkg: 'com.spotify.music', label: 'Spotify' }, { pkg: 'org.telegram.messenger', label: 'Telegram' }]),
    pinWidget: () => true,
    usage: () => JSON.stringify(window.__usage || {}),
    choose: (id) => console.log('choose', id),
    renderPng: () => '',
    copyText: (t) => { window.__clip = t; },
    pasteText: () => window.__clip || '',
    exactAlarms: () => true,
    openAlarmSettings: () => {},
    toast: (m) => toast(m),
    weather: () => JSON.stringify(weather()),
    weatherSearch: (q) => setTimeout(() => App.onWeatherSearch([
      { name: 'Москва', label: 'Москва, Россия', lat: 55.75, lon: 37.62 },
      { name: 'Московский', label: 'Московский, Москва, Россия', lat: 55.6, lon: 37.35 },
    ].filter((x) => x.name.toLowerCase().startsWith(String(q).toLowerCase().slice(0, 3)))), 50),
    weatherSet: (json) => {
      const w = { place: JSON.parse(json), data: { temp: -3.4, feels: -8, tmax: -1, tmin: -6, humidity: 81, wind: 4.2, code: 3, isDay: 0, updated: Date.now() } };
      ls.setItem('weather', JSON.stringify(w));
      setTimeout(() => App.onWeather(true, w), 50);
    },
    weatherRefresh: () => setTimeout(() => App.onWeather(true, weather()), 50),
    weatherClear: () => ls.removeItem('weather'),
  };
}

// ---------- state ----------

const S = {
  start: {},
  designs: [],
  usage: {},
  screen: 'gallery',
  cur: null,          // design being edited
  sel: -1,            // index of the selected layer, -1 = none
  tab: 'layers',
  undo: [],
  redo: [],
  lastUndo: 0,
  stageBg: 0,
  saveTimer: 0,
  drag: null,
  guides: null,
  pendingImage: null,
  apps: null,
  sim: null,          // previewed moment (ms) instead of now
  weekOffset: 0,
  editRule: null,
  editRuleIndex: -1,
  wresults: [],
  prefs: {},
  closedSections: {},
};

function loadPrefs() {
  try { S.prefs = JSON.parse(localStorage.getItem('prefs') || '{}') || {}; } catch (e) { S.prefs = {}; }
  S.closedSections = S.prefs.closed || {};
}

function savePrefs() {
  S.prefs.closed = S.closedSections;
  try { localStorage.setItem('prefs', JSON.stringify(S.prefs)); } catch (e) { /* storage off */ }
}

function jsonCall(fn, def) {
  try { const r = fn(); return r ? JSON.parse(r) : def; } catch (e) { console.warn(e); return def; }
}

function refreshStatus() {
  const b = jsonCall(() => A.battery(), null);
  if (b) { Live.battery = b.level; Live.charging = !!b.charging; Live.alarm = b.alarm || ''; }
  const w = jsonCall(() => A.weather(), null);
  if (w) { Live.place = w.place || null; Live.weather = w.data || {}; }
}

function loadDesigns() {
  S.designs = jsonCall(() => A.listDesigns(), []);
  S.usage = jsonCall(() => A.usage(), {});
}

function sizeLabel(d) {
  const s = SIZES.find((z) => z.w === d.w && z.h === d.h);
  return s ? s.label : Math.round(d.w) + '×' + Math.round(d.h);
}

function drawThumb(canvas, d, maxW, maxH, now) {
  const dpr = window.devicePixelRatio || 1;
  const k = Math.min(maxW / d.w, maxH / d.h);
  canvas.style.width = d.w * k + 'px';
  canvas.style.height = d.h * k + 'px';
  canvas.width = Math.ceil(d.w * k * dpr);
  canvas.height = Math.ceil(d.h * k * dpr);
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  drawDesign(ctx, d, k * dpr, now || new Date());
}

// ---------- gallery ----------

function showGallery() {
  S.screen = 'gallery';
  S.cur = null;
  S.sim = null;
  loadDesigns();
  const config = S.start.mode === 'config';
  const now = new Date();
  const lookup = (id) => S.designs.find((x) => x.id === id) || null;

  const cards = S.designs.map((d) => {
    const n = S.usage[d.id] || 0;
    const cur = config && S.start.current === d.id;
    const r = resolveDesign(d, now, lookup);
    const other = r.design && r.design.id !== d.id ? r.design : null;
    return '<div class="card' + (cur ? ' current' : '') + '" data-id="' + esc(d.id) + '">' +
      '<div class="thumb checker"><canvas data-thumb="' + esc(d.id) + '"></canvas></div>' +
      '<div class="meta"><b>' + esc(d.name || 'Без названия') + '</b>' +
      '<div class="badges"><span>' + sizeLabel(d) + '</span>' +
      (n ? '<span class="ok">● на экране' + (n > 1 ? ' ×' + n : '') + '</span>' : '') +
      (hasSchedule(d) ? '<span class="sch">⏱ расписание</span>' : '') +
      (cur ? '<span class="ok">сейчас на виджете</span>' : '') + '</div>' +
      (other ? '<small>Сейчас показывает «' + esc(other.name) + '»</small>' : '') +
      '</div></div>';
  }).join('');

  const alarms = A.exactAlarms ? A.exactAlarms() : true;
  const wline = Live.place
    ? esc(Live.place.name) + (hasWeather() ? ' · ' + liveText('{temp}° {weather}') : ' · загружается…')
    : 'Город не выбран';

  $('#app').innerHTML =
    '<header class="top"><div class="brand"><span class="logo">▦</span><div>' +
    '<h1>' + (config ? 'Какой дизайн показать?' : 'Виджет-студия') + '</h1>' +
    '<p class="sub">' + (config ? 'Нажми на дизайн — виджет сразу его покажет' : 'Рисуй виджеты и ставь их на рабочий стол') + '</p></div></div>' +
    '<button class="ib help" data-act="help" aria-label="Как это работает">?</button></header>' +
    '<div class="pad"><button class="btn primary big" data-act="new">＋ Создать виджет</button></div>' +
    (S.designs.length ? '<h3 class="gh">Мои виджеты · ' + S.designs.length + '</h3><div class="grid">' + cards + '</div>' :
      '<div class="empty-state"><div class="big">✨</div><b>Здесь будут твои виджеты</b>' +
      '<p>Начни с шаблона — часы, погода, фото, прогресс дня — и переделай его как угодно.</p></div>') +
    (alarms ? '' :
      '<div class="note warn"><b>Часы могут отставать</b><p>Разреши приложению точные будильники, чтобы время на виджетах менялось ровно в начале минуты.</p>' +
      '<button class="btn" data-act="alarms">Разрешить</button></div>') +
    '<h3 class="gh">Настройки</h3>' +
    '<button class="srow" data-act="weather"><span class="sic">⛅</span><span class="stx"><b>Погода</b><small>' + wline + '</small></span><span class="chev">›</span></button>' +
    '<button class="srow" data-act="help"><span class="sic">💡</span><span class="stx"><b>Как это работает</b><small>Шаблоны, слои, расписание, установка на экран</small></span><span class="chev">›</span></button>';

  redrawThumbs();
}

function redrawThumbs() {
  $$('canvas[data-thumb]').forEach((c) => {
    const d = S.designs.find((x) => x.id === c.dataset.thumb);
    if (d) drawThumb(c, d, 150, 104);
  });
  $$('canvas[data-tpl]').forEach((c) => drawThumb(c, TEMPLATES[+c.dataset.tpl], 140, 86));
}

function galleryClick(t) {
  const card = t.closest('.card[data-id]');
  if (card) {
    if (S.start.mode === 'config') A.choose(card.dataset.id);
    else openDesign(card.dataset.id);
    return;
  }
  const act = t.closest('[data-act]');
  if (!act) return;
  switch (act.dataset.act) {
    case 'new': return showNewSheet();
    case 'alarms': return A.openAlarmSettings();
    case 'weather': return showWeatherSheet();
    case 'help': return showIntro();
  }
}

function showNewSheet() {
  const tpls = TEMPLATES.map((t, i) =>
    '<button class="tpl" data-tpl="' + i + '"><div class="thumb checker"><canvas data-tpl="' + i + '"></canvas></div>' +
    '<span><b>' + esc(t.name) + '</b><small>' + esc(t.desc || '') + '</small></span></button>'
  ).join('');
  const sizes = SIZES.map((z) => '<button class="chip" data-blank="' + z.label + '">' + z.label + '</button>').join('');
  openModal(
    '<h2>Новый виджет</h2>' +
    '<h3>Из шаблона</h3><div class="tpls">' + tpls + '</div>' +
    '<h3>С чистого листа — выбери размер в клетках</h3><div class="chips">' + sizes + '</div>' +
    '<button class="btn wide ghost" data-paste="1">📥 Вставить код дизайна из буфера</button>',
    'tall'
  );
  $$('canvas[data-tpl]').forEach((c) => drawThumb(c, TEMPLATES[+c.dataset.tpl], 140, 86));
  $('#modal').onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const t = e.target.closest('[data-tpl]');
    const b = e.target.closest('[data-blank]');
    const p = e.target.closest('[data-paste]');
    if (t) {
      const tpl = clone(TEMPLATES[+t.dataset.tpl]);
      delete tpl.desc;
      createDesign(tpl);
      if (/\{(temp|weather|wicon|city)/.test(JSON.stringify(tpl)) && !Live.place) {
        toast('Выбери город — тогда появится погода');
        showWeatherSheet();
      }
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
  // in a copy, schedule entries that meant "this design" point at the copy
  if (d.schedule && base.id) {
    const me = (x) => (x === base.id ? d.id : x);
    if (Array.isArray(d.schedule.rules)) d.schedule.rules.forEach((r) => { if (r) r.design = me(r.design); });
    if (d.schedule.rotate && Array.isArray(d.schedule.rotate.designs)) d.schedule.rotate.designs = d.schedule.rotate.designs.map(me);
  }
  A.saveDesign(JSON.stringify(d));
  closeModal();
  loadDesigns();
  openEditor(d);
}

// ---------- first run and help ----------

function showIntro() {
  openModal(
    '<h2>Как это работает</h2><ol class="steps">' +
    '<li><i>1</i><div><b>Выбери шаблон или начни с нуля</b><p>Часы, погода, фото, батарея, прогресс дня.</p></div></li>' +
    '<li><i>2</i><div><b>Измени как хочешь</b><p>Нажимай на элементы на превью: цвет, шрифт, размер, положение. Всё сохраняется само.</p></div></li>' +
    '<li><i>3</i><div><b>Настрой расписание</b><p>Вкладка «Расписание»: утром один дизайн, вечером другой, по выходным третий — каждую неделю по кругу. А отдельные слои можно показывать только в нужные часы.</p></div></li>' +
    '<li><i>4</i><div><b>Поставь на экран</b><p>Кнопка «Поставить на экран» внизу редактора. Виджет обновляется каждую минуту.</p></div></li>' +
    '</ol>' +
    '<div class="note small"><b>Живые значения</b><p>В тексте пиши {time}, {date}, {temp}, {battery} — на виджете они превратятся во время, дату, погоду и заряд.</p></div>' +
    '<button class="btn wide primary" data-m="ok">Понятно, начнём</button>',
    'tall',
    () => { S.prefs.intro = true; savePrefs(); }
  );
  $('#modal').onclick = (e) => { if (e.target.id === 'modal' || e.target.closest('[data-m]')) closeModal(); };
}

// ---------- weather settings ----------

function weatherStatusHtml() {
  if (!Live.place) return '<p class="hint">Город не выбран.</p>';
  const w = Live.weather || {};
  const when = w.updated ? new Date(w.updated) : null;
  return '<div class="wnow"><b>📍 ' + esc(Live.place.label || Live.place.name) + '</b>' +
    '<span>' + (hasWeather() ? esc(liveText('{wicon} {temp}°, {weather} · ощущается {feels}°')) : 'Загружаю погоду…') + '</span>' +
    (when ? '<small>Обновлено в ' + fmtHM(when.getHours() * 60 + when.getMinutes()) + '</small>' : '') +
    '<div class="row"><button class="btn sm" data-wa="refresh">Обновить</button>' +
    '<button class="btn sm danger-text" data-wa="clear">Убрать город</button></div></div>';
}

function showWeatherSheet() {
  openModal(
    '<h2>Погода</h2>' +
    '<p class="hint">Город для значений {temp}, {weather}, {wicon} и других. Данные Open-Meteo, обновляются раз в полчаса, нужен интернет.</p>' +
    '<div id="wstatus">' + weatherStatusHtml() + '</div>' +
    '<h3>' + (Live.place ? 'Другой город' : 'Найти город') + '</h3>' +
    '<div class="row"><input type="search" id="wq" placeholder="Например, Москва" enterkeyhint="search">' +
    '<button class="btn primary" data-wa="find">Найти</button></div>' +
    '<div id="wres"></div>',
    'tall',
    () => { if (S.screen === 'gallery') showGallery(); }
  );
  const m = $('#modal');
  m.onclick = (e) => {
    if (e.target.id === 'modal') return closeModal();
    const b = e.target.closest('[data-wa]');
    const p = e.target.closest('[data-wplace]');
    if (p) {
      const place = S.wresults[+p.dataset.wplace];
      if (!place) return;
      Live.place = place;
      Live.weather = {};
      A.weatherSet(JSON.stringify(place));
      $('#wstatus').innerHTML = weatherStatusHtml();
      $('#wres').innerHTML = '';
      return;
    }
    if (!b) return;
    if (b.dataset.wa === 'find') findCity();
    else if (b.dataset.wa === 'refresh') { A.weatherRefresh(); toast('Обновляю…'); }
    else if (b.dataset.wa === 'clear') {
      A.weatherClear();
      Live.place = null; Live.weather = {};
      $('#wstatus').innerHTML = weatherStatusHtml();
      redrawAll();
    }
  };
  $('#wq').addEventListener('keydown', (e) => { if (e.key === 'Enter') findCity(); });
}

function findCity() {
  const q = ($('#wq').value || '').trim();
  if (q.length < 2) return toast('Напиши название города');
  $('#wres').innerHTML = '<p class="hint">Ищу…</p>';
  A.weatherSearch(q);
}

function redrawAll() {
  if (S.screen === 'editor') {
    drawStage();
    if (S.tab === 'layers') renderLayers();
  } else {
    redrawThumbs();
  }
}

// ---------- events ----------

document.addEventListener('click', (e) => {
  if (modalOpen() && e.target.closest('#modal')) return; // sheets handle their own clicks
  const t = e.target;
  if (S.screen === 'gallery') return galleryClick(t);
  if (whenClick(t)) return;
  if (scheduleClick(t)) return;
  editorClick(t);
});

function onAnyInput(e) {
  const t = e.target;
  if (t.closest('#modal') || S.screen !== 'editor' || t.id === 'dname') return;
  const isChange = e.type === 'change';
  if (whenInput(t, isChange)) return;
  if (scheduleInput(t, isChange)) return;
  if (t.closest('#tab-body')) onPropsInput(e);
}
document.addEventListener('input', onAnyInput);
document.addEventListener('change', onAnyInput);

// remember folded sections ("toggle" does not bubble, so listen while capturing)
document.addEventListener('toggle', (e) => {
  const d = e.target;
  if (d && d.dataset && d.dataset.sec) {
    S.closedSections[d.dataset.sec] = !d.open;
    savePrefs();
  }
}, true);

window.addEventListener('resize', () => {
  if (S.screen === 'editor') {
    drawStage();
    if (S.tab === 'schedule') drawTimeline();
  }
});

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
    refreshStatus();
    if (S.screen === 'gallery') {
      if (!modalOpen()) showGallery();
    } else {
      drawStage();
      if (S.tab === 'schedule') drawTimeline();
    }
  },
  onImage(name) {
    const p = S.pendingImage;
    S.pendingImage = null;
    if (!S.cur || !p) return;
    const l = S.cur.layers[p.i];
    if (!l || l.type !== 'image') return;
    const list = Array.isArray(l.srcs) && l.srcs.length ? l.srcs : (l.src ? [l.src] : []);
    if (!name) {
      if (!list.length) toast('Фото не выбрано — нажми «Выбрать фото» в свойствах');
      return;
    }
    pushUndo(true);
    list.push(name);
    l.srcs = list;
    l.src = list[0];
    renderTab(); drawStage(); scheduleSave();
  },
  openDesign(id) {
    closeModal();
    if (S.screen === 'editor') saveNow();
    openDesign(id);
  },
  onWeatherSearch(list) {
    const box = $('#wres');
    if (!box) return;
    if (!Array.isArray(list)) { box.innerHTML = '<p class="hint warn">Не получилось найти — проверь интернет.</p>'; return; }
    S.wresults = list;
    box.innerHTML = list.length
      ? list.map((p, i) => '<button class="mi" data-wplace="' + i + '">📍 ' + esc(p.label || p.name) + '</button>').join('')
      : '<p class="hint">Ничего не нашлось. Попробуй написать иначе.</p>';
  },
  onWeather(ok, w) {
    if (w) { Live.place = w.place || null; Live.weather = w.data || {}; }
    const st = $('#wstatus');
    if (st) st.innerHTML = weatherStatusHtml();
    if (!ok) toast('Погода не загрузилась — проверь интернет');
    redrawAll();
  },
};

// ---------- start ----------

(function init() {
  loadPrefs();
  S.start = jsonCall(() => A.start(), {}) || {};
  Live.is24 = S.start.is24 !== false;
  refreshStatus();
  if (S.start.open) openDesign(S.start.open);
  else showGallery();
  if (!S.prefs.intro && S.start.mode !== 'config') showIntro();
  // keep clocks, battery and weather current
  setInterval(() => {
    refreshStatus();
    if (S.screen === 'editor') {
      if (!S.drag) drawStage();
      if (S.tab === 'schedule') drawTimeline();
    } else if (!modalOpen()) {
      redrawThumbs();
    }
  }, 20000);
})();
