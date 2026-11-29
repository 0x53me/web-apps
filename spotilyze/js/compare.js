// =============================================================
// compare.js : 「期間の比較」の描画
// -------------------------------------------------------------
// 集計は analyze.js の comparePeriods() の結果をそのまま使い、ここでは画面に並べるだけ。
// 期間A・B の合計の表と、トップ10（アーティスト or 曲）を左右に並べる。
// =============================================================

import { fmtInt, fmtHours, fmtDate, renderRanking } from './charts.js';

const nf1 = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 });

/** 期間の名前：ちょうど1年なら「2024年」、それ以外は「2024/01/01〜2024/06/30」 */
export function periodLabel(from, to) {
  const y = Math.floor(from / 10000);
  if (from === y * 10000 + 101 && to === y * 10000 + 1231) return `${y}年`;
  return `${fmtDate(from)}〜${fmtDate(to)}`;
}

/**
 * 合計の表を描く（行：総再生時間・再生回数・曲数・アーティスト数 ／ 列：A・B・変化）
 * @param {HTMLTableElement} tableEl
 * @param {object[]} sides  comparePeriods() の結果 [A, B]
 * @param {{showArtists: boolean, days: number[]}} opt
 *   showArtists：アーティストで絞り込み中は「アーティスト数」の行を出さない（1組なので）
 *   days：A・B それぞれの日数（データがある範囲に縮めたもの）。「1日あたり」の計算に使う
 */
export function renderCompareTable(tableEl, [A, B], opt) {
  const rows = [
    { label: '総再生時間', a: A.totalMs, b: B.totalMs, fmt: fmtHours },
    { label: '再生回数', a: A.plays, b: B.plays, fmt: (v) => fmtInt(v) + ' 回' },
    // 長さの違う期間（例：1年と半年）でも比べやすいように、1日あたりの時間も出す
    { label: '1日あたり', a: A.totalMs / opt.days[0], b: B.totalMs / opt.days[1], fmt: (v) => nf1.format(v / 60000) + ' 分' },
    { label: '曲数', a: A.uniqueTracks, b: B.uniqueTracks, fmt: (v) => fmtInt(v) + ' 曲' },
  ];
  if (opt.showArtists) rows.push({ label: 'アーティスト数', a: A.uniqueArtists, b: B.uniqueArtists, fmt: (v) => fmtInt(v) + ' 組' });

  // 期間の名前・数値だけなので innerHTML で安全（ユーザー由来の文字列は入らない）
  tableEl.innerHTML = `
    <thead><tr>
      <th scope="col"></th>
      <th scope="col"><span class="compare-tag compare-tag-a">A</span>${periodLabel(A.from, A.to)}</th>
      <th scope="col"><span class="compare-tag compare-tag-b">B</span>${periodLabel(B.from, B.to)}</th>
      <th scope="col" title="A から B への増減">変化</th>
    </tr></thead>
    <tbody>${rows.map(r => `
      <tr>
        <th scope="row">${r.label}</th>
        <td>${r.fmt(r.a)}</td>
        <td>${r.fmt(r.b)}</td>
        <td>${changeText(r.a, r.b)}</td>
      </tr>`).join('')}
    </tbody>`;
}

/** A → B の増減を「+12%」「−8%」で。A が 0 のときは割合が出せないので「—」 */
function changeText(a, b) {
  if (a === 0) return b === 0 ? '<span class="compare-change">±0</span>' : '<span class="compare-change is-up">新規</span>';
  const pct = (b - a) / a * 100;
  if (Math.abs(pct) < 0.05) return '<span class="compare-change">±0%</span>';
  const cls = pct > 0 ? 'is-up' : 'is-down';
  return `<span class="compare-change ${cls}">${pct > 0 ? '+' : '−'}${nf1.format(Math.abs(pct))}%</span>`;
}

/**
 * トップ10を A・B 左右に並べる。それぞれの行の2行目に「もう一方の期間での順位」を出す
 * @param {HTMLElement} container
 * @param {object[]} sides  comparePeriods() の結果 [A, B]
 * @param {'artists'|'tracks'} type
 * @param {boolean} art  ジャケ写を出すか
 */
export function renderCompareLists(container, sides, type, art) {
  const key = (x) => type === 'tracks' ? x.id : x.name;
  // 「名前（曲ID） → 順位」の表を、期間ごとに作っておく
  const rankMaps = sides.map(sd => new Map(sd[type].map((x, i) => [key(x), i + 1])));
  const tags = ['A', 'B'];
  container.replaceChildren();
  sides.forEach((sd, i) => {
    const other = 1 - i;
    const col = document.createElement('div');
    col.className = 'compare-col';
    const h = document.createElement('h3');
    h.className = 'sub-head';
    h.innerHTML = `<span class="compare-tag compare-tag-${tags[i].toLowerCase()}">${tags[i]}</span>${periodLabel(sd.from, sd.to)}`; // 数値だけ
    const ol = document.createElement('ol');
    ol.className = 'ranking ranking-compact';
    renderRanking(ol, { [type]: sd[type] }, {
      type, metric: 'plays', count: 10, art, compact: true,
      emptyText: 'この期間に聴いた記録はありません',
      // 2行目：もう一方の期間での順位（聴いていなければ「—」）
      subText: (x) => {
        const rk = rankMaps[other].get(key(x));
        const where = `${tags[other]}では ${rk ? rk + '位' : '—'}`;
        return type === 'tracks' && x.artist ? `${x.artist} · ${where}` : where;
      },
    });
    col.append(h, ol);
    container.append(col);
  });
}
