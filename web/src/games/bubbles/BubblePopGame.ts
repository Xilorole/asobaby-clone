import { GameView } from "../GameView";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

interface Bubble {
  x: number;
  y: number;
  radius: number;
  color: Rgb;
  highlightColor: Rgb;
  /** px/秒 */
  speed: number;
  /** 横揺れ速度 */
  wobbleSpeed: number;
  /** 横揺れ幅 */
  wobbleAmount: number;
  /** 横揺れ位相 */
  wobblePhase: number;
  popping: boolean;
  /** 0..1 */
  popProgress: number;
}

interface PopParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: Rgb;
  alpha: number;
}

/** 子供向けの鮮やかな色パレット */
const BUBBLE_COLORS: readonly Rgb[] = [
  { r: 0xff, g: 0x6b, b: 0x6b }, // 赤
  { r: 0xff, g: 0xd9, b: 0x3d }, // 黄
  { r: 0x6b, g: 0xcb, b: 0x77 }, // 緑
  { r: 0x4d, g: 0x96, b: 0xff }, // 青
  { r: 0xc0, g: 0x84, b: 0xfc }, // 紫
  { r: 0xff, g: 0x92, b: 0x2b }, // オレンジ
  { r: 0xff, g: 0x85, b: 0xa1 }, // ピンク
  { r: 0x20, g: 0xc9, b: 0x97 }, // ティール
];

const SPAWN_INTERVAL = 0.4; // 秒ごとに泡を生成

function rgbCss(c: Rgb): string {
  return `rgb(${c.r}, ${c.g}, ${c.b})`;
}

function lightenColor(color: Rgb, factor: number): Rgb {
  const mix = (v: number) => Math.round(v * (1 - factor) + 255 * factor);
  return { r: mix(color.r), g: mix(color.g), b: mix(color.b) };
}

function randomFloat(): number {
  return Math.random();
}

function randomInt(minInclusive: number, maxExclusive: number): number {
  return minInclusive + Math.floor(Math.random() * (maxExclusive - minInclusive));
}

/**
 * 泡タップゲーム。
 * 画面下から泡が浮かび上がり、タップすると弾けて消える。
 *
 * Android 版 `BubblePopGameView.kt` の移植。
 */
export class BubblePopGame extends GameView {
  private readonly bubbles: Bubble[] = [];
  private readonly particles: PopParticle[] = [];
  private spawnTimer = 0;

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#E8F4FD"; // 薄い水色の背景
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.bubbles.length = 0;
    this.particles.length = 0;
    this.spawnTimer = 0;
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
    this.bubbles.length = 0;
    this.particles.length = 0;
  }

  override pauseGame(): void {
    this.stopGameLoop();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  // ─── 更新 ──────────────────────────────────────

  override updateGame(deltaTime: number): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    // 泡の生成
    this.spawnTimer += deltaTime;
    while (this.spawnTimer >= SPAWN_INTERVAL) {
      this.spawnTimer -= SPAWN_INTERVAL;
      this.spawnBubble();
    }

    // 泡の更新
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const bubble = this.bubbles[i]!;

      if (bubble.popping) {
        bubble.popProgress += deltaTime * 4; // 0.25秒で消える
        if (bubble.popProgress >= 1) {
          this.bubbles.splice(i, 1);
        }
      } else {
        // 上昇
        bubble.y -= bubble.speed * deltaTime;
        // 横揺れ
        bubble.wobblePhase += bubble.wobbleSpeed * deltaTime;
        bubble.x += Math.sin(bubble.wobblePhase) * bubble.wobbleAmount * deltaTime;

        // 画面外に出たら削除
        if (bubble.y + bubble.radius < 0) {
          this.bubbles.splice(i, 1);
        }
      }
    }

    // パーティクルの更新
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.x += p.vx * deltaTime;
      p.y += p.vy * deltaTime;
      p.vy += 300 * deltaTime; // 重力
      p.alpha -= deltaTime * 2;
      p.radius -= deltaTime * 10;
      if (p.alpha <= 0 || p.radius <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  // ─── 描画 ──────────────────────────────────────

  protected override onDraw(): void {
    super.onDraw();
    const ctx = this.ctx;

    // 泡を描画
    for (const bubble of this.bubbles) {
      this.drawBubble(bubble);
    }

    // パーティクルを描画
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(Math.max(p.alpha, 0), 1);
      ctx.fillStyle = rgbCss(p.color);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(p.radius, 0), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawBubble(bubble: Bubble): void {
    const ctx = this.ctx;
    // 弾ける時に膨らむ
    const scale = bubble.popping ? 1 + bubble.popProgress * 0.5 : 1;
    const alpha = bubble.popping ? Math.min(Math.max(1 - bubble.popProgress, 0), 1) : 1;
    const r = bubble.radius * scale;

    // グラデーションで立体感を出す
    const gx = bubble.x - r * 0.3;
    const gy = bubble.y - r * 0.3;
    const gradient = ctx.createRadialGradient(gx, gy, 0, gx, gy, r * 1.5);
    gradient.addColorStop(0, rgbCss(bubble.highlightColor));
    gradient.addColorStop(1, rgbCss(bubble.color));

    ctx.globalAlpha = alpha;
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(bubble.x, bubble.y, r, 0, Math.PI * 2);
    ctx.fill();

    // ハイライト (光の反射)
    ctx.globalAlpha = alpha * 0.6;
    ctx.fillStyle = "#FFFFFF";
    ctx.beginPath();
    ctx.arc(bubble.x - r * 0.25, bubble.y - r * 0.25, r * 0.2, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  // ─── タッチ ────────────────────────────────────

  override onPointerDown(x: number, y: number): void {
    // 最前面 (最後に追加された) の泡から確認
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const bubble = this.bubbles[i]!;
      if (bubble.popping) continue;

      const dist = Math.hypot(x - bubble.x, y - bubble.y);
      if (dist <= bubble.radius * 1.2) {
        // 少し大きめの当たり判定
        this.popBubble(bubble);
        break;
      }
    }
  }

  private popBubble(bubble: Bubble): void {
    bubble.popping = true;
    bubble.popProgress = 0;

    // パーティクル生成
    const particleCount = randomInt(5, 10);
    for (let i = 0; i < particleCount; i++) {
      const angle = randomFloat() * Math.PI * 2;
      const speed = randomFloat() * 300 + 100;
      this.particles.push({
        x: bubble.x,
        y: bubble.y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed - 100,
        radius: randomFloat() * 6 + 3,
        color: bubble.color,
        alpha: 1,
      });
    }
  }

  // ─── 泡の生成 ──────────────────────────────────

  private spawnBubble(): void {
    const radius = this.dpToPx(randomFloat() * 25 + 20); // 20〜45dp
    const color = BUBBLE_COLORS[randomInt(0, BUBBLE_COLORS.length)]!;
    // ハイライト色 (少し明るくする)
    const highlightColor = lightenColor(color, 0.5);

    this.bubbles.push({
      x: randomFloat() * (this.screenWidth - radius * 2) + radius,
      y: this.screenHeight + radius,
      radius,
      color,
      highlightColor,
      speed: this.dpToPx(randomFloat() * 40 + 30), // 30〜70dp/秒
      wobbleSpeed: randomFloat() * 3 + 1,
      wobbleAmount: this.dpToPx(randomFloat() * 15 + 5),
      wobblePhase: randomFloat() * Math.PI * 2,
      popping: false,
      popProgress: 0,
    });
  }
}
