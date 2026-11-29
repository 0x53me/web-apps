// =============================================================
// share.js : 共有用の「まとめカード」画像を作る
// -------------------------------------------------------------
// Canvas（ブラウザの お絵描き機能）で 1080×1920 の画像を描き、PNG にする。
// 画像はブラウザの中で作るだけで、どこにも送らない。
// 保存・共有はユーザーがボタンを押したときだけ行う。
// =============================================================

import { topN, splitDate } from './analyze.js';
import { getArtwork, isArtworkEnabled } from './artwork.js';
import { delta } from './yearly.js';

const W = 1080, H = 1920;
const FONT = '"Hiragino Sans", "Noto Sans JP", "Yu Gothic UI", "Meiryo", system-ui, sans-serif';

// カードの色（画面のテーマに関係なく、SNSで映える固定の濃い色にする）
const C = {
  bg1: '#0c1f18', bg2: '#0a0d12',
  glow: 'rgba(29, 185, 84, 0.26)',
  text: '#f2f5f3', muted: '#9fb0a8', accent: '#1db954',
  slot: 'rgba(255, 255, 255, 0.08)',
};

const DOW = ['日', '月', '火', '水', '木', '金', '土'];
const nf = new Intl.NumberFormat('ja-JP');

/**
 * 集計結果からカードに載せる内容を取り出す
 * @param {object} result  aggregate() の結果
 * @param {string|null} artist  アーティスト絞り込み中ならその名前
 * @param {{id: string, name: string}|null} [track]  曲で絞り込み中ならその曲
 * @param {{name: string, artist: string}|null} [album]  アルバムで絞り込み中ならそのアルバム
 */
export function buildShareData(result, artist, track = null, album = null, year = null) {
  const s = result.summary;
  // 曜日×時間帯で一番多いマス
  let peak = -1, peakMs = 0;
  result.heatmap.forEach((v, i) => { if (v > peakMs) { peakMs = v; peak = i; } });

  const trackRows = (list, n) => topN(list, 'plays', n).map(t => ({
    name: t.name, sub: t.artist, value: t.plays, artId: t.id, round: false,
  }));
  const artistRows = (n, withSub) => topN(result.rankings.artists, 'plays', n).map(a => ({
    name: a.name, sub: withSub && a.topTrack ? '♪ ' + a.topTrack : '', value: a.plays, artId: a.trackId, round: true,
  }));

  // カードに載せる内容（どの種類のカードでも、この形にそろえる）
  //   statLine：大きな時間の下の1行 ／ info：その下の「ラベル 値」の並び ／ lists：ランキング（最大3つ）
  const base = {
    period: s.firstDate ? `${fmtDate(s.firstDate)} – ${fmtDate(s.lastDate)}` : 'データなし',
    hours: s.totalMs / 3600000,
    hoursNote: null,
    statLine: `${nf.format(s.plays)} 回再生 ・ ${nf.format(s.uniqueTracks)} 曲 ・ ${nf.format(s.uniqueArtists)} アーティスト`,
    info: peak >= 0 ? [['よく聴くのは', `${DOW[Math.floor(peak / 24)]}曜 ${peak % 24}時台`]] : [],
  };

  // ---- 年まとめ（期間で1年を選んでいて、絞り込みなし） ----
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
          { label: 'トップアーティスト', items: artistRows(3, true) },
          { label: 'トップ曲', items: trackRows(result.rankings.tracks, 3) },
          { label: '新しく出会った曲', items: trackRows(result.discoveries, 3) },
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
  if (track || album) {
    return {
      ...base,
      title: track ? (result.trackFocus?.name || track.name || '（不明）') : album.name,
      lists: [tracks],
    };
  }

  // 絞り込み中はアーティストが1組しかいないので、代わりにアルバムを載せる
  const second = artist
    ? { label: 'トップアルバム', items: topN(result.rankings.albums, 'plays', 5).map(a => ({ name: a.name, sub: '', value: a.plays, artId: a.trackId, round: false })) }
    : { label: 'トップアーティスト', items: artistRows(5, false) };
  return {
    ...base,
    title: artist ? artist : 'わたしの再生記録',
    lists: [second, tracks],
  };
}

/**
 * カードを描いて PNG の Blob（画像データ）を返す
 * @param {object} data  buildShareData() の結果
 */
