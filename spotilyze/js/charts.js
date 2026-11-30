// =============================================================
// charts.js : 描画（集計結果 → 画面）
// -------------------------------------------------------------
// analyze.js が作った結果オブジェクトを受け取り、HTMLやグラフにする。
// Chart.js は index.html で読み込み済みで、グローバル変数 Chart として使える。
// =============================================================

import { splitDate, daysBetween, topN } from './analyze.js';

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
    { label: '総再生回数', value: fmtInt(s.plays) + ' 回', sub: thresholdSec > 0 ? `${thresholdSec} 秒以上の再生` : 'すべての再生' },
    { label: 'ユニーク曲数', value: fmtInt(s.uniqueTracks) + ' 曲', sub: '1回以上「再生」した曲' },
    { label: 'アーティスト数', value: fmtInt(s.uniqueArtists) + ' 組', sub: '楽曲のアーティスト' },
  ];

  // 文字列を組み立ててまとめて入れる（ユーザー由来の文字列は含まないので innerHTML で安全）
  // データ期間はカードにせず、カードの上に1行で出す（4枚のカードがきれいに並ぶように）
  container.innerHTML =
    `<p class="period-line"><span class="period-label">データ期間</span>
       <strong>${period}</strong> <span class="period-sub">${periodSub}</span></p>` +
    cards.map(c => `
    <article class="card stat">
      <h3 class="stat-label">${c.label}</h3>
      <p class="stat-value">${c.value}</p>
      <p class="stat-sub">${c.sub}</p>
    </article>`).join('');
}

// ---------- ランキング ----------

/**
 * ランキングを描画する。集計済みの配列を並べ替えるだけなので、切り替えは一瞬で終わる。
 * @param {HTMLOListElement} listEl
 * @param {object} rankings  aggregate() の結果の rankings
 * @param {{type: 'tracks'|'artists'|'albums', metric: 'plays'|'ms', count: number}} view
 */
export function renderRanking(listEl, rankings, view) {
  // presorted: 呼び出し側で並べ済みのとき（バーの長さ＝metric と、並び順を別にしたいとき）はそのまま使う
  const items = view.presorted
    ? rankings[view.type].slice(0, view.count)
    : topN(rankings[view.type], view.metric, view.count);
  listEl.replaceChildren(); // 中身を空にする

  if (items.length === 0) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.textContent = view.emptyText || 'この条件に当てはまるデータがありません';
    listEl.append(li);
    return;
  }

  // 1位の値を 100% としてバーの長さを決める（割合のランキングでは barMax: 1 を渡して、割合そのままの長さにする）
  const max = view.barMax ?? items[0][view.metric];

  for (const [i, item] of items.entries()) {
    // 曲名などはユーザーのデータ由来なので、innerHTML ではなく textContent で入れる
    // （もし曲名に <script> のような文字が入っていても、ただの文字として表示される）
    const li = document.createElement('li');
    li.className = 'rank-item';

    const rank = document.createElement('span');
    rank.className = 'rank-no';
    rank.textContent = i + 1;

    const body = document.createElement('div');
    body.className = 'rank-body';

    // 曲・アーティスト・アルバム → 押すと絞り込むボタン
    const title = document.createElement('button');
    title.className = 'rank-title';
    title.textContent = item.name || '（不明）';
    title.type = 'button';
    if (view.type === 'artists') {
      title.dataset.artist = item.name; // main.js がクリックを受け取って絞り込む
      title.title = 'このアーティストで絞り込む';
    }
    if (view.type === 'tracks') {
      title.dataset.trackId = item.id;
      title.title = 'この曲で絞り込む';
    }
    if (view.type === 'albums') {
      // 同じ名前のアルバムを区別するため、アーティスト名もいっしょに持たせる
      title.dataset.album = item.name;
      title.dataset.albumArtist = item.artist || '';
      title.title = 'このアルバムで絞り込む';
    }

    const sub = document.createElement('span');
    sub.className = 'rank-sub';
    if (view.type === 'tracks') sub.textContent = [item.artist, item.album].filter(Boolean).join(' · ');
    if (view.type === 'albums') sub.textContent = item.artist || '';
    // 年まとめ（compact）では、アーティストにも2行目（いちばん聴いた曲）を付けて、曲のリストと行の高さを揃える
    if (view.type === 'artists' && view.compact && item.topTrack) sub.textContent = '♪ ' + item.topTrack;
    if (view.subText) sub.textContent = view.subText(item); // 2行目を呼び出し側で決めたいとき

    // 値の大きさを表すバー（幅は JS から style.width で指定）
    const bar = document.createElement('span');
    bar.className = 'rank-bar';
    bar.style.width = (item[view.metric] / max * 100).toFixed(1) + '%';

    body.append(title, sub, bar);

    // メインの値（選んだ並び順）と、もう一方の値を小さく表示
    const value = document.createElement('span');
    value.className = 'rank-value';
    const playsText = fmtInt(item.plays) + ' 回';
    const timeText = fmtHoursMin(item.ms);
    if (view.value) {
      // 右側の値を呼び出し側で決めたいとき（例：「95%」と「20回中19回」）。[大きい字, 小さい字] を返してもらう
      const [main, small] = view.value(item);
      const s = document.createElement('strong'); s.textContent = main;
      const m = document.createElement('small'); m.textContent = small;
      value.append(s, m);
    } else {
      value.innerHTML = view.metric === 'plays'
        ? `<strong>${playsText}</strong><small>${timeText}</small>`
        : `<strong>${timeText}</strong><small>${playsText}</small>`; // 数値だけなので innerHTML で安全
    }

    if (view.art) {
      // ジャケ写の枠。最初は頭文字を出し、artwork.js が画像に差し替える
      li.classList.add('has-art');
      const art = artSlot(item.name, 'track', view.type === 'tracks' ? item.id : item.trackId);
      if (view.type === 'artists') art.classList.add('is-round'); // アーティストは丸く
      li.append(rank, art, body, value);
    } else {
      li.append(rank, body, value);
    }
    listEl.append(li);
  }
}

