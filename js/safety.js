// «Загальна інструкція з безпеки» і застереження «оцінка, не сертифікація» для ВСІХ точок рішення: екран (короткий
// рядок під розділом «Розрахунок», поза його <details>, і згортуваний блок «Монтаж і безпека»), друк, SVG-креслення, DXF,
// повідомлення про чуже посилання й про конфіг, завантажений із файлу JSON.
// Текст живе в ОДНОМУ місці — SAFETY_TXT і SAFETY_DXF_NOTE у js/i18n.js; цей модуль лише віддає його в потрібному
// вигляді (структура, простий текст, безпечний HTML) і не повторює жодного слова. Новий експорт документа бере
// нотатку звідси, а не пише власну (правило в AGENTS.md).
// Модуль без DOM і побічних ефектів, тож імпортується в node для тестів. Уся розмітка будується лише через html``
// (js/html.js): кожна підстановка екранується, raw() тут не потрібен.
import { SAFETY_TXT, SAFETY_DXF_NOTE } from './i18n.js';
import { html } from './html.js';

// Ключ повідомлення в #notices про конфіг із чужого посилання. Його текст не лежить у STR (інакше це був би дубль
// короткого рядка): app.js бере його через safetyNoticeText().
export const SAFETY_SHARED_NOTICE_KEY = 'safetyShared';
// Те саме для конфігу, завантаженого з файлу JSON (кнопка «JSON ⤒»): він такий самий неперевірений, як чужий лінк.
export const SAFETY_IMPORT_NOTICE_KEY = 'safetyImported';

// Найбільша ширина рядка футера SVG у символах. <text> у SVG сам не переноситься, тож короткий рядок розбивається
// наперед. Значення СТАЛЕ (не залежить від ширини полотна): найвужче полотно креслення має ≈930 px під текст, а рядок
// у 140 символів жирним шрифтом 9.5 px займає ≈700 px в Arial (виміряно в браузері: 132 символи = 661 px) і, за оцінкою,
// ≈880 px навіть у широкому запасному шрифті.
export const SAFETY_SVG_MAX_CHARS = 140;

const dict = (lang) => SAFETY_TXT[lang] || SAFETY_TXT.uk;

// Структура інструкції мовою lang: { heading, shortLine, sharedExtra, importedExtra, statusTitle, status,
// sections: [{ n, title, body }] }, n = 1..11 — нумерація при показі.
export function safetyData(lang = 'uk') {
  const d = dict(lang);
  return {
    heading: d.heading, shortLine: d.shortLine, sharedExtra: d.sharedExtra, importedExtra: d.importedExtra,
    statusTitle: d.statusTitle, status: d.status,
    sections: d.sections.map((s, i) => ({ n: i + 1, title: s.title, body: s.body })),
  };
}

// ---------- простий текст ----------

export const safetyShortLine = (lang = 'uk') => dict(lang).shortLine;

// Повний текст без розмітки: заголовок, статус, розділи з нумерацією «1. Назва».
export function renderSafetyText(data) {
  const out = [data.heading, '', data.statusTitle, data.status];
  (data.sections || []).forEach((s, i) => out.push('', `${s.n ?? i + 1}. ${s.title}`, s.body));
  return out.join('\n');
}
export const safetyPlainText = (lang = 'uk') => renderSafetyText(safetyData(lang));

// Жадібне перенесення за словами: рядок не довший за max (слово довше за max лишається цілим).
function greedyWrap(words, max) {
  const lines = [];
  let cur = '';
  for (const word of words) {
    if (!cur) cur = word;
    else if (cur.length + 1 + word.length <= max) cur += ` ${word}`;
    else { lines.push(cur); cur = word; }
  }
  if (cur) lines.push(cur);
  return lines;
}
// Перенесення за словами в рядки не довші за maxChars. Число рядків — мінімальне, а самі рядки вирівняні (найменша
// ширина, що не збільшує їх числа), тож останнім рядком не лишається одне слово. Без втрат: склеєні через пробіл
// рядки дорівнюють вихідному тексту (з одинарними пробілами).
export function wrapText(text, maxChars) {
  const max = Math.max(10, Math.floor(maxChars) || 0);
  const words = String(text ?? '').split(/\s+/).filter(Boolean);
  const lines = greedyWrap(words, max);
  if (lines.length < 2) return lines;
  const total = words.join(' ').length;
  for (let w = Math.ceil(total / lines.length); w < max; w++) {
    const balanced = greedyWrap(words, w);
    if (balanced.length <= lines.length) return balanced;
  }
  return lines;
}
// Короткий рядок, розбитий на рядки для футера SVG-креслення (текст ще НЕ екранований: це робить bom.js).
export const safetyShortLines = (lang = 'uk', maxChars = SAFETY_SVG_MAX_CHARS) => wrapText(safetyShortLine(lang), maxChars);

