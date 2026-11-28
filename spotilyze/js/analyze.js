// =============================================================
// analyze.js : 集計ロジック
// -------------------------------------------------------------
// 画面（DOM）には一切触らず、「record配列 → 集計結果オブジェクト」を作るだけ。
// 全レコードを1回のループでなめて、必要な指標をまとめて計算する。
// 期間フィルター・しきい値を変えたときだけ呼ばれ、結果は描画側で使い回す。
// =============================================================

// reason_end（再生が終わった理由）の日本語ラベル
const REASON_LABEL = {
  trackdone: '最後まで再生',
  fwdbtn: '次へボタン',
  backbtn: '戻るボタン',
  endplay: '再生を終了',
  clickrow: '別の曲を選択',
  playbtn: '再生ボタン',
  remote: '別の端末から操作',
  logout: 'ログアウト',
  trackerror: '再生エラー',
  'unexpected-exit': 'アプリの予期しない終了',
  'unexpected-exit-while-paused': '一時停止中にアプリ終了',
};

/**
 * @param {object[]} records  parser.js が作った record の配列
 * @param {object} opts
 * @param {number} opts.thresholdMs  「1再生」とみなす最低再生時間（ミリ秒）
 * @param {number|null} opts.from    期間の開始日（20240101 形式。null なら制限なし）
 * @param {number|null} opts.to      期間の終了日（同上）
 * @param {string|null} [opts.artist] アーティスト絞り込み（null なら全員）
 * @param {{name: string, artist: string}|null} [opts.album] アルバムの絞り込み（null なら全アルバム）
 * @param {string|null} [opts.trackId] 曲の絞り込み（spotify_track_uri の ID。null なら全曲）
 * ※ アーティスト・アルバム・曲は同時に指定できる（例：アーティスト → その中の曲、の段階的な絞り込み）
 */
