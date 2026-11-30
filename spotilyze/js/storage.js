// =============================================================
// storage.js : 読み込んだデータを「このブラウザの中」に保存する（IndexedDB）
//
// ・保存するのは、ユーザーが「このブラウザに保存する」にチェックしたときだけ
// ・保存するのは parser.js で前処理したあとのデータ（曲名・時刻・再生時間など）。
//   ユーザー名・IPアドレスなどの個人情報は前処理の時点で捨てているので、保存されない
// ・IndexedDB はブラウザの中のデータベース。どこにも送信されない
//   （サイトごとに別の箱になっていて、ほかのサイトからは読めない）
//
// 数十万件をそのまま保存すると遅くて大きいので、次のように詰めて保存する（pack）：
//   ・同じ文字（曲名・アーティスト名など）は「文字の一覧」に1回だけ入れて、各レコードは番号だけ持つ
//   ・数値は列ごとに型付き配列（Float64Array など）にまとめる → 一気にコピーできて速い
//   ・年・月・曜日などは終了時刻から計算し直せるので保存しない
// =============================================================

import { timeFields } from './parser.js';

const DB_NAME = 'spotilyze';
const STORE = 'data';
const KEY = 'main';       // 保存するデータは1つだけ（読み込んだ全ファイルぶん）
const FORMAT = 1;         // 保存の形式のバージョン（形式を変えたら上げる。違うものは読まずに捨てる）

// 文字で持っている項目（null もありうる）
const STR_FIELDS = ['kind', 'track', 'artist', 'album', 'trackId', 'show', 'episode', 'episodeId', 'platform', 'reasonEnd', 'reasonStart'];

/** このブラウザで IndexedDB が使えるか */
export function isStorageAvailable() {
  try { return typeof indexedDB !== 'undefined' && indexedDB !== null; } catch { return false; }
}

/** データベースを開く（初めてなら箱を作る） */
function openDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
    req.onblocked = () => reject(new Error('blocked'));
  });
}

/** 1回の読み書き（トランザクション）。fn にストアを渡し、終わったら結果を返す */
async function withStore(mode, fn) {
  const db = await openDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE, mode);
      const req = fn(tx.objectStore(STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error || new Error('aborted'));
    });
  } finally {
    db.close();
  }
}

/**
 * 保存する
 * @param {{records: object[], names: string[], reports: object[]}} data
 *        records = 前処理済みの全レコード / names = 読み込んだファイル名 / reports = 読み込み結果の一覧（画面表示用）
 * @returns {Promise<number>} 保存した時刻（ミリ秒）
 */
export async function saveData({ records, names, reports }) {
  const savedAt = Date.now();
  const value = { format: FORMAT, savedAt, names, reports, ...pack(records) };
  await withStore('readwrite', (st) => st.put(value, KEY));
  return savedAt;
}

/**
 * 保存したデータを読む（無ければ null）
 * @returns {Promise<{records: object[], names: string[], reports: object[], savedAt: number} | null>}
 */
export async function loadData() {
  const v = await withStore('readonly', (st) => st.get(KEY));
  if (!v || v.format !== FORMAT) return null;
  return { records: unpack(v), names: v.names || [], reports: v.reports || [], savedAt: v.savedAt };
}

/** 保存したデータを消す */
export async function deleteData() {
  await withStore('readwrite', (st) => st.delete(KEY));
}

// ---------- 詰める・戻す ----------

/** レコードの配列 → 列ごとの配列＋文字の一覧 */
function pack(records) {
  const n = records.length;
  const strings = [];            // 文字の一覧（0番 = null）
  const index = new Map();       // 文字 → 一覧の何番目か
  const code = (s) => {
    if (s === null || s === undefined) return 0;
    let i = index.get(s);
    if (i === undefined) { i = strings.length + 1; strings.push(s); index.set(s, i); }
    return i;
  };
  const endMs = new Float64Array(n);
  const ms = new Float64Array(n);
  const flags = new Uint8Array(n);   // 1 = スキップ、2 = シャッフルの記録あり、4 = シャッフル ON
  const cols = Object.fromEntries(STR_FIELDS.map(f => [f, new Uint32Array(n)]));
  for (let i = 0; i < n; i++) {
    const r = records[i];
    endMs[i] = r.endMs;
    ms[i] = r.ms;
    flags[i] = (r.skipped ? 1 : 0) | (r.shuffle !== null ? 2 : 0) | (r.shuffle === true ? 4 : 0);
    for (const f of STR_FIELDS) cols[f][i] = code(r[f]);
  }
  return { count: n, strings, endMs, ms, flags, cols };
}

/** pack() したもの → parser.js と同じ形のレコードの配列 */
function unpack(v) {
  const { count: n, strings, endMs, ms, flags, cols } = v;
  const str = (i) => (i === 0 ? null : strings[i - 1]);
  const records = new Array(n);
  for (let i = 0; i < n; i++) {
    const f = flags[i];
    // 項目の順番は parser.js の normalize() とそろえる
    records[i] = {
      endMs: endMs[i],
      ...timeFields(endMs[i], ms[i]),
      ms: ms[i],
      kind: str(cols.kind[i]),
      track: str(cols.track[i]),
      artist: str(cols.artist[i]),
      album: str(cols.album[i]),
      trackId: str(cols.trackId[i]),
      show: str(cols.show[i]),
      episode: str(cols.episode[i]),
      episodeId: str(cols.episodeId[i]),
      platform: str(cols.platform[i]),
      reasonEnd: str(cols.reasonEnd[i]),
      reasonStart: str(cols.reasonStart[i]),
      shuffle: f & 2 ? (f & 4) !== 0 : null,
      skipped: (f & 1) !== 0,
    };
  }
  return records;
}
