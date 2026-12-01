// =============================================================
// story.js : 「ストーリーで見る」（1枚ずつめくる振り返りスライド）
// -------------------------------------------------------------
// - buildStory()  集計結果から、スライドの中身（ただのデータ）を作る
// - openStory()   全画面のダイアログでスライドを再生する
//   ・1枚あたり約5秒で自動で進む（上の細いバーが進み具合）
//   ・画面の右側をタップ＝次 ／ 左側＝前 ／ 押しっぱなし＝一時停止
//   ・キーボード：→ 次 ／ ← 前 ／ スペース 一時停止 ／ Esc 閉じる
// 曲名などはユーザーのデータ由来なので、必ず textContent で入れる（innerHTML は使わない）
// =============================================================

import { topN, splitDate, daysBetween } from './analyze.js';
import { fmtInt, fmtHoursMin, artSlot } from './charts.js';
import { hydrateArtwork, isArtworkEnabled } from './artwork.js';
import { delta } from './yearly.js';

const DURATION = 5000;  // 1枚を見せる時間（ミリ秒）
const HOLD_MS = 250;    // これより長く押していたら「一時停止」、短ければ「タップ」とみなす
const DOW = ['日', '月', '火', '水', '木', '金', '土'];

// ---------- スライドの中身を作る ----------

/**
 * @param {object} res  aggregate() の結果
 * @param {{artist: string|null, album: object|null, track: object|null, year: number|null}} ctx
 *   year は「○年のまとめ」が出ているとき（期間がちょうど1年・絞り込みなし）だけ数字
 * @returns {object[]}  スライドの一覧（type ごとに中身が違う）
 */
