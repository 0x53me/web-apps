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

  // ---- 時系列 ----
  // 202405（月）や 2024（年）→ { music, podcast, video（ミリ秒）, plays（種別ごとの回数）, artists（Set）, newTracks }
  const monthMap = new Map();
  const yearMap = new Map();
  // 曲ごとの「初めて再生した記録」。期間に関係なくデータ全体から探す（＝本当に出会った月がわかる）
  const trackFirst = new Map(); // trackId → record
  // 年ごとの合計（期間・絞り込みに関係なくデータ全体）。年まとめの「前年比」に使う
  const allYearMap = new Map();
  const dayMap = new Map();     // 20240501 → その日の再生時間（ミリ秒）。「いちばん聴いた日」・カレンダー用

  // ---- 再ブーム・ハマった曲：曲ごとの「聴いた日の一覧」（期間に関係なくデータ全体。アーティスト・アルバムの絞り込みには合わせる） ----
  const trackHist = new Map(); // trackId → { id, name, artist, album, plays: [[通し日数, ミリ秒, 日付], ...] }

  // ---- 順位の移り変わり：年 → (アーティスト名 → { plays, ms })。絞り込みなしのときだけ数える ----
  const noFilter = artistFilter === null && albumFilter === null && trackFilter === null;
  const yearArtist = new Map();

  // ---- 習慣：曜日×時間帯（7×24マス）の再生時間 ----
  // 普通の配列より速い「型付き配列」。index = 曜日 * 24 + 時
  const heat = new Float64Array(7 * 24);

  // ---- 行動（スキップ・シャッフル・終了理由は楽曲のみで数える） ----
  let musicCount = 0, skippedCount = 0, shuffleKnown = 0, shuffleOn = 0;
  const reasonMap = new Map();   // reason_end → 件数
  const platformMap = new Map(); // プラットフォーム → 再生時間（全種別）
  // 再生の始まり方（reason_start）：全体と年ごと。記録の無い再生（古いデータなど）は数えない
  const startAll = emptyStarts();
  const startYear = new Map();   // 年 → emptyStarts() と同じ形（＋その年のシャッフル率用の数）

  // ---- 時間帯ごとのトップ曲：時間帯 → { ms, tracks: Map, artists: Map }（曲の絞り込み中は数えない） ----
  const bands = TIME_BANDS.map(() => ({ ms: 0, tracks: new Map(), artists: new Map() }));

  // ---- 自己ベスト（期間・絞り込みに合わせる） ----
  const dayTrack = new Map();   // 日付 → (曲ID → その日の回数)。「その日いちばん聴いた曲」「1日に同じ曲を最も聴いた日」用
  const dayArtists = new Map(); // 日付 → その日に聴いたアーティストの Set（絞り込みなしのときだけ）
  const sessStart = [], sessEnd = []; // 再生ごとの開始・終了時刻（ミリ秒）。「最長の連続再生」用

  // ---- 聴き続けているアーティスト：アーティスト名 → { months: (202405 → 回数), trackId }（期間に関係なくデータ全体。絞り込みなしのときだけ） ----
  const artistMonths = new Map();
  let lastAll = -Infinity; // データ全体の最後の日（「継続中」の判定用）

  // ---- マイルストーン：期間に関係なくデータ全体。絞り込みには合わせる（あとで時刻順に並べて数える） ----
  const mileRecs = [];
  // ---- 連続リピート記録：期間内の「1再生」すべて（絞り込み前。別の曲を挟んだかどうかを見るため） ----
  const repeatSeq = [];
  // ---- 年ごとの1位：年 → { tracks: Map, artists: Map }（期間・絞り込みに合わせる） ----
  const yearTop = new Map();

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
    }
    if (counted && r.kind === 'music' && r.trackId &&
        (artistFilter === null || r.artist === artistFilter) &&
        (albumFilter === null || (r.album === albumFilter.name && r.artist === albumFilter.artist))) {
      let h = trackHist.get(r.trackId);
      if (!h) { h = { id: r.trackId, name: r.track, artist: r.artist, album: r.album, plays: [] }; trackHist.set(r.trackId, h); }
      h.plays.push([dayNumber(r.date), r.ms, r.date]);
    }
    if (r.kind !== 'other' && r.date > lastAll) lastAll = r.date;
    if (noFilter && counted && r.kind === 'music' && r.artist) {
      let am = artistMonths.get(r.artist);
      if (!am) { am = { months: new Map(), trackId: r.trackId }; artistMonths.set(r.artist, am); }
      const ym = r.y * 100 + r.mo;
      am.months.set(ym, (am.months.get(ym) || 0) + 1);
    }
    if (r.kind !== 'other' &&
        (artistFilter === null || (r.kind === 'music' && r.artist === artistFilter)) &&
        (albumFilter === null || (r.kind === 'music' && r.album === albumFilter.name && r.artist === albumFilter.artist)) &&
        (trackFilter === null || r.trackId === trackFilter)) {
      mileRecs.push(r);
    }

    if (r.date < from || r.date > to) continue; // 期間フィルター
    if (r.kind === 'other') { otherCount++; continue; }
    if (counted) repeatSeq.push(r);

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
    sessStart.push(r.endMs - r.ms);
    sessEnd.push(r.endMs);

    if (r.kind !== 'music') continue; // ポッドキャスト・動画は、ここまで（時間・時系列・ヒートマップ）だけ数える

    // --- ここから楽曲のみ ---
    musicCount++;
    if (r.skipped) skippedCount++;
    if (r.shuffle !== null) { shuffleKnown++; if (r.shuffle) shuffleOn++; }
    reasonMap.set(r.reasonEnd, (reasonMap.get(r.reasonEnd) || 0) + 1);
    {
      let ys = startYear.get(r.y);
      if (!ys) { ys = emptyStarts(); startYear.set(r.y, ys); }
      if (r.reasonStart) {
        const g = startGroup(r.reasonStart);
        startAll.counts[g]++; startAll.total++;
        ys.counts[g]++; ys.total++;
      }
      if (r.shuffle !== null) { ys.shuffleKnown++; if (r.shuffle) ys.shuffleOn++; }
    }
    if (noFilter && p && r.artist) {
      let da = dayArtists.get(r.date);
      if (!da) { da = new Set(); dayArtists.set(r.date, da); }
      da.add(r.artist);
    }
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
        t = { id: r.trackId, name: r.track, artist: r.artist, album: r.album, plays: 0, ms: 0, done: 0, startKnown: 0, self: 0 };
        trackMap.set(r.trackId, t);
      }
      if (t.plays === 0 && p) uniqueTracks++; // 初めて「再生」として数えられた曲
      t.plays += p; t.ms += r.ms;
      if (p && r.reasonEnd === 'trackdone') t.done++; // 「最後まで聴いた曲」用：最後まで再生された回数
      // 「自分で選んで聴く曲」用：始まり方の記録がある再生の数と、そのうち自分で選んだ（曲を押した・再生ボタン）数
      if (p && r.reasonStart) { t.startKnown++; if (startGroup(r.reasonStart) === 'self') t.self++; }
      {
        let yt = yearTop.get(r.y);
        if (!yt) { yt = { tracks: new Map(), artists: new Map() }; yearTop.set(r.y, yt); }
        addCount(yt.tracks, r.trackId, () => ({ id: r.trackId, name: r.track, artist: r.artist, album: r.album }), p, r.ms);
        if (r.artist) addCount(yt.artists, r.artist, () => ({ name: r.artist }), p, r.ms);
      }
      // 「1日に同じ曲を最も聴いた日」「その日いちばん聴いた曲」は、すぐ飛ばした再生や途切れた断片で
      // 回数がふくらまないよう、BEST_REPEAT_MIN_MS（30秒）以上の再生だけ数える（しきい値のほうが長ければそちら）
      if (r.ms >= Math.max(thresholdMs, BEST_REPEAT_MIN_MS)) {
        let dt = dayTrack.get(r.date);
        if (!dt) { dt = new Map(); dayTrack.set(r.date, dt); }
        dt.set(r.trackId, (dt.get(r.trackId) || 0) + 1);
      }

      if (trackFilter === null) {
        // 時間帯：聴き始めた時刻（ヒートマップと同じ）で分ける
        const b = bands[bandOf(r.hour)];
        b.ms += r.ms;
        addCount(b.tracks, r.trackId, () => ({ id: r.trackId, name: r.track, artist: r.artist, album: r.album }), p, r.ms);
        if (r.artist) addCount(b.artists, r.artist, () => ({ name: r.artist, trackId: r.trackId }), p, r.ms);
      }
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

  // ---- 再ブーム・ハマった曲（曲で絞り込み中は1曲しかないので作らない） ----
  const { comebacks, obsessions } = trackFilter === null
    ? trackPatterns(trackHist, from, to)
    : { comebacks: [], obsessions: [] };

  // ---- 最後まで聴いた曲：COMPLETE_MIN_PLAYS 回以上聴いた曲を、最後まで再生された割合の高い順に（曲の絞り込み中は作らない） ----
  const completions = trackFilter === null
    ? topN([...trackMap.values()]
        .filter(t => t.plays >= COMPLETE_MIN_PLAYS)
        .map(t => ({ ...t, rate: t.done / t.plays })), 'rate', 10)
    : [];

  // ---- 時間帯ごとのトップ曲（上位5曲・上位3組） ----
  const timeBands = trackFilter === null
    ? TIME_BANDS.map((tb, i) => ({
        ...tb,
        ms: bands[i].ms,
        tracks: topN([...bands[i].tracks.values()], 'plays', 5),
        artists: topN([...bands[i].artists.values()], 'plays', 3),
      }))
    : null;

  // ---- 好みの広さ：年ごとに「上位10組が再生回数の何%を占めたか」と「聴いたアーティストの数」（絞り込みなしのときだけ） ----
  let diversity = null;
  if (noFilter && hasData) {
    diversity = [...yearArtist.entries()].sort((a, b) => a[0] - b[0]).map(([y, m]) => {
      const counts = [...m.values()].map(v => v.plays).filter(n => n > 0).sort((a, b) => b - a);
      const total = counts.reduce((s, n) => s + n, 0);
      const top = counts.slice(0, DIVERSITY_TOP).reduce((s, n) => s + n, 0);
      return { y, plays: total, artists: counts.length, share: total ? top / total : 0 };
    }).filter(d => d.plays > 0);
  }

  // ---- 自己ベスト ----
  const bests = hasData ? personalBests(bestDay, dayTrack, noFilter ? dayArtists : null, sessStart, sessEnd, trackMap) : null;

  // ---- 聴き続けているアーティスト：「その月に STREAK_MIN_PLAYS 回以上聴いた月」がいちばん長く続いた期間（データ全体。絞り込みなしのときだけ） ----
  let streaks = null;
  if (noFilter && lastAll !== -Infinity) {
    const lastIdx = monthIndex(Math.floor(lastAll / 100));
    const list = [];
    for (const [name, am] of artistMonths) {
      const months = [...am.months.entries()].filter(([, c]) => c >= STREAK_MIN_PLAYS)
        .map(([ym, c]) => [monthIndex(ym), c]).sort((a, b) => a[0] - b[0]);
      // いちばん長く続いた区間を探す（同じ長さなら新しいほう）
      let best = null, start = 0, plays = 0;
      for (let i = 0; i < months.length; i++) {
        if (i === 0 || months[i][0] !== months[i - 1][0] + 1) { start = i; plays = 0; }
        plays += months[i][1];
        const len = i - start + 1;
        if (!best || len >= best.len) best = { len, from: months[start][0], to: months[i][0], plays };
      }
      if (!best || best.len < STREAK_MIN_MONTHS) continue;
      list.push({
        name,
        trackId: artistMap.get(name)?.trackId ?? am.trackId, // ジャケ写（いちばん聴いた曲）
        len: best.len, plays: best.plays,
        from: monthFromIndex(best.from), to: monthFromIndex(best.to), // 202104 のような年月
        // データの最後の月はまだ途中のことがあるので、その前の月まで続いていれば「継続中」
        ongoing: best.to >= lastIdx - 1,
      });
    }
    streaks = list.sort((a, b) => (b.len - a.len) || (b.to - a.to) || (b.plays - a.plays)).slice(0, 10);
  }

  // ---- 1曲集中のアーティスト：ONEHIT_MIN_PLAYS 回以上聴いて、そのうち ONEHIT_SHARE 以上が1曲だけのアーティスト（絞り込みなしのときだけ） ----
  let oneHits = null;
  if (noFilter) {
    const list = [];
    for (const a of artistMap.values()) {
      if (a.plays < ONEHIT_MIN_PLAYS) continue;
      const b = bestTrack.get(a.name);
      if (!b || b.plays / a.plays < ONEHIT_SHARE) continue;
      list.push({ ...a, topTrack: b.name, trackId: b.id, topPlays: b.plays, share: b.plays / a.plays });
    }
    oneHits = topN(list, 'plays', 10);
  }

  // ---- マイルストーン（データ全体・絞り込みに合わせる）・連続リピート記録（曲で絞り込み中は作らない） ----
  const milestones = mileRecs.length ? findMilestones(mileRecs, thresholdMs) : null;
  repeatSeq.sort((a, b) => a.endMs - b.endMs); // 連続リピート・一気に聴いたアルバムは、時刻順に並べて見る
  const repeats = trackFilter === null ? repeatRuns(repeatSeq, artistFilter, albumFilter) : null;
  const albumBinges = trackFilter === null ? albumRuns(repeatSeq, artistFilter, albumFilter) : null;

  // ---- 自分で選んで聴く曲：自分で選んだ回数の多い順に10曲（始まり方の記録が1件も無いデータ・曲の絞り込み中は null） ----
  const selfPicks = trackFilter === null && startAll.total > 0
    ? topN([...trackMap.values()].filter(t => t.self > 0), 'self', 10)
    : null;

  // ---- 年ごとの1位：各年でいちばん聴いた曲・アーティスト（再生回数。同じなら時間）。曲の絞り込み中・2年未満は null ----
  let yearTops = null;
  if (trackFilter === null && yearTop.size >= 2) {
    yearTops = [...yearTop.entries()].sort((a, b) => a[0] - b[0]).map(([y, v]) => {
      const tracks = topN([...v.tracks.values()], 'plays', Infinity);
      const artist = topN([...v.artists.values()], 'plays', 1)[0] ?? null;
      // アーティストの画像は、その年にその人の曲でいちばん聴いた曲のジャケ写を使う
      const artistTrack = artist ? tracks.find(t => t.artist === artist.name) : null;
      return { y, track: tracks[0] ?? null, artist: artist ? { ...artist, trackId: artistTrack?.id ?? null } : null };
    }).filter(v => v.track);
    if (yearTops.length < 2) yearTops = null;
  }

  // ---- 順位の移り変わり：この期間の上位10組の、年ごとの順位（21位以下は「圏外」= null） ----
  let artistYears = null;
  if (noFilter && hasData) {
    const years = [];
    for (let y = splitDate(firstDate).y; y <= splitDate(lastDate).y; y++) years.push(y);
    const top = topN([...artistMap.values()], 'plays', BUMP_ARTISTS);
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
    },
    timeline: {
      monthly: hasData ? fillMonths(monthMap, firstDate, lastDate) : [],
      yearly: hasData ? fillYears(yearMap, firstDate, lastDate) : [],
    },
    // 年まとめ用
    discoveries,  // この期間に初めて聴いた曲（並べ替えは表示のときに topN で行う）
    peaks: { day: bestDay, month: bestMonth },
    days: dayMap,  // 日付 → その日の再生時間（カレンダー用。期間・絞り込みに合わせたもの）
    comebacks,     // 再ブームした曲（上位10曲）
    obsessions,    // ハマった曲（上位10曲）
    completions,   // 最後まで聴いた曲（上位10曲。rate = 最後まで再生した割合）
    timeBands,     // 時間帯ごとのトップ曲・アーティスト（曲の絞り込み中は null）
    diversity,     // 好みの広さ（年ごと。絞り込み中は null）
    bests,         // 自己ベスト（データが無ければ null）
    streaks,       // 聴き続けているアーティスト（上位10組。絞り込み中は null）
    oneHits,       // 1曲集中のアーティスト（上位10組。絞り込み中は null）
    milestones,    // マイルストーン（古い順。データが無ければ null）
    repeats,       // 連続リピート記録（上位10曲。曲で絞り込み中は null）
    albumBinges,   // 一気に聴いたアルバム（上位10枚。曲で絞り込み中は null）
    selfPicks,     // 自分で選んで聴く曲（上位10曲。self = 自分で選んだ回数、startKnown = 始まり方の記録がある回数）
    yearTops,      // 年ごとの1位（古い年から。曲で絞り込み中・2年未満は null）
    artistYears,   // 絞り込み中は null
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
      // 再生の始まり方：全体の内訳と、年ごとの内訳（古い年から順。その年のシャッフルの数つき）
      // （全体のシャッフル率は上の shuffleOn / shuffleKnown を使う）
      starts: {
        counts: startAll.counts,
        total: startAll.total,
        years: [...startYear.entries()].sort((a, b) => a[0] - b[0]).map(([y, v]) => ({ y, ...v })),
      },
    },
  };
}

