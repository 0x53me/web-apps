// =============================================================
// yearly.js : 「○年のまとめ」カードの描画
// -------------------------------------------------------------
// 期間で「2024年」のように1年を選んだときだけ、ダッシュボードのいちばん上に出す。
// 集計は analyze.js の aggregate() の結果をそのまま使い、ここでは画面に並べるだけ。
// =============================================================

import { fmtInt, fmtHours, fmtHoursMin, fmtDate, renderRanking } from './charts.js';
import { splitDate, daysBetween } from './analyze.js';

const DOW = ['日', '月', '火', '水', '木', '金', '土'];

/**
 * @param {HTMLElement} cardEl
 * @param {object} res    aggregate() の結果（その1年で集計したもの）
 * @param {number} year   例：2024
 * @param {{min: number, max: number}} bounds  データ全体の最初と最後の日（途中からのデータか判定する）
 * @param {boolean} art   ジャケ写を出すか
 */
export function renderYearCard(cardEl, res, year, bounds, art) {
  const cur = res.yearTotals.get(year);
  const prev = res.yearTotals.get(year - 1);
  const totalMs = (r) => r.music + r.podcast + r.video;
  const totalPlays = (r) => r.plays.music + r.plays.podcast + r.plays.video;

  // ---- 見出し ----
  const head = document.createElement('div');
  head.className = 'year-head';
  const h2 = document.createElement('h2');
  h2.textContent = `${year}年のまとめ`;
  head.append(h2);
  // データが年の途中から（途中まで）しか無いときは、その範囲を書いておく
  // （12/30 で終わっている、のような数日の差は気にしなくてよいので、1週間以上欠けているときだけ）
  const yFrom = year * 10000 + 101, yTo = year * 10000 + 1231;
  const dataFrom = Math.max(bounds.min, yFrom), dataTo = Math.min(bounds.max, yTo);
  if (daysBetween(yFrom, yTo) - daysBetween(dataFrom, dataTo) >= 7) {
    const note = document.createElement('p');
    note.className = 'section-note';
    note.textContent = `この年のデータは ${fmtDate(dataFrom)} 〜 ${fmtDate(dataTo)} の分だけです`;
    head.append(note);
  }

  // ---- 数字と前年比 ----
  const stats = [
    { label: '総再生時間', value: fmtHours(totalMs(cur)), cur: totalMs(cur), prev: prev && totalMs(prev) },
    { label: '再生回数', value: fmtInt(totalPlays(cur)) + ' 回', cur: totalPlays(cur), prev: prev && totalPlays(prev) },
    { label: '新しく出会った曲', value: fmtInt(cur.newTracks) + ' 曲', cur: cur.newTracks, prev: prev?.newTracks },
    { label: '聴いたアーティスト', value: fmtInt(cur.artists) + ' 組', cur: cur.artists, prev: prev?.artists },
  ];
  const statGrid = document.createElement('div');
  statGrid.className = 'year-stats';
  // 数値だけの文字列なので innerHTML で安全
  statGrid.innerHTML = stats.map(s => {
    const d = delta(s.cur, s.prev);
    return `<div class="year-stat">
      <p class="stat-label">${s.label}</p>
      <p class="year-stat-value">${s.value}</p>
      <p class="year-delta ${d.cls}">${d.text}</p>
    </div>`;
  }).join('');

  // ---- いちばん聴いた月・日 ----
  const peaks = document.createElement('div');
  peaks.className = 'year-peaks';
  const { month, day } = res.peaks;
  let dayText = '—';
  if (day) {
    const { y, m, d } = splitDate(day.date);
    const dow = DOW[new Date(y, m - 1, d).getDay()];
    dayText = `${m}月${d}日（${dow}）<small>${fmtHoursMin(day.ms)}</small>`;
  }
  peaks.innerHTML = `
    <div class="year-peak"><p class="stat-label">いちばん聴いた月</p>
      <p class="year-peak-value">${month ? `${month.m}月<small>${fmtHoursMin(month.ms)}</small>` : '—'}</p></div>
    <div class="year-peak"><p class="stat-label">いちばん聴いた日</p>
      <p class="year-peak-value">${dayText}</p></div>`;

  // 前年のデータが年の途中からしか無いときは、前年比が大きく出やすいので注意書きを出す
  const parts = [head, statGrid];
  if (prev && daysBetween((year - 1) * 10000 + 101, bounds.min) > 7) {
    const note = document.createElement('p');
    note.className = 'section-note year-note';
    note.textContent = `※ ${year - 1}年のデータは ${fmtDate(bounds.min)} からのため、前年比は参考値です`;
    parts.push(note);
  }
  parts.push(peaks);

  // ---- トップ5（今年のアーティスト・曲・新しく出会った曲） ----
  // ランキングと同じ部品（renderRanking）を使うので、名前を押すと同じように絞り込める
  const lists = document.createElement('div');
  lists.className = 'year-lists';
  const blocks = [
    ['今年のアーティスト', { artists: res.rankings.artists }, 'artists'],
    ['今年の曲', { tracks: res.rankings.tracks }, 'tracks'],
    ['新しく出会った曲 Best5', { tracks: res.discoveries }, 'tracks', 'この年に初めて聴いた曲はありません'],
  ];
  for (const [title, data, type, emptyText] of blocks) {
    const box = document.createElement('div');
    const h3 = document.createElement('h3');
    h3.className = 'sub-head';
    h3.textContent = title;
    const ol = document.createElement('ol');
    ol.className = 'ranking ranking-compact';
    renderRanking(ol, data, { type, metric: 'plays', count: 5, art, emptyText, compact: true });
    box.append(h3, ol);
    lists.append(box);
  }
  parts.push(lists);

  cardEl.replaceChildren(...parts);
}

/**
 * 前年比の表示（例：「前年比 +12%」）
 * @returns {{text: string, cls: string}}  cls は色分け用のクラス名
 */
export function delta(cur, prev) {
  if (!prev) return { text: '前年のデータなし', cls: '' };
  const pct = Math.round((cur - prev) / prev * 100);
  if (pct === 0) return { text: '前年比 ±0%', cls: '' };
  return pct > 0
    ? { text: `前年比 +${fmtInt(pct)}%`, cls: 'is-up' }
    : { text: `前年比 −${fmtInt(-pct)}%`, cls: 'is-down' };
}
