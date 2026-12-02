// Ready-made designs to start from. Sizes are in dp.
'use strict';

const SIZES = [
  { label: '2×1', w: 170, h: 80 },
  { label: '2×2', w: 170, h: 170 },
  { label: '3×2', w: 260, h: 170 },
  { label: '4×1', w: 350, h: 80 },
  { label: '4×2', w: 350, h: 170 },
  { label: '4×3', w: 350, h: 260 },
  { label: '4×4', w: 350, h: 350 },
];

const TEMPLATES = [
  {
    name: 'Большие часы', w: 350, h: 170,
    layers: [
      { type: 'rect', name: 'Фон', x: 0, y: 0, w: 350, h: 170, radius: 28, fill: '#1e1b4bff', grad: true, fill2: '#0f172aff', angle: 45 },
      { type: 'text', name: 'Часы', x: 0, y: 18, w: 350, h: 96, text: '{time}', size: 80, weight: 200, fill: '#ffffffff' },
      { type: 'text', name: 'Дата', x: 0, y: 112, w: 350, h: 36, text: '{Day}, {date}', size: 18, weight: 400, fill: '#c7d2feff' },
    ],
  },
  {
    name: 'Батарея', w: 170, h: 170,
    layers: [
      { type: 'rect', name: 'Фон', x: 0, y: 0, w: 170, h: 170, radius: 40, fill: '#0b1020ff' },
      { type: 'ring', name: 'Кольцо', x: 20, y: 20, w: 130, h: 130, source: 'battery', thick: 14, fill: '#22d3eeff', grad: true, fill2: '#a855f7ff', angle: 45, track: '#ffffff1a' },
      { type: 'text', name: 'Процент', x: 20, y: 58, w: 130, h: 40, text: '{battery}%', size: 34, weight: 700, fill: '#ffffffff' },
      { type: 'text', name: 'Подпись', x: 20, y: 96, w: 130, h: 20, text: '{charging}батарея', size: 13, fill: '#94a3b8ff' },
    ],
  },
  {
    name: 'Приветствие', w: 350, h: 170,
    layers: [
      { type: 'rect', name: 'Фон', x: 0, y: 0, w: 350, h: 170, radius: 28, fill: '#f97316ff', grad: true, fill2: '#db2777ff', angle: 30 },
      { type: 'oval', name: 'Солнце', x: 250, y: -40, w: 140, h: 140, fill: '#ffffff26' },
      { type: 'text', name: 'Привет', x: 24, y: 40, w: 300, h: 44, text: '{greeting}', size: 32, weight: 800, align: 'left', fill: '#ffffffff', shadow: true },
      { type: 'text', name: 'Дата', x: 24, y: 88, w: 300, h: 30, text: '{Day}, {date} · {time}', size: 17, align: 'left', fill: '#ffffffe6' },
    ],
  },
  {
    name: 'Прогресс дня', w: 350, h: 80,
    layers: [
      { type: 'rect', name: 'Фон', x: 0, y: 0, w: 350, h: 80, radius: 24, fill: '#111827ff' },
      { type: 'text', name: 'Текст', x: 20, y: 12, w: 220, h: 26, text: 'День прошёл на {day%}%', size: 16, weight: 600, align: 'left', fill: '#f9fafbff' },
      { type: 'text', name: 'Время', x: 230, y: 12, w: 100, h: 26, text: '{time}', size: 16, align: 'right', fill: '#9ca3afff' },
      { type: 'bar', name: 'Полоса', x: 20, y: 48, w: 310, h: 12, source: 'day', fill: '#34d399ff', grad: true, fill2: '#3b82f6ff', angle: 0, track: '#ffffff1f', radius: 6 },
    ],
  },
  {
    name: 'Обратный отсчёт', w: 170, h: 170,
    layers: [
      { type: 'rect', name: 'Фон', x: 0, y: 0, w: 170, h: 170, radius: 40, fill: '#7c3aedff', grad: true, fill2: '#2563ebff', angle: 120 },
      { type: 'text', name: 'Число', x: 0, y: 34, w: 170, h: 70, text: '{daysleft:2027-01-01}', size: 64, weight: 800, fill: '#ffffffff' },
      { type: 'text', name: 'Подпись', x: 10, y: 104, w: 150, h: 40, text: 'дней до\nНового года', size: 14, lh: 1.15, fill: '#e0e7ffff' },
    ],
  },
  {
    name: 'Минимал', w: 350, h: 170,
    layers: [
      { type: 'text', name: 'Число', x: 10, y: 20, w: 130, h: 120, text: '{dd}', size: 100, weight: 300, align: 'left', fill: '#ffffffff', shadow: true },
      { type: 'rect', name: 'Черта', x: 140, y: 45, w: 3, h: 72, radius: 2, fill: '#ffffffb3' },
      { type: 'text', name: 'Месяц', x: 158, y: 42, w: 190, h: 36, text: '{Month}', size: 26, weight: 600, align: 'left', fill: '#ffffffff', shadow: true },
      { type: 'text', name: 'День', x: 158, y: 80, w: 190, h: 32, text: '{Day}', size: 18, align: 'left', fill: '#ffffffcc', shadow: true },
    ],
  },
  {
    name: 'Год', w: 350, h: 80,
    layers: [
      { type: 'rect', name: 'Фон', x: 0, y: 0, w: 350, h: 80, radius: 24, fill: '#fafafaff' },
      { type: 'text', name: 'Текст', x: 20, y: 10, w: 310, h: 28, text: '{yyyy} прошёл на {year%}%', size: 17, weight: 700, align: 'left', fill: '#18181bff' },
      { type: 'bar', name: 'Полоса', x: 20, y: 46, w: 310, h: 14, source: 'year', fill: '#18181bff', track: '#18181b1f', radius: 7 },
    ],
  },
  {
    name: 'Фото с подписью', w: 170, h: 170,
    layers: [
      { type: 'image', name: 'Фото', x: 0, y: 0, w: 170, h: 170, src: '', fit: 'cover', radius: 32 },
      { type: 'rect', name: 'Затемнение', x: 0, y: 100, w: 170, h: 70, radius: 32, fill: '#00000000', grad: true, fill2: '#000000aa', angle: 90 },
      { type: 'text', name: 'Подпись', x: 14, y: 130, w: 142, h: 26, text: '{Day}', size: 16, weight: 700, align: 'left', fill: '#ffffffff' },
    ],
  },
];