// 「最後まで聴いた曲」の対象にする最低の再生回数（少ない回数だと 1回中1回 = 100% ばかりになるため）
const COMPLETE_MIN_PLAYS = 10;

// 「好みの広さ」で割合を出す上位の組数
const DIVERSITY_TOP = 10;

// 「聴き続けているアーティスト」：この回数以上聴いた月を「聴いた月」にする／この月数以上続いたものだけ出す
const STREAK_MIN_PLAYS = 3;
const STREAK_MIN_MONTHS = 2;
// 「1曲集中のアーティスト」：この回数以上聴いたアーティストのうち、1曲がこの割合以上
const ONEHIT_MIN_PLAYS = 10;
const ONEHIT_SHARE = 0.8;
// 「最長の連続再生」：前の再生が終わってから、この時間以内に次を聴き始めたら「続いている」とみなす
const SESSION_GAP_MS = 10 * 60 * 1000;

/** 202405 → 月の通し番号（1か月ずつ数えられるように）／その逆 */
function monthIndex(ym) { return Math.floor(ym / 100) * 12 + (ym % 100) - 1; }
function monthFromIndex(i) { return Math.floor(i / 12) * 100 + (i % 12) + 1; }

/**
 * 自己ベスト：期間・絞り込みに合わせた4つの記録
 * @returns {{
 *   day: {date, ms, track}|null,          1日でいちばん長く聴いた日（track = その日いちばん聴いた曲）
 *   repeat: {date, count, track}|null,    1日に同じ曲を最も聴いた日
 *   session: {start, end, count}|null,    最長の連続再生（開始・終了はミリ秒、count = 再生の数）
 *   artists: {date, count}|null           1日に最も多くのアーティスト（絞り込み中は null）
 * }}
 */
