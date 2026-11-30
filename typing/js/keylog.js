// キーごとの成績の記録(localStorage の 'typing-keylog')
// { a: { h: 正しく打った回数, m: ミスした回数 }, ... }。日本語・英語どちらのプレイも同じキーとして合計する
// 段階4の「苦手キー練習」でもこの記録を使う
const KeyLog = (() => {
  const KEY = 'typing-keylog';
  const MIN_TOTAL = 10; // 苦手キーの判定に使う最低回数(少なすぎると偶然のミスで決まってしまう)

  function load() {
    try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch (e) { return {}; }
  }
  function save(log) {
    try { localStorage.setItem(KEY, JSON.stringify(log)); } catch (e) {}
  }

  // 1回のプレイの結果(Stats の keyHits と missKeys)を足しこむ
  function add(hits, misses) {
    const log = load();
    const bump = (k, field, n) => {
      k = k.toLowerCase();
      if (!log[k]) log[k] = { h: 0, m: 0 };
      log[k][field] += n;
    };
    for (const k in hits) bump(k, 'h', hits[k]);
    for (const k in misses) bump(k, 'm', misses[k]);
    save(log);
  }

  // ミス率の高い順に n 個。[{ key, rate(0〜1), total }]
  function weakest(n) {
    const log = load();
    return Object.entries(log)
      .map(([key, v]) => ({ key, total: v.h + v.m, rate: v.m / Math.max(1, v.h + v.m) }))
      .filter(x => x.total >= MIN_TOTAL && x.rate > 0)
      .sort((a, b) => b.rate - a.rate)
      .slice(0, n);
  }

  function reset() {
    try { localStorage.removeItem(KEY); } catch (e) {}
  }

  return { load, add, weakest, reset };
})();
