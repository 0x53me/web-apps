// スコアアタック:60秒で正しく打てたキーの数を競う
// 最初のキーを打った瞬間から時間が減り始める
const ScoreMode = (() => {
  const LIMIT = 60; // 制限時間(秒)
  const $ = id => document.getElementById(id);

  let lang, bag, prompt, stats, startAt, running, finished, rafId, onEnd;

  // 次のお題を出す(全部出し切るまで同じお題は出ない)
  function nextPrompt() {
    if (!bag.length) bag = Engine.shuffle(WORDS[lang]);
    prompt = Engine.makePrompt(bag.pop(), lang);
    render();
  }

  function start(l, endCallback) {
    lang = l; onEnd = endCallback;
    bag = []; stats = new Engine.Stats();
    running = false; finished = false; startAt = 0;
    $('prompt').classList.toggle('is-en', lang === 'en');
    $('time').textContent = LIMIT;
    $('score').textContent = 0;
    $('bar-fill').style.transform = 'scaleX(1)';
    $('hint').hidden = false;
    nextPrompt();
  }

  // 1キーごとに呼ばれる
  function onKey(k) {
    if (finished) return;
    if (!running) { // 最初のキーでスタート
      running = true;
      startAt = performance.now();
      $('hint').hidden = true;
      rafId = requestAnimationFrame(loop);
    }
    const m = prompt.matcher;
    const expected = m.expected();
    if (m.key(k) === 'miss') {
      stats.miss(expected);
      Sound.miss();
      Keyboard.flashMiss(expected);
      flashMiss();
    } else {
      stats.hit(k);
      if (m.finished()) { stats.promptDone(); Sound.clear(); nextPrompt(); }
      else { Sound.type(); render(); }
    }
    $('score').textContent = stats.correct;
  }

  // 残り時間の表示。0 になったら終了
  function loop(now) {
    const left = Math.max(0, LIMIT - (now - startAt) / 1000);
    $('time').textContent = Math.ceil(left);
    $('bar-fill').style.transform = `scaleX(${left / LIMIT})`;
    if (left <= 0) { finish(); return; }
    rafId = requestAnimationFrame(loop);
  }

  function finish() {
    finished = true;
    cancelAnimationFrame(rafId);
    Sound.end();
    KeyLog.add(stats.keyHits, stats.missKeys); // 苦手キーの記録に足す(途中でやめたときは足さない)
    const s = stats.summary(LIMIT);
    onEnd({
      lang,
      main: s.correct,
      stats: [
        ['速さ', lang === 'en' ? `${Math.round(s.wpm)} WPM` : `${s.kps.toFixed(1)} 打/秒`],
        ['正確率', s.accuracy.toFixed(1) + '%'],
        ['ミス', s.misses],
        ['打てたお題', s.prompts],
      ],
      topMiss: s.topMiss,
    });
  }

  // 途中でやめる(Esc)
  function abort() {
    finished = true;
    cancelAnimationFrame(rafId);
  }

  // お題の表示:打った部分・次のキー・まだの部分で色を分ける
  function render() {
    const m = prompt.matcher, esc = Engine.esc;
    if (lang === 'ja') {
      $('p-text').textContent = prompt.text;
      const kd = m.kanaDone();
      $('p-kana').innerHTML = `<span class="done">${esc(prompt.kana.slice(0, kd))}</span>${esc(prompt.kana.slice(kd))}`;
    } else {
      $('p-text').textContent = '';
      $('p-kana').textContent = '';
    }
    const rest = m.rest();
    $('p-roma').innerHTML =
      `<span class="done">${esc(m.done())}</span><span class="cur">${esc(rest.slice(0, 1))}</span>${esc(rest.slice(1))}`;
    Keyboard.highlight(m.expected());
  }

  // ミスしたときにお題を少し揺らす
  function flashMiss() {
    const el = $('prompt');
    el.classList.remove('miss');
    void el.offsetWidth; // アニメーションをやり直すため
    el.classList.add('miss');
  }

  return { start, onKey, abort, LIMIT };
})();