function personalBests(bestDay, dayTrack, dayArtists, sessStart, sessEnd, trackMap) {
  const trackOf = (id) => {
    const t = trackMap.get(id);
    return t ? { id: t.id, name: t.name, artist: t.artist } : null;
  };
  // その日いちばん聴いた曲（回数が同じなら先に見つかったほう）
  const topOfDay = (date) => {
    let best = null;
    for (const [id, c] of dayTrack.get(date) || []) if (!best || c > best[1]) best = [id, c];
    return best ? trackOf(best[0]) : null;
  };

  const day = bestDay ? { date: bestDay.date, ms: bestDay.ms, track: topOfDay(bestDay.date) } : null;

  let repeat = null;
  for (const [date, m] of dayTrack) {
    for (const [id, c] of m) {
      if (!repeat || c > repeat.count || (c === repeat.count && date > repeat.date)) repeat = { date, count: c, id };
    }
  }
  if (repeat) repeat = { date: repeat.date, count: repeat.count, track: trackOf(repeat.id) };

  // 最長の連続再生：聴き始めた順に並べて、間が SESSION_GAP_MS 以内ならつなげる
  // （ファイルは日付順とは限らず、端末をまたいで再生が重なることもあるので、終わりは「いちばん遅い終了時刻」にする）
  let session = null;
  const order = Array.from(sessStart.keys()).sort((a, b) => sessStart[a] - sessStart[b]);
  let s = 0, e = -Infinity, n = 0;
  const close = () => { if (n > 0 && (!session || e - s > session.end - session.start)) session = { start: s, end: e, count: n }; };
  for (const i of order) {
    if (sessStart[i] - e > SESSION_GAP_MS) { close(); s = sessStart[i]; e = sessEnd[i]; n = 1; }
    else { e = Math.max(e, sessEnd[i]); n++; }
  }
  close();

  let artists = null;
  if (dayArtists) {
    for (const [date, set] of dayArtists) {
      if (!artists || set.size > artists.count || (set.size === artists.count && date > artists.date)) artists = { date, count: set.size };
    }
  }
  return { day, repeat, session, artists };
}

