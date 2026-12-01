// 苦手キー練習:KeyLog の記録から苦手なキーを選び、そのキーがたくさん入ったお題を12問打つ
// 時間制限なし。結果の大きな数字は「苦手キーの正確率(%)」
const WeakMode = (() => {
  const ROUND = 12;      // 1回で打つお題の数
  const MAX_TARGETS = 5; // 練習するキーの数(多すぎると的がぼやける)
  const MIN_TARGETS = 3; // 記録が少ないときは、打ちにくいキーで埋める
  // 記録がない・少ないときに使う「打ちにくいキー」(小指・薬指や、ふだんあまり使わないキー)
  const DEFAULTS = { ja: ['z', 'p', 'y', 'f', 'b', 'w'], en: ['q', 'z', 'x', 'p', 'j', 'v'] };
  const $ = id => document.getElementById(id);

  let lang, targets, weight, queue, total, prompt, stats, startAt, running, finished, onEnd;

  // お題のもと:文と短い単語の両方。最初に表示されるローマ字(いちばん基本の打ち方)も持っておく
  function pool(l) {
    const items = l === 'ja' ? WORDS.ja.concat(WORDS.jaWords) : WORDS.en.concat(WORDS.enWords);
    return items.map(item => ({ item, roma: Engine.makePrompt(item, l).matcher.rest().toLowerCase() }));
  }

  // 練習するキーを決める。[{ key, rate(記録がないキーは null) }]
  function pickTargets(l, list) {
    const used = new Set(list.flatMap(x => [...x.roma]));
    const out = KeyLog.weakest(20)
      .filter(x => x.key !== ' ' && used.has(x.key)) // このお題たちに出てこないキーは練習できない
      .slice(0, MAX_TARGETS)
      .map(x => ({ key: x.key, rate: x.rate }));
    for (const k of DEFAULTS[l]) {
      if (out.length >= MIN_TARGETS) break;
      if (used.has(k) && !out.some(x => x.key === k)) out.push({ key: k, rate: null });
    }
    return out;
  }

  // 苦手キーが多く入ったお題ほど高い点。長いだけのお題が勝たないよう、長さの平方根で割る
  function buildQueue(list) {
    const scored = list.map(x => {
      let s = 0;
      for (const c of x.roma) s += weight[c] || 0;
      return { item: x.item, s: s / Math.sqrt(x.roma.length) };
    }).filter(x => x.s > 0).sort((a, b) => b.s - a.s);
    // 上位から少し多めに取ってシャッフル(毎回まったく同じ並びにならないように)
    return Engine.shuffle(scored.slice(0, ROUND * 3)).slice(0, ROUND).map(x => x.item);
  }

  function nextPrompt() {
    prompt = Engine.makePrompt(queue.shift(), lang);
    render();
  }

  function start(l, endCallback) {
    lang = l; onEnd = endCallback;
    stats = new Engine.Stats();
    running = false; finished = false; startAt = 0;

    const list = pool(lang);
    targets = pickTargets(lang, list);
    // ミス率が高いキーほど重く。記録がないキーは 0.3 として扱う
    weight = {};
    for (const t of targets) weight[t.key] = 1 + (t.rate == null ? 0.3 : t.rate) * 4;
    queue = buildQueue(list);
    total = queue.length;

    $('weak-prompt').classList.toggle('is-en', lang === 'en');
    $('wk-targets').innerHTML = targets.map(t =>
      `<span class="keychip"><kbd>${Engine.esc(t.key)}</kbd>${t.rate == null ? '' : Math.round(t.rate * 100) + '%'}</span>`).join('');
    $('wk-note').hidden = targets.some(t => t.rate != null);
    $('wk-hint').hidden = false;
    Keyboard.mark(targets.map(t => t.key));
    nextPrompt();
    renderHud();
  }

  function onKey(k) {
    if (finished) return;
    if (!running) { running = true; startAt = performance.now(); $('wk-hint').hidden = true; }
    const m = prompt.matcher;
    const expected = m.expected();
    if (m.key(k) === 'miss') {
      stats.miss(expected);
      Sound.miss();
      Keyboard.flashMiss(expected);
      const el = $('weak-prompt');
      el.classList.remove('miss'); void el.offsetWidth; el.classList.add('miss');
    } else {
      stats.hit(k);
      if (m.finished()) {
        stats.promptDone();
        Sound.clear();
        if (!queue.length) { finish(); return; }
        nextPrompt();
      } else { Sound.type(); render(); }
    }
    renderHud();
  }

  // 苦手キーだけの正打・ミス
  function targetCounts() {
    let h = 0, m = 0;
    const per = targets.map(t => {
      const th = stats.keyHits[t.key] || 0, tm = stats.missKeys[t.key] || 0;
      h += th; m += tm;
      return { key: t.key, h: th, m: tm };
    });
    return { h, m, per };
  }
  const pct = (h, m) => h + m ? h / (h + m) * 100 : 100;

  function renderHud() {
    $('wk-count').textContent = `${Math.min(stats.prompts + 1, total)}/${total}`;
    const c = targetCounts();
    $('wk-acc').textContent = c.h + c.m ? Math.floor(pct(c.h, c.m)) : '-';
  }

  function finish() {
    finished = true;
    Keyboard.mark([]);
    Sound.end();
    KeyLog.add(stats.keyHits, stats.missKeys);
    const sec = Math.max(1, (performance.now() - startAt) / 1000);
    const s = stats.summary(sec);
    const c = targetCounts();
    onEnd({
      lang,
      main: Math.floor(pct(c.h, c.m)),
      stats: [
        ['時間', `${Math.round(sec)} 秒`],
        ['速さ', lang === 'en' ? `${Math.round(s.wpm)} WPM` : `${s.kps.toFixed(1)} 打/秒`],
        ['全体の正確率', s.accuracy.toFixed(1) + '%'],
        ['ミス', s.misses],
      ],
      // 結果画面のキー欄は「練習したキーごとの正確率」にする
      keysTitle: '練習したキーの正確率(今回)',
      topMiss: c.per.filter(p => p.h + p.m).map(p => [p.key, Math.floor(pct(p.h, p.m)) + '%']),
    });
  }

  function abort() {
    finished = true;
    Keyboard.mark([]);
  }

  // 表示:苦手キーの文字には印を付ける
  function render() {
    const m = prompt.matcher, esc = Engine.esc;
    if (lang === 'ja') {
      $('wk-text').textContent = prompt.text;
      const kd = m.kanaDone();
      $('wk-kana').innerHTML = `<span class="done">${esc(prompt.kana.slice(0, kd))}</span>${esc(prompt.kana.slice(kd))}`;
    } else {
      $('wk-text').textContent = '';
      $('wk-kana').textContent = '';
    }
    const mark = (ch, cls) => {
      const c = (cls ? [cls] : []).concat(weight[ch.toLowerCase()] ? ['tk'] : []).join(' ');
      return c ? `<span class="${c}">${esc(ch)}</span>` : esc(ch);
    };
    const rest = m.rest();
    $('wk-roma').innerHTML = `<span class="done">${esc(m.done())}</span>` +
      (rest ? mark(rest[0], 'cur') : '') + [...rest.slice(1)].map(ch => mark(ch)).join('');
    Keyboard.highlight(m.expected());
  }

  return { start, onKey, abort };
})();
