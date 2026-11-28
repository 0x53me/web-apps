// =============================================================
// insights.js : 「聴いた日（カレンダー）」「順位の移り変わりの表」
//               「聴いた国・地域」「最近聴かなくなった曲」の描画
// -------------------------------------------------------------
// 集計は analyze.js の aggregate() の結果をそのまま使い、ここでは画面に並べるだけ。
// =============================================================

import { fmtInt, fmtDate, fmtHoursMin, renderRanking } from './charts.js';
import { splitDate, addDays, daysBetween } from './analyze.js';

const DOW = ['日', '月', '火', '水', '木', '金', '土'];

// ---------- 聴いた日（カレンダー） ----------

/**
 * カレンダーに出せる年（その年に1日でも聴いた日がある年）を、古い順に返す
 * @param {Map<number, number>} days  日付 → 再生時間（ミリ秒）
 */
export function calendarYears(days) {
  const set = new Set();
  for (const [date, ms] of days) if (ms > 0) set.add(Math.floor(date / 10000));
  return [...set].sort((a, b) => a - b);
}

/**
 * 1年ぶんのカレンダーを描く。横 = 週（左が1月）、縦 = 曜日（上が月曜）
 * マスの濃さは、その年でいちばん聴いた日を 1 としたときの割合（ヒートマップと同じ平方根の目盛り）
 * @param {HTMLElement} gridEl
 * @param {HTMLElement} statsEl  聴いた日数・最長連続・いちばん聴いた日を出す要素
 * @param {Map<number, number>} days  日付 → 再生時間（ミリ秒）
 * @param {number} year
 * @param {{from: number, to: number}} span  データがある範囲（期間の指定とデータの最初・最後の日の重なり）。範囲外のマスは空白にする
 */
export function renderCalendar(gridEl, statsEl, days, year, span) {
  const yFrom = year * 10000 + 101, yTo = year * 10000 + 1231;
  const from = Math.max(yFrom, span.from), to = Math.min(yTo, span.to); // この年の中で、データがある範囲

  // 1月1日が何曜日か（月曜 = 0 にそろえる）。その分だけ1列目の上を空ける
  const offset = (new Date(Date.UTC(year, 0, 1)).getUTCDay() + 6) % 7;
  const total = daysBetween(yFrom, yTo); // 365 か 366
  const weeks = Math.ceil((total + offset) / 7);

  let max = 0;
  for (let d = yFrom; d <= yTo; d = addDays(d, 1)) max = Math.max(max, days.get(d) || 0);

  const frag = document.createDocumentFragment();
  // 1行目：月の見出し（その月の1日がある週の列に置く）
  for (let m = 1; m <= 12; m++) {
    const i = daysBetween(yFrom, year * 10000 + m * 100 + 1) - 1; // 1月1日から何日目か
    const label = place(document.createElement('div'), 'cal-month', 1, Math.floor((i + offset) / 7) + 2);
    label.textContent = `${m}月`;
    frag.append(label);
  }
  // 左の列：曜日（全部出すと詰まるので、月・水・金だけ）
  for (const [row, text] of [[0, '月'], [2, '水'], [4, '金']]) {
    const label = place(document.createElement('div'), 'cal-dow', row + 2, 1);
    label.textContent = text;
    frag.append(label);
  }
  // 日のマス
  let i = 0;
  for (let d = yFrom; d <= yTo; d = addDays(d, 1), i++) {
    const c = place(document.createElement('div'), 'cal-cell', (i + offset) % 7 + 2, Math.floor((i + offset) / 7) + 2);
    if (d < from || d > to) {
      c.classList.add('is-out'); // データの範囲外（まだ使っていなかった時期など）は空白
    } else {
      const ms = days.get(d) || 0;
      c.style.setProperty('--v', max > 0 ? Math.sqrt(ms / max).toFixed(3) : 0);
      const { m, d: dd } = splitDate(d);
      const dow = DOW[new Date(Date.UTC(year, m - 1, dd)).getUTCDay()];
      c.title = `${fmtDate(d)}（${dow}）：${ms > 0 ? fmtHoursMin(ms) : '聴いていない'}`;
      c.dataset.date = d;
    }
    frag.append(c);
  }
  gridEl.style.gridTemplateColumns = `1.6em repeat(${weeks}, minmax(11px, 1fr))`;
  gridEl.replaceChildren(frag);
  gridEl.setAttribute('aria-label', `${year}年の日ごとの再生時間のカレンダー`);

  // ---- この年の記録：聴いた日数・最長の連続日数・いちばん聴いた日 ----
  let listened = 0, streak = 0, best = { len: 0, start: 0, end: 0 }, start = 0, peak = null;
  for (let d = from; d <= to; d = addDays(d, 1)) {
    const ms = days.get(d) || 0;
    if (ms > 0) {
      listened++;
      if (streak === 0) start = d;
      streak++;
      if (streak > best.len) best = { len: streak, start, end: d };
      if (!peak || ms > peak.ms) peak = { date: d, ms };
    } else {
      streak = 0;
    }
  }
  const range = from <= to ? daysBetween(from, to) : 0;
  const cards = [
    { label: '聴いた日', value: `${fmtInt(listened)} 日`,
      sub: `${fmtInt(range)} 日のうち（${range ? Math.round(listened / range * 100) : 0}%）` },
    { label: '最長連続', value: `${fmtInt(best.len)} 日`,
      sub: best.len ? `${fmtDate(best.start).slice(5)}〜${fmtDate(best.end).slice(5)}` : '—' }, // 年は見出しにあるので月日だけ
    { label: '最も聴いた日', value: peak ? fmtDate(peak.date).slice(5) : '—',
      sub: peak ? fmtHoursMin(peak.ms) : '' },
  ];
  // 数字と日付だけなので innerHTML で安全
  statsEl.innerHTML = cards.map(c => `
    <article class="stat stat-inner">
      <h3 class="stat-label">${c.label}</h3>
      <p class="stat-value">${c.value}</p>
      <p class="stat-sub">${c.sub}</p>
    </article>`).join('');
}