export function aggregate(records, opts) {
  const { thresholdMs } = opts;
  const artistFilter = opts.artist ?? null;
  const albumFilter = opts.album ?? null;
  const albumFilterKey = albumFilter ? (albumFilter.artist || '') + '\u0000' + albumFilter.name : null;
  const trackFilter = opts.trackId ?? null;
  const trackAll = new Map(); // 曲の絞り込み中だけ使う：全曲の回数（「何位か」を出すため）
  const albumAll = new Map(); // アルバムの絞り込み中だけ使う：全アルバムの回数（同上）
  let periodTotalMs = 0; // 期間内の全再生時間（絞り込み前）。「全体の何%」の計算用
  // 制限なしのときは、どんな日付も通る値にしておく（ループ内の if を1つで済ませるため）
  const from = opts.from ?? 0;
  const to = opts.to ?? 99999999;

  // ---- サマリー ----
  const byKind = {
    music:   { ms: 0, plays: 0 },
    podcast: { ms: 0, plays: 0 },
    video:   { ms: 0, plays: 0 },
  };
  let totalMs = 0;    // 総再生時間：30秒未満の再生も含めて全部足す
  let plays = 0;      // 総再生回数：しきい値以上の再生だけ数える
  let otherCount = 0; // 種別を判定できなかった件数（オーディオブック等）
  let firstDate = Infinity, lastDate = -Infinity;
  let uniqueTracks = 0, uniqueArtists = 0;

  // ---- ランキング ----
  // Map は「キー → 値」の辞書で、数十万件でも速い。
  // ここでは並べ替えず、合計だけ貯める（並べ替えは表示のときに行う）
  const trackMap = new Map();   // trackId → { name, artist, album, id, plays, ms }
  const artistMap = new Map();  // アーティスト名 → { name, plays, ms }
  const albumMap = new Map();   // "アーティスト\u0000アルバム" → { name, artist, plays, ms }
  const showMap = new Map();    // 番組名 → { name, plays, ms, episodes:Set, video }

  // ---- 時系列 ----
  // 202405（月）や 2024（年）→ { music, podcast, video（ミリ秒）, plays（種別ごとの回数）, artists（Set）, newTracks }
  const monthMap = new Map();
  const yearMap = new Map();
  // 曲ごとの「初めて再生した記録」。期間に関係なくデータ全体から探す（＝本当に出会った月がわかる）
  const trackFirst = new Map(); // trackId → record
  // 年ごとの合計（期間・絞り込みに関係なくデータ全体）。年まとめの「前年比」に使う
  const allYearMap = new Map();
  const dayMap = new Map();     // 20240501 → その日の再生時間（ミリ秒）。「いちばん聴いた日」・カレンダー用

  // ---- 最近聴かなくなった曲：期間に関係なくデータ全体で、曲ごとの合計と「最後に聴いた日」を持つ ----
  const trackLife = new Map();  // trackId → { id, name, artist, album, plays, ms, last }
  let dataLastDate = 0;         // データ全体の最後の日（これを「今」とみなす）
  let dataFirstDate = Infinity; // データ全体の最初の日

  // ---- 順位の移り変わり：年 → (アーティスト名 → { plays, ms })。絞り込みなしのときだけ数える ----
  const noFilter = artistFilter === null && albumFilter === null && trackFilter === null;
  const yearArtist = new Map();

  // ---- 国・地域：国コード → { ms, plays, first, last, tracks: Map(trackId → 曲) } ----
  const countryMap = new Map();

  // ---- 習慣：曜日×時間帯（7×24マス）の再生時間 ----
  // 普通の配列より速い「型付き配列」。index = 曜日 * 24 + 時
  const heat = new Float64Array(7 * 24);

  // ---- 行動（スキップ・シャッフル・終了理由は楽曲のみで数える） ----
  let musicCount = 0, skippedCount = 0, shuffleKnown = 0, shuffleOn = 0;
  const reasonMap = new Map();   // reason_end → 件数
  const platformMap = new Map(); // プラットフォーム → 再生時間（全種別）

  for (const r of records) {
    const counted = r.ms >= thresholdMs; // しきい値以上なら「1再生」
    const p = counted ? 1 : 0;

    // 「新しく聴き始めた曲」用：期間フィルターより前に見るので、選んだ期間の外の再生も比べられる
    // （履歴ファイルは日付順とは限らないので、いちばん早い日付を探す）
    if (counted && r.kind === 'music' && r.trackId) {
      const f = trackFirst.get(r.trackId);
      if (f === undefined || r.date < f.date) trackFirst.set(r.trackId, r);
    }
    if (r.kind !== 'other') {
      addTimeline(timelineEntry(allYearMap, r.y), r, counted);
      if (r.date > dataLastDate) dataLastDate = r.date;
      if (r.date < dataFirstDate) dataFirstDate = r.date;
    }
    // 最近聴かなくなった曲：アーティスト・アルバムの絞り込みには合わせる（期間は見ない）
    if (counted && r.kind === 'music' && r.trackId &&
        (artistFilter === null || r.artist === artistFilter) &&
        (albumFilter === null || (r.album === albumFilter.name && r.artist === albumFilter.artist))) {
      let t = trackLife.get(r.trackId);
      if (!t) { t = { id: r.trackId, name: r.track, artist: r.artist, album: r.album, plays: 0, ms: 0, last: 0 }; trackLife.set(r.trackId, t); }
      t.plays++; t.ms += r.ms;
      if (r.date > t.last) t.last = r.date;
    }

    if (r.date < from || r.date > to) continue; // 期間フィルター
    if (r.kind === 'other') { otherCount++; continue; }

    // アーティストランキングは、絞り込み中でも「全員の中で何位か」を出すため、絞り込みより前に数える
    periodTotalMs += r.ms;
    if (r.kind === 'music' && r.artist) {
      let a = artistMap.get(r.artist);
      if (!a) { a = { name: r.artist, plays: 0, ms: 0 }; artistMap.set(r.artist, a); }
      if (a.plays === 0 && p) uniqueArtists++;
      a.plays += p; a.ms += r.ms;
    }

    if (trackFilter !== null && r.kind === 'music' && r.trackId) {
      let t = trackAll.get(r.trackId);
      if (!t) { t = { id: r.trackId, name: r.track, artist: r.artist, album: r.album, plays: 0, ms: 0 }; trackAll.set(r.trackId, t); }
      t.plays += p; t.ms += r.ms;
    }

    if (albumFilter !== null && r.kind === 'music' && r.album) {
      const key = (r.artist || '') + '\u0000' + r.album;
      let a = albumAll.get(key);
      if (!a) { a = { key, plays: 0, ms: 0 }; albumAll.set(key, a); }
      a.plays += p; a.ms += r.ms;
    }

    // 絞り込み：条件に合わない再生は、ここから先の集計に入れない（指定された条件はすべて満たす必要がある）
    if (artistFilter !== null && (r.kind !== 'music' || r.artist !== artistFilter)) continue;
    if (albumFilter !== null && (r.kind !== 'music' || r.album !== albumFilter.name || r.artist !== albumFilter.artist)) continue;
    if (trackFilter !== null && r.trackId !== trackFilter) continue;

    totalMs += r.ms;
    byKind[r.kind].ms += r.ms;
    if (r.date < firstDate) firstDate = r.date;
    if (r.date > lastDate) lastDate = r.date;
    if (counted) { plays++; byKind[r.kind].plays++; }

    // 時系列：時間はしきい値に関係なく全部足し、回数・アーティスト数は「1再生」だけ数える
    addTimeline(timelineEntry(monthMap, r.y * 100 + r.mo), r, counted);
    addTimeline(timelineEntry(yearMap, r.y), r, counted);
    // ヒートマップ・プラットフォームは「時間」なので、しきい値に関係なく全部足す
    heat[r.dow * 24 + r.hour] += r.ms;
    dayMap.set(r.date, (dayMap.get(r.date) || 0) + r.ms);
    platformMap.set(r.platform, (platformMap.get(r.platform) || 0) + r.ms);
    if (r.country) {
      let c = countryMap.get(r.country);
      if (!c) { c = { code: r.country, ms: 0, plays: 0, first: r.date, last: r.date, tracks: new Map() }; countryMap.set(r.country, c); }
      c.ms += r.ms; c.plays += p;
      if (r.date < c.first) c.first = r.date;
      if (r.date > c.last) c.last = r.date;
      if (r.kind === 'music' && r.trackId) {
        let t = c.tracks.get(r.trackId);
        if (!t) { t = { id: r.trackId, name: r.track, artist: r.artist, album: r.album, plays: 0, ms: 0 }; c.tracks.set(r.trackId, t); }
        t.plays += p; t.ms += r.ms;
      }
    }

    // --- ポッドキャスト・動画の番組 ---
    if (r.kind !== 'music') {
      if (r.show) {
        let s = showMap.get(r.show);
        if (!s) { s = { name: r.show, plays: 0, ms: 0, episodes: new Set(), video: false, episodeId: null }; showMap.set(r.show, s); }
        if (!s.episodeId && r.episodeId) s.episodeId = r.episodeId; // 番組の画像を取るための代表エピソード
        s.plays += p; s.ms += r.ms;
        if (r.episode) s.episodes.add(r.episode);
        if (r.kind === 'video') s.video = true;
      }
      continue;
    }

    // --- ここから楽曲のみ ---
    musicCount++;
    if (r.skipped) skippedCount++;
    if (r.shuffle !== null) { shuffleKnown++; if (r.shuffle) shuffleOn++; }
    reasonMap.set(r.reasonEnd, (reasonMap.get(r.reasonEnd) || 0) + 1);
    if (noFilter && r.artist) {
      let ya = yearArtist.get(r.y);
      if (!ya) { ya = new Map(); yearArtist.set(r.y, ya); }
      let a = ya.get(r.artist);
      if (!a) { a = { plays: 0, ms: 0 }; ya.set(r.artist, a); }
      a.plays += p; a.ms += r.ms;
    }

    if (r.trackId) {
      let t = trackMap.get(r.trackId);
      if (!t) {
        t = { id: r.trackId, name: r.track, artist: r.artist, album: r.album, plays: 0, ms: 0 };
        trackMap.set(r.trackId, t);
      }
      if (t.plays === 0 && p) uniqueTracks++; // 初めて「再生」として数えられた曲
      t.plays += p; t.ms += r.ms;
    }
    if (r.album) {
      // 同じ名前のアルバム（例「Greatest Hits」）を別物として扱うため、アーティスト名と組み合わせる
      const key = (r.artist || '') + '\u0000' + r.album;
      let al = albumMap.get(key);
      if (!al) { al = { name: r.album, artist: r.artist, plays: 0, ms: 0, trackId: null }; albumMap.set(key, al); }
      if (!al.trackId && r.trackId) al.trackId = r.trackId; // アルバムのジャケ写は、収録曲のジャケ写で取る
      al.plays += p; al.ms += r.ms;
    }
  }

  const hasData = firstDate !== Infinity;

  // 「新しく聴き始めた曲」：初めて再生した日が期間内で、絞り込みの条件にも合う曲を、その月・年に1つ数える
  // あわせて「この期間に出会った曲」（初めて再生した日が期間内の曲）の一覧も作る
  const discoveries = [];
  for (const r of trackFirst.values()) {
    timelineEntry(allYearMap, r.y).newTracks++; // 年ごとの合計は、期間・絞り込みに関係なく数える
    if (r.date < from || r.date > to) continue;
    if (artistFilter !== null && r.artist !== artistFilter) continue;
    if (albumFilter !== null && (r.album !== albumFilter.name || r.artist !== albumFilter.artist)) continue;
    if (trackFilter !== null && r.trackId !== trackFilter) continue;
    timelineEntry(monthMap, r.y * 100 + r.mo).newTracks++;
    timelineEntry(yearMap, r.y).newTracks++;
    const t = trackMap.get(r.trackId);
    if (t) discoveries.push({ ...t, firstDate: r.date });
  }

  // いちばん聴いた日・月（再生時間で比べる）
  let bestDay = null;
  for (const [date, ms] of dayMap) if (!bestDay || ms > bestDay.ms) bestDay = { date, ms };
  let bestMonth = null;
  for (const [ym, v] of monthMap) {
    const ms = v.music + v.podcast + v.video;
    if (!bestMonth || ms > bestMonth.ms) bestMonth = { y: Math.floor(ym / 100), m: ym % 100, ms };
  }
  const yearTotals = new Map();
  for (const [y, v] of allYearMap) yearTotals.set(y, toRow(String(y), v));

  // アーティストの画像の代わりに使う「その人のいちばん聴いた曲」を決める
  // （履歴データにはアーティストIDが無く、写真を直接取れないため）
  const bestTrack = new Map(); // アーティスト名 → 曲
  for (const t of trackMap.values()) {
    const b = bestTrack.get(t.artist);
    if (!b || t.plays > b.plays || (t.plays === b.plays && t.ms > b.ms)) bestTrack.set(t.artist, t);
  }
  for (const a of artistMap.values()) {
    const b = bestTrack.get(a.name);
    a.trackId = b?.id ?? null;
    a.topTrack = b?.name ?? null; // 年まとめで「いちばん聴いた曲」として名前の下に出す
  }

  // 絞り込み中のアーティストの「全体の中での位置づけ」
  let artistFocus = null;
  if (artistFilter !== null) {
    const me = artistMap.get(artistFilter);
    const ranked = topN([...artistMap.values()], 'plays', Infinity);
    const idx = me ? ranked.indexOf(me) : -1;
    artistFocus = {
      name: artistFilter,
      rank: idx >= 0 ? idx + 1 : null,   // 再生回数での順位（この期間）
      totalArtists: ranked.length,
      share: periodTotalMs > 0 ? totalMs / periodTotalMs : 0, // 総再生時間に占める割合
      trackId: bestTrack.get(artistFilter)?.id ?? null,       // 写真の代わりに使う曲
    };
    uniqueArtists = me && me.plays > 0 ? 1 : 0;
  }

  // 絞り込み中の曲の「全体の中での位置づけ」
  let trackFocus = null;
  if (trackFilter !== null) {
    const me = trackAll.get(trackFilter);
    const ranked = topN([...trackAll.values()], 'plays', Infinity);
    const idx = me ? ranked.indexOf(me) : -1;
    trackFocus = {
      id: trackFilter,
      name: me?.name ?? null,
      artist: me?.artist ?? null,
      album: me?.album ?? null,
      rank: idx >= 0 ? idx + 1 : null,
      totalTracks: ranked.length,
      share: periodTotalMs > 0 ? totalMs / periodTotalMs : 0,
    };
    uniqueArtists = me && me.plays > 0 ? 1 : 0;
  }

  // 絞り込み中のアルバムの「全体の中での位置づけ」
  let albumFocus = null;
  if (albumFilter !== null) {
    const me = albumAll.get(albumFilterKey);
    const ranked = topN([...albumAll.values()], 'plays', Infinity);
    const idx = me ? ranked.indexOf(me) : -1;
    albumFocus = {
      name: albumFilter.name,
      artist: albumFilter.artist,
      rank: idx >= 0 ? idx + 1 : null,
      totalAlbums: ranked.length,
      share: periodTotalMs > 0 ? totalMs / periodTotalMs : 0,
      trackId: albumMap.get(albumFilterKey)?.trackId ?? null, // ジャケ写を取るための収録曲
    };
    uniqueArtists = me && me.plays > 0 ? 1 : 0;
  }

  // ---- 最近聴かなくなった曲：最後に聴いた日が「今」の半年（182日）以上前で、3回以上聴いた曲を回数の多い順に ----
  const forgottenCutoff = dataLastDate ? addDays(dataLastDate, -FORGOTTEN_DAYS) : 0;
  const forgotten = {
    cutoff: forgottenCutoff,
    // データが半年ぶん以上ないと「昔」が無いので、判定できない
    enoughData: hasData && dataLastDate > 0 && dataFirstDate <= forgottenCutoff,
    tracks: topN([...trackLife.values()].filter(t => t.last < forgottenCutoff && t.plays >= FORGOTTEN_MIN_PLAYS), 'plays', 10),
  };

  // ---- 順位の移り変わり：この期間の上位5組の、年ごとの順位（21位以下は「圏外」= null） ----
  let artistYears = null;
  if (noFilter && hasData) {
    const years = [];
    for (let y = splitDate(firstDate).y; y <= splitDate(lastDate).y; y++) years.push(y);
    const top = topN([...artistMap.values()], 'plays', 5);
    // 年ごとに全アーティストを並べて「名前 → 順位」の表を作る
    const rankOf = years.map(y => {
      const list = [...(yearArtist.get(y) || new Map()).entries()]
        .filter(([, v]) => v.plays > 0)
        .sort((a, b) => (b[1].plays - a[1].plays) || (b[1].ms - a[1].ms));
      const m = new Map();
      list.forEach(([name], i) => m.set(name, i + 1));
      return m;
    });
    artistYears = {
      years,
      maxRank: BUMP_MAX_RANK,
      series: top.map(a => ({
        name: a.name,
        trackId: a.trackId ?? null,
        ranks: rankOf.map(m => { const rk = m.get(a.name); return rk && rk <= BUMP_MAX_RANK ? rk : null; }),
      })),
    };
  }

  // ---- 国・地域：再生時間の多い順。各国でよく聴いた曲の上位3曲も付ける ----
  const countries = [...countryMap.values()]
    .sort((a, b) => b.ms - a.ms)
    .map(c => ({ code: c.code, ms: c.ms, plays: c.plays, first: c.first, last: c.last, topTracks: topN([...c.tracks.values()], 'plays', 3) }));

  return {
    artistFocus,
    albumFocus,
    trackFocus,
    summary: {
      totalMs,
      plays,
      byKind,
      uniqueTracks,
      uniqueArtists,
      firstDate: hasData ? firstDate : null,
      lastDate: hasData ? lastDate : null,
      otherCount,
    },
    rankings: {
      tracks: [...trackMap.values()],
      artists: [...artistMap.values()],
      albums: [...albumMap.values()],
      // Set は表示に要らないので、エピソード数（数値）に変えて返す
      shows: [...showMap.values()].map(s => ({ name: s.name, plays: s.plays, ms: s.ms, episodes: s.episodes.size, video: s.video, episodeId: s.episodeId })),
    },
    timeline: {
      monthly: hasData ? fillMonths(monthMap, firstDate, lastDate) : [],
      yearly: hasData ? fillYears(yearMap, firstDate, lastDate) : [],
    },
    // 年まとめ用
    discoveries,  // この期間に初めて聴いた曲（並べ替えは表示のときに topN で行う）
    peaks: { day: bestDay, month: bestMonth },
    days: dayMap,  // 日付 → その日の再生時間（カレンダー用。期間・絞り込みに合わせたもの）
    forgotten,
    artistYears,   // 絞り込み中は null
    countries,
    yearTotals,   // 年 → 1年ぶんの合計（データ全体。絞り込みなし）
    heatmap: heat,
    behavior: {
      musicCount,
      skippedCount,
      shuffleKnown,
      shuffleOn,
      // 件数の多い順に並べ、日本語ラベルを付ける
      reasons: [...reasonMap.entries()]
        .map(([key, count]) => ({ key, label: REASON_LABEL[key] || key, count }))
        .sort((a, b) => b.count - a.count),
      platforms: [...platformMap.entries()]
        .map(([name, ms]) => ({ name, ms }))
        .sort((a, b) => b.ms - a.ms),
    },
  };
}