/**
 * ジャケ写を入れる枠を作る。中身は頭文字（画像が取れるまでの仮表示・取れなかったときの代わり）
 * @param {string} name  頭文字を取る名前
 * @param {'track'|'episode'} kind
 * @param {string|null} id  画像を取るためのID（無ければ頭文字のまま）
 */
export function artSlot(name, kind, id) {
  const slot = document.createElement('span');
  slot.className = 'art';
  slot.setAttribute('aria-hidden', 'true');
  slot.textContent = [...(name || '?')][0];
  if (id) { slot.dataset.artKind = kind; slot.dataset.artId = id; }
  return slot;
}

/** ミリ秒 → 「12時間34分」「34分」 */
export function fmtHoursMin(ms) {
  const totalMin = Math.round(ms / 60000);
  const h = Math.floor(totalMin / 60), m = totalMin % 60;
  return h > 0 ? `${fmtInt(h)}時間${m}分` : `${m}分`;
}

// ---------- 時系列グラフ（Chart.js） ----------

// 作ったグラフを覚えておく。2回目以降は作り直さず、データだけ差し替えて update() する
// （毎回 new Chart すると、古いグラフが残ってメモリを食ったり表示が乱れたりする）
const charts = {};

const KIND_LABEL = { music: '楽曲', podcast: 'ポッドキャスト', video: '動画' };

/** CSS の変数（--accent など）の値を JS から読む。グラフの色をCSSと揃えるため */
function cssVar(name) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim();
}

// 「視差効果を減らす」設定の人には、グラフのアニメーションを止める
const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
const ANIMATION = reduceMotion ? false : { duration: 300 };

/**
 * 全グラフ共通の見た目（文字・ツールチップ）を、今の CSS の色に合わせて設定する。
 * ダークモードに切り替わったときも、これを呼んでからグラフを作り直す。
 */
export function applyChartTheme() {
  if (typeof Chart === 'undefined') return;
  const d = Chart.defaults;
  d.font.family = getComputedStyle(document.body).fontFamily; // ページと同じフォント
  d.color = cssVar('--muted');
  d.plugins.tooltip.backgroundColor = cssVar('--tooltip-bg');
  d.plugins.tooltip.titleColor = cssVar('--tooltip-text');
  d.plugins.tooltip.bodyColor = cssVar('--tooltip-text');
  d.plugins.tooltip.footerColor = cssVar('--tooltip-text');
  d.plugins.tooltip.padding = 10;
  d.plugins.tooltip.cornerRadius = 8;
  d.plugins.tooltip.boxPadding = 4;
}

