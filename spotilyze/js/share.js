// =============================================================
// share.js : 共有用の画像を作る
// -------------------------------------------------------------
// Canvas（ブラウザの お絵描き機能）で画像を描き、PNG にする。
// 画像はブラウザの中で作るだけで、どこにも送らない。
// 保存・共有はユーザーがボタンを押したときだけ行う。
//
// 画像の種類（kind）
//   summary  まとめ（総再生時間＋ランキング）
//   artists  アーティスト Top10
//   tracks   曲 Top10
//   bests    自己ベスト（4つの記録）
// 形（shape）
//   portrait 縦長 1080×1920（ストーリー投稿向け）
//   square   正方形 1080×1080（ふつうの投稿向け）
// =============================================================

import { topN, splitDate } from './analyze.js';
import { getArtwork, isArtworkEnabled } from './artwork.js';
import { delta } from './yearly.js';
import { bestCards } from './insights.js';

const SIZE = { portrait: [1080, 1920], square: [1080, 1080] };
const FONT = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", "Meiryo", system-ui, sans-serif';

// カードの色（画面のテーマに関係なく、SNSで映える固定の濃い色にする）
const C = {
  bg1: '#0c1f18', bg2: '#0a0d12',
  glow: 'rgba(29, 185, 84, 0.26)',
  text: '#f2f5f3', muted: '#9fb0a8', accent: '#1db954',
  slot: 'rgba(255, 255, 255, 0.08)',
  tile: 'rgba(255, 255, 255, 0.05)',
};

const DOW = ['日', '月', '火', '水', '木', '金', '土'];
const nf = new Intl.NumberFormat('ja-JP');

/**
 * 集計結果から画像に載せる内容を取り出す
 * @param {object} result  aggregate() の結果
 * @param {string|null} artist  アーティスト絞り込み中ならその名前
 * @param {{id: string, name: string}|null} [track]  曲で絞り込み中ならその曲
 * @param {{name: string, artist: string}|null} [album]  アルバムで絞り込み中ならそのアルバム
 * @param {number|null} [year]  年まとめを出しているならその年
 * @param {string} [kind]  画像の種類（summary / artists / tracks / bests）
 */
