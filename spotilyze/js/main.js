// =============================================================
// main.js : 画面の操作（イベント）と全体の流れ
// -------------------------------------------------------------
// 流れ：ファイル受け取り → parser.js で前処理 → analyze.js で集計 → charts.js で描画
// 状態（読み込んだデータ・設定）はこのファイルの state にだけ持つ。
// =============================================================

import { parseFiles } from './parser.js';
import { aggregate, dateBounds, dateToInput, inputToDate, artistIndex, unifyTrackIds, searchIndex, searchItems,
  comparePeriods, daysBetween, addDays, onThisDay, journeyMonthly, topN } from './analyze.js';
import {
  renderSummary, renderLoadReport, renderRanking, renderTimeline, renderHeatmap, renderArtistCard, renderAlbumCard, renderTrackCard,
  renderBehaviorStats, renderHBar, renderBump, renderStartYears, renderDiversity, foldOther, destroyCharts, applyChartTheme, fmtInt, fmtHoursMin,
} from './charts.js';
import {
  calendarYears, renderCalendar, scrollCalendarToLatest, renderBumpTable, renderObsessions, renderComebacks,
  renderCompletions, renderStarts, START_GROUPS, renderTimeBands, showColumn, renderOnThisDay,
  renderJourneys, renderDiversityTable, renderBests, renderStreaks, renderOneHits,
  renderMilestones, renderRepeats, renderAlbumBinges, renderSelfPicks, renderYearTops,
} from './insights.js';
import { isArtworkEnabled, hydrateArtwork } from './artwork.js';
import { buildShareData, renderShareImage } from './share.js';
import { buildStory, openStory } from './story.js';
import { renderYearCard } from './yearly.js';
import { renderCompareTable, renderCompareLists } from './compare.js';
import { isStorageAvailable, saveData, loadData, deleteData } from './storage.js';
import { recordKey } from './parser.js';

// Chart.js 全体の見た目をページの色に合わせる
applyChartTheme();

// OS のダーク/ライト設定が途中で切り替わったら、グラフを新しい色で作り直す
// （ヒートマップやカードは CSS 変数で色を決めているので、自動で切り替わる）
window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
  applyChartTheme();
  destroyCharts();
  if (state.result) render();
});

/** 次の描画が終わるまで待つ（重い処理の前に「読み込み中」を画面に出すため） */
const nextPaint = () => new Promise(r => requestAnimationFrame(() => setTimeout(r, 0)));

// ---------- アプリの状態 ----------
const state = {
  records: [],            // 前処理済みの全レコード
  seenNames: new Set(),   // 読み込み済みファイル名
  seenKeys: new Set(),    // 読み込み済みレコードのキー（重複除外用）
  reports: [],            // これまでに読み込んだファイルの結果（このブラウザに保存するときに一緒に保存）
  savedAt: null,          // このブラウザに保存した時刻（null = 保存していない）
  thresholdSec: 0,        // 「1再生」のしきい値（秒）。初期値 0 = すべての再生を数える
  result: null,           // 最新の集計結果（表示の切り替えではこれを使い回す）
  bounds: null,           // データ全体の最初・最後の日付と、含まれる年
  range: { from: null, to: null }, // 期間フィルター（null = 制限なし）
  artist: null,           // アーティスト絞り込み（null = 全員）
  album: null,            // アルバムの絞り込み { name, artist }（null = 全アルバム）
  track: null,            // 曲の絞り込み { id, name }（null = 全曲）
  // ※ artist / album / track は同時に指定できる（アーティスト › アルバム › 曲 の段階的な絞り込み）
  artists: null,          // { names: Set, firstListen: Map, trackFirstListen: Map }（絞り込みの候補・初めて聴いた日）
  search: null,           // 検索ボックス用の一覧（アーティスト・アルバム・曲）
  // 表示の設定（変えても再集計しない）
  rank: { type: 'artists', metric: 'plays', count: 25 },
  timelineUnit: 'monthly',
  timelineMetric: 'time', // 推移グラフの指標：time / plays / newTracks / artists
  journeyType: null,      // 「○○との出会い」で選んだ種類：artists / tracks / albums（null = 絞り込みに合わせたおすすめ）
  calendarYear: null,     // カレンダーで表示中の年（null = 期間内でいちばん新しい年）
  band: null,             // スマホで開いている時間帯のタブ（null = いちばん聴いている時間帯）
  otdMd: null,            // 「○年前の今日」で表示中の月日（1129 のような数値。null = 今日）
  tab: 'overview',        // 開いているタブ：overview / change / tracks / time / habits（URL・保存には入れない）
  panes: {},              // まとめた区画で選んでいる中身：区画のid → セクションのid（例 'boom-group' → 'comeback-section'）
  share: { kind: 'summary', shape: 'portrait' }, // 共有画像の種類（summary / artists / tracks / bests）と形（portrait / square）
  // 期間の比較：A・B それぞれ { from, to }（20240101 形式。null = まだ決めていない → 読み込み時に決める）
  compare: { a: null, b: null, type: 'artists' },
};

// ---------- 画面の要素 ----------
const $ = (id) => document.getElementById(id);
const el = {
  dropzone: $('dropzone'),
  fileInput: $('file-input'),
  sampleBtn: $('sample-btn'),
  saveCheck: $('save-check'),
  saveNote: $('save-note'),
  saveText: $('save-text'),
  saveDelete: $('save-delete'),
  resetBtn: $('reset-btn'),
  status: $('status'),
  loadReport: $('load-report'),
  loadDetails: $('load-details'),
  loadSummary: $('load-summary'),
  guide: $('guide'),
  hero: $('hero'),
  dashboard: $('dashboard'),
  dashMain: document.querySelector('.dash-main'),
  tabs: $('tabs'),
  threshold: $('threshold'),
  summary: $('summary'),
  rankType: $('rank-type'),
  rankMetric: $('rank-metric'),
  rankCount: $('rank-count'),
  ranking: $('ranking'),
  timelineUnit: $('timeline-unit'),
  timelineMetric: $('timeline-metric'),
  timelineNote: $('timeline-note'),
  timelineChart: $('timeline-chart'),
  periodYear: $('period-year'),
  periodFrom: $('period-from'),
  periodTo: $('period-to'),
  heatmap: $('heatmap'),
  heatmapPeak: $('heatmap-peak'),
  behaviorStats: $('behavior-stats'),
  reasonChart: $('reason-chart'),
  platformChart: $('platform-chart'),
  searchInput: $('search-input'),
  searchResults: $('search-results'),
  filterChips: $('filter-chips'),
  artistCard: $('artist-card'),
  yearCard: $('year-card'),
  shareBtn: $('share-btn'),
  storyBtn: $('story-btn'),
  story: $('story'),
  shareDialog: $('share-dialog'),
  rankingSection: $('ranking-section'),
  obsessionSection: $('obsession-section'),
  obsessionNote: $('obsession-note'),
  obsession: $('obsession'),
  comebackSection: $('comeback-section'),
  comebackNote: $('comeback-note'),
  comeback: $('comeback'),
  completeSection: $('complete-section'),
  completeNote: $('complete-note'),
  complete: $('complete'),
  bestSection: $('best-section'),
  bestGrid: $('best-grid'),
  streakSection: $('streak-section'),
  streak: $('streak'),
  onehitSection: $('onehit-section'),
  onehit: $('onehit'),
  mileSection: $('mile-section'),
  mile: $('mile'),
  repeatSection: $('repeat-section'),
  repeat: $('repeat'),
  bingeSection: $('binge-section'),
  binge: $('binge'),
  selfpickSection: $('selfpick-section'),
  selfpick: $('selfpick'),
  yeartopSection: $('yeartop-section'),
  yeartop: $('yeartop'),
  yeartopNote: $('yeartop-note'),
  startBar: $('start-bar'),
  startLegend: $('start-legend'),
  startYears: $('start-years'),
  startChart: $('start-chart'),
  bandSection: $('band-section'),
  bandTabs: $('band-tabs'),
  bandGrid: $('band-grid'),
  otdList: $('otd-list'),
  otdLabel: $('otd-label'),
  otdPrev: $('otd-prev'),
  otdNext: $('otd-next'),
  otdToday: $('otd-today'),
  journeySection: $('journey-section'),
  journey: $('journey'),
  journeyTitle: $('journey-title'),
  journeyType: $('journey-type'),
  journeyNote: $('journey-note'),
  diversitySection: $('diversity-section'),
  diversityChart: $('diversity-chart'),
  diversityTable: $('diversity-table'),
  controls: $('controls'),
  menuBtn: $('menu-btn'),
  menuDot: $('menu-dot'),
  drawerClose: $('drawer-close'),
  drawerBackdrop: $('drawer-backdrop'),
  controlsSummaryText: $('controls-summary-text'),
  shareLoading: $('share-loading'),
  shareImg: $('share-img'),
  shareSave: $('share-save'),
  shareSend: $('share-send'),
  shareKind: $('share-kind'),
  shareShape: $('share-shape'),
  bumpSection: $('bump-section'),
  bumpNote: $('bump-note'),
  bumpChart: $('bump-chart'),
  bumpTable: $('bump-table'),
  calendar: $('calendar'),
  calScroll: $('cal-scroll'),
  calStats: $('cal-stats'),
  calYear: $('cal-year'),
  calPrev: $('cal-prev'),
  calNext: $('cal-next'),
  compareType: $('compare-type'),
  compareTable: $('compare-table'),
  compareLists: $('compare-lists'),
  // 期間A・B の選択欄（年のセレクト・日付を指定するときの2つの入力欄）
  comparePick: Object.fromEntries(['a', 'b'].map(k => [k, {
    year: $(`compare-${k}-year`), dates: $(`compare-${k}-dates`), from: $(`compare-${k}-from`), to: $(`compare-${k}-to`),
  }])),
};