// 自己ベストの「1日に同じ曲を最も聴いた日」で数える最低再生時間（Spotify が「再生」と数える目安と同じ30秒）
const BEST_REPEAT_MIN_MS = 30 * 1000;

// マイルストーンの節目（再生回数・通算時間（時間）・出会った曲の数）
const MILE_PLAYS = [100, 1000, 10000, 100000];
const MILE_HOURS = [10, 100, 1000, 10000];
const MILE_TRACKS = [100, 1000, 10000];
// 連続リピート記録：この回数以上続けて聴いたものだけ出す
const REPEAT_MIN = 3;

/**
 * マイルストーン：データの最初から時刻順に数えて、節目に届いた再生を拾う
 * - first  初めての再生（楽曲）
 * - plays  再生回数（楽曲の「1再生」）が 100回目・1000回目…
 * - hours  通算の再生時間（ポッドキャスト・動画も含む。総再生時間と同じ数え方）が 10時間・100時間…に届いた再生
 * - tracks 初めて聴いた曲の数が 100曲目・1000曲目…
 * @param {object[]} recs  絞り込みに合う再生（順番はばらばらでよい）
 * @returns {{type: string, n: number, date: number, id: string|null, name: string|null, artist: string|null, album: string|null}[]}  古い順
 */
function findMilestones(recs, thresholdMs) {
  recs.sort((a, b) => a.endMs - b.endMs); // 履歴ファイルは日付順とは限らない
  const out = [];
  const seen = new Set(); // 聴いたことのある曲
  let plays = 0, ms = 0, pi = 0, hi = 0, ti = 0;
  const add = (type, n, r) => out.push({
    type, n, date: r.date,
    // ポッドキャストのときは、エピソード名と番組名を出す（曲IDが無いので絞り込みには使えない）
    id: r.kind === 'music' ? r.trackId : null,
    name: r.kind === 'music' ? r.track : r.episode,
    artist: r.kind === 'music' ? r.artist : r.show,
    album: r.kind === 'music' ? r.album : null,
  });
  for (const r of recs) {
    ms += r.ms;
    while (hi < MILE_HOURS.length && ms >= MILE_HOURS[hi] * 3600000) add('hours', MILE_HOURS[hi++], r);
    if (r.kind !== 'music' || r.ms < thresholdMs) continue;
    plays++;
    if (plays === 1) add('first', 1, r);
    if (pi < MILE_PLAYS.length && plays === MILE_PLAYS[pi]) add('plays', MILE_PLAYS[pi++], r);
    if (r.trackId && !seen.has(r.trackId)) {
      seen.add(r.trackId);
      if (ti < MILE_TRACKS.length && seen.size === MILE_TRACKS[ti]) add('tracks', MILE_TRACKS[ti++], r);
    }
  }
  return out;
}