export function buildShareData(result, artist, track = null, album = null, year = null, kind = 'summary') {
  const s = result.summary;
  const period = s.firstDate ? `${fmtDate(s.firstDate)} – ${fmtDate(s.lastDate)}` : 'データなし';
  // 「誰の／どの」記録か（タイトルの頭に付ける）。年まとめなら「2024年の」
  const scope = track ? (result.trackFocus?.name || track.name || '（不明）')
    : album ? album.name
    : artist ? artist
    : (year !== null ? `${year}年` : '');
  const withScope = (label) => scope ? `${scope}の${label}` : label;

  const trackRows = (list, n) => topN(list, 'plays', n).map(t => ({
    name: t.name, sub: t.artist, value: t.plays, artId: t.id, round: false,
  }));
  const artistRows = (n, withSub) => topN(result.rankings.artists, 'plays', n).map(a => ({
    name: a.name, sub: withSub && a.topTrack ? '♪ ' + a.topTrack : '', value: a.plays, artId: a.trackId, round: true,
  }));

  // ---- Top10 ----
  if (kind === 'artists') {
    return { kind, period, title: withScope('トップアーティスト'), lists: [{ label: '', items: artistRows(10, true) }] };
  }
  if (kind === 'tracks') {
    // アーティストで絞り込み中は全部そのアーティストの曲なので、下の行（アーティスト名）は省く
    const items = trackRows(result.rankings.tracks, 10).map(t => (artist ? { ...t, sub: '' } : t));
    return { kind, period, title: withScope('トップ曲'), lists: [{ label: '', items }] };
  }

  // ---- 自己ベスト ----
  if (kind === 'bests') {
    const tiles = result.bests ? bestCards(result.bests) : [];
    return { kind, period, title: withScope('自己ベスト'), tiles, lists: [] };
  }

  // ---- まとめ ----
  // 曜日×時間帯で一番多いマス
  let peak = -1, peakMs = 0;
  result.heatmap.forEach((v, i) => { if (v > peakMs) { peakMs = v; peak = i; } });

  // 載せる内容（どの場合でも、この形にそろえる）
  //   statLine：大きな時間の下の1行 ／ info：その下の「ラベル 値」の並び ／ lists：ランキング（最大3つ）
  const base = {
    kind: 'summary',
    period,
    hours: s.totalMs / 3600000,
    hoursNote: null,
    statLine: `${nf.format(s.plays)} 回再生 ・ ${nf.format(s.uniqueTracks)} 曲 ・ ${nf.format(s.uniqueArtists)} アーティスト`,
    info: peak >= 0 ? [['よく聴くのは', `${DOW[Math.floor(peak / 24)]}曜 ${peak % 24}時台`]] : [],
  };

  // 年まとめ（期間で1年を選んでいて、絞り込みなし）
  if (year !== null && result.yearTotals.has(year)) {
    const cur = result.yearTotals.get(year), prev = result.yearTotals.get(year - 1);
    const ms = (r) => r.music + r.podcast + r.video;
    const d = delta(ms(cur), prev && ms(prev));
    const info = [];
    const { month, day } = result.peaks;
    // 画像の幅に1行で収まるよう、画面より短い言葉にしている
    if (month) info.push(['最も聴いた月', `${month.m}月`]);
    if (day) {
      const { y, m, d: dd } = splitDate(day.date);
      info.push(['最も聴いた日', `${m}月${dd}日（${DOW[new Date(y, m - 1, dd).getDay()]}）`]);
    }
    // 新しく出会った曲が1曲もない年は、そのリストを省いてトップ5を2つ載せる
    const lists = result.discoveries.length > 0
      ? [
          { label: 'トップアーティスト', items: artistRows(5, true) },
          { label: 'トップ曲', items: trackRows(result.rankings.tracks, 5) },
          { label: '新しく出会った曲', items: trackRows(result.discoveries, 5) },
        ]
      : [
          { label: 'トップアーティスト', items: artistRows(5, true) },
          { label: 'トップ曲', items: trackRows(result.rankings.tracks, 5) },
        ];
    return {
      ...base,
      title: `${year}年のまとめ`,
      hoursNote: prev ? { text: d.text, up: d.cls === 'is-up' } : null,
      statLine: `${nf.format(s.plays)} 回再生 ・ 新しい曲 ${nf.format(cur.newTracks)} 曲 ・ ${nf.format(cur.artists)} アーティスト`,
      info,
      lists,
    };
  }

  const tracks = { label: 'トップ曲', items: trackRows(result.rankings.tracks, 5) };

  // 曲・アルバムで絞り込み中：2つ目のリスト（アーティスト・アルバム）は1件しかないので載せない
  // タイトルはいちばん下の段（曲 › アルバム）の名前
  if (track || album) return { ...base, title: scope, lists: [tracks] };

  // 絞り込み中はアーティストが1組しかいないので、代わりにアルバムを載せる
  const second = artist
    ? { label: 'トップアルバム', items: topN(result.rankings.albums, 'plays', 5).map(a => ({ name: a.name, sub: '', value: a.plays, artId: a.trackId, round: false })) }
    : { label: 'トップアーティスト', items: artistRows(5, false) };
  return { ...base, title: artist ? artist : 'わたしの再生記録', lists: [second, tracks] };
}

/**
 * 画像を描いて PNG の Blob（画像データ）を返す
 * @param {object} data  buildShareData() の結果
 * @param {'portrait'|'square'} [shape]
 */
export async function renderShareImage(data, shape = 'portrait') {
  // ジャケ写 ON のときだけ画像を集める（5秒で打ち切り、取れなかった分は頭文字）
  let images = new Map();
  if (isArtworkEnabled()) {
    const items = data.lists.flatMap(l => l.items);
    for (const t of data.tiles || []) if (t.track) items.push({ artId: t.track.id });
    images = await loadImages(items, 5000);
  }

  try {
    return await toPng(draw(data, images, shape));
  } catch {
    // 万一画像のせいで書き出せなかった（CORS で canvas が「汚染」された）ときは、画像なしで描き直す
    return await toPng(draw(data, new Map(), shape));
  }
}