// ---------- ファイルの受け取り ----------

// 「ファイルを選択」ボタン
el.fileInput.addEventListener('change', () => {
  handleFiles([...el.fileInput.files]);
  el.fileInput.value = ''; // 同じファイルをもう一度選べるようにリセット
});

// ドラッグ＆ドロップ（dragover で preventDefault しないとドロップできない）
el.dropzone.addEventListener('dragover', (e) => {
  e.preventDefault();
  el.dropzone.classList.add('is-dragover');
});
el.dropzone.addEventListener('dragleave', () => el.dropzone.classList.remove('is-dragover'));
el.dropzone.addEventListener('drop', (e) => {
  e.preventDefault();
  el.dropzone.classList.remove('is-dragover');
  handleFiles([...e.dataTransfer.files]);
});
// ドロップエリアの外に落としたとき、ブラウザがJSONを開いてしまうのを防ぐ
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => e.preventDefault());

// 「サンプルデータで試す」：同じサイト内の sample/sample.json を読む（外部通信ではない）
el.sampleBtn.addEventListener('click', async () => {
  try {
    const res = await fetch('sample/sample.json');
    if (!res.ok) throw new Error(res.status);
    const blob = await res.blob();
    handleFiles([new File([blob], 'sample.json', { type: 'application/json' })]);
  } catch {
    setStatus('サンプルデータを読み込めませんでした。ローカルサーバー経由で開いているか確認してください。');
  }
});

// 「データをリセット」（このブラウザに保存していれば、保存も一緒に消す）
el.resetBtn.addEventListener('click', async () => {
  if (state.savedAt !== null) {
    if (!confirm('このブラウザに保存したデータも削除します。よろしいですか？')) return;
    if (!(await removeSaved())) return; // 消せなかったときは画面もそのままにする
  }
  el.saveCheck.checked = false;
  state.records = [];
  state.reports = [];
  state.seenNames.clear();
  state.seenKeys.clear();
  state.result = null;
  state.range = { from: null, to: null };
  state.artist = null;
  state.album = null;
  state.track = null;
  state.calendarYear = null;
  state.compare.a = state.compare.b = null;
  state.search = null;
  el.searchInput.value = '';
  closeSearch();
  syncRankTabs();
  renderFilterChips();
  el.loadReport.innerHTML = '';
  el.loadDetails.hidden = true;
  destroyCharts();
  setStatus('');
  showDashboard(false);
});

// ---------- 読み込み処理の本体 ----------

async function handleFiles(files) {
  if (el.fileInput.disabled) return; // 読み込み中に追加でドロップされたら無視
  const jsonFiles = files.filter(f => f.name.toLowerCase().endsWith('.json'));
  const ignored = files.length - jsonFiles.length;
  if (jsonFiles.length === 0) {
    setStatus('JSONファイル（.json）を選んでください。');
    return;
  }

  setBusy(true);
  const { records, reports } = await parseFiles(jsonFiles, state.seenNames, state.seenKeys,
    async (i, n, name) => {
      setStatus(`読み込み中… (${i}/${n}) ${name}`);
      await nextPaint();
    });
  setBusy(false);

  // 既存データに追加（何回かに分けてドロップしても1つのデータセットになる）
  // ※ push(...records) は数十万件だとエラーになることがあるので、ループで追加する
  for (const r of records) state.records.push(r);
  for (const r of reports) state.reports.push(r);

  renderLoadReport(el.loadReport, reports);
  const okCount = reports.filter(r => r.ok).length;
  const ngCount = reports.length - okCount;
  setStatus(
    `合計 ${fmtInt(state.records.length)} 件のデータ` +
    `（今回 成功 ${okCount} / スキップ ${ngCount} ファイル` +
    (ignored ? `、JSON以外の ${ignored} ファイルは無視` : '') + '）'
  );
  showLoadedData();

  // 「このブラウザに保存する」にチェックがあれば、増えたデータも含めて保存し直す
  if (el.saveCheck.checked && records.length > 0) await persist();
}

/** 読み込んだデータ（state.records）でダッシュボードを出す。ファイルを読んだとき・保存データを読み戻したときに共通 */
function showLoadedData() {
  // 同じ曲なのに曲IDが途中で変わっているもの（再発売など）を1曲にまとめる。
  // 後から追加したファイルに新しいIDがあることもあるので、毎回全レコードでやり直す
  unifyTrackIds(state.records);
  updateLoadSummary();

  if (state.records.length > 0) {
    setupPeriodOptions();
    setupCompareOptions();
    setupArtistOptions();
    const firstLoad = state.result === null;
    showDashboard(true);
    update();
    // 初めてダッシュボードを出したときは、今の履歴（このページ）に「絞り込みなし」の状態を記録しておく
    if (firstLoad) history.replaceState({ spotilyze: true, filter: currentFilter() }, '');
  }
}

/**
 * 読み込んだファイルの一覧は、普段は折りたたんで1行の見出しだけ見せる。
 * 見出しにはこれまでの合計（成功・スキップの数）を出し、押すと一覧が開く。
 */
function updateLoadSummary() {
  const ok = el.loadReport.querySelectorAll('li.ok').length;
  const ng = el.loadReport.querySelectorAll('li.ng').length;
  el.loadSummary.textContent = `読み込んだファイル：${ok} 個` + (ng ? `（スキップ ${ng} 個）` : '');
  el.loadDetails.hidden = ok + ng === 0;
  el.loadDetails.open = false; // 読み込むたびに閉じた状態に戻す
}

// ---------- このブラウザに保存（IndexedDB。保存・読み戻しの中身は storage.js） ----------

/** 今のデータを保存する。うまくいったら true */
async function persist() {
  setStatus('このブラウザに保存しています…');
  el.saveCheck.disabled = true;
  try {
    state.savedAt = await saveData({ records: state.records, names: [...state.seenNames], reports: state.reports });
    setStatus(`合計 ${fmtInt(state.records.length)} 件のデータを、このブラウザに保存しました`);
    return true;
  } catch (e) {
    // 容量が足りない・プライベートブラウズで使えない など
    console.error(e);
    el.saveCheck.checked = false;
    setStatus('このブラウザに保存できませんでした（空き容量が足りないか、プライベートブラウズでは使えない可能性があります）');
    return false;
  } finally {
    el.saveCheck.disabled = false;
    updateSaveNote();
  }
}

/** 保存を消す。うまくいったら true（画面のデータはそのまま） */
async function removeSaved() {
  try {
    await deleteData();
    state.savedAt = null;
    return true;
  } catch (e) {
    console.error(e);
    setStatus('保存したデータを削除できませんでした。もう一度お試しください');
    return false;
  } finally {
    updateSaveNote();
  }
}

/** チェックと「○月○日 ○:○○ に保存済み」の表示を、今の状態に合わせる */
function updateSaveNote() {
  const saved = state.savedAt !== null;
  el.saveCheck.checked = saved || el.saveCheck.checked;
  el.saveNote.hidden = !saved;
  if (saved) {
    const d = new Date(state.savedAt);
    const hm = `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}`;
    el.saveText.textContent = `${d.getMonth() + 1}月${d.getDate()}日 ${hm} に保存済み`;
  }
}

// チェックを入れたら、読み込み済みのデータをすぐ保存（まだ無ければ、次に読み込んだときに保存）。外したら保存を消す
el.saveCheck.addEventListener('change', async () => {
  if (el.saveCheck.checked) {
    if (state.records.length > 0) await persist();
  } else if (state.savedAt !== null) {
    if (await removeSaved()) setStatus('このブラウザに保存したデータを削除しました（画面のデータはそのままです）');
    else el.saveCheck.checked = true;
  }
});

// 「保存を削除」＝ チェックを外すのと同じ
el.saveDelete.addEventListener('click', async () => {
  if (await removeSaved()) {
    el.saveCheck.checked = false;
    setStatus('このブラウザに保存したデータを削除しました（画面のデータはそのままです）');
  }
});

/** ページを開いたとき：保存したデータがあれば読み戻して、そのままダッシュボードを出す */
async function restoreSaved() {
  if (!isStorageAvailable()) {
    el.saveCheck.disabled = true;
    el.saveCheck.parentElement.title = 'このブラウザでは保存できません';
    return;
  }
  let data;
  try {
    setBusy(true);
    setStatus('保存したデータを読み込み中…');
    await nextPaint();
    data = await loadData();
  } catch (e) {
    console.error(e); // 読めないときは、保存なしと同じ扱いにする
  } finally {
    setBusy(false);
  }
  // 読み込み中に、ユーザーが別のファイルを読み込んでいたら何もしない
  if (!data || state.records.length > 0) { setStatus(''); return; }

  state.records = data.records;
  state.reports = data.reports;
  for (const name of data.names) state.seenNames.add(name);
  for (const r of state.records) state.seenKeys.add(recordKey(r));
  state.savedAt = data.savedAt;
  updateSaveNote();
  renderLoadReport(el.loadReport, state.reports);
  setStatus(`このブラウザに保存したデータ（${fmtInt(state.records.length)} 件）を表示しています`);
  showLoadedData();
}

// ---------- 期間フィルター ----------