export async function renderShareImage(data) {
  // ジャケ写 ON のときだけ画像を集める（5秒で打ち切り、取れなかった分は頭文字）
  let images = new Map();
  if (isArtworkEnabled()) images = await loadImages(data.lists.flatMap(l => l.items), 5000);

  try {
    return await toPng(draw(data, images));
  } catch {
    // 万一画像のせいで書き出せなかった（CORS で canvas が「汚染」された）ときは、画像なしで描き直す
    return await toPng(draw(data, new Map()));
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
  const jobs = items.filter(i => i.artId).map(async (i) => {
    const url = await getArtwork('track', i.artId);
    if (!url) return;
    const img = new Image();
    img.crossOrigin = 'anonymous'; // これが無いと canvas に描いた後に書き出せない
    img.referrerPolicy = 'no-referrer';
    img.src = url;
    await img.decode();
    map.set(i.artId, img);
  }).map(p => p.catch(() => {}));
  await Promise.race([Promise.all(jobs), new Promise(r => setTimeout(r, timeoutMs))]);
  return map;
}

// ---------- 描画 ----------

function draw(d, images) {
  const canvas = document.createElement('canvas');
  canvas.width = W; canvas.height = H;
  const g = canvas.getContext('2d');

  // 背景：上から下へのグラデーション ＋ 右上にぼんやり光る円
  const bg = g.createLinearGradient(0, 0, 0, H);
  bg.addColorStop(0, C.bg1); bg.addColorStop(1, C.bg2);
  g.fillStyle = bg; g.fillRect(0, 0, W, H);
  const glow = g.createRadialGradient(W * 0.85, 120, 0, W * 0.85, 120, 700);
  glow.addColorStop(0, C.glow); glow.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = glow; g.fillRect(0, 0, W, H);

  const L = 90, R = W - 90; // 左右の余白

  // ロゴ
  drawLogo(g, L, 84, 52);
  text(g, 'Spotilyze', L + 70, 124, 40, 700, C.text);

  // 期間・タイトル
  text(g, d.period, L, 205, 30, 500, C.muted);
  text(g, fit(g, d.title, R - L, 54, 800), L, 278, 54, 800, C.text);

  // 総再生時間（いちばん大きく）
  const hours = d.hours >= 10 ? nf.format(Math.round(d.hours)) : d.hours.toFixed(1);
  const bigW = text(g, hours, L, 440, 150, 800, C.accent);
  const unitW = text(g, '時間', L + bigW + 16, 440, 48, 700, C.text);
  // 年まとめのときは「前年比 +12%」を時間の横に添える
  if (d.hoursNote) text(g, d.hoursNote.text, L + bigW + 16 + unitW + 24, 440, 32, 700, d.hoursNote.up ? C.accent : C.muted);
  text(g, fit(g, d.statLine, R - L, 32, 500), L, 505, 32, 500, C.muted);
  // 「ラベル 値」を横に並べる（例：「いちばん聴いた月 10月　いちばん聴いた日 1月4日（木）」）
  let x = L;
  for (const [label, value] of d.info) {
    x += text(g, label, x, 556, 32, 500, C.muted) + 12;
    x += text(g, value, x, 556, 32, 700, C.text) + 40;
  }

  // ランキング（1〜3つ）。リストが3つのときは各3件、それ以外は各5件
  const STRIDE = { 1: 0, 2: 610, 3: 420 }[d.lists.length];
  d.lists.forEach((l, i) => drawList(g, l.label, l.items, 640 + i * STRIDE, images, L, R));

  // フッター
  g.textAlign = 'center';
  text(g, 'Spotilyze ・ SpotifyをAnalyzeする非公式ツール', W / 2, 1860, 24, 500, C.muted);
  g.textAlign = 'left';
  return canvas;
}

/** ランキング（見出し＋最大5行）を描く */
function drawList(g, label, items, top, images, L, R) {
  text(g, label, L, top, 34, 800, C.accent);
  const ROW = 104, ART = 84;
  items.forEach((it, i) => {
    const y = top + 30 + i * ROW;           // 行の上端
    // 順位
    g.textAlign = 'center';
    text(g, String(i + 1), L + 18, y + 56, 34, 800, i < 3 ? C.text : C.muted);
    g.textAlign = 'left';
    // ジャケ写（無ければ頭文字）
    const ax = L + 54;
    drawArt(g, images.get(it.artId), it.name, ax, y + 6, ART, it.round);
    // 曲名など（長ければ「…」で切る）
    const tx = ax + ART + 24;
    const valueText = `${nf.format(it.value)} 回`;
    g.font = font(30, 700);
    const valueW = g.measureText(valueText).width;
    const maxW = R - tx - valueW - 24;
    if (it.sub) {
      text(g, fit(g, it.name, maxW, 38, 700), tx, y + 44, 38, 700, C.text);
      text(g, fit(g, it.sub, maxW, 28, 500), tx, y + 82, 28, 500, C.muted);
    } else {
      text(g, fit(g, it.name, maxW, 38, 700), tx, y + 62, 38, 700, C.text);
    }
    g.textAlign = 'right';
    text(g, valueText, R, y + 60, 30, 700, C.muted);
    g.textAlign = 'left';
  });
  if (items.length === 0) text(g, 'データがありません', L, top + 80, 30, 500, C.muted);
}

/** ジャケ写を角丸（アーティストは丸）で描く。画像が無ければ頭文字 */
function drawArt(g, img, name, x, y, size, round) {
  g.save();
  g.beginPath();
  if (round) g.arc(x + size / 2, y + size / 2, size / 2, 0, Math.PI * 2);
  else g.roundRect(x, y, size, size, 12);
  g.clip(); // ここから先は、この形の内側にだけ描かれる
  if (img) {
    g.drawImage(img, x, y, size, size);
  } else {
    g.fillStyle = C.slot; g.fillRect(x, y, size, size);
    g.textAlign = 'center';
    text(g, [...(name || '?')][0], x + size / 2, y + size / 2 + 14, 38, 800, C.muted);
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