/** CSS Grid の何行目・何列目に置くかを指定する */
function place(elm, className, row, col) {
  elm.className = className;
  elm.style.gridRow = row;
  elm.style.gridColumn = col;
  return elm;
}

/**
 * スマホでカレンダーが横にはみ出すとき、データの最後の日が見える位置まで横スクロールしておく
 * （1月から見せると、いちばん新しい日が画面の外になりやすいため）
 */
export function scrollCalendarToLatest(scrollEl, gridEl) {
  const cells = gridEl.querySelectorAll('.cal-cell:not(.is-out)');
  const last = cells[cells.length - 1];
  if (!last) { scrollEl.scrollLeft = 0; return; }
  scrollEl.scrollLeft = Math.max(0, last.offsetLeft - scrollEl.clientWidth + 48);
}

// ---------- 順位の移り変わり（表） ----------

/**
 * グラフと同じ内容を表にする（色が見分けにくいときや、正確な順位を見たいとき用）
 * アーティスト名は押すと絞り込めるボタンにする（main.js がクリックを受け取る）
 */
export function renderBumpTable(tableEl, ay) {
  const thead = document.createElement('thead');
  const hr = document.createElement('tr');
  hr.append(th('アーティスト'));
  for (const y of ay.years) hr.append(th(`${y}年`));
  thead.append(hr);

  const tbody = document.createElement('tbody');
  ay.series.forEach((s, i) => {
    const tr = document.createElement('tr');
    const name = document.createElement('th');
    name.scope = 'row';
    // 色の目印（グラフの線と同じ色・形）
    const key = document.createElement('span');
    key.className = `bump-key bump-key-${i + 1}`;
    key.setAttribute('aria-hidden', 'true');
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rank-title';
    btn.textContent = s.name; // ユーザーのデータ由来なので textContent
    btn.dataset.artist = s.name;
    btn.title = 'このアーティストで絞り込む';
    // th は表のマスなので、中身を横に並べるための箱を別に作る（th 自体を flex にすると表の線が崩れる）
    const wrap = document.createElement('span');
    wrap.className = 'bump-name';
    wrap.append(key, btn);
    name.append(wrap);
    tr.append(name);
    for (const r of s.ranks) {
      const td = document.createElement('td');
      td.textContent = r === null ? '圏外' : `${r}位`;
      if (r === null) td.className = 'is-out';
      if (r === 1) td.className = 'is-first';
      tr.append(td);
    }
    tbody.append(tr);
  });
  tableEl.replaceChildren(thead, tbody);

  function th(text) {
    const e = document.createElement('th');
    e.scope = 'col';
    e.textContent = text;
    return e;
  }
}