export function buildStory(res, ctx) {
  const s = res.summary;
  const { artist, album, track, year } = ctx;
  const slides = [];
  if (!s.firstDate) return slides;

  const name = track ? (res.trackFocus?.name || track.name || '（不明）') : album ? album.name : artist;
  const title = year !== null ? `${year}年のふりかえり` : name ? `${name}のふりかえり` : 'わたしの再生記録';
  const period = `${fmtYmd(s.firstDate)} 〜 ${fmtYmd(s.lastDate)}`;

  // 1. 表紙
  slides.push({ type: 'intro', kicker: period, title, sub: 'タップして次へ' });

  // 2. 聴いた時間
  const days = daysBetween(s.firstDate, s.lastDate);
  let note = '';
  if (year !== null && res.yearTotals.has(year - 1)) {
    const ms = (r) => r.music + r.podcast + r.video;
    note = `${delta(ms(res.yearTotals.get(year)), ms(res.yearTotals.get(year - 1))).text}`;
  }
  slides.push({
    type: 'big', label: 'この期間に聴いた時間',
    value: fmtBigHours(s.totalMs), unit: '時間',
    lines: [`${fmtInt(s.plays)} 回再生`, `1日あたり 平均${fmtHoursMin(s.totalMs / Math.max(days, 1))}`, note].filter(Boolean),
  });

  // 3. よく聴く時間帯（曜日×時間帯で一番多いマス）
  let peak = -1, peakMs = 0;
  res.heatmap.forEach((v, i) => { if (v > peakMs) { peakMs = v; peak = i; } });
  if (peak >= 0) {
    const h = peak % 24;
    slides.push({
      type: 'big', label: 'よく聴くのは',
      value: `${DOW[Math.floor(peak / 24)]}曜 ${h}時台`, unit: '',
      lines: [timeComment(h)],
    });
  }

  // 4. いちばん長く聴いた日（その日いちばん聴いた曲つき）
  const day = res.bests?.day;
  if (day) {
    slides.push({
      type: 'big', label: 'いちばん長く聴いた日',
      value: fmtMd(day.date), unit: '',
      lines: [fmtYDow(day.date), `${fmtHoursMin(day.ms)} 聴いていました`],
      track: day.track ? { name: day.track.name, sub: day.track.artist, id: day.track.id } : null,
    });
  }

  // 5・6. アーティスト（絞り込みなし）／アルバム（アーティストで絞り込み中）
  if (!artist && !album && !track) {
    const list = topN(res.rankings.artists, 'plays', 5);
    if (list.length) {
      const a = list[0];
      slides.push({
        type: 'hero', label: 'いちばん聴いたアーティスト',
        name: a.name, sub: a.topTrack ? `♪ ${a.topTrack}` : '', value: `${fmtInt(a.plays)} 回再生`,
        art: { id: a.trackId, round: true },
      });
    }
    if (list.length > 1) {
      slides.push({
        type: 'list', label: 'よく聴いたアーティスト', start: 2,
        items: list.slice(1).map(a => ({ name: a.name, sub: a.topTrack ? `♪ ${a.topTrack}` : '', value: `${fmtInt(a.plays)} 回`, id: a.trackId, round: true })),
      });
    }
  } else if (artist && !album && !track) {
    const al = topN(res.rankings.albums, 'plays', 1)[0];
    if (al) {
      slides.push({
        type: 'hero', label: 'いちばん聴いたアルバム',
        name: al.name, sub: '', value: `${fmtInt(al.plays)} 回再生`, art: { id: al.trackId, round: false },
      });
    }
  }

  // 7・8. 曲（曲で絞り込み中は1曲しかないので出さない）
  if (!track) {
    const list = topN(res.rankings.tracks, 'plays', 5);
    if (list.length) {
      const t = list[0];
      slides.push({
        type: 'hero', label: 'いちばん聴いた曲',
        name: t.name, sub: artist ? '' : t.artist, value: `${fmtInt(t.plays)} 回再生`,
        art: { id: t.id, round: false },
      });
    }
    if (list.length > 1) {
      slides.push({
        type: 'list', label: 'よく聴いた曲', start: 2,
        items: list.slice(1).map(t => ({ name: t.name, sub: artist ? '' : t.artist, value: `${fmtInt(t.plays)} 回`, id: t.id, round: false })),
      });
    }
  }

  // 9. 新しく出会った曲（年のふりかえりのときだけ）
  if (year !== null && res.discoveries.length) {
    slides.push({
      type: 'list', label: `${year}年に出会った曲`, start: 1,
      items: topN(res.discoveries, 'plays', 3).map(t => ({ name: t.name, sub: t.artist, value: `${fmtInt(t.plays)} 回`, id: t.id, round: false })),
    });
  }

  // 10. 1日に同じ曲を聴いた最多記録（3回以上のときだけ。少ないと盛り上がらないので）
  const rep = res.bests?.repeat;
  if (rep && rep.count >= 3 && rep.track) {
    slides.push({
      type: 'big', label: '1日に同じ曲を聴いた最多記録',
      value: fmtInt(rep.count), unit: '回',
      lines: [fmtFull(rep.date)],
      track: { name: rep.track.name, sub: rep.track.artist, id: rep.track.id },
    });
  }

  // 11. 最後：まとめ（ボタン付き。自動では閉じない）
  slides.push({
    type: 'outro', title, kicker: period,
    // 絞り込み中は「アーティスト 1組」「曲 1曲」のように当たり前の数になる行を省く
    stats: [
      ['聴いた時間', `${fmtBigHours(s.totalMs)} 時間`],
      ['再生回数', `${fmtInt(s.plays)} 回`],
      track ? null : ['曲', `${fmtInt(s.uniqueTracks)} 曲`],
      artist || album || track ? null : ['アーティスト', `${fmtInt(s.uniqueArtists)} 組`],
    ].filter(Boolean),
  });
  return slides;
}

/** 時間帯に合わせた一言 */
function timeComment(h) {
  if (h >= 5 && h < 10) return '朝の時間のおともに';
  if (h >= 10 && h < 17) return '昼間のBGMに';
  if (h >= 17 && h < 23) return '夜のひとときに';
  return '夜ふかしのおともに';
}

// ---------- 再生する ----------

let player = null; // 再生中の状態（同時に1つだけ）

/**
 * @param {HTMLDialogElement} dialog  index.html の #story
 * @param {object[]} slides  buildStory() の結果
 * @param {{onShare: () => void}} actions  最後のスライドの「画像で共有」ボタン
 */