// 「最近聴かなくなった曲」の条件：最後に聴いてから182日（約半年）以上、3回以上聴いた曲
const FORGOTTEN_DAYS = 182;
const FORGOTTEN_MIN_PLAYS = 3;
// 「順位の移り変わり」で順位を出す範囲（これより下の年は「圏外」として線を途切れさせる）
const BUMP_MAX_RANK = 20;

/** 20240501 の n 日後（n がマイナスなら n 日前）の日付を、同じ形式で返す */
export function addDays(num, n) {
  const { y, m, d } = splitDate(num);
  const t = new Date(Date.UTC(y, m - 1, d + n));
  return t.getUTCFullYear() * 10000 + (t.getUTCMonth() + 1) * 100 + t.getUTCDate();
}

/** 時系列の1か月（1年）ぶんの入れ物を取り出す。まだ無ければ 0 で作る */
function timelineEntry(map, key) {
  let v = map.get(key);
  if (!v) {
    v = { music: 0, podcast: 0, video: 0, plays: { music: 0, podcast: 0, video: 0 }, artists: new Set(), newTracks: 0 };
    map.set(key, v);
  }
  return v;
}

/** 1件の再生を、時系列の入れ物に足す */
function addTimeline(v, r, counted) {
  v[r.kind] += r.ms;
  if (!counted) return;
  v.plays[r.kind]++;
  // Set は同じ値を1回しか持たないので、何回聴いても1組として数えられる
  if (r.kind === 'music' && r.artist) v.artists.add(r.artist);
}