/**
 * 推移グラフで切り替えられる指標の一覧。
 * stacked: true … 楽曲・ポッドキャスト・動画の積み上げ ／ false … 楽曲だけの1系列
 * value: 1行（1か月 or 1年）から、その種別の値を取り出す関数
 * precision: 0 … 回数や曲数の軸に「0.5 曲」のような半端な目盛りを出さない（時間は小数もあり得るので指定しない）
 */
const TIMELINE_METRICS = {
  time:      { unit: '時間', stacked: true,  value: (r, k) => +(r[k] / 3600000).toFixed(2), // ミリ秒 → 時間
               fmt: (v) => v.toFixed(1), precision: undefined },
  plays:     { unit: '回',   stacked: true,  value: (r, k) => r.plays[k], fmt: fmtInt, precision: 0 },
  newTracks: { unit: '曲',   stacked: false, label: '新しく聴いた曲', value: (r) => r.newTracks, fmt: fmtInt, precision: 0 },
  artists:   { unit: '組',   stacked: false, label: '聴いたアーティスト', value: (r) => r.artists, fmt: fmtInt, precision: 0 },
};

/**
 * 月別 or 年別の推移を棒グラフで描く
 * @param {HTMLCanvasElement} canvas
 * @param {object[]} rows  timeline.monthly または timeline.yearly
 * @param {'time'|'plays'|'newTracks'|'artists'} metricKey  何の推移を出すか
 */
export function renderTimeline(canvas, rows, metricKey = 'time') {
  const metric = TIMELINE_METRICS[metricKey];
  const labels = rows.map(r => r.label);
  // 色は「種別」に固定で結びつける（期間を変えて種別が減っても、色が入れ替わらないように）
  const colors = { music: cssVar('--chart-1'), podcast: cssVar('--chart-2'), video: cssVar('--chart-3') };
  const surface = cssVar('--surface');
  // 棒の共通の見た目。borderColor：積み上げの境目に背景色の細い隙間を入れて、色の区切りを見やすく
  const bar = { borderColor: surface, borderWidth: { top: 2 }, borderRadius: 4, borderSkipped: 'start', stack: 'total' };
  // 積み上げのときは、データがある種別だけを出す（ポッドキャストを聴かない人には凡例も出さない）
  const datasets = metric.stacked
    ? Object.keys(KIND_LABEL)
        .filter(k => rows.some(r => metric.value(r, k) > 0))
        .map(k => ({ label: KIND_LABEL[k], data: rows.map(r => metric.value(r, k)), backgroundColor: colors[k], ...bar }))
    : [{ label: metric.label, data: rows.map(r => metric.value(r)), backgroundColor: colors.music, ...bar }];

  // 指標によって変わる設定（軸の名前・ツールチップ・凡例）
  const tooltip = {
    label: (ctx) => `${ctx.dataset.label}: ${metric.fmt(ctx.parsed.y)} ${metric.unit}`,
    // 合計は、2種類以上を積み上げているときだけ出す（1種類なら上の行と同じになるため）
    footer: (items) => items.length > 1
      ? `合計: ${metric.fmt(items.reduce((s, i) => s + i.parsed.y, 0))} ${metric.unit}` : '',
  };
  const showLegend = datasets.length > 1; // 1系列なら見出しで内容がわかるので凡例は出さない

  if (charts.timeline) {
    const c = charts.timeline;
    c.data.labels = labels;
    c.data.datasets = datasets;
    c.options.scales.y.title.text = metric.unit;
    c.options.scales.y.ticks.precision = metric.precision;
    c.options.plugins.tooltip.callbacks = tooltip;
    c.options.plugins.legend.display = showLegend;
    c.update();
    return;
  }

  const text = cssVar('--muted'), grid = cssVar('--border');
  charts.timeline = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false, // 高さは CSS の .chart-box に従う
      animation: ANIMATION,
      interaction: { mode: 'index', intersect: false }, // 棒の近くに触れるだけでツールチップ表示
      scales: {
        x: { stacked: true, ticks: { color: text, maxRotation: 0, autoSkip: true }, grid: { display: false } },
        y: { stacked: true, beginAtZero: true, ticks: { color: text, precision: metric.precision }, grid: { color: grid },
             title: { display: true, text: metric.unit, color: text } },
      },
      plugins: {
        legend: { display: showLegend, labels: { color: text, boxWidth: 12 } },
        tooltip: { callbacks: tooltip },
      },
    },
  });
}

