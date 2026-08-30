import { GameView } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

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
  /** 出現時のふくらむ演出 0..1 */
  bornProgress: number;
}

interface PopParticle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: Rgb;
  alpha: number;
  /** きらきら (ごほうび) 用 */
  sparkle: boolean;
}

/** 空振りしたときに出る波紋 */
interface Ripple {
  x: number;
  y: number;
  /** 0..1 */
  progress: number;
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

/**
 * 2歳児向けのチューニング。
 *
 * 元の Android 版は「泡ゼロから 0.4 秒ごとに1個ずつ画面下から生成」だったため、
 * 起動直後は画面に触れるものが何も無かった。幼児にとって数秒の空白は
 * 「壊れている」のと同じなので、以下の方針に変えている。
 *
 *   - 起動時に画面全体へ泡を散らす (待たせない)
 *   - 常に一定数を保つ (触るものが無い瞬間を作らない)
 *   - 当たり判定を広く、かつ「一番近い泡」を拾う (空振りさせない)
 *   - どこを触っても必ず音と絵が返る (無反応を作らない)
 *   - 1タップで割れるのは1個だけ (押した数と割れた数を一致させる)
 *
 * 値は設定コンソール (⚙ を長押し) から実機で変更でき、localStorage に残る。
 */
const DEFAULTS = {
  minBubbles: 14,
  maxBubbles: 24,
  spawnInterval: 0.11,
  initialBubbles: 14,
  radiusMin: 46,
  radiusMax: 87,
  speedMin: 36,
  speedMax: 143,
  hitTolerance: 1.45,
  assistRadius: 70,
  dragPopDistance: 48,
  rewardStreak: 5,
  wobbleAmount: 15,
  riseAcceleration: 9,
};

export type BubbleTuning = typeof DEFAULTS;

export const bubbleTuning = new TuningStore<BubbleTuning>("bubble_pop", DEFAULTS, [
  {
    title: "泡の量",
    fields: [
      {
        key: "minBubbles",
        label: "画面に保つ数",
        min: 1,
        max: 40,
        step: 1,
        unit: "個",
        help: "これを下回ると即座に画面内へ補充する",
      },
      { key: "maxBubbles", label: "上限", min: 1, max: 60, step: 1, unit: "個" },
      {
        key: "initialBubbles",
        label: "開始時の数",
        min: 0,
        max: 40,
        step: 1,
        unit: "個",
        help: "反映には切り替え (🔀) が必要",
      },
      {
        key: "spawnInterval",
        label: "補充の間隔",
        min: 0.02,
        max: 1,
        step: 0.01,
        unit: "秒",
      },
    ],
  },
  {
    title: "動き",
    fields: [
      { key: "speedMin", label: "上昇速度 (最小)", min: 5, max: 300, step: 1, unit: "px/秒" },
      { key: "speedMax", label: "上昇速度 (最大)", min: 5, max: 300, step: 1, unit: "px/秒" },
      {
        key: "riseAcceleration",
        label: "加速",
        min: 0,
        max: 100,
        step: 1,
        unit: "px/秒²",
        help: "0 なら等速。上げると上へ行くほど速くなる",
      },
      { key: "wobbleAmount", label: "横揺れの幅", min: 0, max: 80, step: 1, unit: "px" },
    ],
  },
  {
    title: "大きさ",
    fields: [
      { key: "radiusMin", label: "半径 (最小)", min: 8, max: 120, step: 1, unit: "px" },
      { key: "radiusMax", label: "半径 (最大)", min: 8, max: 160, step: 1, unit: "px" },
    ],
  },
  {
    title: "操作",
    fields: [
      {
        key: "hitTolerance",
        label: "当たり判定の甘さ",
        min: 1,
        max: 3,
        step: 0.05,
        unit: "×半径",
      },
      {
        key: "assistRadius",
        label: "吸い付く距離",
        min: 0,
        max: 200,
        step: 5,
        unit: "px",
        help: "外しても、この距離内の一番近い泡を割る",
      },
      {
        key: "dragPopDistance",
        label: "なぞり判定の距離",
        min: 0,
        max: 200,
        step: 4,
        unit: "px",
        help: "小さくすると1タップで複数割れやすくなる",
      },
      { key: "rewardStreak", label: "ごほうびの連続数", min: 2, max: 20, step: 1, unit: "連続" },
    ],
  },
]);

/** ゲーム内から読む実体。中身だけが書き換わるので参照を保持してよい。 */
const TUNING = bubbleTuning.values;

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

function randomRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

function randomInt(minInclusive: number, maxExclusive: number): number {
  return minInclusive + Math.floor(Math.random() * (maxExclusive - minInclusive));
}

/**
 * 泡タップゲーム。
 * 画面下から泡が浮かび上がり、タップすると弾けて消える。
 *
 * Android 版 `BubblePopGameView.kt` の移植 + 2歳児向けの調整。
 */
export class BubblePopGame extends GameView {
  private readonly bubbles: Bubble[] = [];
  private readonly particles: PopParticle[] = [];
  private readonly ripples: Ripple[] = [];
  private spawnTimer = 0;