/** データを読み込んだあと、年の選択肢と日付入力の範囲を用意する */
function setupPeriodOptions() {
  state.bounds = dateBounds(state.records);
  const { min, max, years } = state.bounds;

  // 年の選択肢を作り直す（「全期間」と「指定した期間」は残す）
  for (const opt of [...el.periodYear.options]) {
    if (opt.value !== 'all' && opt.value !== 'custom') opt.remove();
  }
  const customOpt = el.periodYear.querySelector('option[value="custom"]');
  for (const y of years) {
    el.periodYear.insertBefore(new Option(`${y}年`, String(y)), customOpt);
  }

  // カレンダーで選べる範囲をデータの期間に合わせる
  for (const input of [el.periodFrom, el.periodTo]) {
    input.min = dateToInput(min);
    input.max = dateToInput(max);
  }
  // データを追加したときは、選んでいた期間を保ったまま表示を合わせる
  syncPeriodInputs();
}

/** state.range の内容を、セレクトと日付入力に反映する */
function syncPeriodInputs() {
  const { min, max } = state.bounds;
  const from = state.range.from ?? min;
  const to = state.range.to ?? max;
  el.periodFrom.value = dateToInput(from);
  el.periodTo.value = dateToInput(to);

  // 今の期間が「全期間」「ある年の1年間」のどれかに当たるか調べる
  let sel = 'custom';
  if (state.range.from === null && state.range.to === null) sel = 'all';
  else if (Math.floor(from / 10000) === Math.floor(to / 10000) &&
           from % 10000 === 101 && to % 10000 === 1231) sel = String(Math.floor(from / 10000));
  el.periodYear.value = sel;
  el.periodYear.querySelector('option[value="custom"]').hidden = sel !== 'custom';
}

// 年を選んだ → その年の 1/1〜12/31 にする
el.periodYear.addEventListener('change', () => {
  const v = el.periodYear.value;
  if (v === 'all') state.range = { from: null, to: null };
  else if (v !== 'custom') state.range = { from: Number(v) * 10000 + 101, to: Number(v) * 10000 + 1231 };
  syncPeriodInputs();
  update();
  // 年を選んで「○年のまとめ」が出たら、そこまでスクロールする
  // （アーティストなどで絞り込み中はまとめが出ないので、何もしない）
  if (!el.yearCard.hidden) {
    closeDrawer(); // スマホでは条件パネルを閉じて、まとめが見えるようにする
    state.tab = 'overview'; // まとめは「概要」タブにあるので、そこへ切り替える
    applyTab();
    scrollToSection(el.yearCard);
  }
});

// 日付を直接入力した → 指定した期間にする
for (const input of [el.periodFrom, el.periodTo]) {
  input.addEventListener('change', () => {
    let from = inputToDate(el.periodFrom.value);
    let to = inputToDate(el.periodTo.value);
    if (from === null || to === null) return; // 入力途中などで日付が不完全なときは何もしない
    if (from > to) [from, to] = [to, from];   // 開始と終了が逆なら入れ替える
    // データの全期間と同じなら「全期間」扱いにする
    const { min, max } = state.bounds;
    state.range = (from <= min && to >= max) ? { from: null, to: null } : { from, to };
    syncPeriodInputs();
    update();
  });
}

// ---------- 期間の比較 ----------

/** データを読み込んだあと、A・B の年の選択肢を作り、まだ決めていなければ最初の期間を決める */
function setupCompareOptions() {
  const { min, max, years } = state.bounds; // years は新しい順
  for (const pick of Object.values(el.comparePick)) {
    const opts = years.map(y => new Option(`${y}年`, String(y)));
    opts.push(new Option('日付を指定', 'custom'));
    pick.year.replaceChildren(...opts);
    for (const input of [pick.from, pick.to]) { input.min = dateToInput(min); input.max = dateToInput(max); }
  }
  if (state.compare.a === null) {
    const yearRange = (y) => ({ from: y * 10000 + 101, to: y * 10000 + 1231 });
    if (years.length >= 2) {
      // 最初は「去年（データの中で2番目に新しい年）と 今年（いちばん新しい年）」を比べる
      state.compare.a = yearRange(years[1]);
      state.compare.b = yearRange(years[0]);
    } else {
      // 1年ぶんしか無いときは、データの期間を前半・後半に分ける
      const days = daysBetween(min, max);
      const mid = addDays(min, Math.floor(days / 2) - 1);
      state.compare.a = { from: min, to: mid };
      state.compare.b = { from: addDays(mid, 1), to: max };
    }
  }
  syncComparePicker('a');
  syncComparePicker('b');
}

/** state.compare の期間を、選択欄の見た目に反映する（ちょうど1年ならその年、そうでなければ「日付を指定」） */
function syncComparePicker(side) {
  const pick = el.comparePick[side];
  const { from, to } = state.compare[side];
  const y = Math.floor(from / 10000);
  const isYear = from === y * 10000 + 101 && to === y * 10000 + 1231 && state.bounds.years.includes(y);
  pick.year.value = isYear ? String(y) : 'custom';
  pick.dates.hidden = isYear;
  pick.from.value = dateToInput(from);
  pick.to.value = dateToInput(to);
}

for (const side of ['a', 'b']) {
  const pick = el.comparePick[side];
  pick.year.addEventListener('change', () => {
    const v = pick.year.value;
    if (v === 'custom') {
      pick.dates.hidden = false; // 期間は今のまま、日付の入力欄を出すだけ
      return;
    }
    state.compare[side] = { from: Number(v) * 10000 + 101, to: Number(v) * 10000 + 1231 };
    syncComparePicker(side);
    drawCompare();
  });
  for (const input of [pick.from, pick.to]) {
    input.addEventListener('change', () => {
      let from = inputToDate(pick.from.value), to = inputToDate(pick.to.value);
      if (from === null || to === null) return; // 入力途中
      if (from > to) [from, to] = [to, from];
      state.compare[side] = { from, to };
      pick.from.value = dateToInput(from);
      pick.to.value = dateToInput(to);
      drawCompare();
    });
  }
}
setupSegmented(el.compareType, (v) => { state.compare.type = v; drawCompare(); });

/** 期間の比較を集計して描く（ダッシュボードの絞り込み・しきい値に合わせる。上の「期間」は使わない） */
function drawCompare() {
  const { a, b } = state.compare;
  if (!state.result || a === null) return;
  const sides = comparePeriods(state.records, {
    thresholdMs: state.thresholdSec * 1000,
    artist: state.artist,
    album: state.album,
    trackId: state.track?.id ?? null,
  }, a, b);
  // 「1日あたり」の日数は、データがある範囲に縮めて数える（データが始まる前の日まで数えると少なく出てしまうため）
  const days = [a, b].map(r => {
    const f = Math.max(r.from, state.bounds.min), t = Math.min(r.to, state.bounds.max);
    return f <= t ? daysBetween(f, t) : 1;
  });
  const oneArtist = state.artist !== null || state.album !== null;
  renderCompareTable(el.compareTable, sides, { showArtists: !oneArtist, days });

  // アーティストで絞り込み中は「アーティスト」のランキングは1組だけなので、ボタンを隠して「曲」にする
  const artistsBtn = el.compareType.querySelector('[data-value="artists"]');
  artistsBtn.hidden = oneArtist;
  if (oneArtist && state.compare.type === 'artists') el.compareType.querySelector('[data-value="tracks"]').click(); // click で drawCompare がもう一度呼ばれる
  // 曲で絞り込み中はランキングは要らない（1曲だけ）ので、表だけ出す
  el.compareType.hidden = state.track !== null;
  el.compareLists.hidden = state.track !== null;
  if (state.track !== null) return;
  renderCompareLists(el.compareLists, sides, state.compare.type, isArtworkEnabled());
  hydrateArtwork(el.compareLists);
}

// ---------- アーティスト絞り込み ----------

/** 絞り込みの見出しカード用の「初めて聴いた日」と、検索ボックス用の一覧を作る（読み込むたびに1回） */
function setupArtistOptions() {
  const idx = artistIndex(state.records);
  state.artists = {
    names: new Set(idx.names),
    firstListen: idx.firstListen,
    firstTrack: idx.firstTrack,   // アーティスト名 → いちばん最初に聴いた曲 { name, id }
    trackFirstListen: idx.trackFirstListen,
    albumFirstListen: idx.albumFirstListen,
    albumFirstTrack: idx.albumFirstTrack, // "アーティスト\u0000アルバム" → そのアルバムで最初に聴いた曲 { name, id }
  };
  state.search = searchIndex(state.records);
}

// 絞り込みは「アーティスト › アルバム › 曲」の3段。上の段を残したまま、下の段を足していける。
// 例：アーティストで絞り込む → その人の曲ランキングから曲を押す → 「アーティスト › ♪曲」

/**
 * 絞り込みを設定する共通の入口
 * @param {{artist?: string|null, album?: {name: string, artist: string}|null, track?: {id: string, name: string}|null}} f
 */
function setFilter(f, { push = true } = {}) {
  state.artist = f.artist ?? null;
  state.album = f.album ?? null;
  state.track = f.track ?? null;
  syncRankTabs();
  renderFilterChips();
  update();
  if (push) pushFilterHistory();
}

// ---------- ブラウザの「戻る」ボタンで、1つ前の絞り込みに戻れるようにする ----------
// 絞り込みを変えるたびに、ブラウザの履歴に1件追加する（History API の pushState）。
// 「戻る」を押すと popstate というイベントが起きるので、そこで履歴に保存しておいた絞り込みを復元する。
// ※ 絞り込みの内容は URL には書かず、history.state（ブラウザ内だけのメモ欄）に入れる。
//   URL に入れると、再読み込みしたときにアーティスト名などが GitHub Pages のサーバーに送られてしまうため。