// ---------- 順位の移り変わり（Chart.js の折れ線） ----------

// 10本の線の見分け方（色だけに頼らない）
// ・色：8色（--series-1〜8）。9・10本目は1・2本目の色を使い回すかわりに「点線」にする
// ・点の形：●■▲◆▼ の5種類を順番に使う（▼ は三角を180度回したもの）
const BUMP_POINTS = ['circle', 'rect', 'triangle', 'rectRot', 'triangle'];
const BUMP_ROTATION = [0, 0, 0, 0, 180];
/** i 本目（0始まり）の線の見た目。insights.js の表の目印でも同じものを使う */
export function bumpStyle(i) {
  return {
    colorVar: `--series-${(i % 8) + 1}`,
    dashed: i >= 8,
    shape: i % 5, // 0:● 1:■ 2:▲ 3:◆ 4:▼
  };
}
/** 色（#rrggbb）を半透明にする。凡例にマウスを乗せたとき、ほかの線を薄くするのに使う */
const fade = (hex) => hex + '33';

/**
 * 上位アーティストの年ごとの順位を折れ線で描く（上が1位）。圏外の年は線が途切れる
 * @param {HTMLCanvasElement} canvas
 * @param {{years: number[], series: {name: string, ranks: (number|null)[]}[]}} ay  aggregate() の artistYears
 */
export function renderBump(canvas, ay) {
  const surface = cssVar('--surface');
  const labels = ay.years.map(y => `${y}年`);
  const datasets = ay.series.map((s, i) => {
    const st = bumpStyle(i);
    const color = cssVar(st.colorVar);
    return {
      label: s.name,
      data: s.ranks,
      baseColor: color,          // 薄くしたあと元に戻すために覚えておく（Chart.js は知らない項目を無視する）
      borderColor: color,
      backgroundColor: color,
      borderWidth: 2,
      borderDash: st.dashed ? [6, 4] : [],
      pointStyle: BUMP_POINTS[st.shape],
      pointRotation: BUMP_ROTATION[st.shape],
      pointRadius: 6,
      pointHoverRadius: 8,
      pointBorderColor: surface, // 点のまわりに背景色の縁を付けて、重なっても見分けやすく
      pointBorderWidth: 2,
      spanGaps: false,           // 圏外（null）の年は線をつながない
    };
  });
  // 縦軸の下端：出てくるいちばん下の順位（最低でも5位まで見せる）
  const worst = Math.max(5, ...ay.series.flatMap(s => s.ranks.filter(r => r !== null)));

  if (charts.bump) {
    const c = charts.bump;
    c.data.labels = labels;
    c.data.datasets = datasets;
    c.options.scales.y.max = worst + 0.5;
    c.update();
    return;
  }

  const text = cssVar('--muted'), grid = cssVar('--border');
  charts.bump = new Chart(canvas, {
    type: 'line',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: ANIMATION,
      interaction: { mode: 'index', intersect: false }, // その年の全員の順位をまとめて出す
      layout: { padding: { left: 4, right: 12 } },
      scales: {
        x: { ticks: { color: text }, grid: { display: false }, offset: true },
        y: {
          // 上が1位。上下に半目盛りの余白を取って、1位・最下位の点が枠に重ならないようにする
          reverse: true, min: 0.5, max: worst + 0.5,
          // 目盛りは 1位, 2位, … の整数だけにする（余白の 0.5 などは出さない）
          afterBuildTicks: (axis) => {
            const ticks = [];
            for (let v = Math.ceil(axis.min); v <= Math.floor(axis.max); v++) ticks.push({ value: v });
            axis.ticks = ticks;
          },
          ticks: { color: text, callback: (v) => `${v}位` },
          grid: { color: grid },
        },
      },
      plugins: {
        legend: {
          position: 'bottom',
          labels: { color: cssVar('--text'), usePointStyle: true, boxWidth: 8, padding: 14 },
          // 凡例の名前にマウスを乗せると、その人の線だけ濃く残して、ほかを薄くする（10本あると見分けにくいため）
          onHover: (e, item, legend) => highlightBump(legend.chart, item.datasetIndex),
          onLeave: (e, item, legend) => highlightBump(legend.chart, null),
        },
        tooltip: {
          usePointStyle: true,
          filter: (item) => item.parsed.y !== null,  // 圏外の人はツールチップに出さない
          itemSort: (a, b) => a.parsed.y - b.parsed.y, // 順位の高い順
          callbacks: { label: (ctx) => ` ${ctx.dataset.label}: ${ctx.parsed.y}位` },
        },
      },
    },
  });
}

