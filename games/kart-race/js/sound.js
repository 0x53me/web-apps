// 効果音。音声ファイルは使わず、Web Audio API で音をその場で作る。
// ブラウザは「画面に触れる・キーを押す」までは音を出せないので、最初の操作で unlock() を呼ぶ。
import { CONFIG } from './config.js';

const KEY = 'kart-race-sound'; // 音のオン・オフを覚えておく localStorage のキー

export class Sound {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    try { this.enabled = localStorage.getItem(KEY) !== 'off'; } catch { /* そのまま */ }
  }

  // 最初の操作のときに呼ぶ(音を出す準備)
  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return; // 音が出せないブラウザでは何もしない
      this.ctx = new AC();
      this.build();
    }
    if (this.ctx.state === 'suspended' && !document.hidden) this.ctx.resume().catch(() => {});
  }

  // タブが裏に回ったら音を止める
  pause(hidden) {
    if (!this.ctx) return;
    if (hidden) this.ctx.suspend().catch(() => {});
    else this.ctx.resume().catch(() => {});
  }

  setEnabled(on) {
    this.enabled = on;
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch { /* 保存できなくても続ける */ }
    if (this.master) this.master.gain.setTargetAtTime(on ? CONFIG.sound.volume : 0, this.ctx.currentTime, 0.02);
  }

  // ずっと鳴り続ける音(エンジン・ドリフトのタイヤの音)を作っておく
  build() {
    const c = this.ctx;
    this.master = c.createGain();
    this.master.gain.value = this.enabled ? CONFIG.sound.volume : 0;
    this.master.connect(c.destination);

    // ザーッという音(ノイズ)の元。1秒分の乱数を作って使い回す
    this.noiseBuf = c.createBuffer(1, c.sampleRate, c.sampleRate);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;

    // エンジン: のこぎり波と、1オクターブ下の矩形波を混ぜて、こもった音にする
    this.engGain = c.createGain();
    this.engGain.gain.value = 0;
    this.engFilter = c.createBiquadFilter();
    this.engFilter.type = 'lowpass';
    this.engFilter.frequency.value = 500;
    this.eng1 = c.createOscillator();
    this.eng1.type = 'sawtooth';
    this.eng2 = c.createOscillator();
    this.eng2.type = 'square';
    const sub = c.createGain();
    sub.gain.value = 0.5;
    this.eng1.connect(this.engFilter);
    this.eng2.connect(sub);
    sub.connect(this.engFilter);
    this.engFilter.connect(this.engGain);
    this.engGain.connect(this.master);
    this.eng1.start();
    this.eng2.start();

    // ドリフト中のタイヤの音: ノイズを特定の高さだけ通す
    const skidSrc = c.createBufferSource();
    skidSrc.buffer = this.noiseBuf;
    skidSrc.loop = true;
    this.skidFilter = c.createBiquadFilter();
    this.skidFilter.type = 'bandpass';
    this.skidFilter.frequency.value = 1500;
    this.skidFilter.Q.value = 2;
    this.skidGain = c.createGain();
    this.skidGain.gain.value = 0;
    skidSrc.connect(this.skidFilter);
    this.skidFilter.connect(this.skidGain);
    this.skidGain.connect(this.master);
    skidSrc.start();
  }

  // 鳴らせるか。準備中(suspended)でも予約しておけば、動き出したときに鳴る
  ok() { return this.ctx && this.enabled && this.ctx.state !== 'closed'; }

  // ---- 鳴り続ける音の調整(毎フレーム呼ぶ) ----
  // on = 鳴らすか / speed = 最高速度に対する速さ(0〜1.3) / boost = ターボ中か
  engine(on, speed, boost) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    const f = 50 + 100 * speed + (boost ? 25 : 0); // 速いほど高い音
    this.eng1.frequency.setTargetAtTime(f, t, 0.06);
    this.eng2.frequency.setTargetAtTime(f * 0.5, t, 0.06);
    this.engFilter.frequency.setTargetAtTime(350 + 1300 * Math.min(1, speed) + (boost ? 600 : 0), t, 0.06);
    this.engGain.gain.setTargetAtTime(on ? 0.05 + 0.05 * Math.min(1, speed) : 0, t, 0.08);
  }

  // level = ためたミニターボの段階(段階が上がるほど高い音)
  skid(on, level) {
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.skidFilter.frequency.setTargetAtTime(1300 + level * 450, t, 0.05);
    this.skidGain.gain.setTargetAtTime(on ? 0.12 : 0, t, 0.05);
  }

  // ---- 短い音を鳴らす部品 ----
  // freq の高さで dur 秒鳴らす。slide を付けると最後にその倍率の高さまで変わる
  tone(freq, dur, { type = 'square', vol = 0.15, at = 0, slide = 0 } = {}) {
    if (!this.ok()) return;
    const c = this.ctx;
    const t = c.currentTime + at;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(20, freq * slide), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + 0.008);   // すぐ大きくして
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);  // だんだん消える
    o.connect(g);
    g.connect(this.master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  // ノイズを dur 秒鳴らす。from → to へフィルターの高さを変える(シュッ・ドンなど)
  noise(dur, { vol = 0.2, from = 800, to = 0, type = 'lowpass', at = 0 } = {}) {
    if (!this.ok()) return;
    const c = this.ctx;
    const t = c.currentTime + at;
    const src = c.createBufferSource();
    src.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(from, t);
    if (to) f.frequency.exponentialRampToValueAtTime(to, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f);
    f.connect(g);
    g.connect(this.master);
    src.start(t);
    src.stop(t + dur + 0.02);
  }

  // ---- ゲームの効果音 ----
  count() { this.tone(523, 0.2, { vol: 0.16 }); }                       // 3・2・1
  go() { this.tone(1047, 0.55, { vol: 0.18 }); this.tone(784, 0.55, { vol: 0.08, type: 'triangle' }); }
  lap() { this.tone(784, 0.12, { type: 'triangle', vol: 0.2 }); this.tone(1175, 0.3, { type: 'triangle', vol: 0.2, at: 0.11 }); }
  finalLap() {
    [659, 784, 988, 1319].forEach((f, i) => this.tone(f, i === 3 ? 0.45 : 0.12, { type: 'triangle', vol: 0.2, at: i * 0.1 }));
  }
  finish(win) {
    // 1位なら明るいファンファーレ、それ以外は短め
    const notes = win ? [523, 659, 784, 1047, 784, 1047] : [523, 659, 784];
    notes.forEach((f, i) => this.tone(f, i === notes.length - 1 ? 0.7 : 0.13, { vol: 0.14, at: i * 0.12 }));
    if (win) this.tone(1319, 0.7, { type: 'triangle', vol: 0.12, at: (notes.length - 1) * 0.12 });
  }
  hop() { this.tone(260, 0.1, { type: 'sine', vol: 0.12, slide: 1.8 }); }  // ドリフト開始の小ジャンプ
  driftLevel(n) {                                                          // ミニターボの段階が上がった
    const f = 700 + n * 260;
    this.tone(f, 0.07, { type: 'triangle', vol: 0.14 });
    this.tone(f * 1.5, 0.1, { type: 'triangle', vol: 0.14, at: 0.06 });
  }
  boost() {                                                                // ターボ(シュワッ)
    this.noise(0.45, { vol: 0.22, from: 500, to: 4000, type: 'bandpass' });
    this.tone(180, 0.4, { type: 'sawtooth', vol: 0.06, slide: 2.5 });
  }
  box() { [880, 1175, 1568].forEach((f, i) => this.tone(f, 0.1, { type: 'triangle', vol: 0.12, at: i * 0.05 })); }
  tick() { this.tone(1500, 0.03, { vol: 0.04 }); }                         // ルーレットのカチカチ
  itemReady() { this.tone(1319, 0.18, { type: 'triangle', vol: 0.15 }); }
  drop() { this.tone(200, 0.15, { type: 'triangle', vol: 0.22, slide: 0.5 }); } // パイロンを置いた
  spin() {                                                                 // パイロンに当たった
    this.tone(800, 0.7, { type: 'sawtooth', vol: 0.09, slide: 0.2 });
    this.noise(0.25, { vol: 0.25, from: 1200, to: 200 });
  }
  wall(strength) { this.noise(0.18, { vol: Math.min(0.4, 0.08 + strength * 0.02), from: 400, to: 80 }); }
  bump() { this.tone(130, 0.12, { vol: 0.12, slide: 0.6 }); this.noise(0.1, { vol: 0.12, from: 600 }); }
}