/** 今の絞り込みを、履歴に保存できる形（ただのオブジェクト）にする */
function currentFilter() {
  return { artist: state.artist, album: state.album, track: state.track };
}

function pushFilterHistory() {
  history.pushState({ spotilyze: true, filter: currentFilter() }, '');
}

window.addEventListener('popstate', (e) => {
  if (!state.result) return; // データが無い（リセット後など）ときは何もしない
  const f = e.state?.spotilyze ? e.state.filter : {}; // 最初の画面まで戻ったら「絞り込みなし」
  closeDrawer();
  setFilter(f, { push: false }); // 戻るときは履歴を増やさない
});

/**
 * 絞り込みの段に合わせて、ランキングのタブを押せる/押せないにする。
 * （アーティストで絞り込み中は「アーティスト」タブ、アルバムで絞り込み中は「アルバム」タブも1件しかないので押せなくする）
 * 押せなくなったタブを開いていたら「曲」に切り替え、絞り込みを解除したら元のタブに戻す。
 */
let tabBeforeLock = null;
function syncRankTabs() {
  const tab = (v) => el.rankType.querySelector(`[data-value="${v}"]`);
  const artistLocked = state.artist !== null || state.album !== null;
  const albumLocked = state.album !== null;
  tab('artists').disabled = artistLocked;
  tab('albums').disabled = albumLocked;

  const cur = state.rank.type;
  if ((cur === 'artists' && artistLocked) || (cur === 'albums' && albumLocked)) {
    if (tabBeforeLock === null) tabBeforeLock = cur; // 元のタブを覚えておく
    tab('tracks').click();
  } else if (tabBeforeLock !== null && !tab(tabBeforeLock).disabled) {
    tab(tabBeforeLock).click(); // 押せるようになったので元のタブに戻す
    tabBeforeLock = null;
  }
}

/**
 * 絞り込み中は「チップ」を段ごとに並べ、そうでなければ入力欄を出す。
 * 各チップの ✕ はその段から下を解除（＝1段戻る）。途中の段の名前を押すと、その段まで戻る。
 */
// チップの先頭に付ける小さな線画アイコン（絵文字の代わり）。SVG の線の形（path の d）だけを種類ごとに持つ
const CHIP_ICON = {
  artist: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 20c0-4 4-6 8-6s8 2 8 6',  // 人
  album: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z', // レコード盤
  track: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', // 音符
};
function chipIcon(kind) {
  const NS = 'http://www.w3.org/2000/svg'; // SVG は普通の createElement ではなく、名前空間つきで作る
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', 'chip-icon');
  svg.setAttribute('aria-hidden', 'true');
  const path = document.createElementNS(NS, 'path');
  path.setAttribute('d', CHIP_ICON[kind]);
  svg.append(path);
  return svg;
}

function renderFilterChips() {
  const levels = [];
  if (state.artist !== null) levels.push({ kind: 'artist', label: state.artist, back: {} , to: { artist: state.artist } });
  if (state.album !== null) levels.push({ kind: 'album', label: state.album.name, back: { artist: state.artist }, to: { artist: state.artist, album: state.album } });
  if (state.track !== null) levels.push({ kind: 'track', label: state.track.name || '（不明）', back: { artist: state.artist, album: state.album }, to: null });

  const frag = document.createDocumentFragment();
  levels.forEach((lv, i) => {
    if (i > 0) {
      const sep = document.createElement('span');
      sep.className = 'chip-sep';
      sep.textContent = '›';
      sep.setAttribute('aria-hidden', 'true');
      frag.append(sep);
    }
    const chip = document.createElement('span');
    chip.className = 'chip';
    // 名前（ユーザー由来なので textContent）。最後の段以外は押すとその段まで戻るボタンにする
    const isLast = i === levels.length - 1;
    const name = document.createElement(isLast ? 'span' : 'button');
    name.className = 'chip-name';
    name.textContent = lv.label;
    if (!isLast) {
      name.type = 'button';
      name.title = 'ここまで戻る';
      name.addEventListener('click', () => setFilter(lv.to));
    }
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'chip-clear';
    clear.textContent = '✕';
    clear.setAttribute('aria-label', `「${lv.label}」の絞り込みを解除`);
    clear.addEventListener('click', () => setFilter(lv.back));
    chip.append(chipIcon(lv.kind), name, clear);
    frag.append(chip);
  });
  el.filterChips.replaceChildren(frag);

  el.filterChips.hidden = levels.length === 0;
}

// ---------- 検索ボックス ----------
// 文字を入れるたびに、名前にその文字を含むアーティスト・アルバム・曲を探して、入力欄の下に一覧で出す。
// 一覧から選ぶと（クリック or ↑↓キーで選んで Enter）、今の絞り込みを置きかえて、その条件で絞り込む。
// ※ 入力した文字はどこにも送らない（探すのはブラウザの中の一覧だけ）

let searchHits = [];   // 今、一覧に出している候補（上から順）
let searchActive = -1; // ↑↓キーで選んでいる候補の番号（-1 = どれも選んでいない）

// 候補を出す順番：アーティスト → 曲 → アルバム
const SEARCH_GROUPS = [
  { key: 'artists', label: 'アーティスト' },
  { key: 'tracks', label: '曲' },
  { key: 'albums', label: 'アルバム' },
];

function renderSearchResults() {
  const q = el.searchInput.value.trim();
  if (!state.search || q === '') { closeSearch(); return; }
  const found = searchItems(state.search, q, 5);
  searchHits = [];
  searchActive = -1;
  const frag = document.createDocumentFragment();
  for (const g of SEARCH_GROUPS) {
    if (found[g.key].length === 0) continue;
    const head = document.createElement('li');
    head.className = 'search-group';
    head.setAttribute('role', 'presentation');
    head.textContent = g.label;
    frag.append(head);
    for (const item of found[g.key]) {
      const i = searchHits.push(item) - 1;
      const li = document.createElement('li');
      li.id = `search-opt-${i}`;
      li.className = 'search-option';
      li.setAttribute('role', 'option');
      li.setAttribute('aria-selected', 'false');
      li.dataset.index = String(i);
      const text = document.createElement('span');
      text.className = 'search-text';
      const name = document.createElement('span');
      name.className = 'search-name';
      name.textContent = item.name || '（不明）'; // 名前はユーザー由来なので textContent
      text.append(name);
      if (item.kind !== 'artist' && item.artist) {
        const sub = document.createElement('span');
        sub.className = 'search-sub';
        sub.textContent = item.artist;
        text.append(sub);
      }
      li.append(chipIcon(item.kind), text);
      frag.append(li);
    }
  }
  if (searchHits.length === 0) {
    const none = document.createElement('li');
    none.className = 'search-empty';
    none.setAttribute('role', 'presentation');
    none.textContent = '見つかりません';
    frag.append(none);
  }
  el.searchResults.replaceChildren(frag);
  el.searchResults.hidden = false;
  el.searchInput.setAttribute('aria-expanded', 'true');
  el.searchInput.removeAttribute('aria-activedescendant');
}

function closeSearch() {
  el.searchResults.hidden = true;
  el.searchResults.replaceChildren();
  el.searchInput.setAttribute('aria-expanded', 'false');
  el.searchInput.removeAttribute('aria-activedescendant');
  searchHits = [];
  searchActive = -1;
}

/** ↑↓キーで選んでいる候補を、見た目と読み上げ（aria-activedescendant）に反映する */
function setSearchActive(i) {
  searchActive = i;
  for (const li of el.searchResults.querySelectorAll('.search-option')) {
    const on = Number(li.dataset.index) === i;
    li.setAttribute('aria-selected', String(on));
    if (on) li.scrollIntoView({ block: 'nearest' });
  }
  if (i >= 0) el.searchInput.setAttribute('aria-activedescendant', `search-opt-${i}`);
  else el.searchInput.removeAttribute('aria-activedescendant');
}

