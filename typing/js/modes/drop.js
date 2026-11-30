// 単語おとし:上から落ちてくる単語を、下に着く前に打って消す
// ・最初のキーで「その文字から打てる単語のうち、いちばん下のもの」を選び、打ち終わるまでその単語を打つ
// ・下に着くとライフが1つ減る。0 でゲームオーバー
// ・8個消すごとにレベルが上がり、落ちる速さと出てくる間隔が速くなる
// ・得点 = 消した単語のローマ字の長さ × そのときのレベル
const DropMode = (() => {
  const LIVES = 3;        // ライフの数
  const MAX_WORDS = 6;    // 画面に同時に出る単語の上限
  const PER_LEVEL = 8;    // 何個消すとレベルが上がるか
  const READY_TIME = 1.2; // 始まる前の「よーい」の秒数
  const fallTime = level => Math.max(3.2, 10 - (level - 1) * 0.6);      // 上から下まで落ちる秒数
  const spawnInterval = level => Math.max(0.8, 2.4 - (level - 1) * 0.15); // 次の単語が出るまでの秒数
  const $ = id => document.getElementById(id);

  let lang, field, words, target, stats, score, cleared, lives, level;
  let spawnTimer, elapsed, readyLeft, running, rafId, last, onEnd, bag;

  function start(l, endCallback) {
    lang = l; onEnd = endCallback;
    field = $('d-field');
    for (const el of field.querySelectorAll('.word')) el.remove();
    field.classList.toggle('is-en', lang === 'en');
    words = []; target = null; bag = [];
    stats = new Engine.Stats();
    score = 0; cleared = 0; lives = LIVES; level = 1;
    spawnTimer = 0; elapsed = 0; readyLeft = READY_TIME;
    running = true;
    hud();
    message('よーい…');
    Keyboard.highlight('');
    last = performance.now();
    rafId = requestAnimationFrame(loop);
  }

  // ---------- 毎フレームの処理 ----------
  function loop(now) {
    if (!running) return;
    const dt = Math.min(0.05, (now - last) / 1000); // タブを離れていたときに一気に進まないよう上限を付ける
    last = now;

    if (readyLeft > 0) {
      readyLeft -= dt;
      if (readyLeft <= 0) { message(''); spawn(); }
    } else {
      elapsed += dt;
      spawnTimer += dt;
      if (spawnTimer >= spawnInterval(level) || words.length === 0) { spawnTimer = 0; spawn(); }

      const H = field.clientHeight, speed = H / fallTime(level);
      for (const w of words.slice()) {
        w.y += speed * dt;
        place(w);
        if (w.y + w.h >= H) {
          landed(w);
          if (!running) return;
        }
      }
    }
    rafId = requestAnimationFrame(loop);
  }

  // 新しい単語を上に出す
  function spawn() {
    if (words.length >= MAX_WORDS) return;
    if (!bag.length) bag = Engine.shuffle(lang === 'ja' ? WORDS.jaWords : WORDS.enWords);
    const el = document.createElement('div');
    el.className = 'word';
    field.appendChild(el);
    const w = { p: Engine.makePrompt(bag.pop(), lang), el, x: 0, y: 0, h: 0 };
    renderWord(w);
    w.h = el.offsetHeight;
    w.x = 6 + Math.random() * Math.max(0, field.clientWidth - el.offsetWidth - 12);
    words.push(w);
    place(w);
    updateGuide();
  }

  // 単語が下に着いた
  function landed(w) {
    removeWord(w, 'fall');
    if (target === w) target = null;
    lives--;
    Sound.lose();
    flash(field, 'hit');
    hud();
    updateGuide();
    if (lives <= 0) gameOver();
  }

  // ---------- キー入力 ----------
  function onKey(k) {
    if (!running || readyLeft > 0 || !words.length) return;
    let w = target;
    if (!w) {
      // まだどれも打っていない → この文字から打てる単語のうち、いちばん下のものを選ぶ
      w = words.filter(x => x.p.matcher.test(k)).sort((a, b) => b.y - a.y)[0];
      if (!w) { miss(lowest()); return; }
      target = w;
      w.el.classList.add('locked');
    }
    const m = w.p.matcher;
    const expected = m.expected();
    if (m.key(k) === 'miss') { miss(w, expected); return; }

    stats.hit(k);
    if (m.finished()) {
      cleared++;
      stats.promptDone();
      score += m.done().length * level;
      removeWord(w, 'pop');
      target = null;
      level = 1 + Math.floor(cleared / PER_LEVEL);
      Sound.clear();
      hud();
    } else {
      Sound.type();
      renderWord(w);
    }
    updateGuide();
  }

  function miss(w, expected) {
    if (expected === undefined) expected = w ? w.p.matcher.expected() : '';
    stats.miss(expected);
    Sound.miss();
    Keyboard.flashMiss(expected);
    if (w) flash(w.el, 'miss');
  }

  // ---------- 終わり ----------
  function gameOver() {
    running = false;
    cancelAnimationFrame(rafId);
    Sound.end();
    KeyLog.add(stats.keyHits, stats.missKeys);
    const s = stats.summary(elapsed);
    onEnd({
      lang,
      main: score,
      stats: [
        ['消した単語', cleared],
        ['レベル', level],
        ['時間', Math.floor(elapsed) + '秒'],
        ['正確率', s.accuracy.toFixed(1) + '%'],
      ],
      topMiss: s.topMiss,
    });
  }

  function abort() {
    running = false;
    cancelAnimationFrame(rafId);
    for (const el of field.querySelectorAll('.word')) el.remove();
    words = [];
  }

  // ---------- 表示 ----------
  function renderWord(w) {
    const m = w.p.matcher, esc = Engine.esc;
    const roma = `<div class="w-roma"><span class="done">${esc(m.done())}</span>${esc(m.rest())}</div>`;
    w.el.innerHTML = lang === 'ja' ? `<div class="w-text">${esc(w.p.text)}</div>${roma}` : roma;
  }
  function place(w) { w.el.style.transform = `translate(${w.x}px, ${w.y}px)`; }

  function removeWord(w, effect) {
    words.splice(words.indexOf(w), 1);
    w.el.classList.add(effect);
    setTimeout(() => w.el.remove(), 260);
  }

  const lowest = () => words.reduce((a, b) => (!a || b.y > a.y ? b : a), null);

  // キーボードガイドは、打っている単語(なければいちばん下の単語)の次のキー
  function updateGuide() {
    const w = target || lowest();
    Keyboard.highlight(w ? w.p.matcher.expected() : '');
  }

  function hud() {
    $('d-lives').innerHTML = Array.from({ length: LIVES }, (_, i) => `<span class="${i < lives ? 'on' : ''}">♥</span>`).join('');
    $('d-level').textContent = level;
    $('d-score').textContent = score;
  }
  function message(t) { $('d-msg').textContent = t; $('d-msg').hidden = !t; }
  function flash(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  return { start, onKey, abort };
})();
