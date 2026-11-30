// =============================================================
// parser.js : ファイルの読み込み・形式チェック・前処理
// -------------------------------------------------------------
// ここで「生のJSON」を、集計しやすい軽いオブジェクト（record）に作り替えます。
// 作り替えるときに必要な項目だけをコピーするので、
// username / ip_addr_decrypted / user_agent_decrypted などの個人情報は
// 新しいオブジェクトに一切入りません。元の巨大なデータは関数を抜けると
// どこからも参照されなくなり、ブラウザのメモリ掃除（GC）で消えます。
// =============================================================

// 日本時間 = UTC + 9時間。日本には夏時間が無いので、固定で足すだけで正確に変換できる。
// （Intl.DateTimeFormat で1件ずつ変換すると、数十万件では数秒かかるため、この方法を使う）
const JST_OFFSET_MS = 9 * 60 * 60 * 1000;

/**
 * 複数ファイルを読み込み、前処理済みの record 配列を返す。
 * @param {File[]} files       選択・ドロップされたファイル
 * @param {Set<string>} seenNames  読み込み済みファイル名（同じファイルの二重読み込み防止）
 * @param {Set<string>} seenKeys   読み込み済みレコードのキー（重複レコードの除外用）
 * @param {(i: number, n: number, name: string) => Promise<void>} [onProgress]
 *        1ファイル読むごとに呼ばれる。画面に「3/5 読み込み中」と出すために使う
 * @returns {Promise<{records: object[], reports: object[]}>}
 */
export async function parseFiles(files, seenNames, seenKeys, onProgress) {
  const records = [];
  const reports = []; // ファイルごとの結果（画面表示用）

  for (const [i, file] of files.entries()) {
    // JSON.parse の最中は画面が止まるので、その前に表示を更新する時間をもらう
    if (onProgress) await onProgress(i + 1, files.length, file.name);

    const report = { name: file.name, ok: false, message: '', added: 0, invalid: 0, duplicate: 0, other: 0 };
    reports.push(report);

    if (seenNames.has(file.name)) {
      report.message = '読み込み済みのためスキップしました';
      continue;
    }

    // --- 1. テキストとして読み、JSONとして解釈する ---
    let data;
    try {
      const text = await file.text();
      data = JSON.parse(text);
    } catch (e) {
      report.message = 'JSONとして読み込めませんでした（ファイルが壊れているか、JSONではありません）';
      continue;
    }

    // --- 2. 形式チェック：「再生1回 = 1オブジェクト」の配列か？ ---
    if (!Array.isArray(data)) {
      report.message = 'Spotifyの再生履歴の形式ではありません（配列ではありません）';
      continue;
    }

    // ファイル名に "Video" が含まれていれば動画の履歴ファイル
    const isVideoFile = /video/i.test(file.name);

    // --- 3. 1件ずつ前処理 ---
    for (const raw of data) {
      const rec = normalize(raw, isVideoFile);
      if (rec === null) { report.invalid++; continue; }

      // 同じ再生が2回入らないように「終了時刻|再生ms|URI」で重複チェック
      const key = recordKey(rec);
      if (seenKeys.has(key)) { report.duplicate++; continue; }
      seenKeys.add(key);

      if (rec.kind === 'other') report.other++; // オーディオブック等。件数だけ数える

      records.push(rec);
      report.added++;
    }

    if (report.added === 0 && report.duplicate === 0) {
      report.message = '再生履歴のデータが見つかりませんでした（形式が違う可能性があります）';
      continue;
    }

    report.ok = true;
    seenNames.add(file.name);
    // data はここで参照が切れ、個人情報を含む元データはメモリから解放される
  }

  return { records, reports };
}

/**
 * 生の1件を、集計用の軽いオブジェクトに変換する。
 * 形式がおかしい場合は null を返す。
 */