  /** 連続ヒット数。音階を上げるのに使う */
  private streak = 0;
  /** 直近のヒットからの経過秒。途切れたら streak をリセットする */
  private sinceLastPop = 0;
  /** 押している指ごとの、最後に処理した位置 (1タップ=1個にするため) */
  private readonly activePointers = new Map<number, { x: number; y: number }>();

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#E8F4FD"; // 薄い水色の背景
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.bubbles.length = 0;
    this.particles.length = 0;
    this.ripples.length = 0;
    this.spawnTimer = 0;
    this.streak = 0;
    this.sinceLastPop = 0;
    this.fillInitialBubbles();
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
    this.bubbles.length = 0;
    this.particles.length = 0;
    this.ripples.length = 0;
  }

  /** 設定コンソールに出す現在値。チューニング中の目安になる。 */
  override getDebugStats(): Record<string, string | number> {
    const alive = this.bubbles.filter((b) => !b.popping);
    const avgSpeed =
      alive.length === 0
        ? 0
        : alive.reduce((sum, b) => sum + b.speed, 0) / alive.length;
    // 一番遅い泡が画面を下から上まで通り抜けるのにかかる時間
    const slowest = alive.reduce((min, b) => Math.min(min, b.speed), Infinity);
    const crossSec =
      alive.length === 0 || slowest === 0 ? 0 : this.screenHeight / slowest;
    return {
      "画面の泡": alive.length,
      "平均速度": `${avgSpeed.toFixed(0)} px/秒`,
      "画面を横切る時間": `${crossSec.toFixed(1)} 秒`,
      "連続ヒット": this.streak,
    };
  }

  override pauseGame(): void {
    this.stopGameLoop();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  override onSizeChanged(width: number, height: number): void {    const hadNoSize = this.screenWidth === 0 || this.screenHeight === 0;
    super.onSizeChanged(width, height);
    // 初回にサイズが確定した時点で、まだ泡が無ければ散らす
    if (hadNoSize && this.bubbles.length === 0) {
      this.fillInitialBubbles();
    }
  }

  /** 起動直後に待たせないよう、画面全体へ泡を散らしておく。 */
  private fillInitialBubbles(): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;
    for (let i = 0; i < TUNING.initialBubbles; i++) {
      const bubble = this.createBubble();
      // 画面の下 85% に散らす (上端ぎりぎりだとすぐ消えてしまう)
      bubble.y = randomRange(this.screenHeight * 0.12, this.screenHeight * 0.97);
      bubble.bornProgress = 1;
      this.bubbles.push(bubble);
    }
  }

  // ─── 更新 ──────────────────────────────────────

  override updateGame(deltaTime: number): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    // 連続ヒットの途切れ判定
    this.sinceLastPop += deltaTime;
    if (this.sinceLastPop > 1.6) {
      this.streak = 0;
    }