/**
 * 連続リピート記録：同じ曲を、別の曲を挟まずに続けて何回聴いたか（時間があいても、間に別の曲が無ければ続いているとみなす）
 * 曲ごとにいちばん長い記録だけを残し、回数の多い順（同じなら新しい順）に10曲まで返す。
 * @param {object[]} seq  期間内の「1再生」（絞り込み前。ポッドキャスト・動画も「別の再生」として途切れる）
 * @param {string|null} artistFilter
 * @param {{name: string, artist: string}|null} albumFilter
 */
function repeatRuns(seq, artistFilter, albumFilter) {
  // seq は時刻順に並べ済み
  const best = new Map(); // 曲ID → いちばん長い記録
  for (let i = 0; i < seq.length; ) {
    const r = seq[i];
    let j = i + 1;
    if (r.kind === 'music' && r.trackId) {
      while (j < seq.length && seq[j].kind === 'music' && seq[j].trackId === r.trackId) j++;
      const count = j - i;
      const b = best.get(r.trackId);
      if (!b || count >= b.count) {
        best.set(r.trackId, { id: r.trackId, name: r.track, artist: r.artist, album: r.album, count, date: r.date, endMs: r.endMs });
      }
    }
    i = j;
  }
  return [...best.values()]
    .filter(t => t.count >= REPEAT_MIN &&
      (artistFilter === null || t.artist === artistFilter) &&
      (albumFilter === null || (t.album === albumFilter.name && t.artist === albumFilter.artist)))
    .sort((a, b) => (b.count - a.count) || (b.endMs - a.endMs))
    .slice(0, 10);
}

// 一気に聴いたアルバム：同じアルバムの「違う曲」をこの数以上、続けて聴いたら1回
const BINGE_MIN_TRACKS = 5;

/**
 * 一気に聴いたアルバム：同じアルバムの曲を、別のアルバムの曲（やポッドキャストなど）を挟まずに続けて聴いたかたまりのうち、
 * 違う曲が BINGE_MIN_TRACKS 曲以上あるものを「一気に聴いた」1回として数える（同じ曲のリピートは1曲と数える）。
 * アルバムごとに回数・最長の曲数・最後に一気に聴いた日をまとめ、回数の多い順に10枚まで返す。
 * @param {object[]} seq  期間内の「1再生」（時刻順に並べ済み・絞り込み前）
 */
function albumRuns(seq, artistFilter, albumFilter) {
  const keyOf = (r) => (r.kind === 'music' && r.album ? (r.artist || '') + '\u0000' + r.album : null);
  const albums = new Map(); // キー → { name, artist, trackId, count, maxTracks, lastDate }
  for (let i = 0; i < seq.length; ) {
    const key = keyOf(seq[i]);
    let j = i + 1;
    if (key !== null) {
      const ids = new Set([seq[i].trackId]);
      while (j < seq.length && keyOf(seq[j]) === key) { ids.add(seq[j].trackId); j++; }
      if (ids.size >= BINGE_MIN_TRACKS) {
        const r = seq[i];
        let a = albums.get(key);
        if (!a) { a = { name: r.album, artist: r.artist, trackId: r.trackId, count: 0, maxTracks: 0, lastDate: 0 }; albums.set(key, a); }
        a.count++;
        a.maxTracks = Math.max(a.maxTracks, ids.size);
        a.lastDate = Math.max(a.lastDate, seq[j - 1].date);
      }
    }
    i = j;
  }
  return [...albums.values()]
    .filter(a => (artistFilter === null || a.artist === artistFilter) &&
      (albumFilter === null || (a.name === albumFilter.name && a.artist === albumFilter.artist)))
    .sort((a, b) => (b.count - a.count) || (b.maxTracks - a.maxTracks) || (b.lastDate - a.lastDate))
    .slice(0, 10);
}