/** 候補を選んだ → その条件だけで絞り込み直す（今の絞り込みは置きかえる） */
function chooseSearchHit(item) {
  if (!item) return;
  if (item.kind === 'artist') setFilter({ artist: item.name });
  else if (item.kind === 'album') setFilter({ album: { name: item.name, artist: item.artist } });
  else setFilter({ track: { id: item.id, name: item.name } });
  el.searchInput.value = '';
  closeSearch();
  el.searchInput.blur(); // スマホではキーボードを閉じる
  closeDrawer();
  el.dashboard.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

el.searchInput.addEventListener('input', renderSearchResults);
el.searchInput.addEventListener('focus', renderSearchResults); // 文字が残っていれば一覧をもう一度出す
el.searchInput.addEventListener('keydown', (e) => {
  if (e.isComposing) return; // 日本語の変換中の Enter・矢印キーは、変換の操作なので何もしない
  const n = searchHits.length;
  if (e.key === 'ArrowDown' && n) { e.preventDefault(); setSearchActive((searchActive + 1) % n); }
  else if (e.key === 'ArrowUp' && n) { e.preventDefault(); setSearchActive(searchActive <= 0 ? n - 1 : searchActive - 1); }
  else if (e.key === 'Enter') {
    e.preventDefault();
    chooseSearchHit(searchHits[searchActive >= 0 ? searchActive : 0]); // 何も選んでいなければ一番上
  } else if (e.key === 'Escape' && !el.searchResults.hidden) {
    e.stopPropagation(); // パネル全体は閉じず、一覧だけ閉じる
    closeSearch();
  }
});
// mousedown で選ぶ（click だと、先に入力欄からフォーカスが外れて一覧が消えてしまうため）
el.searchResults.addEventListener('mousedown', (e) => {
  const li = e.target.closest('.search-option');
  e.preventDefault();
  if (li) chooseSearchHit(searchHits[Number(li.dataset.index)]);
});
el.searchInput.addEventListener('blur', closeSearch);

// キーボードショートカット：「/」で検索ボックスへ移動（GitHub や YouTube と同じ）
document.addEventListener('keydown', (e) => {
  if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
  // 文字を入力できる場所（入力欄・選択欄など）にいるときは、ふつうに「/」を入力させる
  const t = e.target;
  if (t instanceof HTMLElement && (t.isContentEditable || t.closest('input, textarea, select'))) return;
  if (el.dashboard.hidden) return; // データを読み込む前は検索ボックス自体がない
  // スマホ幅では検索ボックスがパネルの中にあるので、先にパネルを開く
  if (!window.matchMedia('(min-width: 720px)').matches) openDrawer();
  if (el.searchInput.getClientRects().length === 0) return; // まだ画面に出ていない（データ読み込み前など）
  e.preventDefault(); // 入力欄に「/」が入らないようにする
  el.searchInput.focus();
  el.searchInput.select();
});

// ランキングの名前を押した → 今の絞り込みを残したまま、1段下を追加して、ページ上部へ
// ランキングと年まとめのトップ5は、同じ部品なので同じ処理で絞り込む
el.ranking.addEventListener('click', onRankClick);
el.yearCard.addEventListener('click', onRankClick);
el.bumpTable.addEventListener('click', onRankClick);
el.obsession.addEventListener('click', onRankClick);
el.comeback.addEventListener('click', onRankClick);
el.complete.addEventListener('click', onRankClick);
el.bestGrid.addEventListener('click', onRankClick);
el.streak.addEventListener('click', onRankClick);
el.onehit.addEventListener('click', onRankClick);
el.mile.addEventListener('click', onRankClick);
el.repeat.addEventListener('click', onRankClick);
el.binge.addEventListener('click', onRankClick);
el.selfpick.addEventListener('click', onRankClick);
el.yeartop.addEventListener('click', onRankClick);
el.bandGrid.addEventListener('click', onRankClick);
el.otdList.addEventListener('click', onRankClick);
el.journey.addEventListener('click', onRankClick);
el.compareLists.addEventListener('click', onRankClick);
el.artistCard.addEventListener('click', onRankClick); // 見出しカードの「出会った曲」

function onRankClick(e) {
  const btn = e.target.closest('[data-artist], [data-album], [data-track-id]');
  if (!btn) return;
  if (btn.dataset.trackId !== undefined) {
    setFilter({ artist: state.artist, album: state.album, track: { id: btn.dataset.trackId, name: btn.textContent } });
  } else if (btn.dataset.album !== undefined) {
    setFilter({ artist: state.artist, album: { name: btn.dataset.album, artist: btn.dataset.albumArtist } });
  } else {
    setFilter({ artist: btn.dataset.artist });
  }
  el.dashboard.scrollIntoView({ behavior: 'smooth', block: 'start' });
}

// ---------- 共有画像 ----------

let shareFile = null;  // 作った PNG（File 形式。共有メニューに渡すため）
let shareUrl = null;   // プレビュー表示用の一時URL（blob:～）
let shareJob = 0;      // 作成中にもう一度押されたとき、古い結果を捨てるための番号

/**
 * 今の絞り込みで作れる画像の種類
 * - アーティスト Top10：絞り込み中は1組しかいないので作れない
 * - 曲 Top10：曲で絞り込み中は1曲しかないので作れない
 * - 自己ベスト：記録が無い（データが無い）ときは作れない
 */
function shareKinds() {
  const kinds = ['summary'];
  if (!state.artist && !state.album && !state.track) kinds.push('artists');
  if (!state.track) kinds.push('tracks');
  if (state.result?.bests) kinds.push('bests');
  return kinds;
}

/** 種類・形のボタンを state.share に合わせる（作れない種類のボタンは隠す） */
function syncShareOptions() {
  const kinds = shareKinds();
  if (!kinds.includes(state.share.kind)) state.share.kind = 'summary';
  for (const b of el.shareKind.querySelectorAll('button')) {
    b.hidden = !kinds.includes(b.dataset.value);
    b.setAttribute('aria-pressed', String(b.dataset.value === state.share.kind));
  }
  for (const b of el.shareShape.querySelectorAll('button')) {
    b.setAttribute('aria-pressed', String(b.dataset.value === state.share.shape));
  }
}

el.shareBtn.addEventListener('click', () => {
  if (!state.result) return;
  syncShareOptions();
  el.shareDialog.showModal();
  makeShareImage();
});
setupSegmented(el.shareKind, (v) => { state.share.kind = v; makeShareImage(); });
setupSegmented(el.shareShape, (v) => { state.share.shape = v; makeShareImage(); });

/** 今の種類・形で画像を作り直して、プレビューに出す */
async function makeShareImage() {
  const job = ++shareJob;
  // プレビューを「作成中」の状態にする
  el.shareImg.hidden = true;
  el.shareLoading.hidden = false;
  el.shareSave.disabled = true;
  el.shareSend.disabled = true;

  const { kind, shape } = state.share;
  // 年まとめが出ているときは、共有画像も「○年のまとめ」「○年のトップ曲」にする
  const year = yearForSummary();
  const data = buildShareData(state.result, state.artist, state.track, state.album, year, kind);
  const blob = await renderShareImage(data, shape);
  if (job !== shareJob) return; // 途中で作り直しが始まっていたら、この結果は使わない

  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  // ファイル名：「spotilyze-2024年まとめ.png」「spotilyze-トップ曲-20261201.png」など
  const kindName = { summary: '', artists: 'トップアーティスト-', tracks: 'トップ曲-', bests: '自己ベスト-' }[kind];
  const shapeName = shape === 'square' ? '-正方形' : '';
  const name = kind === 'summary' && year !== null
    ? `spotilyze-${year}年まとめ${shapeName}.png`
    : `spotilyze-${kindName}${year !== null ? year + '年' : stamp}${shapeName}.png`;
  shareFile = new File([blob], name, { type: 'image/png' });
  if (shareUrl) URL.revokeObjectURL(shareUrl); // 前の一時URLはメモリから解放
  shareUrl = URL.createObjectURL(blob);

  el.shareImg.src = shareUrl;
  el.shareImg.hidden = false;
  el.shareLoading.hidden = true;
  el.shareSave.disabled = false;
  // 共有メニュー（スマホの「共有」など）でファイルを送れるブラウザでだけ「共有」ボタンを出す
  const canShare = !!navigator.canShare && navigator.canShare({ files: [shareFile] });
  el.shareSend.hidden = !canShare;
  el.shareSend.disabled = !canShare;
}

// ---------- ストーリーで見る ----------
// 今の期間・絞り込みの内容で、1枚ずつめくる振り返りを再生する（中身と動きは story.js）
el.storyBtn.addEventListener('click', () => {
  if (!state.result) return;
  closeDrawer(); // スマホの条件パネルが開いていたら閉じる
  const slides = buildStory(state.result, {
    artist: state.artist, album: state.album, track: state.track, year: yearForSummary(),
  });
  // 最後のスライドの「画像で共有」は、ふつうの「画像で共有」ボタンと同じ動き
  openStory(el.story, slides, { onShare: () => el.shareBtn.click() });
});

/** PNG をダウンロードする（見えないリンクを作ってクリックする定番の方法） */
function saveShareImage() {
  if (!shareUrl) return;
  const a = document.createElement('a');
  a.href = shareUrl;
  a.download = shareFile.name;
  a.click();
}
el.shareSave.addEventListener('click', saveShareImage);

el.shareSend.addEventListener('click', async () => {
  try {
    await navigator.share({ files: [shareFile], title: 'Spotilyze' });
  } catch (e) {
    // ユーザーが共有メニューを閉じた（AbortError）ときは何もしない。それ以外の失敗は保存に切り替える
    if (e.name !== 'AbortError') saveShareImage();
  }
});

el.shareDialog.addEventListener('click', (e) => {
  if (e.target.closest('[data-close]')) el.shareDialog.close();
});

// ---------- 設定の変更 ----------

// しきい値：入力のたびに再集計すると重いので、打ち終わって 300ms 待ってから反映（debounce）
let thresholdTimer;
el.threshold.addEventListener('input', () => {
  clearTimeout(thresholdTimer);
  thresholdTimer = setTimeout(() => {
    const v = Number(el.threshold.value);
    if (!Number.isFinite(v) || v < 0) return; // 不正な値は無視
    state.thresholdSec = v;
    update();
  }, 300);
});

// ---------- 表示の切り替え（再集計しない） ----------

/**
 * 「曲 / アーティスト / アルバム」のような切り替えボタン群を動かす共通関数。
 * 押されたボタンだけ aria-pressed="true" にし、その data-value を onChange に渡す。
 */
function setupSegmented(groupEl, onChange) {
  groupEl.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-value]');
    if (!btn) return;
    for (const b of groupEl.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b === btn));
    }
    onChange(btn.dataset.value);
  });
}