// Рядок для значення DXF. Файл іде в форматі «код / значення» по рядках, тому лише друковний ASCII (R12 не знає UTF-8;
// кирилиця, переноси й будь-який інший символ поза ним стають пробілом), без `%` (у TEXT це керувальні коди на кшталт
// %%d). Інакше значення зламало б пари код/значення або показало «кракозябри».
export const dxfAscii = (s) => String(s ?? '').replace(/[^\x20-\x7E]/g, ' ').replace(/%/g, '').replace(/\s+/g, ' ').trim();
// Нотатка для DXF: англійська константа з i18n.js, пропущена через dxfAscii (однакова для будь-якої мови).
export const safetyDxfNote = () => dxfAscii(SAFETY_DXF_NOTE);

// ---------- повідомлення про чуже посилання й про файл JSON ----------

// Текст повідомлення: короткий рядок + додаток для чужого посилання (мовою отримувача).
export function sharedNoticeText(lang = 'uk') {
  const d = dict(lang);
  return `${d.shortLine} ${d.sharedExtra}`;
}
// Текст повідомлення про конфіг із файлу JSON: короткий рядок + додаток про імпортований файл (мовою інтерфейсу).
export function importedNoticeText(lang = 'uk') {
  const d = dict(lang);
  return `${d.shortLine} ${d.importedExtra}`;
}
// Текст повідомлення за ключем; null — це не ключ безпеки (тоді app.js бере звичайний переклад із STR).
export function safetyNoticeText(key, lang = 'uk') {
  if (key === SAFETY_SHARED_NOTICE_KEY) return sharedNoticeText(lang);
  if (key === SAFETY_IMPORT_NOTICE_KEY) return importedNoticeText(lang);
  return null;
}

// Чиста логіка (без DOM): чи показувати застереження після старту. boot — результат bootState() (js/persist.js):
// boot.previous !== null лише тоді, коли піч УСПІШНО відкрито з посилання. Звичайний старт і зіпсоване посилання
// (конфіг не змінився) повідомлення не отримують.
export function sharedNotice(boot, lang = 'uk') {
  if (!boot || !boot.previous) return null;
  return { key: SAFETY_SHARED_NOTICE_KEY, kind: 'warn', text: sharedNoticeText(lang) };
}

// ---------- безпечний HTML ----------

// Повна інструкція як фрагмент HTML (усе з data екранується в html``). print = true: заголовок розділу h2 (у звіті він
// на рівень нижче h1), для екрана — h3 усередині блоку «Монтаж і безпека». Нумерує розділи нативний <ol>.
export function renderSafetyHtml(data, { print = false } = {}) {
  const head = html`<h2 class="safety-h">${data.heading}</h2>`;
  const items = (data.sections || []).map((s) => html`<li><b>${s.title}</b><br>${s.body}</li>`);
  return html`${head}<p class="safety-status"><b>${data.statusTitle}</b><br>${data.status}</p><ol class="safety-list">${items}</ol>`;
}
export const safetyHtml = (lang = 'uk') => renderSafetyHtml(safetyData(lang));

// Окрема сторінка друку з повною інструкцією: розрив сторінки задано в самому елементі (а не в CSS вікна звіту), тож
// він працює незалежно від стилів, які додасть app.js.
export function safetyPrintHtml(lang = 'uk') {
  return html`<section class="safety-print" style="page-break-before:always;break-before:page">${renderSafetyHtml(safetyData(lang), { print: true })}</section>`;
}

// Короткий рядок угорі звіту для друку (стилі вбудовані: вікно звіту не бачить css/styles.css).
export function safetyShortPrintHtml(lang = 'uk') {
  return html`<p class="safety-short" style="font-size:12px;color:#8a4b00;border-left:3px solid #f59e0b;padding:4px 0 4px 8px;margin:10px 0;max-width:760px">${safetyShortLine(lang)}</p>`;
}