/** index 番目の線だけ濃く、ほかを薄くする（null なら全部元に戻す） */
function highlightBump(chart, index) {
  chart.data.datasets.forEach((d, i) => {
    const c = index === null || i === index ? d.baseColor : fade(d.baseColor);
    d.borderColor = c;
    d.backgroundColor = c;
  });
  chart.update('none'); // アニメーションなしで即座に
}

// ---------- 再生の始まり方の年ごとの推移（100% 積み上げ棒） ----------

/**
 * @param {HTMLCanvasElement} canvas
 * @param {{y: number, counts: object, total: number, shuffleKnown: number, shuffleOn: number}[]} years  古い年から順
 * @param {{key: string, label: string, colorVar: string}[]} groups  insights.js の START_GROUPS
 */
export function renderStartYears(canvas, years, groups) {
  const rows = years.filter(y => y.total > 0);
  const labels = rows.map(y => `${y.y}年`);
  const surface = cssVar('--surface');
  const datasets = groups.map(g => ({
    label: g.label,
    data: rows.map(y => +(y.counts[g.key] / y.total * 100).toFixed(1)),
    counts: rows.map(y => y.counts[g.key]), // ツールチップで回数も出すため（Chart.js は知らない項目を無視する）
    backgroundColor: cssVar(g.colorVar),
    borderColor: surface, borderWidth: { top: 2 }, borderSkipped: 'start', stack: 'total',
  }));
  const tooltip = {
    label: (ctx) => `${ctx.dataset.label}: ${ctx.parsed.y}%（${fmtInt(ctx.dataset.counts[ctx.dataIndex])} 回）`,
    // その年のシャッフル率も一緒に出す
    footer: (items) => {
      const y = rows[items[0].dataIndex];
      return y.shuffleKnown ? `シャッフル率: ${(y.shuffleOn / y.shuffleKnown * 100).toFixed(1)}%` : '';
    },
  };

  if (charts.startYears) {
    const c = charts.startYears;
    c.data.labels = labels;
    c.data.datasets = datasets;
    c.options.plugins.tooltip.callbacks = tooltip;
    c.update();
    return;
  }
  const text = cssVar('--muted'), grid = cssVar('--border');
  charts.startYears = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: ANIMATION,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { stacked: true, ticks: { color: text, maxRotation: 0 }, grid: { display: false } },
        y: { stacked: true, min: 0, max: 100, ticks: { color: text, callback: (v) => `${v}%` }, grid: { color: grid } },
      },
      plugins: {
        legend: { position: 'bottom', labels: { color: cssVar('--text'), boxWidth: 12 } },
        tooltip: { callbacks: tooltip },
      },
    },
  });
}

// ---------- 好みの広さ（年ごとの「上位10組の割合」） ----------

/**
 * 棒 = 上位10組が再生回数に占める割合。高いほど「決まった人ばかり聴いた年」
 * @param {{y: number, share: number, artists: number}[]} rows  aggregate() の diversity
 */