function toPng(canvas) {
  return new Promise((resolve, reject) => {
    try {
      canvas.toBlob((b) => b ? resolve(b) : reject(new Error('toBlob failed')), 'image/png');
    } catch (e) { reject(e); }
  });
}

/** 画像をまとめて読み込む。timeoutMs を過ぎたら、そこまでに読めた分だけで進む */
async function loadImages(items, timeoutMs) {
  const map = new Map();
  const ids = new Set(items.map(i => i.artId).filter(Boolean)); // 同じ曲は1回だけ取りに行く
  const jobs = [...ids].map(async (id) => {
    const url = await getArtwork('track', id);
    if (!url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous'; // これが無いと canvas に描いた後に書き出せない
    img.referrerPolicy = 'no-referrer';
    img.src = url;
    await img.decode();
    map.set(id, img);
  }).map(p => p.catch(() => {}));
  await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, timeoutMs))]);
  return map;
}

// ---------- 描画 ----------

// リストの1行の大きさ（行の高さ・ジャケ写・文字の大きさ）。種類と形ごとに使い分ける
const ROWS = {
  big:     { row: 104, art: 84, name: 38, sub: 28, value: 30, rank: 34, label: 34, gap: 30 }, // 縦長のまとめ
  top10:   { row: 145, art: 104, name: 40, sub: 30, value: 32, rank: 36, label: 0, gap: 0 }, // 縦長の Top10
  compact: { row: 78, art: 62, name: 32, sub: 24, value: 26, rank: 28, label: 30, gap: 24 }, // 正方形のまとめ
  mini:    { row: 78, art: 60, name: 30, sub: 22, value: 24, rank: 26, label: 0, gap: 0 },   // 正方形の Top10
};

function draw(d, images, shape) {
  const [W, H] = SIZE[shape];
  const sq = shape === 'square';
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');

  // 背景：上から下へのグラデーション ＋ 右上にぼんやり光る円
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, C.bg1); bg.addColorStop(1, C.bg2);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.85, 120, 0, W * 0.85, 120, sq ? 520 : 700);
  glow.addColorStop(0, C.glow); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);

  const L = sq ? 72 : 90, R = W - L; // 左右の余白
  const box = { g, W, H, L, R, sq, images };

  // ロゴ
  if (sq) { drawLogo(g, L, 56, 44); text(g, 'Spotilyze', L + 60, 90, 34, 700, C.text); }
  else { drawLogo(g, L, 84, 52); text(g, 'Spotilyze', L + 70, 124, 40, 700, C.text); }

  // 期間・タイトル（どの種類でも同じ位置）
  if (sq) {
    text(g, d.period, L, 156, 26, 500, C.muted);
    text(g, fit(g, d.title, R - L, 46, 800), L, 214, 46, 800, C.text);
  } else {
    text(g, d.period, L, 205, 30, 500, C.muted);
    text(g, fit(g, d.title, R - L, 54, 800), L, 278, 54, 800, C.text);
  }

  if (d.kind === 'summary') drawSummary(box, d);
  else if (d.kind === 'bests') drawBests(box, d.tiles);
  else drawList(box, '', d.lists[0].items, sq ? 246 : 320, sq ? ROWS.mini : ROWS.top10);

  // フッター
  g.textAlign = 'center';
  text(g, 'Spotilyze ・ SpotifyをAnalyzeする非公式ツール', W / 2, sq ? H - 30 : H - 60, sq ? 22 : 24, 500, C.muted);
  g.textAlign = 'left';
  return canvas;
}

