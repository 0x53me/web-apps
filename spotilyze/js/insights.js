// =============================================================
// insights.js : 「聴いた日（カレンダー）」「順位の移り変わりの表」
//               「ハマった曲」「再ブーム」の描画
// -------------------------------------------------------------
// 集計は analyze.js の aggregate() の結果をそのまま使い、ここでは画面に並べるだけ。
// =============================================================

import { fmtInt, fmtDate, fmtHoursMin, renderRanking, bumpStyle } from './charts.js';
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
  // マスの大きさは CSS の --cell（「聴く時間帯」のヒートマップと同じ値）
  gridEl.style.gridTemplateColumns = `1.6em repeat(${weeks}, var(--cell))`;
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
    const key = document.createElement('span');
    // 色の目印（グラフの線と同じ色・点の形。9・10本目は点線なので、目印にも下線を付ける）
    const st = bumpStyle(i);
    key.className = `bump-key bump-shape-${st.shape}` + (st.dashed ? ' is-dashed' : '');
    key.style.setProperty('--key', `var(${st.colorVar})`);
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

// ---------- ハマった曲・再ブーム ----------

/**
 * ハマった曲：その曲をいちばん集中して聴いた30日間と、そのあいだの回数
 * @param {object[]} items  aggregate() の obsessions
 */
export function renderObsessions(listEl, noteEl, items, art) {
  noteEl.textContent = '曲ごとに、いちばん集中して聴いた30日間の再生回数で並べています（この期間の中で判定）';
  renderRanking(listEl, { tracks: items }, {
    type: 'tracks', metric: 'plays', count: 10, art,
    emptyText: '当てはまる曲はありません（30日間に3回以上聴いた曲が対象）',
    // 2行目：アーティストと、ハマっていた30日間（その中で実際に最初と最後に聴いた日）。回数は右側に出る
    subText: (t) => [t.artist, `${fmtDate(t.startDate)}〜${fmtShort(t.startDate, t.endDate)}`].filter(Boolean).join(' · '),
  });
}

/**
 * 再ブーム：半年以上聴かなかったあと、また3回以上聴いた曲
 * @param {object[]} items  aggregate() の comebacks
 */
export function renderComebacks(listEl, noteEl, items, art) {
  noteEl.textContent = '半年以上聴かなかったあと、また3回以上聴いた曲（聴き直し始めた日がこの期間の中の曲。回数は聴き直してからの合計）';
  renderRanking(listEl, { tracks: items }, {
    type: 'tracks', metric: 'plays', count: 10, art,
    emptyText: '当てはまる曲はありません',
    subText: (t) => [t.artist, `${fmtGap(t.gapDays)}ぶり · ${fmtDate(t.returnDate)}〜`].filter(Boolean).join(' · '),
  });
}

/**
 * 最後まで聴いた曲：最後まで再生された割合の高い順
 * @param {object[]} items  aggregate() の completions
 */
export function renderCompletions(listEl, noteEl, items, art) {
  noteEl.textContent = '10回以上聴いた曲のうち、最後まで再生された割合が高い順（この期間・絞り込みの中で判定）';
  renderRanking(listEl, { tracks: items }, {
    type: 'tracks', metric: 'rate', count: 10, art, barMax: 1,
    emptyText: '当てはまる曲はありません（この期間に10回以上聴いた曲が対象）',
    value: (t) => [`${Math.round(t.rate * 100)}%`, `${fmtInt(t.plays)}回中${fmtInt(t.done)}回`],
  });
}

// ---------- 再生の始まり方 ----------

// 表示の順番・名前・色（色は「順位の移り変わり」と同じ参照パレット。その他は灰色）
export const START_GROUPS = [
  { key: 'self',   label: '自分で選んだ',   colorVar: '--series-1' },
  { key: 'auto',   label: '自動で次の曲',   colorVar: '--series-3' },
  { key: 'button', label: 'ボタン操作',     colorVar: '--series-4' },
  { key: 'other',  label: 'その他',         colorVar: '--muted' },
];

/**
 * 再生の始まり方の内訳を、1本の横長の帯（割合）＋ 項目ごとの数字で出す
 * @param {{counts: object, total: number}} st  aggregate() の behavior.starts
 */
export function renderStarts(barEl, legendEl, st) {
  barEl.replaceChildren();
  legendEl.replaceChildren();
  barEl.hidden = st.total === 0;
  if (st.total === 0) {
    const p = document.createElement('p');
    p.className = 'section-note';
    p.textContent = 'この期間には、再生の始まり方の記録がありません';
    legendEl.append(p);
    return;
  }
  for (const g of START_GROUPS) {
    const n = st.counts[g.key];
    const pct = n / st.total * 100;
    if (n > 0) {
      const seg = document.createElement('span');
      seg.className = 'start-seg';
      seg.style.flexGrow = String(n);
      seg.style.background = `var(${g.colorVar})`;
      seg.title = `${g.label}：${pct.toFixed(1)}%`;
      barEl.append(seg);
    }
    // 色だけに頼らないよう、名前と数字も並べる
    const li = document.createElement('li');
    const key = document.createElement('span');
    key.className = 'start-key';
    key.style.background = `var(${g.colorVar})`;
    key.setAttribute('aria-hidden', 'true');
    const name = document.createElement('span');
    name.className = 'start-name';
    name.textContent = g.label;
    const val = document.createElement('span');
    val.className = 'start-val';
    val.innerHTML = `<strong>${pct.toFixed(1)}%</strong><small>${fmtInt(n)} 回</small>`; // 数字だけなので安全
    li.append(key, name, val);
    legendEl.append(li);
  }
  barEl.setAttribute('aria-label', START_GROUPS
    .map(g => `${g.label} ${(st.counts[g.key] / st.total * 100).toFixed(1)}%`).join('、'));
}

/** 終わりの日付：同じ年なら月日だけ（"04/03"）、年をまたぐなら年から */
function fmtShort(start, end) {
  const s = fmtDate(end);
  return Math.floor(start / 10000) === Math.floor(end / 10000) ? s.slice(5) : s;
}

/** 空いた日数 → 「1年3か月」「8か月」 */
function fmtGap(days) {
  const months = Math.floor(days / 30.44);
  const y = Math.floor(months / 12), m = months % 12;
  if (y === 0) return `${m}か月`;
  return m === 0 ? `${y}年` : `${y}年${m}か月`;
}