export function renderDiversity(canvas, rows) {
  const labels = rows.map(d => `${d.y}年`);
  const data = rows.map(d => +(d.share * 100).toFixed(1));
  const tooltip = {
    label: (ctx) => `上位10組の割合: ${ctx.parsed.y}%`,
    footer: (items) => `聴いたアーティスト: ${fmtInt(rows[items[0].dataIndex].artists)} 組`,
  };
  if (charts.diversity) {
    const c = charts.diversity;
    c.data.labels = labels;
    c.data.datasets[0].data = data;
    c.options.plugins.tooltip.callbacks = tooltip;
    c.update();
    return;
  }
  const text = cssVar('--muted'), grid = cssVar('--border');
  charts.diversity = new Chart(canvas, {
    type: 'bar',
    data: { labels, datasets: [{ label: '上位10組の割合', data, backgroundColor: cssVar('--chart-1'), borderRadius: 4, borderSkipped: 'start', maxBarThickness: 64 }] },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: ANIMATION,
      interaction: { mode: 'index', intersect: false },
      scales: {
        x: { ticks: { color: text, maxRotation: 0 }, grid: { display: false } },
        y: { min: 0, max: 100, ticks: { color: text, callback: (v) => `${v}%` }, grid: { color: grid } },
      },
      plugins: { legend: { display: false }, tooltip: { callbacks: tooltip } },
    },
  });
}

// ---------- 横棒グラフ（終了理由・プラットフォーム） ----------

/**
 * 1系列の横棒グラフ。項目名が長くても読みやすいので、内訳にはドーナツより横棒を使う。
 * @param {string} key  グラフを覚えておくための名前
 * @param {HTMLCanvasElement} canvas
 * @param {{label: string, value: number}[]} items  大きい順に並んだ項目
 * @param {(v: number) => string} format  ツールチップの表示形式
 */
export function renderHBar(key, canvas, items, format) {
  // 項目数に合わせて高さを変える（1本あたり 30px ＋ 軸のぶん）
  canvas.parentElement.style.height = (items.length * 30 + 40) + 'px';
  const labels = items.map(i => i.label);
  const data = items.map(i => i.value);

  if (charts[key]) {
    charts[key].data.labels = labels;
    charts[key].data.datasets[0].data = data;
    charts[key].options.plugins.tooltip.callbacks.label = (ctx) => format(ctx.parsed.x);
    charts[key].update();
    return;
  }

  const text = cssVar('--muted'), grid = cssVar('--border');
  charts[key] = new Chart(canvas, {
    type: 'bar',
    data: {
      labels,
      datasets: [{ data, backgroundColor: cssVar('--chart-1'), borderRadius: 4, borderSkipped: 'start', barPercentage: 0.7 }],
    },
    options: {
      indexAxis: 'y',              // 横向きの棒グラフにする
      responsive: true,
      maintainAspectRatio: false,
      animation: ANIMATION,
      scales: {
        x: { ticks: { color: text, maxTicksLimit: 5 }, grid: { color: grid }, beginAtZero: true },
        y: { ticks: { color: cssVar('--text') }, grid: { display: false } },
      },
      plugins: {
        legend: { display: false }, // 1系列なので凡例は不要（見出しが内容を表している）
        tooltip: { callbacks: { label: (ctx) => format(ctx.parsed.x) } },
      },
    },
  });
}

/**
 * 項目が多すぎると読めないので、上位 n 件＋「その他」にまとめる
 * @param {{label: string, value: number}[]} items  大きい順
 */
export function foldOther(items, n) {
  if (items.length <= n) return items;
  const head = items.slice(0, n - 1);
  const rest = items.slice(n - 1).reduce((s, i) => s + i.value, 0);
  return [...head, { label: 'その他', value: rest }];
}

// ---------- ヒートマップ ----------

const DOW_LABEL = ['日', '月', '火', '水', '木', '金', '土'];
const DOW_ORDER = [1, 2, 3, 4, 5, 6, 0]; // 表示は月曜始まり

/**
 * 曜日×時間帯のヒートマップを CSS Grid で描く（Chart.js には標準のヒートマップが無いため）
 * マスの濃さは CSS 変数 --v（0〜1）で指定し、色の計算は CSS に任せる。
 * @param {HTMLElement} gridEl
 * @param {HTMLElement} peakEl  「最も聴いている時間帯」を表示する要素
 * @param {Float64Array} heat   index = 曜日 * 24 + 時 の再生時間（ミリ秒）
 */