setupSegmented(el.rankType, (v) => { state.rank.type = v; drawRanking(); });
setupSegmented(el.rankMetric, (v) => { state.rank.metric = v; drawRanking(); });
el.rankCount.addEventListener('change', () => { state.rank.count = Number(el.rankCount.value); drawRanking(); });
setupSegmented(el.timelineUnit, (v) => { state.timelineUnit = v; drawTimeline(); });
setupSegmented(el.timelineMetric, (v) => { state.timelineMetric = v; drawTimeline(); });
setupSegmented(el.journeyType, (v) => { state.journeyType = v; drawJourneys(); });

// 時間帯のタブ（スマホだけ表示）：選んだ列だけ見せる（ボタンは描くたびに作り直すが、外側の要素で受け取るので大丈夫）
setupSegmented(el.bandTabs, (v) => { state.band = v; showColumn(el.bandGrid, v); });

// 「○年前の今日」の「‹ ›」：1日ずつ前後に動かす。「今日」で今日に戻る
el.otdPrev.addEventListener('click', () => moveOtd(-1));
el.otdNext.addEventListener('click', () => moveOtd(+1));
el.otdToday.addEventListener('click', () => { state.otdMd = null; drawOnThisDay(); });
function moveOtd(step) {
  // うるう年（2024年）の中で動かすと、2月29日も通れる。年をまたいだら月日だけ取り出す
  state.otdMd = addDays(2024 * 10000 + currentOtdMd(), step) % 10000;
  drawOnThisDay();
}
/** 今日の月日（1129 のような数値） */
function todayMd() {
  const d = new Date();
  return (d.getMonth() + 1) * 100 + d.getDate();
}
function currentOtdMd() {
  return state.otdMd ?? todayMd();
}

// カレンダーの「‹ ›」：表示する年を1年ずつ切り替える（再集計しない）
el.calPrev.addEventListener('click', () => moveCalendarYear(-1));
el.calNext.addEventListener('click', () => moveCalendarYear(+1));
function moveCalendarYear(step) {
  const years = calendarYears(state.result.days);
  const i = years.indexOf(state.calendarYear);
  if (i < 0 || !years[i + step]) return;
  state.calendarYear = years[i + step];
  drawCalendar();
}

// ---------- スマホ用：ハンバーガーメニューで開く条件パネル ----------
// （PCでは CSS でハンバーガーを隠し、条件バーを上部に常に出しているので、ここは関係しない）

function openDrawer() {
  el.controls.classList.add('is-open');
  el.drawerBackdrop.hidden = false;
  document.documentElement.classList.add('drawer-open'); // 後ろのページのスクロールを止める
  el.menuBtn.setAttribute('aria-expanded', 'true');
  el.drawerClose.focus({ preventScroll: true }); // キーボード操作の人がすぐ操作できるように
}

function closeDrawer() {
  if (!el.controls.classList.contains('is-open')) return;
  el.controls.classList.remove('is-open');
  el.drawerBackdrop.hidden = true;
  document.documentElement.classList.remove('drawer-open');
  el.menuBtn.setAttribute('aria-expanded', 'false');
}

el.menuBtn.addEventListener('click', () => {
  if (el.controls.classList.contains('is-open')) closeDrawer();
  else openDrawer();
});
el.drawerClose.addEventListener('click', () => { closeDrawer(); el.menuBtn.focus(); });
el.drawerBackdrop.addEventListener('click', closeDrawer); // 暗い幕を押しても閉じる
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeDrawer(); });
// 画面を回転するなどして PC 幅になったら、パネル用の状態を片付ける
window.matchMedia('(min-width: 720px)').addEventListener('change', (e) => { if (e.matches) closeDrawer(); });
// 「画像で共有」を押したら、パネルを閉じてからプレビューを出す
el.shareBtn.addEventListener('click', closeDrawer);

// ---------- タブ（概要 / 変化 / 曲の記録 / 日と時間 / 聴き方） ----------
// 各セクションには index.html で data-tab="…" を付けてあり、選んだタブのセクションだけを見せる。
// 絞り込みの見出しカード（#artist-card）は data-tab を付けていないので、どのタブでも上に出る。
// 選んだタブは state.tab にだけ持つ（URL や保存には入れない。次に開いたときは「概要」から）
el.tabs.addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-tab]');
  if (!btn) return;
  if (btn.dataset.tab !== state.tab) { // 今のタブをもう一度押したときは、先頭に戻るだけ
    state.tab = btn.dataset.tab;
    applyTab();
    // 「聴いた日」のカレンダーは、見えていないあいだは横スクロールの位置を計算できないので、ここで合わせる
    if (state.tab === 'time') scrollCalendarToLatest(el.calScroll, el.calendar);
  }
  // 下までスクロールしていたら、タブの先頭まで戻す（切り替えたことがわかるように、なめらかにはしない）
  const top = tabTop();
  if (window.scrollY > top) window.scrollTo({ top, behavior: 'auto' });
});

/**
 * 選んでいるタブのセクションだけを見せる（render() のたびに呼ぶ）
 * 絞り込みなどで中身が1つも無くなったタブはボタンごと隠し、選んでいたタブが無くなったら「概要」に戻す
 */
function applyTab() {
  applyPaneGroups(); // まとめた区画の中身を先に決める（中身が1つも無い区画は隠れる → タブの判定に使う）
  const sections = [...el.dashMain.querySelectorAll(':scope > [data-tab]')];
  const filled = new Set(sections.filter(s => !s.hidden).map(s => s.dataset.tab)); // 中身のあるタブ
  if (!filled.has(state.tab)) state.tab = 'overview';
  for (const b of el.tabs.querySelectorAll('button[data-tab]')) {
    b.hidden = !filled.has(b.dataset.tab);
    b.setAttribute('aria-pressed', String(b.dataset.tab === state.tab));
  }
  // いちばん上に見えている区画には、上の区切り線を引かない（CSS の .is-tab-first）
  let first = el.artistCard.hidden ? null : el.artistCard;
  el.artistCard.classList.remove('is-tab-first');
  for (const s of sections) {
    const off = s.dataset.tab !== state.tab;
    s.classList.toggle('tab-off', off);
    s.classList.remove('is-tab-first');
    if (!off && !s.hidden && !first) first = s;
  }
  first?.classList.add('is-tab-first');
}

// ---------- 切り替えボタンで1つずつ見せる区画（.pane-group） ----------
// 例：「曲のブーム」＝ ハマった曲 / 再ブーム / リピート / 一気聴き。
// 中のセクション（.pane）を出すか隠すか（hidden）は今までどおり render() が決め、ここでは「どれを見せるか」だけを決める。
el.dashMain.addEventListener('click', (e) => {
  const btn = e.target.closest('.pane-switch button[data-pane]');
  if (!btn) return;
  const group = btn.closest('.pane-group');
  state.panes[group.id] = btn.dataset.pane;
  applyPaneGroups(); // 隠れていたグラフは、見えた時点で Chart.js が自動で今の幅に合わせる
});

/**
 * 各区画で、選んだ中身だけを見せる。選んでいたものが絞り込みなどで無くなったら、出せるものの先頭にする。
 * 出せるものが1つも無い区画は区画ごと隠す。ボタンが1つだけになったら切り替えは要らないので隠す
 */
function applyPaneGroups() {
  for (const group of el.dashMain.querySelectorAll('.pane-group')) {
    const panes = [...group.querySelectorAll(':scope > .pane')];
    const available = panes.filter(p => !p.hidden);
    group.hidden = available.length === 0;
    if (group.hidden) continue;
    let pick = available.find(p => p.id === state.panes[group.id]) ?? available[0];
    for (const p of panes) p.classList.toggle('pane-off', p !== pick);
    const sw = group.querySelector('.pane-switch');
    for (const b of sw.querySelectorAll('button[data-pane]')) {
      b.hidden = !available.some(p => p.id === b.dataset.pane);
      b.setAttribute('aria-pressed', String(b.dataset.pane === pick.id));
    }
    sw.hidden = available.length < 2;
  }
}

/** 固定ヘッダー（と、タブレット幅の固定バー）の高さ。スクロール位置の調整に使う */
function stickyOffset() {
  let offset = document.querySelector('.site-header').offsetHeight;
  // 720〜1023px では条件バーも上に固定されているので、その高さも足す
  if (window.matchMedia('(min-width: 720px) and (max-width: 1023.98px)').matches) {
    offset += el.controls.offsetHeight + 8;
  }
  return offset;
}

/** タブの並びが固定位置にくっつく直前のスクロール位置（＝タブの中身の先頭） */
function tabTop() {
  return Math.max(0, el.dashMain.getBoundingClientRect().top + window.scrollY - stickyOffset());
}

// 720〜1023px では、タブの並びを条件バーのすぐ下に固定するので、条件バーの高さを CSS に教える
new ResizeObserver(() => {
  document.documentElement.style.setProperty('--controls-h', el.controls.offsetHeight + 'px');
}).observe(el.controls);

/** セクションの上端が、固定ヘッダー・タブの並び（と、タブレット幅の固定バー）のすぐ下に来るようにスクロールする */
function scrollToSection(target) {
  const offset = stickyOffset() + el.tabs.offsetHeight + 12;
  const top = target.getBoundingClientRect().top + window.scrollY - offset;
  // 「視差効果を減らす」設定の人には、なめらかスクロールをしない
  const smooth = !window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  window.scrollTo({ top, behavior: smooth ? 'smooth' : 'auto' });
}