/** 入れ物を、グラフ用の行に変える（Set は表示に要らないので、人数＝数値にする） */
function toRow(label, v) {
  if (!v) return { label, music: 0, podcast: 0, video: 0, plays: { music: 0, podcast: 0, video: 0 }, artists: 0, newTracks: 0 };
  return { label, music: v.music, podcast: v.podcast, video: v.video, plays: v.plays, artists: v.artists.size, newTracks: v.newTracks };
}

/**
 * 月別データを配列にする。1曲も聴かなかった月も 0 として入れる
 * （抜けがあるとグラフの横軸が詰まって、推移が読み取りにくくなるため）
 * @returns {{label: string, music: number, podcast: number, video: number,
 *            plays: {music: number, podcast: number, video: number}, artists: number, newTracks: number}[]}
 */
function fillMonths(map, firstDate, lastDate) {
  const s = splitDate(firstDate), e = splitDate(lastDate);
  const out = [];
  for (let y = s.y, m = s.m; y < e.y || (y === e.y && m <= e.m); ) {
    out.push(toRow(`${y}/${String(m).padStart(2, '0')}`, map.get(y * 100 + m)));
    if (++m > 12) { m = 1; y++; }
  }
  return out;
}

function fillYears(map, firstDate, lastDate) {
  const out = [];
  for (let y = splitDate(firstDate).y; y <= splitDate(lastDate).y; y++) {
    out.push(toRow(String(y), map.get(y)));
  }
  return out;
}