export function renderHeatmap(gridEl, peakEl, heat) {
  let max = 0, maxIdx = -1;
  for (let i = 0; i < heat.length; i++) if (heat[i] > max) { max = heat[i]; maxIdx = i; }

  const frag = document.createDocumentFragment(); // まとめて追加すると描画が1回で済む
  // 1行目：時刻の見出し（3時間おきに数字を出す）
  frag.append(cell('heat-corner', ''));
  for (let h = 0; h < 24; h++) frag.append(cell('heat-hour', h % 3 === 0 ? String(h) : ''));

  for (const dow of DOW_ORDER) {
    frag.append(cell('heat-dow', DOW_LABEL[dow]));
    for (let h = 0; h < 24; h++) {
      const ms = heat[dow * 24 + h];
      const c = cell('heat-cell', '');
      // 平方根をとると、少ない時間帯の差も見えやすくなる（多い所だけ真っ黒になるのを防ぐ）
      const v = max > 0 ? Math.sqrt(ms / max) : 0;
      c.style.setProperty('--v', v.toFixed(3));
      c.title = `${DOW_LABEL[dow]}曜 ${h}時台：${fmtHoursMin(ms)}`; // マウスを乗せると表示
      c.setAttribute('role', 'cell');
      c.setAttribute('aria-label', c.title);
      frag.append(c);
    }
  }
  gridEl.replaceChildren(frag);

  if (maxIdx >= 0) {
    const dow = Math.floor(maxIdx / 24), h = maxIdx % 24;
    peakEl.textContent = `いちばん聴いているのは ${DOW_LABEL[dow]}曜日の ${h}時台（${fmtHoursMin(max)}）`;
  } else {
    peakEl.textContent = 'この期間のデータがありません';
  }
}

function cell(className, text) {
  const d = document.createElement('div');
  d.className = className;
  d.textContent = text;
  return d;
}

// ---------- 行動のサマリー ----------

export function renderBehaviorStats(container, b) {
  const pct = (a, n) => n > 0 ? (a / n * 100).toFixed(1) + '%' : '—';
  const cards = [
    { label: 'スキップ率', value: pct(b.skippedCount, b.musicCount),
      sub: `${fmtInt(b.musicCount)} 回中 ${fmtInt(b.skippedCount)} 回スキップ` },
    { label: 'シャッフル率', value: pct(b.shuffleOn, b.shuffleKnown),
      sub: b.shuffleKnown < b.musicCount
        ? `記録のある ${fmtInt(b.shuffleKnown)} 回のうち`
        : `${fmtInt(b.shuffleKnown)} 回のうち ${fmtInt(b.shuffleOn)} 回` },
  ];
  container.innerHTML = cards.map(c => `
    <article class="stat stat-inner">
      <h3 class="stat-label">${c.label}</h3>
      <p class="stat-value">${c.value}</p>
      <p class="stat-sub">${c.sub}</p>
    </article>`).join('');
}

/** データをリセットしたとき、グラフを破棄する */
export function destroyCharts() {
  for (const key of Object.keys(charts)) {
    charts[key].destroy();
    delete charts[key];
  }
}

// ---------- アーティストの見出しカード ----------

/**
 * @param {HTMLElement} cardEl
 * @param {object} focus  aggregate() の結果の artistFocus
 * @param {number|undefined} firstListen  そのアーティストを初めて聴いた日（全データ中）
 * @param {{name: string, id: string|null}|undefined} firstTrack  そのアーティストでいちばん最初に聴いた曲（全データ中）
 */
export function renderArtistCard(cardEl, focus, firstListen, firstTrack) {
  const facts = [
    ['この期間の順位', focus.rank ? `${fmtInt(focus.rank)} 位 / ${fmtInt(focus.totalArtists)} 組` : '—'],
    ['総再生時間に占める割合', (focus.share * 100).toFixed(1) + '%'],
    ['初めて聴いた日', firstListen ? fmtDate(firstListen) : '—'],
  ];
  if (firstTrack?.name) facts.push(['出会った曲', firstTrackValue(firstTrack), 'fact-track']);
  renderFocusCard(cardEl, {
    label: 'アーティストで絞り込み中',
    name: focus.name,
    artId: focus.trackId, // ジャケ写が ON なら、いちばん聴いた曲のジャケ写に差し替わる
    round: true,
    facts,
  });
}

