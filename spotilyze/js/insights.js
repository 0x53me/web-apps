// =============================================================
// insights.js : 「聴いた日（カレンダー）」「順位の移り変わりの表」
//               「ハマった曲」「再ブーム」の描画
// -------------------------------------------------------------
// 集計は analyze.js の aggregate() の結果をそのまま使い、ここでは画面に並べるだけ。
// =============================================================

import { fmtInt, fmtDate, fmtHoursMin, renderRanking, bumpStyle, artSlot } from './charts.js';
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

// ---------- 時間帯ごとのトップ曲・季節の曲（4列。スマホではタブで1列ずつ） ----------

/**
 * 列を並べる共通部分。columns の順に列（.col）を作り、タブのボタンも作り直す
 * @param {HTMLElement} gridEl  列を並べる要素
 * @param {HTMLElement} tabsEl  スマホ用のタブ（.segmented）
 * @param {{key: string, label: string, title: string, sub: string, build: (col: HTMLElement) => void}[]} columns
 * @param {string} active  スマホで最初に見せる列の key
 */
function renderColumns(gridEl, tabsEl, columns, active) {
  gridEl.replaceChildren();
  tabsEl.replaceChildren();
  for (const c of columns) {
    const col = document.createElement('div');
    col.className = 'col' + (c.key === active ? ' is-active' : '');
    col.dataset.key = c.key;
    const h = document.createElement('h3');
    h.className = 'col-head';
    h.textContent = c.title;
    const sub = document.createElement('p');
    sub.className = 'col-sub';
    sub.textContent = c.sub;
    col.append(h, sub);
    c.build(col);
    gridEl.append(col);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.dataset.value = c.key;
    btn.setAttribute('aria-pressed', String(c.key === active));
    btn.textContent = c.label;
    tabsEl.append(btn);
  }
}

/** スマホのタブで選んだ列だけを見せる（main.js から呼ぶ） */
export function showColumn(gridEl, key) {
  for (const col of gridEl.children) col.classList.toggle('is-active', col.dataset.key === key);
}

/** 小さな見出し＋コンパクトなランキングを列に足す */
function addList(col, head, items, view) {
  const h = document.createElement('h4');
  h.className = 'col-list-head';
  h.textContent = head;
  const ol = document.createElement('ol');
  ol.className = 'ranking ranking-compact';
  renderRanking(ol, { [view.type]: items }, { metric: 'plays', count: items.length, compact: true, ...view });
  col.append(h, ol);
}

/**
 * 時間帯ごとのトップ曲（5曲）・アーティスト（3組）
 * @param {object[]} bands  aggregate() の timeBands
 * @param {{active: string, showArtists: boolean, art: boolean}} o
 */
export function renderTimeBands(gridEl, tabsEl, bands, o) {
  const total = bands.reduce((s, b) => s + b.ms, 0);
  renderColumns(gridEl, tabsEl, bands.map(b => ({
    key: b.key,
    label: b.label,
    title: `${b.label}（${b.from}〜${b.to}時）`,
    sub: `${fmtHoursMin(b.ms)}（${total ? Math.round(b.ms / total * 100) : 0}%）`,
    build: (col) => {
      addList(col, '曲', b.tracks, { type: 'tracks', art: o.art, emptyText: 'この時間帯の記録はありません' });
      if (o.showArtists && b.artists.length) addList(col, 'アーティスト', b.artists, { type: 'artists', art: o.art });
    },
  })), o.active);
}

/**
 * 季節の曲（季節ごとに5曲）
 * @param {object[]} seasons  aggregate() の seasons
 */