/** スマホのパネル見出しの下に出す「今の条件」（例：「2024年 · Paper Lanterns · 30秒以上」）を更新する */
function updateControlsSummary() {
  const opt = el.periodYear.selectedOptions[0];
  const period = el.periodYear.value === 'custom'
    ? `${el.periodFrom.value.replaceAll('-', '/')}〜${el.periodTo.value.replaceAll('-', '/')}`
    : (opt ? opt.textContent : '全期間');
  const parts = [period];
  if (state.artist !== null) parts.push(state.artist);
  if (state.album !== null) parts.push(state.album.name);
  if (state.track !== null) parts.push('♪ ' + (state.track.name || ''));
  if (state.thresholdSec > 0) parts.push(`${state.thresholdSec}秒以上`);
  el.controlsSummaryText.textContent = parts.join(' · '); // 名前はユーザー由来なので textContent
  // 初期状態から条件を変えているときは、ハンバーガーに小さな丸を出して気づけるようにする
  const changed = state.artist !== null || state.album !== null || state.track !== null ||
                  state.range.from !== null || state.range.to !== null || state.thresholdSec > 0;
  el.menuDot.hidden = !changed;
}

// ---------- 集計して描画 ----------

/** 現在の state で集計し直して、画面を全部更新する（データ・期間・しきい値が変わったときだけ） */
function update() {
  state.result = aggregate(state.records, {
    thresholdMs: state.thresholdSec * 1000,
    from: state.range.from,
    to: state.range.to,
    artist: state.artist,
    album: state.album,
    trackId: state.track?.id ?? null,
  });
  render();
}

/** 集計結果（state.result）を画面に描く。集計はしないので、色の切り替え時などにも使える */
function render() {
  renderSections();
  applyTab(); // 絞り込みで隠れたセクションに合わせて、タブを出し分ける
}

/** 各セクションを描く（隠す・出すもここで決める） */
function renderSections() {
  const res = state.result;
  updateControlsSummary();
  // 見出しカード：絞り込み中のときだけ。段が重なっているときは、いちばん下の段（曲 › アルバム › アーティスト の順）を出す
  el.artistCard.hidden = !res.artistFocus && !res.albumFocus && !res.trackFocus;
  if (res.trackFocus) {
    renderTrackCard(el.artistCard, res.trackFocus, state.artists.trackFirstListen.get(res.trackFocus.id));
  } else if (res.albumFocus) {
    const key = (res.albumFocus.artist || '') + '\u0000' + res.albumFocus.name;
    renderAlbumCard(el.artistCard, res.albumFocus, state.artists.albumFirstListen.get(key));
  } else if (res.artistFocus) {
    const name = res.artistFocus.name;
    renderArtistCard(el.artistCard, res.artistFocus, state.artists.firstListen.get(name), state.artists.firstTrack.get(name));
  }
  hydrateArtwork(el.artistCard);

  // 年まとめ：期間がちょうど1年（1/1〜12/31）で、絞り込みをしていないときだけ出す
  // 出しているときは、同じ数字が並ぶので、下の4枚のサマリーカードは隠す
  const year = yearForSummary();
  const showYear = year !== null;
  el.yearCard.hidden = !showYear;
  el.summary.hidden = showYear;
  if (showYear) {
    renderYearCard(el.yearCard, res, year, state.bounds, isArtworkEnabled());
    hydrateArtwork(el.yearCard);
  }
  renderSummary(el.summary, res.summary, state.thresholdSec);
  // 曲で絞り込み中は1曲しかないので、ランキングは隠す
  el.rankingSection.hidden = state.track !== null;
  drawRanking();
  drawTimeline();
  drawCompare();
  renderHeatmap(el.heatmap, el.heatmapPeak, res.heatmap);
  renderBehaviorStats(el.behaviorStats, res.behavior);
  drawCalendar();

  // ハマった曲・再ブーム：曲で絞り込み中は1曲しかないので隠す（目次のリンクも一緒に）
  const oneTrack = state.track !== null;
  // 最後まで聴いた曲も同じ（1曲だけなら、その曲の割合は見出しカード・サマリーでわかる）
  for (const section of [el.obsessionSection, el.comebackSection, el.completeSection]) section.hidden = oneTrack;
  if (!oneTrack) {
    renderObsessions(el.obsession, el.obsessionNote, res.obsessions, isArtworkEnabled());
    renderComebacks(el.comeback, el.comebackNote, res.comebacks, isArtworkEnabled());
    renderCompletions(el.complete, el.completeNote, res.completions, isArtworkEnabled());
    hydrateArtwork(el.obsession);
    hydrateArtwork(el.comeback);
    hydrateArtwork(el.complete);
  }

  // 時間帯ごとのトップ曲：曲で絞り込み中は隠す。アーティストかアルバムで絞り込み中は、アーティストの一覧は1組だけなので出さない
  el.bandSection.hidden = !res.timeBands;
  if (res.timeBands) {
    // スマホで最初に開くタブ：まだ選んでいなければ、いちばん聴いている時間帯
    const busiest = res.timeBands.reduce((a, b) => (b.ms > a.ms ? b : a)).key;
    renderTimeBands(el.bandGrid, el.bandTabs, res.timeBands, {
      active: state.band ?? busiest,
      showArtists: state.artist === null && state.album === null,
      art: isArtworkEnabled(),
    });
    hydrateArtwork(el.bandGrid);
  }

  // 自己ベスト：データがあれば出す（絞り込み中も、その中での記録を出す）
  el.bestSection.hidden = !res.bests;
  if (res.bests) renderBests(el.bestGrid, res.bests);

  // 聴き続けているアーティスト・1曲集中のアーティスト：絞り込みなしのときだけ
  el.streakSection.hidden = !res.streaks;
  if (res.streaks) { renderStreaks(el.streak, res.streaks, isArtworkEnabled()); hydrateArtwork(el.streak); }
  el.onehitSection.hidden = !res.oneHits;
  if (res.oneHits) { renderOneHits(el.onehit, res.oneHits, isArtworkEnabled()); hydrateArtwork(el.onehit); }

  // マイルストーン（データがあれば出す）・連続リピート記録（曲で絞り込み中は隠す）
  el.mileSection.hidden = !res.milestones;
  if (res.milestones) { renderMilestones(el.mile, res.milestones, isArtworkEnabled()); hydrateArtwork(el.mile); }
  el.repeatSection.hidden = !res.repeats;
  if (res.repeats) { renderRepeats(el.repeat, res.repeats, isArtworkEnabled()); hydrateArtwork(el.repeat); }

  // 一気に聴いたアルバム・自分で選んで聴く曲（曲で絞り込み中は隠す。後者は始まり方の記録が無いデータでも隠す）
  el.bingeSection.hidden = !res.albumBinges;
  if (res.albumBinges) { renderAlbumBinges(el.binge, res.albumBinges, isArtworkEnabled()); hydrateArtwork(el.binge); }
  el.selfpickSection.hidden = !res.selfPicks;
  if (res.selfPicks) { renderSelfPicks(el.selfpick, res.selfPicks, isArtworkEnabled()); hydrateArtwork(el.selfpick); }

  // 年ごとの1位（曲で絞り込み中・2年未満は隠す。アーティスト・アルバムで絞り込み中は曲だけ）
  el.yeartopSection.hidden = !res.yearTops;
  if (res.yearTops) {
    const showArtists = state.artist === null && state.album === null;
    el.yeartopNote.textContent = showArtists
      ? '各年でいちばん聴いた曲とアーティスト（再生回数。この期間に入っている年だけ）'
      : '各年でいちばん聴いた曲（再生回数。この期間・絞り込みの中で）';
    renderYearTops(el.yeartop, res.yearTops, { showArtists, art: isArtworkEnabled() });
    hydrateArtwork(el.yeartop);
  }

  drawOnThisDay();
  drawJourneys();

  // 再生の始まり方：内訳の帯と、2年以上あるときは年ごとの推移
  const starts = res.behavior.starts;
  renderStarts(el.startBar, el.startLegend, starts);
  const startRows = starts.years.filter(y => y.total > 0);
  el.startYears.hidden = startRows.length < 2;

  if (typeof Chart === 'undefined') return; // Chart.js が無いときは drawTimeline でメッセージ済み
  const total = res.behavior.musicCount;
  renderHBar('reason', el.reasonChart,
    foldOther(res.behavior.reasons.map(r => ({ label: r.label, value: r.count })), 7),
    (v) => `${fmtInt(v)} 回（${total ? (v / total * 100).toFixed(1) : 0}%）`);
  renderHBar('platform', el.platformChart,
    foldOther(res.behavior.platforms.map(p => ({ label: p.name, value: +(p.ms / 3600000).toFixed(2) })), 7),
    (v) => fmtHoursMin(v * 3600000));
  if (!el.startYears.hidden) renderStartYears(el.startChart, starts.years, START_GROUPS);

  // 順位の移り変わり：絞り込みなし、かつ2年以上にまたがるときだけ
  const ay = res.artistYears;
  el.bumpSection.hidden = !ay || ay.years.length < 2 || ay.series.length === 0;
  if (!el.bumpSection.hidden) {
    el.bumpNote.textContent = `この期間の再生回数トップ${ay.series.length}組の、年ごとの順位（${ay.maxRank}位より下は「圏外」）`;
    renderBump(el.bumpChart, ay);
    renderBumpTable(el.bumpTable, ay);
  }

  // 好みの広さ：絞り込みなし、かつ2年以上あるときだけ
  const dv = res.diversity;
  el.diversitySection.hidden = !dv || dv.length < 2;
  if (!el.diversitySection.hidden) {
    renderDiversity(el.diversityChart, dv);
    renderDiversityTable(el.diversityTable, dv);
  }
}

