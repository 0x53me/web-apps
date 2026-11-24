// 画面右上のミニマップ。コースの形は最初に1回だけ別のキャンバスに描いておき、
// 毎フレームはそれを貼ってカートの点を打つだけにする(軽くするため)。
//
// 注意: スタート直後のカメラから見ると「画面の右 = ワールドの -x」なので、
// x を反転して描かないと左右が逆になる。z はスタートで走り出す向き(画面の上)。
export class Minimap {
  constructor(canvas, track) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.track = track;
    this.bg = document.createElement('canvas'); // コースだけを描いておくキャンバス
    this.size = 0;
  }

  // キャンバスの大きさを画面に合わせる(表示されてから・画面サイズが変わったときに呼ぶ)
  resize() {
    const css = this.canvas.clientWidth;
    if (!css) return; // まだ表示されていない
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    const size = Math.round(css * this.dpr);
    if (size === this.size) return;
    this.size = size;
    this.canvas.width = this.canvas.height = size;
    this.bg.width = this.bg.height = size;

    // コース全体が収まる大きさを計算する
    const pts = this.track.points;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity;
    for (const p of pts) {
      minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
      minZ = Math.min(minZ, p.z); maxZ = Math.max(maxZ, p.z);
    }
    const pad = this.track.halfWidth + 6;
    this.scale = size / (Math.max(maxX - minX, maxZ - minZ) + pad * 2);
    this.cx = (minX + maxX) / 2;
    this.cz = (minZ + maxZ) / 2;
    this.drawTrack();
  }

  // ワールドの位置 → ミニマップ上の位置
  mapX(x) { return this.size / 2 - (x - this.cx) * this.scale; }
  mapY(z) { return this.size / 2 - (z - this.cz) * this.scale; }

  drawTrack() {
    const g = this.bg.getContext('2d');
    const pts = this.track.points;
    const road = Math.max(3 * this.dpr, this.track.halfWidth * 2 * this.scale * 0.8);
    g.clearRect(0, 0, this.size, this.size);
    g.lineJoin = g.lineCap = 'round';
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(this.mapX(p.x), this.mapY(p.z)) : g.moveTo(this.mapX(p.x), this.mapY(p.z))));
    g.closePath();
    g.strokeStyle = 'rgba(0, 0, 0, 0.55)'; // ふち
    g.lineWidth = road + 3 * this.dpr;
    g.stroke();
    g.strokeStyle = 'rgba(255, 255, 255, 0.85)'; // 道路
    g.lineWidth = road;
    g.stroke();

    // スタートライン(コースに直角な短い線)
    const p = pts[0];
    const r = this.track.rights[0];
    const w = this.track.halfWidth * 1.3;
    g.beginPath();
    g.moveTo(this.mapX(p.x - r.x * w), this.mapY(p.z - r.z * w));
    g.lineTo(this.mapX(p.x + r.x * w), this.mapY(p.z + r.z * w));
    g.strokeStyle = '#ff4f6d';
    g.lineWidth = 2 * this.dpr;
    g.lineCap = 'butt';
    g.stroke();
  }

  // dots: [{ x, z, color, me }]。自分の点は大きく、白いふち付きで一番上に描く
  draw(dots) {
    if (!this.size) return;
    const g = this.ctx;
    g.clearRect(0, 0, this.size, this.size);
    g.drawImage(this.bg, 0, 0);
    const sorted = [...dots].sort((a, b) => a.me - b.me);
    for (const d of sorted) {
      g.beginPath();
      g.arc(this.mapX(d.x), this.mapY(d.z), (d.me ? 5 : 3.6) * this.dpr, 0, Math.PI * 2);
      g.fillStyle = d.color;
      g.fill();
      g.lineWidth = (d.me ? 2 : 1) * this.dpr;
      g.strokeStyle = d.me ? '#fff' : 'rgba(0, 0, 0, 0.6)';
      g.stroke();
    }
  }
}
