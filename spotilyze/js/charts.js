// =============================================================
// charts.js : 描画（集計結果 → 画面）
// -------------------------------------------------------------
// analyze.js が作った結果オブジェクトを受け取り、HTMLやグラフにする。
// 段階2ではサマリーカードのみ。段階3以降で Chart.js のグラフを追加する。
// =============================================================

import { splitDate, daysBetween } from './analyze.js';

// ---------- 数値の表示用ヘルパー ----------
const nf = new Intl.NumberFormat('ja-JP');
const nf1 = new Intl.NumberFormat('ja-JP', { maximumFractionDigits: 1 });

export function fmtInt(n) { return nf.format(n); }

/** ミリ秒 → 「123 時間」。1時間未満なら「45 分」 */
export function fmtHours(ms) {
  const h = ms / 3600000;
  if (h < 1) return nf.format(Math.round(ms / 60000)) + ' 分';
  return nf.format(Math.round(h)) + ' 時間';
}

/** 20240501 → "2024/05/01" */
export function fmtDate(num) {
  const { y, m, d } = splitDate(num);
  return `${y}/${String(m).padStart(2, '0')}/${String(d).padStart(2, '0')}`;
}

// ---------- サマリーカード ----------

/**
 * @param {HTMLElement} container  カードを並べる要素
 * @param {object} s  aggregate() の結果の summary
 * @param {number} thresholdSec  しきい値（秒）。説明文に使う
 */
export function renderSummary(container, s, thresholdSec) {
  // 種別ごとの内訳（データがある種別だけ表示）
  const kindLabel = { music: '楽曲', podcast: 'ポッドキャスト', video: '動画' };
  const breakdown = Object.entries(s.byKind)
    .filter(([, v]) => v.ms > 0)
    .map(([k, v]) => `${kindLabel[k]} ${fmtHours(v.ms)}`)
    .join(' / ');

  let period = '—', periodSub = '';
  if (s.firstDate !== null) {
    const days = daysBetween(s.firstDate, s.lastDate);
    period = `${fmtDate(s.firstDate)} 〜 ${fmtDate(s.lastDate)}`;
    periodSub = `${fmtInt(days)} 日間（約 ${nf1.format(days / 365.25)} 年）`;
  }

  const cards = [
    { label: '総再生時間', value: fmtHours(s.totalMs),
      sub: `約 ${nf1.format(s.totalMs / 86400000)} 日分` + (breakdown ? `<br>${breakdown}` : '') },
    { label: '総再生回数', value: fmtInt(s.plays) + ' 回', sub: `${thresholdSec} 秒以上の再生` },
    { label: 'ユニーク曲数', value: fmtInt(s.uniqueTracks) + ' 曲', sub: '1回以上「再生」した曲' },
    { label: 'ユニークアーティスト数', value: fmtInt(s.uniqueArtists) + ' 組', sub: '楽曲のアーティスト' },
    { label: 'データ期間', value: period, sub: periodSub, wide: true },
  ];

  // 文字列を組み立ててまとめて入れる（ユーザー由来の文字列は含まないので innerHTML で安全）
  container.innerHTML = cards.map(c => `
    <article class="card stat${c.wide ? ' stat-wide' : ''}">
      <h3 class="stat-label">${c.label}</h3>
      <p class="stat-value">${c.value}</p>
      <p class="stat-sub">${c.sub}</p>
    </article>`).join('');
}

// ---------- 読み込み結果 ----------

/** ファイルごとの読み込み結果をリストに追加する（ファイル名はユーザー由来なので textContent で入れる） */
export function renderLoadReport(listEl, reports) {
  for (const r of reports) {
    const li = document.createElement('li');
    li.className = r.ok ? 'ok' : 'ng';

    const name = document.createElement('span');
    name.className = 'file-name';
    name.textContent = (r.ok ? '✓ ' : '✕ ') + r.name;

    const detail = document.createElement('span');
    detail.className = 'file-detail';
    if (r.ok) {
      const parts = [`${fmtInt(r.added)} 件を追加`];
      if (r.duplicate) parts.push(`重複 ${fmtInt(r.duplicate)} 件を除外`);
      if (r.invalid) parts.push(`形式不正 ${fmtInt(r.invalid)} 件をスキップ`);
      if (r.other) parts.push(`種別不明（オーディオブック等）${fmtInt(r.other)} 件は集計対象外`);
      detail.textContent = parts.join('・');
    } else {
      detail.textContent = r.message;
    }

    li.append(name, detail);
    listEl.append(li);
  }
}