/** カレンダーを描く。表示する年が期間の外になっていたら、期間内でいちばん新しい年にする */
function drawCalendar() {
  const res = state.result;
  const years = calendarYears(res.days);
  if (years.length === 0) {
    el.calendar.replaceChildren();
    el.calStats.innerHTML = '';
    el.calYear.textContent = '—';
    el.calPrev.disabled = el.calNext.disabled = true;
    return;
  }
  if (!years.includes(state.calendarYear)) state.calendarYear = years[years.length - 1];
  const y = state.calendarYear;
  const i = years.indexOf(y);
  el.calYear.textContent = `${y}年`;
  el.calPrev.disabled = i === 0;
  el.calNext.disabled = i === years.length - 1;
  // マスを塗る範囲：期間の指定とデータの最初・最後の日の重なり（その外は「まだ使っていない時期」なので空白）
  const span = {
    from: Math.max(state.range.from ?? 0, state.bounds.min),
    to: Math.min(state.range.to ?? 99999999, state.bounds.max),
  };
  renderCalendar(el.calendar, el.calStats, res.days, y, span);
  scrollCalendarToLatest(el.calScroll, el.calendar);
}

/**
 * 「○○との出会い」を描く（上位10件はこの期間・絞り込みの中から、月別の回数はデータ全体）
 * 選べる種類は絞り込みで変わる：なし → アーティスト/曲/アルバム、アーティスト → 曲/アルバム、アルバム・曲 → 曲だけ
 */
function drawJourneys() {
  el.journeySection.hidden = false;
  let types;
  if (state.track !== null || state.album !== null) types = ['tracks'];
  else if (state.artist !== null) types = ['tracks', 'albums'];
  else types = ['artists', 'tracks', 'albums'];
  // 選んでいた種類が今は選べないときは、選べるものの先頭（おすすめ）にする
  const type = types.includes(state.journeyType) ? state.journeyType : types[0];
  for (const b of el.journeyType.querySelectorAll('button')) {
    b.hidden = !types.includes(b.dataset.value);
    b.setAttribute('aria-pressed', String(b.dataset.value === type));
  }
  el.journeyType.hidden = types.length < 2; // 1種類しかないなら切り替えボタンは要らない

  const label = { artists: 'アーティスト', tracks: '曲', albums: 'アルバム' }[type];
  el.journeyTitle.textContent = `${label}との出会い`;
  const count = state.track !== null ? '' : `この期間の再生回数トップ10${type === 'artists' ? '組' : ''}。`;
  el.journeyNote.textContent = type === 'tracks'
    ? `${count}初めて聴いた日と、データ全体での月別の再生回数（線の始まりが出会った月）`
    : `${count}出会った日・最初の曲と、データ全体での月別の再生回数（線の始まりが出会った月）`;

  const top = topN(state.result.rankings[type], 'plays', 10);
  const keyOf = {
    artists: a => a.name,
    albums: a => (a.artist || '') + '\u0000' + a.name, // analyze.js の JOURNEY_KEY.albums と同じ形
    tracks: t => t.id,
  }[type];
  const keys = top.map(keyOf);
  const monthly = journeyMonthly(state.records, keys, type, state.thresholdSec * 1000);
  const ix = state.artists;
  const rows = top.map((it, i) => {
    const k = keys[i];
    const first = type === 'artists' ? { date: ix.firstListen.get(k), track: ix.firstTrack.get(k) }
      : type === 'albums' ? { date: ix.albumFirstListen.get(k), track: ix.albumFirstTrack.get(k) }
      : { date: ix.trackFirstListen.get(k), track: null };
    return {
      name: it.name,
      artist: it.artist,
      trackId: type === 'tracks' ? it.id : (it.trackId ?? null),
      firstDate: first.date,
      firstTrack: first.track?.name ?? null,
      monthly: monthly.get(k),
    };
  }).filter(r => r.firstDate !== undefined);
  // 横軸：データの最初の月〜最後の月（全員共通）
  const months = [];
  const { min, max } = state.bounds;
  for (let y = Math.floor(min / 10000), m = Math.floor(min / 100) % 100; y * 100 + m <= Math.floor(max / 100); ) {
    months.push(y * 100 + m);
    if (++m > 12) { m = 1; y++; }
  }
  renderJourneys(el.journey, rows, months, isArtworkEnabled(), type, state.artist === null);
  hydrateArtwork(el.journey);
}

/** 「○年前の今日」を描く（期間に関係なくデータ全体から探す。絞り込みには合わせる） */
function drawOnThisDay() {
  if (!state.result) return;
  const md = currentOtdMd();
  const m = Math.floor(md / 100), d = md % 100;
  el.otdLabel.textContent = `${m}月${d}日`;
  el.otdToday.hidden = md === todayMd();
  const data = onThisDay(state.records, {
    thresholdMs: state.thresholdSec * 1000,
    artist: state.artist,
    album: state.album,
    trackId: state.track?.id ?? null,
  }, md);
  // 出す年：その日付がデータの範囲（最初の日〜最後の日）に入る年だけ。新しい年から順
  // （2月29日は、うるう年にしか無いので、その年だけ）
  const { min, max } = state.bounds;
  const years = [];
  for (let y = Math.floor(max / 10000); y >= Math.floor(min / 10000); y--) {
    const date = y * 10000 + md;
    const real = new Date(Date.UTC(y, m - 1, d)).getUTCDate() === d;
    if (real && date >= min && date <= max) years.push(y);
  }
  renderOnThisDay(el.otdList, data, years, new Date().getFullYear(), isArtworkEnabled());
  hydrateArtwork(el.otdList);
}

/** 期間がちょうど1年（その年の 1/1〜12/31）なら、その年。そうでなければ null */
function selectedYear() {
  const { from, to } = state.range;
  if (from === null || to === null) return null;
  const y = Math.floor(from / 10000);
  return from === y * 10000 + 101 && to === y * 10000 + 1231 ? y : null;
}

/** 年まとめを出す年（1年を選んでいて、絞り込みなし、その年のデータがある）。出さないなら null */
function yearForSummary() {
  const year = selectedYear();
  if (year === null || !state.result?.yearTotals.has(year)) return null;
  if (state.artist !== null || state.album !== null || state.track !== null) return null;
  return year;
}

function drawRanking() {
  if (!state.result) return;
  renderRanking(el.ranking, state.result.rankings, { ...state.rank, art: isArtworkEnabled() });
  hydrateArtwork(el.ranking); // 表示中の行のジャケ写を取りに行く
}

function drawTimeline() {
  if (!state.result) return;

  // 絞り込み中はアーティストが1組だけなので、「アーティスト」の推移は意味がない → ボタンを隠す
  const filtered = state.artist !== null || state.album !== null || state.track !== null;
  const artistsBtn = el.timelineMetric.querySelector('[data-value="artists"]');
  artistsBtn.hidden = filtered;
  if (filtered && state.timelineMetric === 'artists') {
    // 隠したボタンが選ばれていたら「時間」に戻す
    state.timelineMetric = 'time';
    for (const b of el.timelineMetric.querySelectorAll('button')) {
      b.setAttribute('aria-pressed', String(b.dataset.value === 'time'));
    }
  }

  // 選んだ指標の説明文
  const sec = state.thresholdSec;
  const playRule = sec > 0 ? `${sec}秒以上の再生` : 'すべての再生';
  el.timelineNote.textContent = {
    time: '楽曲・ポッドキャスト・動画の再生時間（短い再生も含む）',
    plays: `${playRule}を1回として数えています`,
    newTracks: `その曲を初めて再生した月（年）に1曲として数えています。読み込んだデータ全体で判定（${playRule}が対象）`,
    artists: `その月（年）に1回以上再生したアーティストの数（${playRule}が対象）`,
  }[state.timelineMetric];

  // CDN に繋がらない等で Chart.js が読み込めなかった場合は、グラフの代わりにメッセージを出す
  if (typeof Chart === 'undefined') {
    el.timelineChart.parentElement.textContent = 'グラフ描画ライブラリを読み込めませんでした（ネット接続を確認してください）';
    return;
  }
  renderTimeline(el.timelineChart, state.result.timeline[state.timelineUnit], state.timelineMetric);
}

function showDashboard(show) {
  el.dashboard.hidden = !show;
  el.guide.hidden = show;        // 読み込み後は案内を隠す
  el.hero.hidden = show;         // 見出しの一文も、読み込み後は不要なので隠す
  el.resetBtn.hidden = !show;
  el.menuBtn.hidden = !show;    // ハンバーガーはデータを読み込んだ後だけ出す（スマホのみ）
  if (!show) { closeDrawer(); state.tab = 'overview'; } // リセットしたら、次は「概要」から
  el.dropzone.classList.toggle('is-compact', show);
}

function setStatus(text) {
  el.status.textContent = text;
}

/** 読み込み中はボタンを押せなくして、くるくる（スピナー）を出す */
function setBusy(busy) {
  el.status.classList.toggle('is-busy', busy);
  for (const b of [el.sampleBtn, el.resetBtn]) b.disabled = busy;
  el.fileInput.disabled = busy;
  el.saveCheck.disabled = busy || !isStorageAvailable(); // 保存できないブラウザでは押せないまま
  el.dropzone.setAttribute('aria-busy', String(busy));
}

// ---------- 起動 ----------
// 保存したデータがあれば、ページを開いたときに自動で表示する（全部の準備が終わった最後に呼ぶ）
restoreSaved();