export function openStory(dialog, slides, actions) {
  if (!slides.length) return;
  const bars = dialog.querySelector('.story-bars');
  const stage = dialog.querySelector('.story-slide');
  const frame = dialog.querySelector('.story-frame');

  // 進み具合のバー（スライドの数だけ）
  bars.replaceChildren(...slides.map(() => {
    const b = document.createElement('span'); b.className = 'story-bar';
    const fill = document.createElement('span'); fill.className = 'story-bar-fill';
    b.append(fill); return b;
  }));
  const fills = [...bars.querySelectorAll('.story-bar-fill')];

  player = { i: 0, elapsed: 0, paused: false, last: 0, raf: 0 };
  const p = player;

  const show = (i) => {
    p.i = Math.max(0, Math.min(slides.length - 1, i));
    p.elapsed = 0;
    fills.forEach((f, k) => { f.style.transform = `scaleX(${k < p.i ? 1 : 0})`; });
    stage.replaceChildren(renderSlide(slides[p.i], { ...actions, restart: () => show(0), close: () => dialog.close() }));
    stage.dataset.type = slides[p.i].type;
    if (isArtworkEnabled()) hydrateArtwork(stage);
  };
  const next = () => { if (p.i < slides.length - 1) show(p.i + 1); };
  const prev = () => show(p.i - 1);

  // 時間の進み（requestAnimationFrame：画面の描き替えに合わせて呼ばれる）
  const tick = (now) => {
    if (player !== p) return;
    const dt = p.last ? now - p.last : 0;
    p.last = now;
    const isLast = p.i === slides.length - 1;
    if (!p.paused && !document.hidden) {
      p.elapsed = Math.min(DURATION, p.elapsed + dt);
      fills[p.i].style.transform = `scaleX(${p.elapsed / DURATION})`;
      if (p.elapsed >= DURATION && !isLast) next(); // 最後のスライドは止まったまま
    }
    p.raf = requestAnimationFrame(tick);
  };

  const setPaused = (v) => { p.paused = v; frame.classList.toggle('is-paused', v); };

  // タップ／長押し：押した位置が左3分の1なら「前」、それ以外は「次」
  let downAt = 0, downX = 0;
  const onDown = (e) => {
    if (e.target.closest('button, a')) return; // ボタンはふつうに押せるように
    downAt = performance.now(); downX = e.clientX;
    p.holdTimer = setTimeout(() => setPaused(true), HOLD_MS);
  };
  const onUp = (e) => {
    if (!downAt) return;
    clearTimeout(p.holdTimer);
    const held = performance.now() - downAt;
    downAt = 0;
    if (held >= HOLD_MS) { setPaused(false); return; } // 長押しを離した → 再開
    const r = frame.getBoundingClientRect();
    if (downX - r.left < r.width / 3) prev(); else next();
    e.preventDefault();
  };
  const onCancel = () => { clearTimeout(p.holdTimer); if (downAt) { downAt = 0; setPaused(false); } };
  const onKey = (e) => {
    if (e.key === 'ArrowRight') { next(); e.preventDefault(); }
    else if (e.key === 'ArrowLeft') { prev(); e.preventDefault(); }
    else if (e.key === ' ' && !e.target.closest('button')) { setPaused(!p.paused); e.preventDefault(); }
  };

  const onClose = () => dialog.close();
  const closeBtn = dialog.querySelector('.story-close');
  closeBtn.addEventListener('click', onClose);
  frame.addEventListener('pointerdown', onDown);
  frame.addEventListener('pointerup', onUp);
  frame.addEventListener('pointercancel', onCancel);
  frame.addEventListener('pointerleave', onCancel);
  dialog.addEventListener('keydown', onKey);
  // 閉じたら（× ボタン・Esc キーどちらでも）タイマーと操作の受け付けを止める
  dialog.addEventListener('close', () => {
    cancelAnimationFrame(p.raf);
    clearTimeout(p.holdTimer);
    closeBtn.removeEventListener('click', onClose);
    frame.removeEventListener('pointerdown', onDown);
    frame.removeEventListener('pointerup', onUp);
    frame.removeEventListener('pointercancel', onCancel);
    frame.removeEventListener('pointerleave', onCancel);
    dialog.removeEventListener('keydown', onKey);
    document.documentElement.classList.remove('story-open');
    if (player === p) player = null;
  }, { once: true });

  setPaused(false);
  show(0);
  dialog.showModal();
  document.documentElement.classList.add('story-open'); // 後ろのページがスクロールしないように
  frame.focus({ preventScroll: true });
  p.raf = requestAnimationFrame(tick);
}

// ---------- 1枚ぶんの見た目 ----------

