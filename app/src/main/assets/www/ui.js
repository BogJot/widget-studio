// Small UI helpers shared by every screen.
'use strict';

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
  toast.timer = setTimeout(() => t.classList.add('hidden'), 2400);
}

// ----- bottom sheets -----

let modalOnClose = null;

function openModal(html, cls, onClose) {
  const m = $('#modal');
  if (!m.classList.contains('hidden')) closeModal();
  m.className = 'modal' + (cls && cls.indexOf('see-through') >= 0 ? ' see-through' : '');
  m.innerHTML = '<div class="sheet ' + (cls || '') + '"><div class="grab"></div>' + html + '</div>';
  m.onclick = null;
  m.oninput = null;
  m.onchange = null;
  modalOnClose = onClose || null;
  return m;
}

function closeModal() {
  const m = $('#modal');
  if (m.classList.contains('hidden')) return;
  m.className = 'modal hidden';
  m.innerHTML = '';
  m.onclick = null;
  m.oninput = null;
  m.onchange = null;
  const f = modalOnClose;
  modalOnClose = null;
  if (f) f();
}

function modalOpen() { return !$('#modal').classList.contains('hidden'); }

function infoBox(title, html) {
  openModal('<h2>' + esc(title) + '</h2>' + html + '<button class="btn wide primary" data-m="ok">Понятно</button>');
  $('#modal').onclick = (e) => { if (e.target.id === 'modal' || e.target.closest('[data-m]')) closeModal(); };
}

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

// ----- colours -----

function hexParts(c) {
  const s = normColor(c, '#ffffffff').slice(1);
  let rgb, a = 'ff';
  if (s.length === 3) rgb = s.split('').map((ch) => ch + ch).join('');
  else { rgb = s.slice(0, 6); if (s.length === 8) a = s.slice(6, 8); }
  return { rgb: '#' + rgb.toLowerCase(), a: parseInt(a, 16) };
}

const SWATCHES = ['#ffffff', '#000000', '#94a3b8', '#ef4444', '#f97316', '#facc15', '#22c55e', '#06b6d4', '#3b82f6', '#8b5cf6', '#ec4899', '#1e1b4b'];

// ----- form pieces; data-k is the property they edit -----

// sections folded until opened once (dragging on the preview covers them most of the time)
const CLOSED_BY_DEFAULT = ['pos'];

const F = {
  field: (label, inner, cls) => '<div class="f ' + (cls || '') + '">' + (label ? '<span class="fl">' + label + '</span>' : '') + inner + '</div>',
  range: (k, min, max, step, v, suffix) =>
    '<div class="rng"><input type="range" data-k="' + k + '" data-t="num" min="' + min + '" max="' + max + '" step="' + step + '" value="' + v + '">' +
    '<output data-suffix="' + (suffix || '') + '">' + round1(v) + (suffix || '') + '</output></div>',
  num: (k, v) => '<input type="number" inputmode="decimal" data-k="' + k + '" data-t="num" value="' + round1(+v || 0) + '">',
  text: (k, v, ph) => '<input type="text" data-k="' + k + '" data-t="str" value="' + esc(v) + '" placeholder="' + esc(ph || '') + '">',
  toggle: (k, v, label) => '<label class="tg"><input type="checkbox" data-k="' + k + '" data-t="bool"' + (v ? ' checked' : '') + '><span></span>' + label + '</label>',
  seg: (k, opts, v, cls) => '<div class="seg ' + (cls || '') + '">' + opts.map(([val, lab]) =>
    '<button data-seg="' + k + '" data-v="' + val + '"' + (String(v) === String(val) ? ' class="on"' : '') + '>' + lab + '</button>').join('') + '</div>',
  select: (k, opts, v) => '<select data-k="' + k + '" data-t="str">' + opts.map(([val, lab]) =>
    '<option value="' + esc(val) + '"' + (String(v) === String(val) ? ' selected' : '') + '>' + esc(lab) + '</option>').join('') + '</select>',
  color: (k, v) => {
    const p = hexParts(v);
    return '<div class="clr" data-ck="' + k + '">' +
      '<input type="color" data-part="rgb" value="' + p.rgb + '">' +
      '<div class="alpha"><span>Прозрачность</span><input type="range" data-part="a" min="0" max="255" step="1" value="' + p.a + '"></div>' +
      '</div><div class="sws">' + SWATCHES.map((s) => '<button class="sw" data-sw="' + k + '" data-c="' + s + '" style="background:' + s + '" aria-label="' + s + '"></button>').join('') + '</div>';
  },
  // a card with a title; folded state is remembered per id
  section: (id, title, body, opts) => {
    const closed = id in S.closedSections ? S.closedSections[id] : CLOSED_BY_DEFAULT.indexOf(id) >= 0;
    const open = closed ? '' : ' open';
    return '<details class="sec" data-sec="' + id + '"' + open + '><summary><span>' + title + '</span>' +
      (opts && opts.badge ? '<em class="badge">' + esc(opts.badge) + '</em>' : '') + '</summary><div class="secb">' + body + '</div></details>';
  },
};

// ----- time words -----

function fmtHM(min) { return two(Math.floor(min / 60)) + ':' + two(min % 60); }

function fmtDate(s, withYear) {
  const d = parseYMD(s);
  if (!d) return '?';
  return d.d + ' ' + MONTHS_GEN[d.m - 1].slice(0, 3) + (withYear ? ' ' + d.y : '');
}

/** "Будни, 09:00–18:00" — a rule in words. */
function whenSummary(w) {
  if (!w) return 'Всегда';
  let days;
  if (w.on === 'dates') {
    if (!parseYMD(w.date1)) days = 'Дата не выбрана';
    else {
      const same = !w.date2 || w.date2 === w.date1;
      days = same ? fmtDate(w.date1, !w.yearly) : fmtDate(w.date1, !w.yearly) + ' – ' + fmtDate(w.date2, !w.yearly);
      if (w.yearly) days += ', каждый год';
    }
  } else {
    const ds = Array.isArray(w.days) ? w.days.slice().sort() : [0, 1, 2, 3, 4, 5, 6];
    const key = ds.join('');
    if (key === '0123456') days = 'Каждый день';
    else if (key === '01234') days = 'Будни';
    else if (key === '56') days = 'Выходные';
    else if (!ds.length) days = 'Ни одного дня';
    else days = ds.map((i) => cap(DAYS_SHORT[i])).join(', ');
  }
  if (w.allDay === false) {
    const from = parseHM(w.from), to = parseHM(w.to);
    if (from !== to) return days + ', ' + fmtHM(from) + '–' + fmtHM(to);
  }
  return days + ', весь день';
}

function ymd(d) { return d.getFullYear() + '-' + two(d.getMonth() + 1) + '-' + two(d.getDate()); }
