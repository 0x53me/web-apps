// =============================================================
// artwork.js : ジャケ写の取得
// -------------------------------------------------------------
// このアプリで唯一、外部（Spotify）と通信するファイル。
// ・ジャケ写は常に表示する（enabled は初期値 true。将来 OFF にしたくなったとき用に切り替え口を残している）
// ・送るのは「画面に表示中の曲（またはエピソード）のID」だけ。
//   再生日時・再生回数・個人情報・履歴全体は一切送らない。
// ・Spotify の oEmbed（埋め込み用の公開API）を使うので、ログインは不要。
// =============================================================

const OEMBED = 'https://open.spotify.com/oembed?url=';
const MAX_PARALLEL = 4; // 同時に問い合わせる数（Spotify に負担をかけないように）

let enabled = true;
const cache = new Map(); // "track:ID" → Promise<画像URL | null>（同じ曲を2回問い合わせない）
const queue = [];        // 順番待ちの問い合わせ
let running = 0;

export function isArtworkEnabled() { return enabled; }

export function setArtworkEnabled(on) {
  enabled = on;
  if (!on) {
    // OFF にしたら、まだ始まっていない問い合わせは取りやめる。
    // キャッシュからも消しておき、次に ON にしたときに取り直せるようにする
    for (const job of queue) {
      cache.delete(job.kind + ':' + job.id);
      job.resolve(null);
    }
    queue.length = 0;
  }
}

/**
 * 曲・エピソードのジャケ画像URLを取得する（取れなければ null）
 * @param {'track'|'episode'} kind
 * @param {string} id  Spotify のID（22文字の英数字）
 */
export function getArtwork(kind, id) {
  if (!enabled || !id || !/^[A-Za-z0-9]{10,40}$/.test(id)) return Promise.resolve(null);
  const key = kind + ':' + id;
  if (!cache.has(key)) {
    const p = new Promise((resolve) => queue.push({ kind, id, resolve }));
    cache.set(key, p);
    pump();
  }
  return cache.get(key);
}

/** 順番待ちの列から、同時実行数の上限まで問い合わせを始める */
function pump() {
  while (running < MAX_PARALLEL && queue.length > 0) {
    const job = queue.shift();
    running++;
    fetchThumbnail(job.kind, job.id)
      .then(job.resolve, () => job.resolve(null))
      .finally(() => { running--; pump(); });
  }
}

async function fetchThumbnail(kind, id) {
  const target = `https://open.spotify.com/${kind}/${id}`;
  const res = await fetch(OEMBED + encodeURIComponent(target), {
    credentials: 'omit',          // Cookie を送らない
    referrerPolicy: 'no-referrer', // どのページから来たかを送らない
  });
  if (!res.ok) return null;
  const data = await res.json();
  return safeImageUrl(data.thumbnail_url);
}

/** 返ってきたURLが Spotify の画像サーバーのものか確かめる（それ以外は使わない） */
function safeImageUrl(url) {
  try {
    const u = new URL(url);
    const okHost = u.hostname.endsWith('.spotifycdn.com') || u.hostname === 'i.scdn.co';
    return u.protocol === 'https:' && okHost ? u.href : null;
  } catch {
    return null;
  }
}

/**
 * container の中の「ジャケ写の枠」（data-art-id を持つ要素）に画像を入れる。
 * 描画のたびに呼ぶ。キャッシュ済みの画像はすぐに出る。
 */
export function hydrateArtwork(container) {
  if (!enabled) return;
  for (const slot of container.querySelectorAll('[data-art-id]:not([data-art-done])')) {
    slot.dataset.artDone = '1';
    getArtwork(slot.dataset.artKind || 'track', slot.dataset.artId).then((url) => {
      if (!url || !enabled) return; // 取れなかったら頭文字のまま
      const img = new Image();
      img.crossOrigin = 'anonymous';      // 段階9で画像に描き込むために必要（CORS）
      img.referrerPolicy = 'no-referrer';
      img.alt = '';                       // 飾りなので読み上げない（名前は横に文字である）
      img.decoding = 'async';
      img.onload = () => slot.replaceChildren(img);
      img.src = url;
    });
  }
}