function renderSlide(sl, actions) {
  const root = document.createElement('div');
  root.className = `story-content story-${sl.type}`;
  const add = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    root.append(e); return e;
  };

  if (sl.type === 'intro') {
    add('p', 'story-kicker', sl.kicker);
    add('h2', 'story-title', sl.title);
    add('p', 'story-hint', sl.sub);
  } else if (sl.type === 'big') {
    add('p', 'story-label', sl.label);
    const v = add('p', 'story-value', sl.value);
    if (sl.unit) { const u = document.createElement('span'); u.className = 'story-unit'; u.textContent = sl.unit; v.append(u); }
    for (const line of sl.lines) add('p', 'story-line', line);
    if (sl.track) root.append(trackRow(sl.track));
  } else if (sl.type === 'hero') {
    add('p', 'story-label', sl.label);
    const art = artSlot(sl.name, 'track', sl.art.id);
    art.classList.add('story-hero-art');
    if (sl.art.round) art.classList.add('is-round');
    root.append(art);
    add('p', 'story-name', sl.name);
    if (sl.sub) add('p', 'story-sub', sl.sub);
    add('p', 'story-line is-accent', sl.value);
  } else if (sl.type === 'list') {
    add('p', 'story-label', sl.label);
    const ol = add('ol', 'story-list');
    ol.start = sl.start;
    sl.items.forEach((it, k) => {
      const li = document.createElement('li');
      li.style.setProperty('--k', k); // 1行ずつ少し遅れて出す（CSS の animation-delay）
      const no = document.createElement('span'); no.className = 'story-no'; no.textContent = String(sl.start + k);
      const art = artSlot(it.name, 'track', it.id);
      if (it.round) art.classList.add('is-round');
      const txt = document.createElement('span'); txt.className = 'story-li-text';
      const n = document.createElement('span'); n.className = 'story-li-name'; n.textContent = it.name || '（不明）';
      txt.append(n);
      if (it.sub) { const sb = document.createElement('span'); sb.className = 'story-li-sub'; sb.textContent = it.sub; txt.append(sb); }
      const val = document.createElement('span'); val.className = 'story-li-value'; val.textContent = it.value;
      li.append(no, art, txt, val);
      ol.append(li);
    });
  } else if (sl.type === 'outro') {
    add('p', 'story-kicker', sl.kicker);
    add('h2', 'story-title', sl.title);
    const dl = add('dl', 'story-stats');
    for (const [k, v] of sl.stats) {
      const dt = document.createElement('dt'); dt.textContent = k;
      const dd = document.createElement('dd'); dd.textContent = v;
      dl.append(dt, dd);
    }
    const btns = add('div', 'story-actions');
    const mk = (text, cls, fn) => {
      const b = document.createElement('button');
      b.type = 'button'; b.className = cls; b.textContent = text;
      b.addEventListener('click', fn);
      btns.append(b);
    };
    mk('もう一度見る', 'btn story-btn-ghost', actions.restart);
    mk('画像で共有', 'btn btn-primary', () => { actions.close(); actions.onShare(); });
  }
  return root;
}

/** 曲名＋アーティストの小さな行（ジャケ写つき） */
function trackRow(t) {
  const row = document.createElement('div');
  row.className = 'story-track';
  const art = artSlot(t.name, 'track', t.id);
  const txt = document.createElement('span'); txt.className = 'story-li-text';
  const n = document.createElement('span'); n.className = 'story-li-name'; n.textContent = '♪ ' + (t.name || '（不明）');
  txt.append(n);
  if (t.sub) { const sb = document.createElement('span'); sb.className = 'story-li-sub'; sb.textContent = t.sub; txt.append(sb); }
  row.append(art, txt);
  return row;
}

// ---------- 文字の整形 ----------

/** 20240305 → "2024/3/5" */
function fmtYmd(num) { const { y, m, d } = splitDate(num); return `${y}/${m}/${d}`; }
/** 20240305 → "3月5日"（大きな文字で1行に収まるよう、年と曜日は fmtYDow で別の行に出す） */
function fmtMd(num) { const { m, d } = splitDate(num); return `${m}月${d}日`; }
/** 20240305 → "2024年3月5日（火）" */
function fmtFull(num) {
  const { y, m, d } = splitDate(num);
  return `${y}年${m}月${d}日（${DOW[new Date(y, m - 1, d).getDay()]}）`;
}
/** 20240305 → "2024年 火曜日" */
function fmtYDow(num) {
  const { y, m, d } = splitDate(num);
  return `${y}年 ${DOW[new Date(y, m - 1, d).getDay()]}曜日`;
}
/** 総時間（大きな数字用）：10時間以上は整数、それ未満は小数1桁 */
function fmtBigHours(ms) {
  const h = ms / 3600000;
  return h >= 10 ? fmtInt(Math.round(h)) : h.toFixed(1);
}