/** まとめ：総再生時間（いちばん大きく）＋ランキング */
function drawSummary(box, d) {
  const { g, L, R, sq } = box;
  const hours = d.hours >= 10 ? nf.format(Math.round(d.hours)) : d.hours.toFixed(1);
  const y = sq ? 340 : 440;
  const bigW = text(g, hours, L, y, sq ? 110 : 150, 800, C.accent);
  const unitW = text(g, '時間', L + bigW + 16, y, sq ? 40 : 48, 700, C.text);
  // 年まとめのときは「前年比 +12%」を時間の横に添える
  if (d.hoursNote) text(g, d.hoursNote.text, L + bigW + 16 + unitW + 24, y, sq ? 28 : 32, 700, d.hoursNote.up ? C.accent : C.muted);
  const fs = sq ? 28 : 32;
  text(g, fit(g, d.statLine, R - L, fs, 500), L, sq ? 392 : 505, fs, 500, C.muted);

  if (sq) {
    // 正方形は場所が少ないので「ラベル 値」の行は省き、リストは最大2つ（2つなら各3件）
    const lists = d.lists.slice(0, 2);
    const n = lists.length >= 2 ? 3 : 5;
    lists.forEach((l, i) => drawList(box, l.label, l.items.slice(0, n), 440 + i * 310, ROWS.compact));
    return;
  }
  // 「ラベル 値」を横に並べる（例：「最も聴いた月 10月　最も聴いた日 1月4日（木）」）
  let x = L;
  for (const [label, value] of d.info) {
    x += text(g, label, x, 556, 32, 500, C.muted) + 12;
    x += text(g, value, x, 556, 32, 700, C.text) + 40;
  }
  // ランキング（1〜3つ）。リストが3つのときは各3件、それ以外は各5件
  const n = d.lists.length >= 3 ? 3 : 5;
  const STRIDE = { 1: 0, 2: 610, 3: 420 }[d.lists.length];
  d.lists.forEach((l, i) => drawList(box, l.label, l.items.slice(0, n), 640 + i * STRIDE, ROWS.big));
}

/** ランキング（見出し＋行）を描く。sz は ROWS のどれか */
function drawList(box, label, items, top, sz) {
  const { g, L, R, images } = box;
  if (label) text(g, label, L, top, sz.label, 800, C.accent);
  const rankX = L + sz.rank * 0.55;        // 順位の中心
  const ax = L + Math.round(sz.rank * 1.7); // ジャケ写の左端（2桁の順位でも重ならない位置）
  items.forEach((it, i) => {
    const y = top + sz.gap + i * sz.row;    // 行の上端
    const c = y + sz.row / 2;               // 行のまん中
    // 順位
    g.textAlign = 'center';
    text(g, String(i + 1), rankX, c + sz.rank * 0.35, sz.rank, 800, i < 3 ? C.text : C.muted);
    g.textAlign = 'left';
    // ジャケ写（無ければ頭文字）
    drawArt(g, images.get(it.artId), it.name, ax, c - sz.art / 2, sz.art, it.round);
    // 曲名など（長ければ「…」で切る）
    const tx = ax + sz.art + 24;
    const valueText = `${nf.format(it.value)} 回`;
    g.font = font(sz.value, 700);
    const maxW = R - tx - g.measureText(valueText).width - 24;
    if (it.sub) {
      text(g, fit(g, it.name, maxW, sz.name, 700), tx, c - sz.name * 0.2, sz.name, 700, C.text);
      text(g, fit(g, it.sub, maxW, sz.sub, 500), tx, c + sz.sub * 1.05, sz.sub, 500, C.muted);
    } else {
      text(g, fit(g, it.name, maxW, sz.name, 700), tx, c + sz.name * 0.27, sz.name, 700, C.text);
    }
    g.textAlign = 'right';
    text(g, valueText, R, c + sz.value * 0.3, sz.value, 700, C.muted);
    g.textAlign = 'left';
  });
  if (items.length === 0) text(g, 'データがありません', L, top + sz.gap + 50, 30, 500, C.muted);
}

/** 自己ベスト：縦長は4段、正方形は2×2のマス */
function drawBests(box, tiles) {
  const { g, L, R, sq } = box;
  if (tiles.length === 0) { text(g, 'データがありません', L, sq ? 300 : 400, 30, 500, C.muted); return; }
  const GAP = sq ? 24 : 20;
  const w = sq ? (R - L - GAP) / 2 : R - L;
  const h = sq ? 370 : 330;
  const top = sq ? 250 : 340;
  tiles.forEach((t, i) => {
    const x = sq ? L + (i % 2) * (w + GAP) : L;
    const y = sq ? top + Math.floor(i / 2) * (h + GAP) : top + i * (h + GAP);
    drawTile(box, t, x, y, w, h);
  });
}