/** 「出会い」で使うキーの作り方（アーティスト名 / "アーティスト\u0000アルバム" / 曲ID） */
export const JOURNEY_KEY = {
  artists: r => r.artist,
  albums: r => (r.album ? (r.artist || '') + '\u0000' + r.album : null),
  tracks: r => r.trackId,
};

/**
 * ○○との出会い：アーティスト・アルバム・曲ごとの「月別の再生回数」を、期間に関係なくデータ全体で数える
 * （「1再生」のしきい値はダッシュボードと同じ）
 * @param {string[]} keys  調べるもの（上位10件）のキー（JOURNEY_KEY で作ったもの）
 * @param {'artists'|'albums'|'tracks'} type
 * @returns {Map<string, Map<number, number>>}  キー → (202405 のような年月 → 回数)
 */
export function journeyMonthly(records, keys, type, thresholdMs) {
  const keyOf = JOURNEY_KEY[type];
  const out = new Map(keys.map(k => [k, new Map()]));
  for (const r of records) {
    if (r.kind !== 'music' || r.ms < thresholdMs) continue;
    const m = out.get(keyOf(r));
    if (!m) continue;
    const ym = r.y * 100 + r.mo;
    m.set(ym, (m.get(ym) || 0) + 1);
  }
  return out;
}

// 時間帯の区切り（聴き始めた時刻。from 時 〜 to 時の手前まで。深夜は日付をまたぐ）
export const TIME_BANDS = [
  { key: 'morning', label: '朝',   from: 5,  to: 10 },
  { key: 'day',     label: '昼',   from: 10, to: 17 },
  { key: 'evening', label: '夜',   from: 17, to: 23 },
  { key: 'night',   label: '深夜', from: 23, to: 5 },
];
/** 時（0〜23）→ TIME_BANDS の何番目か */
function bandOf(hour) {
  if (hour >= 5 && hour < 10) return 0;
  if (hour >= 10 && hour < 17) return 1;
  if (hour >= 17 && hour < 23) return 2;
  return 3;
}

/** Map の中の { plays, ms } に1件足す（まだ無ければ make() で作る） */
function addCount(map, key, make, p, ms) {
  let v = map.get(key);
  if (!v) { v = { ...make(), plays: 0, ms: 0 }; map.set(key, v); }
  v.plays += p; v.ms += ms;
}

/**
 * ○年前の今日：ある月日（例：11月29日）に、年ごとに何を聴いていたか（期間に関係なくデータ全体から探す）
 * アーティスト・アルバム・曲の絞り込みと「1再生」のしきい値はダッシュボードと同じものを使う。
 * @param {{thresholdMs: number, artist: string|null, album: object|null, trackId: string|null}} opts
 * @param {number} md  月日（1129 のような数値）
 * @returns {Map<number, {ms: number, tracks: object[]}>}  年 → その日の合計時間と上位3曲（聴いていない年は入らない）
 */
export function onThisDay(records, opts, md) {
  const artistFilter = opts.artist ?? null, albumFilter = opts.album ?? null, trackFilter = opts.trackId ?? null;
  const years = new Map(); // 年 → { ms, tracks: Map }
  for (const r of records) {
    if (r.date % 10000 !== md || r.kind === 'other') continue;
    if (artistFilter !== null && (r.kind !== 'music' || r.artist !== artistFilter)) continue;
    if (albumFilter !== null && (r.kind !== 'music' || r.album !== albumFilter.name || r.artist !== albumFilter.artist)) continue;
    if (trackFilter !== null && r.trackId !== trackFilter) continue;
    let y = years.get(r.y);
    if (!y) { y = { ms: 0, tracks: new Map() }; years.set(r.y, y); }
    y.ms += r.ms;
    if (r.kind === 'music' && r.trackId) {
      addCount(y.tracks, r.trackId, () => ({ id: r.trackId, name: r.track, artist: r.artist, album: r.album }),
        r.ms >= opts.thresholdMs ? 1 : 0, r.ms);
    }
  }
  const out = new Map();
  for (const [yr, v] of years) out.set(yr, { ms: v.ms, tracks: topN([...v.tracks.values()], 'plays', 3) });
  return out;
}

/**
 * 再生の始まり方（reason_start）を4つに分ける
 * - self   自分で選んだ：曲を選んだ（clickrow）・再生ボタン（playbtn）
 * - auto   自動で次の曲：前の曲が最後まで終わって、自動で次が流れた（trackdone）
 * - button ボタン操作：次へ・戻るボタンで切り替えた（fwdbtn / backbtn）
 * - other  その他：アプリを開いたとき（appload）・別の端末から（remote）など
 */
function startGroup(reason) {
  switch (reason) {
    case 'clickrow': case 'playbtn': return 'self';
    case 'trackdone': return 'auto';
    case 'fwdbtn': case 'backbtn': return 'button';
    default: return 'other';
  }
}

/** 再生の始まり方を数える入れ物 */
function emptyStarts() {
  return { counts: { self: 0, auto: 0, button: 0, other: 0 }, total: 0, shuffleKnown: 0, shuffleOn: 0 };
}

