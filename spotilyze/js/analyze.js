// =============================================================
// analyze.js : 集計ロジック
// -------------------------------------------------------------
// 画面（DOM）には一切触らず、「record配列 → 集計結果オブジェクト」を作るだけ。
// 全レコードを1回のループでなめて、必要な指標をまとめて計算する。
// フィルターやしきい値を変えたときだけ呼ばれ、結果は描画側で使い回す。
// （段階3・4で、ランキング・時系列・ヒートマップ等をこのループに追加していく）
// =============================================================

/**
 * @param {object[]} records  parser.js が作った record の配列
 * @param {object} opts
 * @param {number} opts.thresholdMs  「1再生」とみなす最低再生時間（ミリ秒）
 */
export function aggregate(records, opts) {
  const { thresholdMs } = opts;

  // 種別ごとの合計
  const byKind = {
    music:   { ms: 0, plays: 0 },
    podcast: { ms: 0, plays: 0 },
    video:   { ms: 0, plays: 0 },
  };
  let totalMs = 0;    // 総再生時間：30秒未満の再生も含めて全部足す
  let plays = 0;      // 総再生回数：しきい値以上の再生だけ数える
  let otherCount = 0; // 種別を判定できなかった件数（オーディオブック等）
  let firstDate = Infinity, lastDate = -Infinity;
  const tracks = new Set();   // ユニーク曲（spotify_track_uri で区別）
  const artists = new Set();  // ユニークアーティスト

  for (const r of records) {
    if (r.kind === 'other') { otherCount++; continue; }

    totalMs += r.ms;
    byKind[r.kind].ms += r.ms;
    if (r.date < firstDate) firstDate = r.date;
    if (r.date > lastDate) lastDate = r.date;

    // しきい値未満は「再生」として数えない（＝ちょっと聴いて飛ばした曲は曲数にも入れない）
    if (r.ms < thresholdMs) continue;
    plays++;
    byKind[r.kind].plays++;
    if (r.kind === 'music') {
      if (r.trackId) tracks.add(r.trackId);
      if (r.artist) artists.add(r.artist);
    }
  }

  const hasData = firstDate !== Infinity;
  return {
    summary: {
      totalMs,
      plays,
      byKind,
      uniqueTracks: tracks.size,
      uniqueArtists: artists.size,
      firstDate: hasData ? firstDate : null,
      lastDate: hasData ? lastDate : null,
      otherCount,
    },
  };
}

/** 20240501 → { y: 2024, m: 5, d: 1 } */
export function splitDate(num) {
  return { y: Math.floor(num / 10000), m: Math.floor(num / 100) % 100, d: num % 100 };
}

/** 2つの日付（20240501形式）の間の日数（両端を含む） */
export function daysBetween(a, b) {
  const A = splitDate(a), B = splitDate(b);
  const msA = Date.UTC(A.y, A.m - 1, A.d);
  const msB = Date.UTC(B.y, B.m - 1, B.d);
  return Math.round((msB - msA) / 86400000) + 1;
}
