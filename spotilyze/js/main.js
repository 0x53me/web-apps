// =============================================================
// main.js : 画面の操作（イベント）と全体の流れ
// -------------------------------------------------------------
// 流れ：ファイル受け取り → parser.js で前処理 → analyze.js で集計 → charts.js で描画
// 状態（読み込んだデータ・設定）はこのファイルの state にだけ持つ。
// =============================================================

import { parseFiles } from './parser.js';
import { aggregate } from './analyze.js';
import { renderSummary, renderLoadReport, fmtInt } from './charts.js';

// ---------- アプリの状態 ----------
const state = {
  records: [],            // 前処理済みの全レコード
  seenNames: new Set(),   // 読み込み済みファイル名
  seenKeys: new Set(),    // 読み込み済みレコードのキー（重複除外用）
  thresholdSec: 30,       // 「1再生」のしきい値（秒）
};

// ---------- 画面の要素 ----------
const $ = (id) => document.getElementById(id);
const el = {
  dropzone: $('dropzone'),
  fileInput: $('file-input'),
  sampleBtn: $('sample-btn'),
  resetBtn: $('reset-btn'),
  status: $('status'),
  loadReport: $('load-report'),
  guide: $('guide'),
  dashboard: $('dashboard'),
  threshold: $('threshold'),
  summary: $('summary'),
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

// 「データをリセット」
el.resetBtn.addEventListener('click', () => {
  state.records = [];
  state.seenNames.clear();
  state.seenKeys.clear();
  el.loadReport.innerHTML = '';
  setStatus('');
  showDashboard(false);
});

// ---------- 読み込み処理の本体 ----------

async function handleFiles(files) {
  const jsonFiles = files.filter(f => f.name.toLowerCase().endsWith('.json'));
  const ignored = files.length - jsonFiles.length;
  if (jsonFiles.length === 0) {
    setStatus('JSONファイル（.json）を選んでください。');
    return;
  }

  setStatus(`${jsonFiles.length} 個のファイルを読み込み中…`);
  const { records, reports } = await parseFiles(jsonFiles, state.seenNames, state.seenKeys);

  // 既存データに追加（何回かに分けてドロップしても1つのデータセットになる）
  // ※ push(...records) は数十万件だとエラーになることがあるので、ループで追加する
  for (const r of records) state.records.push(r);

  renderLoadReport(el.loadReport, reports);
  const okCount = reports.filter(r => r.ok).length;
  const ngCount = reports.length - okCount;
  setStatus(
    `合計 ${fmtInt(state.records.length)} 件のデータ` +
    `（今回 成功 ${okCount} / スキップ ${ngCount} ファイル` +
    (ignored ? `、JSON以外の ${ignored} ファイルは無視` : '') + '）'
  );

  if (state.records.length > 0) {
    showDashboard(true);
    update();
  }
}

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

// ---------- 集計して描画 ----------

/** 現在の state で集計し直して、画面を更新する */
function update() {
  const result = aggregate(state.records, { thresholdMs: state.thresholdSec * 1000 });
  renderSummary(el.summary, result.summary, state.thresholdSec);
}

function showDashboard(show) {
  el.dashboard.hidden = !show;
  el.guide.hidden = show;        // 読み込み後は案内を隠す
  el.resetBtn.hidden = !show;
  el.dropzone.classList.toggle('is-compact', show);
}

function setStatus(text) {
  el.status.textContent = text;
}