/** 自己ベストの1マス（背景・見出し・大きな値・日付・曲） */
function drawTile(bx, t, x, y, w, h) {
  const { g, sq } = bx;
  const s = sq
    ? { pad: 32, label: 26, value: 72, sub: 24, name: 26, artist: 22, art: 48, yl: 52, yv: 140, ys: 188, yt: 230 }
    : { pad: 40, label: 32, value: 96, sub: 30, name: 32, artist: 26, art: 64, yl: 64, yv: 176, ys: 228, yt: 252 };
  g.fillStyle = C.tile;
  g.beginPath(); g.roundRect(x, y, w, h, 16); g.fill();
  const ix = x + s.pad, iw = w - s.pad * 2;
  text(g, fit(g, t.label, iw, s.label, 600), ix, y + s.yl, s.label, 600, C.muted);
  text(g, fit(g, t.value, iw, s.value, 800), ix, y + s.yv, s.value, 800, C.accent);
  text(g, fit(g, t.sub, iw, s.sub, 500), ix, y + s.ys, s.sub, 500, C.text);
  if (t.track) {
    // 曲：小さなジャケ写＋曲名／アーティスト
    drawArt(g, bx.images.get(t.track.id), t.track.name, ix, y + s.yt, s.art, false);
    const tx = ix + s.art + 20, tw = iw - s.art - 20;
    const cy = y + s.yt + s.art / 2;
    text(g, fit(g, t.track.name, tw, s.name, 700), tx, cy - s.name * 0.15, s.name, 700, C.text);
    if (t.track.artist) text(g, fit(g, t.track.artist, tw, s.artist, 500), tx, cy + s.artist * 1.05, s.artist, 500, C.muted);
  } else if (t.extraShort) {
    text(g, fit(g, t.extraShort, iw, s.sub, 500), ix, y + s.yt + s.sub + 8, s.sub, 500, C.muted);
  }
}

/** ジャケ写を角丸（アーティストは丸）で描く。画像が無ければ頭文字 */
function drawArt(g, img, name, x, y, size, round) {
  g.save();
  g.beginPath();
  if (round) g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  else g.roundRect(x, y, size, size, Math.round(size / 7));
  g.clip(); // ここから先は、この形の内側にだけ描かれる
  if (img) {
    g.drawImage(img, x, y, size, size);
  } else {
    g.fillStyle = C.slot; g.fillRect(x, y, size, size);
    g.textAlign = 'center';
    const fs = Math.round(size * 0.45);
    text(g, [...(name || '?')][0], x + size / 2, y + size / 2 + fs * 0.37, fs, 800, C.muted);
    g.textAlign = 'left';
  }
  g.restore();
}

function drawLogo(g, x, y, s) {
  g.fillStyle = C.accent;
  g.beginPath(); g.roundRect(x, y, s, s, s * 0.25); g.fill();
  g.fillStyle = '#000000';
  const u = s / 32; // 元の SVG（32×32）と同じ比率で棒を描く
  for (const [bx, by, bh] of [[7, 16, 9], [14, 9, 16], [21, 13, 12]]) {
    g.beginPath(); g.roundRect(x + bx * u, y + by * u, 4 * u, bh * u, 2 * u); g.fill();
  }
}

// ---------- 文字のヘルパー ----------

function font(size, weight) { return `${weight} ${size}px ${FONT}`; }

/** 文字を描いて、その幅を返す */
function text(g, str, x, y, size, weight, color) {
  g.font = font(size, weight);
  g.fillStyle = color;
  g.fillText(str, x, y);
  return g.measureText(str).width;
}

/** 幅に収まらない文字列を「…」で切る */
function fit(g, str, maxW, size, weight) {
  str = str || '（不明）';
  g.font = font(size, weight);
  if (g.measureText(str).width <= maxW) return str;
  const chars = [...str]; // 絵文字などを途中で切らないよう、文字単位の配列にする
  while (chars.length > 0 && g.measureText(chars.join('') + '…').width > maxW) chars.pop();
  return chars.join('') + '…';
}

function fmtDate(num) {
  const { y, m, d } = splitDate(num);
  return `${y}.${String(m).padStart(2, '0')}.${String(d).padStart(2, '0')}`;
}