function normalize(raw, isVideoFile) {
  if (raw === null || typeof raw !== 'object') return null;

  // ts は「再生が終了した時刻」（UTC）。例 "2024-05-01T13:30:30Z"
  const endMs = Date.parse(raw.ts);
  const ms = Number(raw.ms_played);
  if (typeof raw.ts !== 'string' || Number.isNaN(endMs)) return null;
  if (!Number.isFinite(ms) || ms < 0) return null;

  // --- 種別の判定（楽曲 / ポッドキャスト / 動画 / その他） ---
  const trackUri = raw.spotify_track_uri || null;
  const episodeUri = raw.spotify_episode_uri || null;
  let kind;
  if (isVideoFile) kind = 'video';
  else if (trackUri || raw.master_metadata_track_name) kind = 'music';
  else if (episodeUri || raw.episode_name) kind = 'podcast';
  else kind = 'other';

  return {
    endMs,                       // 終了時刻（UTCのミリ秒。並べ替え・重複チェック用）
    ...timeFields(endMs, ms),    // y, mo, date, hour, dow（日本時間）
    ms,                          // 再生時間（ミリ秒）
    kind,
    // 楽曲の情報
    track: raw.master_metadata_track_name || null,
    artist: raw.master_metadata_album_artist_name || null,
    album: raw.master_metadata_album_album_name || null,
    trackId: uriToId(trackUri),  // "spotify:track:xxxx" → "xxxx"
    // ポッドキャスト・動画の情報
    show: raw.episode_show_name || null,
    episode: raw.episode_name || null,
    episodeId: uriToId(episodeUri),
    // 行動の情報
    platform: groupPlatform(raw.platform),
    reasonEnd: raw.reason_end || '不明',
    reasonStart: raw.reason_start || null, // 再生が始まった理由（null = 記録なし）。「再生の始まり方」に使う
    shuffle: raw.shuffle === true ? true : raw.shuffle === false ? false : null, // null = 記録なし
    // スキップ：skipped が true、または「次へ」ボタンで終了したもの
    skipped: raw.skipped === true || raw.reason_end === 'fwdbtn',
  };
  // ※ username / ip_addr_decrypted / user_agent_decrypted はコピーしていない
}

/**
 * 終了時刻と再生時間から、日本時間の年・月・日付・開始時刻の「時」・曜日を出す
 * （保存したデータを読み戻すときにも使うので export している：storage.js）
 */
export function timeFields(endMs, ms) {
  // 「終了時刻」：日付の集計（期間フィルター・月別・年別）に使う
  const end = new Date(endMs + JST_OFFSET_MS);
  const y = end.getUTCFullYear();
  const mo = end.getUTCMonth() + 1;
  const d = end.getUTCDate();
  // 「開始時刻」= 終了時刻 − 再生時間：ヒートマップ（何時に聴き始めたか）に使う
  const start = new Date(endMs - ms + JST_OFFSET_MS);
  return {
    y, mo,                          // 年・月
    date: y * 10000 + mo * 100 + d, // 20240501 のような数値。期間の比較が速い
    hour: start.getUTCHours(),      // 開始時刻の「時」（0〜23）
    dow: start.getUTCDay(),         // 開始時刻の曜日（0=日〜6=土）
  };
}

/** 重複チェック用のキー「終了時刻|再生ms|曲やエピソードのID」（保存データを読み戻したときも同じキーを作る） */
export function recordKey(rec) {
  return rec.endMs + '|' + rec.ms + '|' + (rec.trackId || rec.episodeId || '');
}

/** "spotify:track:6rqhFgbbKwnb9MLmUQDhG6" → "6rqhFgbbKwnb9MLmUQDhG6" */
function uriToId(uri) {
  if (typeof uri !== 'string') return null;
  const parts = uri.split(':');
  return parts.length >= 3 ? parts[2] : null;
}

/**
 * platform の値は "Android OS 9 API 28 (samsung, SM-G960F)" のように細かいので、
 * グラフで見やすいよう大まかなグループにまとめる。
 * （判定の順番に意味がある：例 "web_player windows 10" は Windows より先に Web と判定したい）
 */
function groupPlatform(p) {
  if (typeof p !== 'string' || p === '') return '不明';
  const s = p.toLowerCase();
  if (s.includes('android')) return 'Android';
  if (s.includes('ios') || s.includes('iphone') || s.includes('ipad')) return 'iOS';
  if (s.includes('web_player') || s.includes('web player')) return 'Webプレイヤー';
  if (s.includes('windows')) return 'Windows';
  if (s.includes('os x') || s.includes('osx') || s.includes('macos') || s.includes('mac')) return 'macOS';
  if (s.includes('linux')) return 'Linux';
  if (s.includes('cast')) return 'キャスト';
  if (s.includes('playstation') || s.includes('ps4') || s.includes('ps5') || s.includes('xbox')) return 'ゲーム機';
  if (s.includes('tv')) return 'テレビ';
  return 'その他';
}