/**
 * ランキングを並べ替えて上位 n 件を返す（表示のたびに呼ぶ。集計はやり直さない）
 * @param {object[]} items  rankings.tracks など
 * @param {'plays'|'ms'} metric  回数順 or 時間順
 */
export function topN(items, metric, n) {
  const other = metric === 'plays' ? 'ms' : 'plays'; // 同点のときはもう一方で比べる
  return items
    .filter(x => x[metric] > 0)
    .sort((a, b) => (b[metric] - a[metric]) || (b[other] - a[other]))
    .slice(0, n);
}

/**
 * 絞り込み候補にするアーティストの一覧と、各アーティストを初めて聴いた日を作る（読み込み時に1回だけ）
 * あわせて、各曲を初めて聴いた日も作る（曲の絞り込みの見出しカード用）
 * （アルバムの初めて聴いた日のキーは "アーティスト\u0000アルバム"）
 * @returns {{names: string[], firstListen: Map<string, number>, trackFirstListen: Map<string, number>, albumFirstListen: Map<string, number>}}
 *          names は再生時間の多い順
 */
export function artistIndex(records) {
  const ms = new Map(), first = new Map(), trackFirst = new Map(), albumFirst = new Map();
  for (const r of records) {
    if (r.kind !== 'music') continue;
    if (r.trackId) {
      const tf = trackFirst.get(r.trackId);
      if (tf === undefined || r.date < tf) trackFirst.set(r.trackId, r.date);
    }
    if (r.album) {
      const key = (r.artist || '') + '\u0000' + r.album;
      const af = albumFirst.get(key);
      if (af === undefined || r.date < af) albumFirst.set(key, r.date);
    }
    if (!r.artist) continue;
    ms.set(r.artist, (ms.get(r.artist) || 0) + r.ms);
    const f = first.get(r.artist);
    if (f === undefined || r.date < f) first.set(r.artist, r.date);
  }
  const names = [...ms.keys()].sort((a, b) => ms.get(b) - ms.get(a));
  return { names, firstListen: first, trackFirstListen: trackFirst, albumFirstListen: albumFirst };
}