export function renderSeasons(gridEl, tabsEl, seasons, o) {
  renderColumns(gridEl, tabsEl, seasons.map(s => ({
    key: s.key,
    label: s.label,
    title: s.label,
    sub: s.months,
    build: (col) => addList(col, '曲', s.tracks, {
      type: 'tracks', art: o.art,
      metric: 'yearCount', // バーの長さ = その季節に聴いた年の数
      emptyText: '当てはまる曲はありません',
      // 2行目：アーティストと「2022〜2024年の毎年」のような、その季節に聴いた年
      subText: (t) => [t.artist, yearsText(t.years, s.label)].filter(Boolean).join(' · '),
      // 右側：何年聴いたか ＋ 1年あたりの回数
      value: (t) => [`${t.years.length}年`, `年${fmtInt(Math.round(t.avgPerYear))}回`],
    }),
  })), o.active);
}

/** [2022, 2023, 2024] と「夏」→「2022〜2024年 毎年夏」、[2021, 2023] →「2021・2023年の夏」 */
function yearsText(years, label) {
  const consecutive = years.every((y, i) => i === 0 || y === years[i - 1] + 1);
  if (consecutive) return `${years[0]}〜${years[years.length - 1]}年 毎年${label}`;
  return `${years.join('・')}年の${label}`;
}

// ---------- ○年前の今日 ----------

/**
 * 年ごとに、その日に聴いた上位3曲と合計時間を出す（新しい年から順）
 * @param {HTMLElement} listEl
 * @param {Map<number, {ms: number, tracks: object[]}>} data  analyze.js の onThisDay() の結果
 * @param {number[]} years  表示する年（その日付がデータの範囲内にある年。新しい順）
 * @param {number} thisYear  今年（「○年前」の計算用）
 */
export function renderOnThisDay(listEl, data, years, thisYear, art) {
  listEl.replaceChildren();
  if (years.length === 0) {
    const p = document.createElement('p');
    p.className = 'section-note';
    p.textContent = 'この日付はデータの範囲外です';
    listEl.append(p);
    return;
  }
  for (const y of years) {
    const v = data.get(y);
    const row = document.createElement('div');
    row.className = 'otd-year' + (v ? '' : ' is-empty');
    const head = document.createElement('div');
    head.className = 'otd-head';
    const ago = thisYear - y;
    const title = document.createElement('h3');
    title.className = 'col-head';
    title.textContent = ago > 0 ? `${y}年（${ago}年前）` : `${y}年（今年）`;
    const sub = document.createElement('span');
    sub.className = 'col-sub';
    sub.textContent = v ? fmtHoursMin(v.ms) : '記録なし';
    head.append(title, sub);
    row.append(head);
    if (v && v.tracks.length) {
      const ol = document.createElement('ol');
      ol.className = 'ranking ranking-compact';
      renderRanking(ol, { tracks: v.tracks }, { type: 'tracks', metric: 'plays', count: 3, art, compact: true });
      row.append(ol);
    }
    listEl.append(row);
  }
}

// ---------- ○○との出会い（アーティスト・アルバム・曲） ----------

/**
 * 上位のアーティスト／アルバム／曲ごとに「初めて聴いた日・最初の曲」と、月別の再生回数の小さな線グラフを出す
 * @param {HTMLOListElement} listEl
 * @param {{name: string, artist?: string, trackId: string|null, firstDate: number, firstTrack: string|null, monthly: Map<number, number>}[]} rows
 * @param {number[]} months  横軸の年月（202301 のような数値。データの最初の月〜最後の月。全員共通）
 * @param {'artists'|'albums'|'tracks'} type
 * @param {boolean} showArtist  曲・アルバムの行にアーティスト名も添えるか（アーティストで絞り込み中は不要）
 */
