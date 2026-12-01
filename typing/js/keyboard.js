// 画面のキーボード:次に打つキーを、使う指の色で光らせる
//   Keyboard.mount(el)     … el の中にキーボードを作る
//   Keyboard.highlight(ch) … ch(次に打つ文字)のキーを光らせる。'' なら消す
//   Keyboard.flashMiss(ch) … ミスしたときにそのキーを赤く点滅させる
//   Keyboard.mark(keys)    … 練習中のキーに印を付ける
const Keyboard = (() => {
  const ROWS = [
    ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0', '-'],
    ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p'],
    ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', ';'],
    ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '/'],
  ];
  // 指の番号:0 左小指 1 左薬指 2 左中指 3 左人差し指 4 右人差し指 5 右中指 6 右薬指 7 右小指 8 親指
  const FINGER_KEYS = [
    '1qaz', '2wsx', '3edc', '45rtfgvb', '67yuhjnm', '8ik,', '9ol.', '0-p;/',
  ];
  const FINGER_NAME = ['左手の小指', '左手の薬指', '左手の中指', '左手の人差し指',
    '右手の人差し指', '右手の中指', '右手の薬指', '右手の小指', '親指'];
  const FINGER = { ' ': 8 };
  FINGER_KEYS.forEach((keys, f) => { for (const k of keys) FINGER[k] = f; });
  // Shift を押しながら打つ文字 → 元のキー
  const SHIFTED = { '!': '1', '?': '/', '_': '-', ':': ';', '<': ',', '>': '.' };
  // 指の色のクラス(左右で同じ色)
  const colorClass = f => 'c' + (f === 8 ? 4 : f < 4 ? f : 7 - f);

  let label = null;
  const keyEl = {};       // 文字 → キーの要素
  let lit = [];           // いま光っている要素

  function makeKey(text, k, extra) {
    const d = document.createElement('div');
    d.className = 'key ' + (extra || '');
    d.textContent = text;
    if (k in FINGER) d.classList.add(colorClass(FINGER[k]));
    if (k) keyEl[k] = d;
    return d;
  }

  function mount(root) {
    root.innerHTML = '';
    const board = document.createElement('div');
    board.className = 'kb';
    const offsets = ['', 'o2', 'o3', ''];
    ROWS.forEach((row, r) => {
      const line = document.createElement('div');
      line.className = 'kb-row ' + offsets[r];
      if (r === 3) line.appendChild(makeKey('Shift', 'shiftL', 'wide shift'));
      for (const k of row) line.appendChild(makeKey(k.toUpperCase(), k, k === 'f' || k === 'j' ? 'home' : ''));
      if (r === 3) line.appendChild(makeKey('Shift', 'shiftR', 'wide shift'));
      board.appendChild(line);
    });
    const sp = document.createElement('div');
    sp.className = 'kb-row';
    sp.appendChild(makeKey('', ' ', 'space'));
    board.appendChild(sp);
    root.appendChild(board);
    label = document.createElement('p');
    label.className = 'kb-label';
    root.appendChild(label);
  }

  function highlight(ch) {
    for (const el of lit) el.classList.remove('next');
    lit = [];
    if (!label) return;
    if (!ch) { label.textContent = ''; return; }
    let base = ch, shift = false;
    if (SHIFTED[ch]) { base = SHIFTED[ch]; shift = true; }
    else if (ch !== ch.toLowerCase()) { base = ch.toLowerCase(); shift = true; }
    const el = keyEl[base];
    if (!el) { label.textContent = ''; return; }
    el.classList.add('next');
    lit.push(el);
    const f = FINGER[base];
    let text = FINGER_NAME[f];
    if (shift) {
      // Shift は打つキーと反対の手で押す
      const s = keyEl[f < 4 ? 'shiftR' : 'shiftL'];
      s.classList.add('next');
      lit.push(s);
      text += ' + 反対の手で Shift';
    }
    label.textContent = text;
  }

  function flashMiss(ch) {
    let base = SHIFTED[ch] || (ch || '').toLowerCase();
    const el = keyEl[base];
    if (!el) return;
    el.classList.remove('bad');
    void el.offsetWidth;
    el.classList.add('bad');
  }

  // 練習中のキーに印を付ける(苦手キー練習)。[] で消す
  function mark(keys) {
    for (const k in keyEl) keyEl[k].classList.toggle('target', keys.includes(k));
  }

  return { mount, highlight, flashMiss, mark };
})();
