// 画面の切り替え・設定・記録の保存
(() => {
  const $ = id => document.getElementById(id);

  // ---------- localStorage(使えない環境でも止まらないように try/catch) ----------
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };

  // ---------- モードの一覧 ----------
  // obj:   start(lang, 終わったときの関数) / onKey(k) / abort() を持つオブジェクト
  // screen: プレイ中に出す画面の id。best: ベスト記録のキーの頭(後ろに -ja / -en が付く)
  // 終わったときの関数には { lang, main(大きく出す数), stats: [[名前, 値]...], topMiss: [[キー, 値]...], keysTitle?(キー欄の見出し) } が渡される
  const MODES = {
    score: { name: 'スコアアタック', obj: ScoreMode, screen: 'play', best: 'typing-score-best', unit: '打' },
    drop: { name: '単語おとし', obj: DropMode, screen: 'drop', best: 'typing-drop-best', unit: '点' },
    weak: { name: '苦手キー練習', obj: WeakMode, screen: 'weak', best: 'typing-weak-best', unit: '%' },
  };

  // ---------- 状態 ----------
  let screen = 'home';                                       // home / result / 各モードの画面
  let lang = store.get('typing-lang') === 'en' ? 'en' : 'ja'; // 日本語 / 英語
  let mode = 'score';                                        // いま遊んでいる(最後に遊んだ)モード
  let shareText = '';      // 結果画面の「結果をシェア」で送る文
  let resultLockUntil = 0; // 結果画面が出た直後のキーで「もう一度」にならないようにする

  const bestOf = (id, l) => Number(store.get(MODES[id].best + '-' + l)) || 0;
  const isPlaying = () => Object.values(MODES).some(m => m.screen === screen);

  function show(name) {
    screen = name;
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== name;
    $('ime').hidden = true;
    // キーボードと IME の注意は1つずつしかないので、表示する画面に引っ越す
    const slot = $(name).querySelector('.slot');
    if (slot) { slot.appendChild($('ime')); slot.appendChild($('keyboard')); }
    // クリックしたボタンにフォーカスが残ると、スペースキーでもう一度押されてしまうので外す
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  function goHome() {
    if (isPlaying()) MODES[mode].obj.abort();
    show('home');
    renderHome();
  }

  // ---------- メニュー ----------
  function setLang(l) {
    lang = l;
    store.set('typing-lang', l);
    for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', b.dataset.lang === l);
    renderHome();
  }
  function renderHome() {
    for (const id in MODES) {
      const n = bestOf(id, lang);
      $('best-' + id).textContent = n > 0 ? `ベスト ${n} ${MODES[id].unit}` : '';
    }
    renderWeak();
  }

  // 苦手なキー(KeyLog の記録から、ミスの割合が高い順)
  function renderWeak() {
    const list = KeyLog.weakest(8);
    $('weak-keys').innerHTML = list.length
      ? list.map(x => `<span class="keychip"><kbd>${Engine.esc(x.key === ' ' ? 'Space' : x.key)}</kbd>${Math.round(x.rate * 100)}%</span>`).join('')
      : '<span class="muted">まだ記録がありません。どれかのモードを最後まで遊ぶと記録されます。</span>';
    $('btn-weak-reset').hidden = !list.length;
  }

  // オン/オフの設定(初期値はオン。'0' が入っているときだけオフ)
  function bindOption(id, storeKey, apply) {
    const box = $(id);
    box.checked = store.get(storeKey) !== '0';
    apply(box.checked);
    box.addEventListener('change', () => { store.set(storeKey, box.checked ? '1' : '0'); apply(box.checked); });
  }

  function startMode(id) {
    mode = id;
    show(MODES[id].screen);
    MODES[id].obj.start(lang, showResult);
  }

  // ---------- 結果 ----------
  function showResult(r) {
    const M = MODES[mode];
    const prev = bestOf(mode, r.lang);
    const isBest = r.main > prev;
    if (isBest) store.set(M.best + '-' + r.lang, r.main);

    $('r-mode').textContent = M.name;
    $('r-lang').textContent = r.lang === 'ja' ? '日本語' : 'English';
    $('r-score').textContent = r.main;
    $('r-unit').textContent = M.unit;
    $('r-best').textContent = isBest
      ? (prev > 0 ? `ベスト更新!(前回 ${prev} ${M.unit})` : 'はじめての記録!')
      : `ベスト ${prev} ${M.unit}`;
    $('r-best').classList.toggle('new', isBest);
    $('r-stats').innerHTML = r.stats
      .map(([label, value]) => `<div><dt>${Engine.esc(label)}</dt><dd>${Engine.esc(value)}</dd></div>`).join('');
    $('r-keys-title').textContent = r.keysTitle || 'ミスの多かったキー';
    $('r-keys').innerHTML = r.topMiss.length
      ? r.topMiss.map(([k, n]) => `<span class="keychip"><kbd>${Engine.esc(k === ' ' ? 'Space' : k)}</kbd>${n}</span>`).join('')
      : '<span class="muted">ミスなし!</span>';

    // シェアする文(例:タイピング「スコアアタック」日本語で 245打!)
    shareText = `タイピング「${M.name}」${r.lang === 'ja' ? '日本語' : 'English'}で ${r.main}${M.unit}!` +
      (isBest ? '(ベスト更新)' : '');

    show('result');
    resultLockUntil = performance.now() + 700;
  }

  // ---------- キー入力 ----------
  document.addEventListener('keydown', e => {
    if (isPlaying()) {
      if (e.key === 'Escape') { goHome(); return; }
      const k = Engine.keyOf(e);
      if (k === 'IME') { $('ime').hidden = false; return; }
      if (!k) return;
      e.preventDefault(); // スペースでのスクロールや Firefox のクイック検索を止める
      $('ime').hidden = true;
      MODES[mode].obj.onKey(k);
    } else if (screen === 'result') {
      if (performance.now() < resultLockUntil) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); startMode(mode); }
      else if (e.key === 'Escape') goHome();
    }
  });

  // ---------- ボタン ----------
  for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => setLang(b.dataset.lang));
  for (const id in MODES) $('mode-' + id).addEventListener('click', () => startMode(id));
  for (const b of document.querySelectorAll('.btn-quit')) b.addEventListener('click', goHome);
  $('btn-retry').addEventListener('click', () => startMode(mode));
  $('btn-home').addEventListener('click', goHome);
  // share.js(../games/share.js)が読めなかったときはボタンを出さない
  if (window.GameShare) $('btn-share').addEventListener('click', e => { e.currentTarget.blur(); GameShare.share(shareText); });
  else $('btn-share').hidden = true;

  $('btn-weak-reset').addEventListener('click', () => {
    if (confirm('苦手なキーの記録を消しますか?')) { KeyLog.reset(); renderWeak(); }
  });

  Keyboard.mount($('keyboard'));
  bindOption('opt-kbd', 'typing-kbd', on => { $('keyboard').hidden = !on; });
  bindOption('opt-sound', 'typing-sound', on => Sound.setEnabled(on));

  // タッチだけの端末ではキーボードが必要なことを案内する
  if (matchMedia('(hover: none) and (pointer: coarse)').matches) $('touch-notice').hidden = false;

  setLang(lang);
  show('home');
})();
