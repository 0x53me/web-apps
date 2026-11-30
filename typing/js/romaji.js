// かな → ローマ字の判定
//   Romaji.matcher(kana)  … 日本語(よみがな)用。shi/si、tsu/tu などいろいろな打ち方を受け付ける
//   Romaji.plain(text)    … 英語用。書いてある文字をそのまま1文字ずつ比べる
// どちらも同じ形のオブジェクトを返す:
//   key(k)      … 1キー打つ。'ok' か 'miss' を返す
//   finished()  … 最後まで打ち終わったか
//   done()      … 打ち終わったローマ字 / rest() … まだ打っていないローマ字(表示用のおすすめの打ち方)
//   expected()  … 次に打つべきキー(ミスしたキーの記録に使う)
//   kanaDone()  … よみがなの何文字目まで打ち終わったか
(() => {
  // ---------- 1文字の打ち方(先頭が画面に表示するおすすめ) ----------
  const BASE = {
    'あ': ['a'], 'い': ['i', 'yi'], 'う': ['u', 'wu', 'whu'], 'え': ['e'], 'お': ['o'],
    'か': ['ka', 'ca'], 'き': ['ki'], 'く': ['ku', 'cu', 'qu'], 'け': ['ke'], 'こ': ['ko', 'co'],
    'さ': ['sa'], 'し': ['shi', 'si', 'ci'], 'す': ['su'], 'せ': ['se', 'ce'], 'そ': ['so'],
    'た': ['ta'], 'ち': ['chi', 'ti'], 'つ': ['tsu', 'tu'], 'て': ['te'], 'と': ['to'],
    'な': ['na'], 'に': ['ni'], 'ぬ': ['nu'], 'ね': ['ne'], 'の': ['no'],
    'は': ['ha'], 'ひ': ['hi'], 'ふ': ['fu', 'hu'], 'へ': ['he'], 'ほ': ['ho'],
    'ま': ['ma'], 'み': ['mi'], 'む': ['mu'], 'め': ['me'], 'も': ['mo'],
    'や': ['ya'], 'ゆ': ['yu'], 'よ': ['yo'],
    'ら': ['ra'], 'り': ['ri'], 'る': ['ru'], 'れ': ['re'], 'ろ': ['ro'],
    'わ': ['wa'], 'を': ['wo'],
    'が': ['ga'], 'ぎ': ['gi'], 'ぐ': ['gu'], 'げ': ['ge'], 'ご': ['go'],
    'ざ': ['za'], 'じ': ['ji', 'zi'], 'ず': ['zu'], 'ぜ': ['ze'], 'ぞ': ['zo'],
    'だ': ['da'], 'ぢ': ['di'], 'づ': ['du'], 'で': ['de'], 'ど': ['do'],
    'ば': ['ba'], 'び': ['bi'], 'ぶ': ['bu'], 'べ': ['be'], 'ぼ': ['bo'],
    'ぱ': ['pa'], 'ぴ': ['pi'], 'ぷ': ['pu'], 'ぺ': ['pe'], 'ぽ': ['po'],
    'ゔ': ['vu'],
    'ぁ': ['xa', 'la'], 'ぃ': ['xi', 'li'], 'ぅ': ['xu', 'lu'], 'ぇ': ['xe', 'le'], 'ぉ': ['xo', 'lo'],
    'ゃ': ['xya', 'lya'], 'ゅ': ['xyu', 'lyu'], 'ょ': ['xyo', 'lyo'], 'ゎ': ['xwa', 'lwa'],
    'っ': ['xtu', 'ltu', 'xtsu', 'ltsu'],
    'ー': ['-'], '、': [','], '。': ['.'], '！': ['!'], '？': ['?'], '　': [' '],
  };

  // ---------- 2文字で1つの音(きゃ・ふぁ など) ----------
  const DIGRAPH = {};
  // 「き+ゃ」のような や行の組み合わせ。値は頭の子音のつづり
  const YOON = {
    'き': ['ky'], 'し': ['sh', 'sy'], 'ち': ['ch', 'ty', 'cy'], 'に': ['ny'], 'ひ': ['hy'],
    'み': ['my'], 'り': ['ry'], 'ぎ': ['gy'], 'じ': ['j', 'zy', 'jy'], 'ぢ': ['dy'],
    'び': ['by'], 'ぴ': ['py'],
  };
  const SMALL_VOWEL = { 'ゃ': 'a', 'ゅ': 'u', 'ょ': 'o', 'ぇ': 'e' };
  for (const k in YOON) {
    for (const s in SMALL_VOWEL) DIGRAPH[k + s] = YOON[k].map(p => p + SMALL_VOWEL[s]);
  }
  Object.assign(DIGRAPH, {
    'ふぁ': ['fa'], 'ふぃ': ['fi'], 'ふぇ': ['fe'], 'ふぉ': ['fo'],
    'てぃ': ['thi'], 'でぃ': ['dhi'], 'でゅ': ['dhu'], 'とぅ': ['twu'], 'どぅ': ['dwu'],
    'うぃ': ['wi', 'whi'], 'うぇ': ['we', 'whe'], 'うぉ': ['who'],
    'ゔぁ': ['va'], 'ゔぃ': ['vi'], 'ゔぇ': ['ve'], 'ゔぉ': ['vo'],
    'つぁ': ['tsa'], 'つぇ': ['tse'], 'つぉ': ['tso'],
  });
  // どの2文字も「1文字目+小さい字」を別々に打つこともできる(例:kixya、fuxa)
  for (const k in DIGRAPH) {
    const a = BASE[k[0]], b = BASE[k[1]];
    for (const x of a) for (const y of b) DIGRAPH[k].push(x + y);
    DIGRAPH[k] = uniq(DIGRAPH[k]);
  }

  function uniq(arr) { return [...new Set(arr)]; }

  // ---------- よみがなを「打つ単位」に分ける ----------
  // 1つの単位 = { kana: 'きゃ', cands: ['kya', 'kixya', ...] }
  function tokenize(kana) {
    const raw = [];
    for (let i = 0; i < kana.length;) {
      const two = kana.slice(i, i + 2);
      if (DIGRAPH[two]) { raw.push({ kana: two, cands: DIGRAPH[two].slice() }); i += 2; }
      else {
        const c = kana[i];
        raw.push({ kana: c, cands: (BASE[c] || [c.toLowerCase()]).slice() });
        i += 1;
      }
    }

    // 「っ」は次の音とくっつける。次の子音を重ねる(kka)か、xtu/ltu を先に打つ
    const out = [];
    for (let i = 0; i < raw.length; i++) {
      const t = raw[i], nx = raw[i + 1];
      if (t.kana === 'っ' && nx && nx.kana !== 'っ' && nx.kana !== 'ん') {
        const cands = [];
        for (const c of nx.cands) {
          // 母音・n で始まる音は重ねられない(「っな」を nna と打つと「んな」になるため)
          if (/^[bcdfghjklmpqrstvwxyz]/.test(c)) {
            cands.push(c[0] + c);
            if (c.startsWith('ch')) cands.push('t' + c); // っち = tchi も可
          }
        }
        for (const s of t.cands) for (const c of nx.cands) cands.push(s + c);
        out.push({ kana: t.kana + nx.kana, cands: uniq(cands) });
        i++;
      } else {
        out.push(t);
      }
    }

    // 「ん」は nn か xn。次の音が母音・や行・な行で始まらず、文の最後でもなければ n 1回でもよい
    for (let i = 0; i < out.length; i++) {
      if (out[i].kana !== 'ん') continue;
      const nx = out[i + 1];
      const single = nx && nx.cands.every(c => !/^[aiueony]/.test(c));
      out[i].cands = single ? ['n', 'nn', 'xn'] : ['nn', 'xn'];
    }
    return out;
  }

  // ---------- 1キーずつ判定する ----------
  function makeMatcher(tokens, ignoreCase) {
    let idx = 0;       // 今打っている単位の番号
    let typed = '';    // 今の単位で打ったローマ字
    let doneStr = '';  // 打ち終わった単位のローマ字
    let kanaCount = 0; // 打ち終わったかなの文字数

    function advance() {
      doneStr += typed;
      kanaCount += tokens[idx].kana.length;
      idx++;
      typed = '';
    }

    const m = {
      key(k) {
        if (idx >= tokens.length) return 'miss';
        if (ignoreCase) k = k.toLowerCase();
        const t = tokens[idx];
        const next = typed + k;
        const hit = t.cands.filter(c => c.startsWith(next));
        if (hit.length) {
          typed = next;
          t.cands = hit; // 打ち方を絞りこむ(表示もこの打ち方に合わせる)
          // 打ち方が1つに決まって最後まで打てたら次へ(n と nn のように続きがありうる間は待つ)
          if (hit.length === 1 && hit[0] === typed) advance();
          return 'ok';
        }
        // 今の単位がもう打ち終わっている(例:ん を n 1回)なら、確定して次の単位で判定し直す
        if (t.cands.includes(typed)) {
          advance();
          return m.key(k);
        }
        return 'miss';
      },
      // key(k) と同じ判定を、状態を変えずに試す(単語おとしで「どの単語を打ち始めたか」を探すのに使う)
      test(k) {
        if (idx >= tokens.length) return false;
        if (ignoreCase) k = k.toLowerCase();
        const t = tokens[idx];
        if (t.cands.some(c => c.startsWith(typed + k))) return true;
        const nx = tokens[idx + 1];
        return t.cands.includes(typed) && !!nx && nx.cands.some(c => c.startsWith(k));
      },
      finished() { return idx >= tokens.length; },
      done() { return doneStr + typed; },
      rest() {
        if (idx >= tokens.length) return '';
        let s = tokens[idx].cands[0].slice(typed.length);
        for (let i = idx + 1; i < tokens.length; i++) s += tokens[i].cands[0];
        return s;
      },
      expected() {
        const r = m.rest();
        if (r) return r[0];
        // 「ん」を n まで打った状態なら、次の単位の1文字目
        return tokens[idx + 1] ? tokens[idx + 1].cands[0][0] : '';
      },
      kanaDone() { return kanaCount; },
    };
    return m;
  }

  window.Romaji = {
    tokenize,
    matcher: kana => makeMatcher(tokenize(kana), true),
    plain: text => makeMatcher([...text].map(c => ({ kana: c, cands: [c] })), false),
  };
})();
