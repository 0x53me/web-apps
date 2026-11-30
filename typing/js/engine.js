// モード共通の部品:キー入力の読み取り・お題の作成・成績の集計
const Engine = (() => {
  // keydown イベントから「打った文字」を取り出す。文字以外のキーは null、IME 入力中は 'IME'
  function keyOf(e) {
    if (e.ctrlKey || e.metaKey || e.altKey) return null;
    if (e.isComposing || e.key === 'Process' || e.keyCode === 229) return 'IME';
    if (e.key && e.key.length === 1) return e.key;
    return null;
  }

  // お題1つ分。item は WORDS.ja の [文, よみ] か WORDS.en の文字列
  function makePrompt(item, lang) {
    if (lang === 'ja') return { lang, text: item[0], kana: item[1], matcher: Romaji.matcher(item[1]) };
    return { lang, text: item, kana: '', matcher: Romaji.plain(item) };
  }

  // 配列をシャッフルしたコピーを返す
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // 成績の集計
  class Stats {
    constructor() {
      this.correct = 0;   // 正しく打ったキーの数
      this.misses = 0;    // ミスの数
      this.prompts = 0;   // 打ち終わったお題の数
      this.missKeys = {}; // ミスしたとき「本当は打つはずだったキー」ごとの回数
      this.keyHits = {};  // 正しく打てたキーごとの回数(苦手キーのミス率の計算に使う)
    }
    hit(k) {
      this.correct++;
      if (k) { k = k.toLowerCase(); this.keyHits[k] = (this.keyHits[k] || 0) + 1; }
    }
    miss(expectedKey) {
      this.misses++;
      if (expectedKey) {
        const k = expectedKey.toLowerCase();
        this.missKeys[k] = (this.missKeys[k] || 0) + 1;
      }
    }
    promptDone() { this.prompts++; }
    summary(seconds) {
      const total = this.correct + this.misses;
      return {
        correct: this.correct,
        misses: this.misses,
        prompts: this.prompts,
        accuracy: total ? this.correct / total * 100 : 100,
        kps: seconds > 0 ? this.correct / seconds : 0,                 // 1秒あたりのキー数
        wpm: seconds > 0 ? this.correct / 5 / (seconds / 60) : 0,      // 英語の WPM(5文字=1単語)
        topMiss: Object.entries(this.missKeys).sort((a, b) => b[1] - a[1]).slice(0, 5),
      };
    }
  }

  // HTML に入れる文字を安全にする
  function esc(s) {
    return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  }

  return { keyOf, makePrompt, shuffle, Stats, esc };
})();
