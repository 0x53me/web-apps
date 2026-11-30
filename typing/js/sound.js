// 効果音(Web Audio でその場で作る。音声ファイルは使わない)
// ブラウザの決まりで、最初のキー入力やクリックのあとでないと鳴らせない
const Sound = (() => {
  let ctx = null;
  let enabled = true;

  function audio() {
    if (!enabled) return null;
    if (!ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      ctx = new AC();
    }
    if (ctx.state === 'suspended') ctx.resume();
    return ctx;
  }

  // 1つの音:周波数 freq を dur 秒、少し遅らせて(delay)鳴らす
  function tone(freq, dur, type, vol, delay) {
    const a = audio();
    if (!a) return;
    const t = a.currentTime + (delay || 0);
    const osc = a.createOscillator(), gain = a.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    gain.gain.setValueAtTime(vol, t);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + dur); // だんだん小さく
    osc.connect(gain).connect(a.destination);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  return {
    setEnabled(on) { enabled = on; },
    type() { tone(1800, 0.025, 'square', 0.02); },                                   // 正しく打った
    miss() { tone(140, 0.14, 'sawtooth', 0.05); },                                    // ミス
    lose() { tone(260, 0.18, 'sawtooth', 0.06); tone(150, 0.3, 'sawtooth', 0.06, 0.12); },   // 単語が下に着いた
    clear() { tone(880, 0.08, 'triangle', 0.06); tone(1320, 0.14, 'triangle', 0.06, 0.06); }, // お題を1つ打ち終えた
    end() { [523, 659, 784, 1047].forEach((f, i) => tone(f, 0.22, 'triangle', 0.07, i * 0.09)); }, // 時間切れ
  };
})();