    this.updateSpawning(deltaTime);
    this.updateBubbles(deltaTime);
    this.updateParticles(deltaTime);
    this.updateRipples(deltaTime);
  }

  private updateSpawning(deltaTime: number): void {
    const alive = this.bubbles.filter((b) => !b.popping).length;

    // 触るものが無い時間を作らないため、下限を割ったら間隔を待たずに補充する。
    // このとき画面下端の外から出すと上ってくるまで触れないので、
    // 画面内に直接わかせる (消しきっても空白ができない)。
    if (alive < TUNING.minBubbles) {
      const deficit = TUNING.minBubbles - alive;
      for (let i = 0; i < deficit; i++) {
        this.spawnBubble(true);
      }
    }

    this.spawnTimer += deltaTime;
    while (this.spawnTimer >= TUNING.spawnInterval) {
      this.spawnTimer -= TUNING.spawnInterval;
      if (this.bubbles.length < TUNING.maxBubbles) {
        this.spawnBubble();
      }
    }
  }

  private updateBubbles(deltaTime: number): void {
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const bubble = this.bubbles[i]!;

      // 出現時のふくらみ
      if (bubble.bornProgress < 1) {
        bubble.bornProgress = Math.min(bubble.bornProgress + deltaTime * 5, 1);
      }

      if (bubble.popping) {
        bubble.popProgress += deltaTime * 4; // 0.25秒で消える
        if (bubble.popProgress >= 1) {
          this.bubbles.splice(i, 1);
        }
        continue;
      }

      // 上昇
      // 上昇 (加速が設定されていれば、上るほど速くなる)
      if (TUNING.riseAcceleration > 0) {
        bubble.speed += TUNING.riseAcceleration * deltaTime;
      }
      bubble.y -= bubble.speed * deltaTime;
      // 横揺れ
      bubble.wobblePhase += bubble.wobbleSpeed * deltaTime;
      bubble.x += Math.sin(bubble.wobblePhase) * bubble.wobbleAmount * deltaTime;

      // 横方向は画面内に収める (端で見切れて触れないのを防ぐ)
      const margin = bubble.radius;
      if (bubble.x < margin) bubble.x = margin;
      if (bubble.x > this.screenWidth - margin) bubble.x = this.screenWidth - margin;

      // 画面外に出たら削除
      if (bubble.y + bubble.radius < 0) {
        this.bubbles.splice(i, 1);
      }
    }
  }

  private updateParticles(deltaTime: number): void {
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

  private updateRipples(deltaTime: number): void {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]!;
      r.progress += deltaTime * 2.6;
      if (r.progress >= 1) {
        this.ripples.splice(i, 1);
      }
    }
  }

  // ─── 描画 ──────────────────────────────────────

  protected override onDraw(): void {
    super.onDraw();
    const ctx = this.ctx;

    // 波紋 (泡の下に描く)
    for (const r of this.ripples) {
      const radius = 12 + r.progress * 58;
      ctx.globalAlpha = (1 - r.progress) * 0.5;
      ctx.strokeStyle = "#4D96FF";
      ctx.lineWidth = 4 * (1 - r.progress) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 泡を描画
    for (const bubble of this.bubbles) {
      this.drawBubble(bubble);
    }

    // パーティクルを描画
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(Math.max(p.alpha, 0), 1);
      ctx.fillStyle = p.sparkle ? "#FFFFFF" : rgbCss(p.color);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(p.radius, 0), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawBubble(bubble: Bubble): void {
    const ctx = this.ctx;
    // 弾ける時に膨らみ、生まれる時にふくらむ
    const popScale = bubble.popping ? 1 + bubble.popProgress * 0.5 : 1;
    const bornScale = 0.3 + bubble.bornProgress * 0.7;
    const alpha = bubble.popping ? Math.min(Math.max(1 - bubble.popProgress, 0), 1) : 1;
    const r = bubble.radius * popScale * bornScale;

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

  override onPointerDown(x: number, y: number, pointerId: number): void {
    // 押した時点で必ず1個だけ処理する。以降 pointerup までは
    // 一定距離動かない限り追加で割らない (1タップ = 1個)。
    this.activePointers.set(pointerId, { x, y });

    const bubble = this.findTarget(x, y, TUNING.assistRadius);
    if (bubble) {
      this.popBubble(bubble);
      return;
    }
    // 空振り。それでも必ず何かを返す (無反応にしない)
    this.ripples.push({ x, y, progress: 0 });
    audio.miss();
    this.streak = 0;
  }

  /**
   * ドラッグでもなぞって割れるようにする (指を滑らせる遊び方への対応)。
   *
   * ただし、押しているだけでも pointermove は細かく発火するため、
   * 前に処理した位置から `dragPopDistance` 以上動いたときだけ次を割る。
   * これが無いと1回のタップで複数の泡が消える。
   * なぞり中は補正 (assistRadius) を効かせず、実際に触れた泡だけを割る。
   */
  override onPointerMove(x: number, y: number, pointerId: number): void {
    const last = this.activePointers.get(pointerId);
    if (!last) return; // 押していない指の移動は無視する

    if (Math.hypot(x - last.x, y - last.y) < TUNING.dragPopDistance) return;
    this.activePointers.set(pointerId, { x, y });

    const bubble = this.findTarget(x, y, 0);
    if (bubble) {
      this.popBubble(bubble);
    }
  }

  override onPointerUp(_x: number, _y: number, pointerId: number): void {
    this.activePointers.delete(pointerId);
  }

  /**
   * タップ位置から割る泡を選ぶ。
   * まず通常の当たり判定、外れたら `assist` の距離内で最も近い泡を拾う。
   * 幼児の指は狙いが不正確なので、タップ時は寛容に判定する。
   */
  private findTarget(x: number, y: number, assist: number): Bubble | null {
    let nearest: Bubble | null = null;
    let nearestDist = Infinity;

    // 最前面 (最後に追加された) の泡から確認
    for (let i = this.bubbles.length - 1; i >= 0; i--) {
      const bubble = this.bubbles[i]!;
      if (bubble.popping) continue;

      const dist = Math.hypot(x - bubble.x, y - bubble.y);
      if (dist <= bubble.radius * TUNING.hitTolerance) {
        return bubble;
      }
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = bubble;
      }
    }

    return assist > 0 && nearestDist <= assist ? nearest : null;
  }

  private popBubble(bubble: Bubble): void {
    bubble.popping = true;
    bubble.popProgress = 0;

    // 音: 大きい泡ほど低く、連続ヒットで音階が上がる
    const sizeRatio =
      (bubble.radius - TUNING.radiusMin) / (TUNING.radiusMax - TUNING.radiusMin);
    audio.pop(Math.min(Math.max(sizeRatio, 0), 1), this.streak);

    this.streak++;
    this.sinceLastPop = 0;

    const isReward = this.streak > 0 && this.streak % TUNING.rewardStreak === 0;
    if (isReward) {
      audio.reward();
    }

    this.emitParticles(bubble, isReward);
  }

  private emitParticles(bubble: Bubble, sparkle: boolean): void {
    const particleCount = sparkle ? randomInt(14, 20) : randomInt(6, 11);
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
        sparkle: sparkle && i % 2 === 0,
      });
    }
  }

  // ─── 泡の生成 ──────────────────────────────────

  private createBubble(): Bubble {
    const radius = this.dpToPx(randomRange(TUNING.radiusMin, TUNING.radiusMax));
    const color = BUBBLE_COLORS[randomInt(0, BUBBLE_COLORS.length)]!;
    // ハイライト色 (少し明るくする)
    const highlightColor = lightenColor(color, 0.5);

    return {
      x: randomFloat() * (this.screenWidth - radius * 2) + radius,
      y: this.screenHeight + radius,
      radius,
      color,
      highlightColor,
      speed: this.dpToPx(randomRange(TUNING.speedMin, TUNING.speedMax)),
      wobbleSpeed: randomFloat() * 3 + 1,
      wobbleAmount: this.dpToPx(randomFloat() * TUNING.wobbleAmount + 5),
      wobblePhase: randomFloat() * Math.PI * 2,
      popping: false,
      popProgress: 0,
      bornProgress: 0,
    };
  }

  /**
   * 泡を1つ足す。
   * `onScreen` が true のときは画面下端の外ではなく画面内にわかせる
   * (消しきった直後に、上ってくるのを待たせないため)。
   */
  private spawnBubble(onScreen = false): void {
    const bubble = this.createBubble();
    if (onScreen) {
      bubble.y = randomRange(this.screenHeight * 0.45, this.screenHeight * 0.95);
    }
    this.bubbles.push(bubble);
  }
}