// 「再ブーム」：この日数以上あいだを空けて、また COMEBACK_MIN_PLAYS 回以上聴いた曲
const COMEBACK_GAP_DAYS = 182;
const COMEBACK_MIN_PLAYS = 3;
// 「ハマった曲」：いちばん集中して聴いた連続 OBSESSION_DAYS 日間で数える。OBSESSION_MIN_PLAYS 回未満は出さない
const OBSESSION_DAYS = 30;
const OBSESSION_MIN_PLAYS = 3;

/**
 * 曲ごとの「聴いた日の一覧」から、再生ブームの形を2つ取り出す
 * - 再ブーム：半年以上聴かなかったあと、また3回以上聴いた曲（戻ってきた日が期間内のもの）。
 *   1曲に何回か再ブームがあるときは、いちばん回数の多い回を使う
 * - ハマった曲：期間内で、連続30日間にいちばん多く聴いた回数
 * @returns {{comebacks: object[], obsessions: object[]}}  どちらも回数の多い順に10曲まで
 */
function trackPatterns(trackHist, from, to) {
  const comebacks = [], obsessions = [];
  for (const h of trackHist.values()) {
    const ps = h.plays;
    ps.sort((a, b) => a[0] - b[0]); // 日付の古い順（履歴ファイルは日付順とは限らない）
    const base = { id: h.id, name: h.name, artist: h.artist, album: h.album };

    // 再ブーム：あいだが半年以上空いたところで区切り、区切りの後ろのかたまりを「再ブーム」の候補にする
    let best = null;
    let segStart = 0;
    for (let i = 1; i <= ps.length; i++) {
      if (i < ps.length && ps[i][0] - ps[i - 1][0] < COMEBACK_GAP_DAYS) continue;
      // ps[segStart] 〜 ps[i-1] が1つのかたまり。最初のかたまりは「初めて聴いた時期」なので対象外
      if (segStart > 0) {
        const n = i - segStart;
        const start = ps[segStart][2];
        if (n >= COMEBACK_MIN_PLAYS && start >= from && start <= to && (!best || n >= best.plays)) {
          let ms = 0;
          for (let k = segStart; k < i; k++) ms += ps[k][1];
          best = { ...base, plays: n, ms, returnDate: start, gapDays: ps[segStart][0] - ps[segStart - 1][0], lastBefore: ps[segStart - 1][2] };
        }
      }
      segStart = i;
    }
    if (best) comebacks.push(best);

    // ハマった曲：期間内の再生だけで、30日間の窓を前から順にずらしていく（しゃくとり法）
    let top = null;
    let lo = 0, cnt = 0, ms = 0;
    const inPeriod = ps.filter(p => p[2] >= from && p[2] <= to);
    for (let hi = 0; hi < inPeriod.length; hi++) {
      cnt++; ms += inPeriod[hi][1];
      while (inPeriod[hi][0] - inPeriod[lo][0] >= OBSESSION_DAYS) { cnt--; ms -= inPeriod[lo][1]; lo++; }
      if (!top || cnt > top.plays || (cnt === top.plays && ms > top.ms)) {
        top = { ...base, plays: cnt, ms, startDate: inPeriod[lo][2], endDate: inPeriod[hi][2] };
      }
    }
    if (top && top.plays >= OBSESSION_MIN_PLAYS) obsessions.push(top);
  }
  return { comebacks: topN(comebacks, 'plays', 10), obsessions: topN(obsessions, 'plays', 10) };
}

/** 20240501 → 1970/01/01 から数えた通しの日数（日付の引き算を速くするため） */
function dayNumber(num) {
  return Date.UTC(Math.floor(num / 10000), Math.floor(num / 100) % 100 - 1, num % 100) / 86400000;
}

// 「順位の移り変わり」で順位を出す範囲（これより下の年は「圏外」として線を途切れさせる）
const BUMP_MAX_RANK = 20;
// 「順位の移り変わり」に出すアーティストの数
const BUMP_ARTISTS = 10;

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
  const ms = new Map(), first = new Map(), trackFirst = new Map(), albumFirst = new Map(), firstTrack = new Map();
  const albumFirstTrack = new Map();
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
      // 「アルバムとの出会い」用：そのアルバムでいちばん最初に聴いた曲
      const aft = albumFirstTrack.get(key);
      if (!aft || r.endMs < aft.endMs) albumFirstTrack.set(key, { endMs: r.endMs, name: r.track, id: r.trackId });
    }
    if (!r.artist) continue;
    ms.set(r.artist, (ms.get(r.artist) || 0) + r.ms);
    const f = first.get(r.artist);
    if (f === undefined || r.date < f) first.set(r.artist, r.date);
    // 「アーティストとの出会い」用：いちばん最初に聴いた曲（同じ日でも時刻で比べる）
    const ft = firstTrack.get(r.artist);
    if (!ft || r.endMs < ft.endMs) firstTrack.set(r.artist, { endMs: r.endMs, name: r.track, id: r.trackId });
  }
  const names = [...ms.keys()].sort((a, b) => ms.get(b) - ms.get(a));
  return { names, firstListen: first, firstTrack, trackFirstListen: trackFirst, albumFirstListen: albumFirst, albumFirstTrack };
}

/**
 * 期間の比較：2つの期間（A・B）の合計と、トップのアーティスト・曲を、全レコード1回のループで出す
 * （aggregate() を2回呼ぶより軽いので、比較の期間を変えるたびに呼んでもすぐ終わる）
 * アーティスト・アルバム・曲の絞り込みと「1再生」のしきい値は、ダッシュボードと同じものを使う。
 * @param {{thresholdMs: number, artist: string|null, album: {name: string, artist: string}|null, trackId: string|null}} opts
 * @param {{from: number, to: number}} a
 * @param {{from: number, to: number}} b
 */
