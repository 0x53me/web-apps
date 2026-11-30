// 画面の切り替え・設定・記録の保存
(() => {
  const $ = id => document.getElementById(id);

  // ---------- localStorage(使えない環境でも止まらないように try/catch) ----------
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  const bestKey = lang => 'typing-score-best-' + lang;

  // ---------- 状態 ----------
  let screen = 'home';                                       // home / play / result
  let lang = store.get('typing-lang') === 'en' ? 'en' : 'ja'; // 日本語 / 英語
  let resultLockUntil = 0; // 結果画面が出た直後のキーで「もう一度」にならないようにする

  function show(name) {
    screen = name;
    for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== name;
    $('ime').hidden = true;
    // クリックしたボタンにフォーカスが残ると、スペースキーでもう一度押されてしまうので外す
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur();
  }

  // ---------- メニュー ----------
  function setLang(l) {
    lang = l;
    store.set('typing-lang', l);
    for (const b of document.querySelectorAll('[data-lang]')) b.setAttribute('aria-pressed', b.dataset.lang === l);
    renderBest();
  }
  function renderBest() {
    const n = Number(store.get(bestKey(lang))) || 0;
    $('best-score').textContent = n > 0 ? `ベスト ${n} 打` : '';
    renderWeak();
  }

  // 苦手なキー(KeyLog の記録から、ミスの割合が高い順)
  function renderWeak() {
    const list = KeyLog.weakest(8);
    $('weak-keys').innerHTML = list.length
      ? list.map(x => `<span class="keychip"><kbd>${Engine.esc(x.key === ' ' ? 'Space' : x.key)}</kbd>${Math.round(x.rate * 100)}%</span>`).join('')
      : '<span class="muted">まだ記録がありません。スコアアタックを最後まで遊ぶと記録されます。</span>';
    $('btn-weak-reset').hidden = !list.length;
  }

  // オン/オフの設定(初期値はオン。'0' が入っているときだけオフ)
  function bindOption(id, storeKey, apply) {
    const box = $(id);
    box.checked = store.get(storeKey) !== '0';
    apply(box.checked);
    box.addEventListener('change', () => { store.set(storeKey, box.checked ? '1' : '0'); apply(box.checked); });
  }

  function startScore() {
    show('play');
    ScoreMode.start(lang, showResult);
  }

  // ---------- 結果 ----------
  function showResult(r) {
    const prev = Number(store.get(bestKey(r.lang))) || 0;
    const isBest = r.correct > prev;
    if (isBest) store.set(bestKey(r.lang), r.correct);

    $('r-lang').textContent = r.lang === 'ja' ? '日本語' : 'English';
    $('r-score').textContent = r.correct;
    $('r-best').textContent = isBest ? (prev > 0 ? `ベスト更新!(前回 ${prev} 打)` : 'はじめての記録!') : `ベスト ${prev} 打`;
    $('r-best').classList.toggle('new', isBest);
    $('r-speed').textContent = r.lang === 'en'
      ? `${Math.round(r.wpm)} WPM`
      : `${r.kps.toFixed(1)} 打/秒`;
    $('r-acc').textContent = r.accuracy.toFixed(1) + '%';
    $('r-miss').textContent = r.misses;
    $('r-prompts').textContent = r.prompts;
    $('r-keys').innerHTML = r.topMiss.length
      ? r.topMiss.map(([k, n]) => `<span class="keychip"><kbd>${Engine.esc(k === ' ' ? 'Space' : k)}</kbd>${n}</span>`).join('')
      : '<span class="muted">ミスなし!</span>';

    show('result');
    resultLockUntil = performance.now() + 700;
  }

  // ---------- キー入力 ----------
  document.addEventListener('keydown', e => {
    if (screen === 'play') {
      if (e.key === 'Escape') { ScoreMode.abort(); show('home'); renderBest(); return; }
      const k = Engine.keyOf(e);
      if (k === 'IME') { $('ime').hidden = false; return; }
      if (!k) return;
      e.preventDefault(); // スペースでのスクロールや Firefox のクイック検索を止める
      $('ime').hidden = true;
      ScoreMode.onKey(k);
    } else if (screen === 'result') {
      if (performance.now() < resultLockUntil) return;
      if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); startScore(); }
      else if (e.key === 'Escape') { show('home'); renderBest(); }
    }
  });

  // ---------- ボタン ----------
  for (const b of document.querySelectorAll('[data-lang]')) b.addEventListener('click', () => setLang(b.dataset.lang));
  $('mode-score').addEventListener('click', startScore);
  $('btn-retry').addEventListener('click', startScore);
  $('btn-home').addEventListener('click', () => { show('home'); renderBest(); });
  $('btn-quit').addEventListener('click', () => { ScoreMode.abort(); show('home'); renderBest(); });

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