/** 「出会った曲」の中身：小さなジャケ写 ＋ 曲名（押すとその曲で絞り込み。main.js がクリックを受け取る） */
function firstTrackValue(t) {
  const wrap = document.createElement('span');
  wrap.className = 'fact-track-value';
  wrap.append(artSlot(t.name, 'track', t.id));
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'rank-title';
  btn.textContent = t.name; // 曲名はユーザー由来なので textContent
  if (t.id) {
    btn.dataset.trackId = t.id;
    btn.title = 'この曲で絞り込む';
  } else {
    btn.disabled = true;
  }
  wrap.append(btn);
  return wrap;
}

/**
 * 曲で絞り込んでいるときの見出しカード（Spotify で開くリンク付き）
 * @param {object} focus  aggregate() の結果の trackFocus
 * @param {number|undefined} firstListen  その曲を初めて聴いた日（全データ中）
 */
export function renderTrackCard(cardEl, focus, firstListen) {
  renderFocusCard(cardEl, {
    label: '曲で絞り込み中',
    name: focus.name || '（不明）',
    sub: [focus.artist, focus.album].filter(Boolean).join(' · '),
    artId: focus.id,
    round: false,
    link: `https://open.spotify.com/track/${encodeURIComponent(focus.id)}`,
    facts: [
      ['この期間の順位', focus.rank ? `${fmtInt(focus.rank)} 位 / ${fmtInt(focus.totalTracks)} 曲` : '—'],
      ['総再生時間に占める割合', (focus.share * 100).toFixed(2) + '%'],
      ['初めて聴いた日', firstListen ? fmtDate(firstListen) : '—'],
    ],
  });
}

/**
 * アルバムで絞り込んでいるときの見出しカード
 * @param {object} focus  aggregate() の結果の albumFocus
 * @param {number|undefined} firstListen  そのアルバムを初めて聴いた日（全データ中）
 */
export function renderAlbumCard(cardEl, focus, firstListen) {
  renderFocusCard(cardEl, {
    label: 'アルバムで絞り込み中',
    name: focus.name,
    sub: focus.artist || '',
    artId: focus.trackId,
    round: false,
    facts: [
      ['この期間の順位', focus.rank ? `${fmtInt(focus.rank)} 位 / ${fmtInt(focus.totalAlbums)} 枚` : '—'],
      ['総再生時間に占める割合', (focus.share * 100).toFixed(1) + '%'],
      ['初めて聴いた日', firstListen ? fmtDate(firstListen) : '—'],
    ],
  });
}

/** 見出しカードの共通部分（アーティスト・アルバム・曲で使い回す） */
function renderFocusCard(cardEl, c) {
  // 名前はユーザー由来なので textContent で入れる
  const avatar = artSlot(c.name, 'track', c.artId); // 頭文字（ジャケ写 ON なら画像に差し替わる）
  avatar.classList.add('artist-avatar');
  if (!c.round) avatar.classList.add('is-square');

  const name = document.createElement('h2');
  name.className = 'artist-name';
  name.textContent = c.name;

  const facts = c.facts;
  const dl = document.createElement('dl');
  dl.className = 'artist-facts';
  // [見出し, 値（文字 or 要素）, 行に付けるクラス（任意）]
  for (const [k, v, cls] of facts) {
    const div = document.createElement('div');
    if (cls) div.className = cls;
    const dt = document.createElement('dt'); dt.textContent = k;
    const dd = document.createElement('dd');
    if (typeof v === 'string') dd.textContent = v; else dd.append(v);
    div.append(dt, dd);
    dl.append(div);
  }

  // 上段：大きなジャケ写 ＋ 名前（と Spotify で開くリンク）／下段：順位・割合・初めて聴いた日
  const body = document.createElement('div');
  body.className = 'artist-body';
  const label = document.createElement('p');
  label.className = 'artist-label';
  label.textContent = c.label;
  body.append(label, name);
  if (c.sub) {
    const sub = document.createElement('p');
    sub.className = 'artist-sub';
    sub.textContent = c.sub;
    body.append(sub);
  }
  if (c.link) {
    const a = document.createElement('a');
    a.className = 'btn btn-small';
    a.href = c.link;
    a.target = '_blank';           // 新しいタブで開く
    a.rel = 'noopener noreferrer'; // 開いた先にこのページの情報を渡さない
    a.textContent = 'Spotify で開く ↗';
    body.append(a);
  }

  const head = document.createElement('div');
  head.className = 'artist-head';
  head.append(avatar, body);
  cardEl.replaceChildren(head, dl);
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