// ---------- 聴いた国・地域 ----------

// 国コード（"JP"）→ 日本語の国名（"日本"）。ブラウザに組み込みの辞書を使う
let regionNames = null;
try { regionNames = new Intl.DisplayNames(['ja'], { type: 'region' }); } catch { /* 古いブラウザではコードのまま */ }
export function countryName(code) {
  try { return regionNames?.of(code) || code; } catch { return code; }
}

/**
 * いちばん長く聴いている国以外（旅行先など）について、その国でよく聴いた曲トップ3を並べる
 * @param {HTMLElement} el
 * @param {object[]} countries  aggregate() の countries（再生時間の多い順）
 * @param {boolean} art  ジャケ写を出すか
 */
export function renderCountryTrips(el, countries, art) {
  const others = countries.slice(1, 7); // 2番目以降の国を最大6か国
  el.replaceChildren();
  if (others.length === 0) {
    const p = document.createElement('p');
    p.className = 'section-note';
    p.textContent = countries.length
      ? `すべて ${countryName(countries[0].code)} で再生しています`
      : 'この期間の国の記録がありません';
    el.append(p);
    return;
  }
  const head = document.createElement('h3');
  head.className = 'sub-head';
  head.textContent = `${countryName(countries[0].code)} 以外でよく聴いた曲`;
  el.append(head);

  const grid = document.createElement('div');
  grid.className = 'year-lists';
  for (const c of others) {
    const box = document.createElement('div');
    const title = document.createElement('p');
    title.className = 'country-title';
    const strong = document.createElement('strong');
    strong.textContent = countryName(c.code);
    const sub = document.createElement('span');
    sub.className = 'country-sub';
    // 1日だけなら日付1つ、何日もあれば「最初 〜 最後」
    const when = c.first === c.last ? fmtDate(c.first) : `${fmtDate(c.first)} 〜 ${fmtDate(c.last)}`;
    sub.textContent = `${fmtHoursMin(c.ms)} · ${when}`;
    title.append(strong, sub);

    const list = document.createElement('ol');
    list.className = 'ranking ranking-compact';
    renderRanking(list, { tracks: c.topTracks }, {
      type: 'tracks', metric: 'plays', count: 3, art, compact: true,
      emptyText: '楽曲の再生はありません（ポッドキャストなど）',
      subText: (t) => t.artist || '',
    });
    box.append(title, list);
    grid.append(box);
  }
  el.append(grid);
}

// ---------- 最近聴かなくなった曲 ----------

/**
 * @param {HTMLOListElement} listEl
 * @param {HTMLElement} noteEl
 * @param {{cutoff: number, enoughData: boolean, tracks: object[]}} f  aggregate() の forgotten
 * @param {boolean} art
 */
export function renderForgotten(listEl, noteEl, f, art) {
  noteEl.textContent = f.cutoff
    ? `${fmtDate(f.cutoff)} より後に一度も聴いていない曲（3回以上聴いた曲・期間の指定に関係なくデータ全体で判定）`
    : '';
  renderRanking(listEl, { tracks: f.tracks }, {
    type: 'tracks', metric: 'plays', count: 10, art,
    emptyText: f.enoughData
      ? '当てはまる曲はありません（よく聴いた曲は今も聴いています）'
      : '半年以上のデータがあると表示されます',
    // 2行目：アーティストと「最後に聴いた日」
    subText: (t) => [t.artist, `最後に聴いた日 ${fmtDate(t.last)}`].filter(Boolean).join(' · '),
  });
}