export function renderJourneys(listEl, rows, months, art, type = 'artists', showArtist = true) {
  listEl.replaceChildren();
  if (rows.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = 'この期間のデータがありません';
    listEl.append(li);
    return;
  }
  for (const r of rows) {
    const li = document.createElement('li');
    li.className = 'journey' + (art ? ' has-art' : '');
    if (art) {
      const a = artSlot(r.name, 'track', r.trackId);
      if (type === 'artists') a.classList.add('is-round'); // アーティストだけ丸く（ランキングと同じ）
      li.append(a);
    }
    // 名前（押すと絞り込み）と「○○ に「曲名」で出会う」。名前・曲名はユーザー由来なので textContent
    const body = document.createElement('div');
    body.className = 'journey-body';
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rank-title';
    btn.textContent = r.name;
    if (type === 'artists') {
      btn.dataset.artist = r.name;
      btn.title = 'このアーティストで絞り込む';
    } else if (type === 'albums') {
      btn.dataset.album = r.name;
      btn.dataset.albumArtist = r.artist || '';
      btn.title = 'このアルバムで絞り込む';
    } else {
      btn.dataset.trackId = r.trackId;
      btn.title = 'この曲で絞り込む';
    }
    const sub = document.createElement('span');
    sub.className = 'rank-sub';
    const when = fmtDate(r.firstDate);
    let text = r.firstTrack ? `${when} に「${r.firstTrack}」で出会う` : `${when} に出会う`;
    if (showArtist && type !== 'artists' && r.artist) text = `${r.artist} · ${text}`;
    sub.textContent = text;
    body.append(btn, sub);

    // いちばん聴いた月
    let peak = null;
    for (const [ym, n] of r.monthly) if (!peak || n > peak.n || (n === peak.n && ym < peak.ym)) peak = { ym, n };
    const pk = document.createElement('span');
    pk.className = 'journey-peak';
    pk.innerHTML = peak // 数字だけなので安全
      ? `<small>ピーク</small><strong>${Math.floor(peak.ym / 100)}/${String(peak.ym % 100).padStart(2, '0')}</strong><small>${fmtInt(peak.n)} 回</small>`
      : '';

    li.append(body, sparkline(r, months, peak), pk);
    listEl.append(li);
  }
}

/**
 * 月別の再生回数の小さな線グラフ（SVG）。出会った月から線を始め、ピークの月に点を打つ
 * （横軸は全員共通なので、「いつ出会ったか」が線の始まる位置でわかる）
 */
function sparkline(r, months, peak) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('class', 'spark');
  svg.setAttribute('aria-hidden', 'true'); // 中身は「出会った日」「ピーク」の文字で読める
  const W = Math.max(1, months.length - 1), H = 30;
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('preserveAspectRatio', 'none'); // 枠の幅いっぱいに伸ばす
  const max = peak ? peak.n : 0;
  if (max === 0) return svg;
  const firstYm = Math.floor(r.firstDate / 100);
  const pts = [];
  months.forEach((ym, i) => {
    if (ym < firstYm) return;
    pts.push([i, H - 2 - (r.monthly.get(ym) || 0) / max * (H - 4)]);
  });
  if (pts.length === 1) pts.push([pts[0][0] + 0.001, pts[0][1]]); // 1か月だけでも点が見えるように
  const line = pts.map(p => `${p[0]},${p[1].toFixed(2)}`).join(' ');
  const area = document.createElementNS(NS, 'polygon');
  area.setAttribute('class', 'spark-area');
  area.setAttribute('points', `${pts[0][0]},${H} ${line} ${pts[pts.length - 1][0]},${H}`);
  const pl = document.createElementNS(NS, 'polyline');
  pl.setAttribute('class', 'spark-line');
  pl.setAttribute('points', line);
  svg.append(area, pl);
  return svg;
}

// ---------- 好みの広さ（表） ----------

/** 年ごとの「上位10組の割合」と「アーティスト数」の表 */
export function renderDiversityTable(tableEl, rows) {
  // 数字と年だけなので innerHTML で安全
  tableEl.innerHTML = `
    <thead><tr><th scope="col">年</th><th scope="col">上位10組の割合</th><th scope="col">アーティスト数</th><th scope="col">再生回数</th></tr></thead>
    <tbody>${rows.map(d => `<tr><th scope="row">${d.y}年</th><td>${(d.share * 100).toFixed(1)}%</td><td>${fmtInt(d.artists)} 組</td><td>${fmtInt(d.plays)} 回</td></tr>`).join('')}</tbody>`;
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