export function comparePeriods(records, opts, a, b) {
  const { thresholdMs } = opts;
  const artistFilter = opts.artist ?? null, albumFilter = opts.album ?? null, trackFilter = opts.trackId ?? null;
  const make = (range) => ({ ...range, totalMs: 0, plays: 0, tracks: new Map(), artists: new Map() });
  const sides = [make(a), make(b)];
  for (const r of records) {
    if (r.kind === 'other') continue;
    if (artistFilter !== null && (r.kind !== 'music' || r.artist !== artistFilter)) continue;
    if (albumFilter !== null && (r.kind !== 'music' || r.album !== albumFilter.name || r.artist !== albumFilter.artist)) continue;
    if (trackFilter !== null && r.trackId !== trackFilter) continue;
    const p = r.ms >= thresholdMs ? 1 : 0;
    for (const sd of sides) { // 2つの期間が重なっていてもよいように、両方を調べる
      if (r.date < sd.from || r.date > sd.to) continue;
      sd.totalMs += r.ms;
      sd.plays += p;
      if (r.kind !== 'music') continue;
      if (r.trackId) {
        let t = sd.tracks.get(r.trackId);
        if (!t) { t = { id: r.trackId, name: r.track, artist: r.artist, album: r.album, plays: 0, ms: 0 }; sd.tracks.set(r.trackId, t); }
        t.plays += p; t.ms += r.ms;
      }
      if (r.artist) {
        let ar = sd.artists.get(r.artist);
        if (!ar) { ar = { name: r.artist, plays: 0, ms: 0, trackId: null }; sd.artists.set(r.artist, ar); }
        ar.plays += p; ar.ms += r.ms;
      }
    }
  }
  return sides.map(sd => {
    const tracks = topN([...sd.tracks.values()], 'plays', Infinity);
    const artists = topN([...sd.artists.values()], 'plays', Infinity);
    // アーティストの画像の代わりに「その期間にいちばん聴いた曲」のジャケ写を使う（aggregate と同じ考え方）
    for (const t of tracks) {
      const ar = sd.artists.get(t.artist);
      if (ar && !ar.trackId) ar.trackId = t.id; // tracks は回数の多い順なので、最初に見つかった曲がいちばん聴いた曲
    }
    return {
      from: sd.from, to: sd.to,
      totalMs: sd.totalMs,
      plays: sd.plays,
      uniqueTracks: tracks.length,   // 1回以上「再生」した曲の数
      uniqueArtists: artists.length,
      tracks, artists,               // 回数の多い順（全部）。順位の比較に使う
    };
  });
}

/**
 * 検索ボックス用の一覧（アーティスト・アルバム・曲）を作る（読み込むたびに1回だけ）
 * それぞれ再生時間の多い順に並べ、検索用に「表記ゆれをそろえた名前」（key）も持たせる。
 * @returns {{artists: object[], albums: object[], tracks: object[]}}
 */
export function searchIndex(records) {
  const artists = new Map(), albums = new Map(), tracks = new Map();
  for (const r of records) {
    if (r.kind !== 'music') continue;
    if (r.artist) {
      let a = artists.get(r.artist);
      if (!a) { a = { kind: 'artist', name: r.artist, ms: 0 }; artists.set(r.artist, a); }
      a.ms += r.ms;
    }
    if (r.album) {
      const key = (r.artist || '') + '\u0000' + r.album;
      let al = albums.get(key);
      if (!al) { al = { kind: 'album', name: r.album, artist: r.artist, trackId: r.trackId, ms: 0 }; albums.set(key, al); }
      if (!al.trackId && r.trackId) al.trackId = r.trackId; // ジャケ写はアルバムの収録曲で取る
      al.ms += r.ms;
    }
    if (r.trackId) {
      let t = tracks.get(r.trackId);
      if (!t) { t = { kind: 'track', id: r.trackId, trackId: r.trackId, name: r.track, artist: r.artist, ms: 0 }; tracks.set(r.trackId, t); }
      t.ms += r.ms;
    }
  }
  const prep = (map) => [...map.values()]
    .map(x => ({ ...x, key: normalizeForSearch(x.name || '') }))
    .sort((a, b) => b.ms - a.ms);
  return { artists: prep(artists), albums: prep(albums), tracks: prep(tracks) };
}

/**
 * 検索：名前に入力した文字を含むものを、種類ごとに最大 perKind 件ずつ返す
 * 「名前の頭が一致するもの」を先に、その中では再生時間の多い順（＝よく聴いたもの）に並べる。
 */
export function searchItems(index, query, perKind = 5) {
  const q = normalizeForSearch(query);
  if (q === '') return { artists: [], albums: [], tracks: [] };
  const pick = (list) => {
    const head = [], rest = [];
    for (const x of list) {
      const i = x.key.indexOf(q);
      if (i === 0) { head.push(x); if (head.length >= perKind) break; } // 一覧は再生時間順なので、見つけた順でよい
      else if (i > 0 && rest.length < perKind) rest.push(x);
    }
    return head.concat(rest).slice(0, perKind);
  };
  return { artists: pick(index.artists), albums: pick(index.albums), tracks: pick(index.tracks) };
}

/**
 * 検索で表記ゆれを気にしなくていいようにそろえる：
 * 全角英数→半角（NFKC）、大文字→小文字、カタカナ→ひらがな、空白は詰める
 */
export function normalizeForSearch(s) {
  return s.normalize('NFKC').toLowerCase()
    .replace(/[ァ-ヶ]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
    .replace(/\s+/g, '');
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