/**
 * 同じ曲なのに曲IDが2つ以上あるものを、1つのIDにそろえる（読み込むたびに全レコードに対して1回呼ぶ）
 * -------------------------------------------------------------
 * Spotify では、アルバムの再発売・リマスター・配信元の変更などで、同じ曲に新しいIDが付くことがある。
 * IDごとに数えると「ある時期まではID①、その後はID②」に分かれて、ランキングに同じ曲が2回出てしまう。
 * そこで「アーティスト名と曲名が同じなら同じ曲」とみなし、いちばん最近再生したほうのIDにそろえる
 * （新しいIDのほうが、今の Spotify でジャケ写や「Spotify で開く」がちゃんと使えるため）。
 * @returns {number} IDを付け替えたレコードの件数
 */
export function unifyTrackIds(records) {
  const latest = new Map(); // "アーティスト\u0000曲名" → { id, endMs }
  for (const r of records) {
    if (r.kind !== 'music' || !r.trackId || !r.track) continue;
    const key = (r.artist || '') + '\u0000' + r.track;
    const b = latest.get(key);
    if (!b || r.endMs > b.endMs) latest.set(key, { id: r.trackId, endMs: r.endMs });
  }
  let changed = 0;
  for (const r of records) {
    if (r.kind !== 'music' || !r.trackId || !r.track) continue;
    const id = latest.get((r.artist || '') + '\u0000' + r.track).id;
    if (r.trackId !== id) { r.trackId = id; changed++; }
  }
  return changed;
}

/** 全レコードの最初と最後の日付（期間フィルターの選択範囲に使う） */
export function dateBounds(records) {
  let min = Infinity, max = -Infinity;
  const years = new Set();
  for (const r of records) {
    if (r.kind === 'other') continue;
    if (r.date < min) min = r.date;
    if (r.date > max) max = r.date;
    years.add(r.y);
  }
  return { min, max, years: [...years].sort((a, b) => b - a) }; // 年は新しい順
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

/** 20240501 ⇔ "2024-05-01"（<input type="date"> の値の形式） */
export function dateToInput(num) {
  const { y, m, d } = splitDate(num);
  return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}
export function inputToDate(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(str);
  return m ? Number(m[1] + m[2] + m[3]) : null;
}
