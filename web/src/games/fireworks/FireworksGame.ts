import { GameView } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** 打ち上げ中のロケット */
interface Rocket {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  color: Rgb;
  /** px/秒 */
  speed: number;
}

/** 爆発した光の粒 */
interface Spark {
  x: number;
  y: number;
  vx: number;
  vy: number;
  color: Rgb;
  /** 1→0 でフェードアウト */
  alpha: number;
  radius: number;
  initialRadius: number;
}

/** ロケットの煙トレイル */
interface TrailParticle {
  x: number;
  y: number;
  color: Rgb;
  alpha: number;
  radius: number;
}

/** 背景の星 */
interface Star {
  x: number;
  y: number;
  radius: number;
  /** 0..1 きらめきの位相 */
  twinkle: number;
}

/** 鮮やかな花火の色 (Android 版と同じ 10 色) */
const FIREWORK_COLORS: readonly Rgb[] = [
  { r: 0xff, g: 0x6b, b: 0x6b }, // 赤
  { r: 0xff, g: 0xd9, b: 0x3d }, // 黄
  { r: 0x6b, g: 0xcb, b: 0x77 }, // 緑
  { r: 0x4d, g: 0x96, b: 0xff }, // 青
  { r: 0xc0, g: 0x84, b: 0xfc }, // 紫
  { r: 0xff, g: 0x92, b: 0x2b }, // オレンジ
  { r: 0xff, g: 0x85, b: 0xa1 }, // ピンク
  { r: 0x20, g: 0xc9, b: 0x97 }, // ティール
  { r: 0xff, g: 0xff, b: 0xff }, // 白
  { r: 0xff, g: 0xc0, b: 0xcb }, // ライトピンク
];

/**
 * 2歳児向けのチューニング。
 *
 * 元の Android 版は無音で、ロケットが下からゆっくり (350〜500dp/s) 上がってから
 * 爆発していた。しかし 2 歳児は「タップ」と「1 秒後に上で起きる爆発」を
 * 因果として結びつけられない。そこで次のように調整している。
 *
 *   - ロケットの上昇を大幅に速くする (タップからすぐ花が咲く)
 *   - 打ち上げと爆発の両方に音を付ける (シュッ → ドン + キラキラ)
 *   - 起動時に花火を数発咲かせておく (空の夜空で待たせない)
 *
 * 値は設定コンソール (⚙ を長押し) から実機で変更でき、localStorage に残る。
 */
const DEFAULTS = {
  autoLaunchInterval: 1.6,
  rocketSpeedMin: 1100,
  rocketSpeedMax: 1500,
  sparkCountMin: 50,
  sparkCountMax: 90,
  sparkSpeedMin: 180,
  sparkSpeedMax: 260,
  gravity: 180,
  starDensity: 30,
};

export type FireworksTuning = typeof DEFAULTS;

export const fireworksTuning = new TuningStore<FireworksTuning>("fireworks", DEFAULTS, [
  {
    title: "打ち上げ",
    fields: [
      {
        key: "autoLaunchInterval",
        label: "自動で上げる間隔",
        min: 0.3,
        max: 5,
        step: 0.1,
        unit: "秒",
        help: "タップが無いとき、この間隔で自動的に花火を上げる",
      },
      {
        key: "rocketSpeedMin",
        label: "上昇速度 (最小)",
        min: 200,
        max: 3000,
        step: 50,
        unit: "px/秒",
        help: "速いほどタップからすぐ花が咲く",
      },
      { key: "rocketSpeedMax", label: "上昇速度 (最大)", min: 200, max: 3000, step: 50, unit: "px/秒" },
    ],
  },
  {
    title: "花火の大きさ",
    fields: [
      { key: "sparkCountMin", label: "光の数 (最小)", min: 10, max: 200, step: 5, unit: "粒" },
      { key: "sparkCountMax", label: "光の数 (最大)", min: 10, max: 250, step: 5, unit: "粒" },
      { key: "sparkSpeedMin", label: "広がる速さ (最小)", min: 30, max: 500, step: 10, unit: "px/秒" },
      { key: "sparkSpeedMax", label: "広がる速さ (最大)", min: 30, max: 600, step: 10, unit: "px/秒" },
      {
        key: "gravity",
        label: "落ちる強さ",
        min: 0,
        max: 600,
        step: 10,
        unit: "px/秒²",
        help: "大きいほど光がすぐ下に垂れる",
      },
    ],
  },
  {
    title: "背景",
    fields: [
      {
        key: "starDensity",
        label: "星の密度",
        min: 10,
        max: 80,
        step: 5,
        unit: "dp間隔",
        help: "小さいほど星が多い。反映には切り替え (🔀) が必要",
      },
    ],
  },
]);

/** ゲーム内から読む実体。中身だけが書き換わるので参照を保持してよい。 */
const TUNING = fireworksTuning.values;

function rgbCss(c: Rgb, alpha = 1): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.min(Math.max(alpha, 0), 1)})`;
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

function randomColor(): Rgb {
  return FIREWORK_COLORS[randomInt(0, FIREWORK_COLORS.length)]!;
}

/**
 * 花火ゲーム。
 * タップした場所に花火が打ち上がり、カラフルな光の花が咲く。
 * 一定時間タップがないと自動で花火を打ち上げる。
 *
 * Android 版 `FireworksGameView.kt` の移植 + 2歳児向けの調整。
 */
export class FireworksGame extends GameView {
  private readonly rockets: Rocket[] = [];
  private readonly sparks: Spark[] = [];
  private readonly trails: TrailParticle[] = [];
  private readonly stars: Star[] = [];

  private autoLaunchTimer = 0;

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#0D0D2B"; // 夜空の深い紺色
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.rockets.length = 0;
    this.sparks.length = 0;
    this.trails.length = 0;
    // 星はサイズが確定してから作る (startGame 前にサイズが来る保証はない)
    this.autoLaunchTimer = TUNING.autoLaunchInterval * 0.5;
    this.setupStars();
    this.seedInitialFireworks();
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
    this.rockets.length = 0;
    this.sparks.length = 0;
    this.trails.length = 0;
    this.stars.length = 0;
  }

  override pauseGame(): void {
    this.stopGameLoop();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  override getDebugStats(): Record<string, string | number> {
    return {
      "打ち上げ中": this.rockets.length,
      "光の粒": this.sparks.length,
      "星": this.stars.length,
    };
  }

  override onSizeChanged(width: number, height: number): void {
    const hadNoSize = this.screenWidth === 0 || this.screenHeight === 0;
    super.onSizeChanged(width, height);
    this.setupStars();
    // 初回にサイズが確定したら、空の夜空で待たせないよう花火を咲かせる
    if (hadNoSize && this.sparks.length === 0) {
      this.seedInitialFireworks();
    }
  }

  private setupStars(): void {
    this.stars.length = 0;
    if (this.screenWidth === 0 || this.screenHeight === 0) return;
    const cellPx = this.dpToPx(TUNING.starDensity);
    const count = Math.min(
      Math.max(Math.floor((this.screenWidth * this.screenHeight) / (cellPx * cellPx)), 30),
      120,
    );
    for (let i = 0; i < count; i++) {
      this.stars.push({
        x: randomFloat() * this.screenWidth,
        y: randomFloat() * this.screenHeight,
        radius: this.dpToPx(randomFloat() * 1.5 + 0.5),
        twinkle: randomFloat(),
      });
    }
  }

  /** 起動直後に、上空へ花火を数発いきなり咲かせる (打ち上げを待たせない)。 */
  private seedInitialFireworks(): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;
    const shots = 2;
    for (let i = 0; i < shots; i++) {
      const x = randomRange(this.screenWidth * 0.2, this.screenWidth * 0.8);
      const y = randomRange(this.screenHeight * 0.15, this.screenHeight * 0.45);
      this.explode(x, y, randomColor(), i === 0);
    }
  }

  // ─── 更新 ──────────────────────────────────────

  override updateGame(deltaTime: number): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    // 自動打ち上げ
    this.autoLaunchTimer += deltaTime;
    if (this.autoLaunchTimer >= TUNING.autoLaunchInterval) {
      this.autoLaunchTimer = 0;
      const tx = randomFloat() * this.screenWidth * 0.8 + this.screenWidth * 0.1;
      const ty = randomFloat() * this.screenHeight * 0.45 + this.screenHeight * 0.05;
      this.launchRocket(tx, ty);
    }

    // 星のきらめき
    for (const star of this.stars) {
      star.twinkle = (star.twinkle + deltaTime * 1.5) % 1;
    }

    this.updateRockets(deltaTime);
    this.updateSparks(deltaTime);
    this.updateTrails(deltaTime);
  }

  private updateRockets(deltaTime: number): void {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rocket = this.rockets[i]!;
      const dist = Math.hypot(rocket.targetX - rocket.x, rocket.targetY - rocket.y);
      const step = rocket.speed * deltaTime;
      if (dist <= step) {
        this.explode(rocket.targetX, rocket.targetY, rocket.color, true);
        this.rockets.splice(i, 1);
      } else {
        const angle = Math.atan2(rocket.targetY - rocket.y, rocket.targetX - rocket.x);
        rocket.x += Math.cos(angle) * step;
        rocket.y += Math.sin(angle) * step;
        this.trails.push({
          x: rocket.x,
          y: rocket.y,
          color: rocket.color,
          alpha: 0.7,
          radius: this.dpToPx(2.5),
        });
      }
    }
  }

  private updateSparks(deltaTime: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.x += s.vx * deltaTime;
      s.y += s.vy * deltaTime;
      s.vy += TUNING.gravity * deltaTime; // 重力
      s.vx *= 1 - 0.6 * deltaTime; // 空気抵抗
      s.vy *= 1 - 0.1 * deltaTime;
      s.alpha -= deltaTime * 1.0;
      s.radius = Math.max(s.initialRadius * s.alpha, 0);
      if (s.alpha <= 0) {
        this.sparks.splice(i, 1);
      }
    }
  }

  private updateTrails(deltaTime: number): void {
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i]!;
      t.alpha -= deltaTime * 4;
      t.radius -= deltaTime * 8;
      if (t.alpha <= 0 || t.radius <= 0) {
        this.trails.splice(i, 1);
      }
    }
  }

  // ─── 描画 ──────────────────────────────────────

  protected override onDraw(): void {
    super.onDraw();
    const ctx = this.ctx;

    // 星
    for (const star of this.stars) {
      const twinkleFactor = Math.sin(star.twinkle * Math.PI * 2) * 0.4 + 0.6;
      ctx.globalAlpha = Math.min(Math.max(twinkleFactor * 0.78, 0), 1);
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(star.x, star.y, Math.max(star.radius * twinkleFactor, 0), 0, Math.PI * 2);
      ctx.fill();
    }

    // トレイル
    for (const t of this.trails) {
      ctx.globalAlpha = Math.min(Math.max(t.alpha, 0), 1) * 0.63;
      ctx.fillStyle = rgbCss(t.color);
      ctx.beginPath();
      ctx.arc(t.x, t.y, Math.max(t.radius, 0), 0, Math.PI * 2);
      ctx.fill();
    }

    // ロケット
    ctx.globalAlpha = 1;
    const rocketR = this.dpToPx(3);
    for (const r of this.rockets) {
      ctx.fillStyle = rgbCss(r.color);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rocketR, 0, Math.PI * 2);
      ctx.fill();
    }

    // スパーク
    for (const s of this.sparks) {
      ctx.globalAlpha = Math.min(Math.max(s.alpha, 0), 1);
      ctx.fillStyle = rgbCss(s.color);
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(s.radius, 0), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  // ─── タッチ ────────────────────────────────────

  override onPointerDown(x: number, y: number, _pointerId: number): void {
    this.launchRocket(x, y);
    this.autoLaunchTimer = 0; // 手動タップで自動タイマーをリセット
  }

  // なぞっても連続で打ち上がるようにする (指を滑らせる遊び方への対応)
  override onPointerMove(x: number, y: number, _pointerId: number): void {
    this.launchRocket(x, y);
    this.autoLaunchTimer = 0;
  }

  // ─── ロジック ──────────────────────────────────

  private launchRocket(targetX: number, targetY: number): void {
    const color = randomColor();
    const startX = this.screenWidth * (0.2 + randomFloat() * 0.6);
    this.rockets.push({
      x: startX,
      y: this.screenHeight,
      targetX,
      targetY: Math.min(targetY, this.screenHeight * 0.8),
      color,
      speed: this.dpToPx(randomRange(TUNING.rocketSpeedMin, TUNING.rocketSpeedMax)),
    });

    // 打ち上げの「シュッ」という音。爆発の予告になり、タップと反応を結びつける。
    audio.tone(220, 0.25, { type: "sawtooth", volume: 0.12, endFreq: 720 });
  }

  private explode(x: number, y: number, color: Rgb, withSound: boolean): void {
    const sparkCount = randomInt(TUNING.sparkCountMin, TUNING.sparkCountMax + 1);
    const baseRadius = this.dpToPx(randomFloat() * 3 + 3);
    const color2 = randomColor();
    const ringCount = sparkCount * 0.6;

    // リング状 + ランダムスパークの組み合わせ
    for (let i = 0; i < sparkCount; i++) {
      const ring = i < ringCount;
      const angle = ring
        ? (i / ringCount) * Math.PI * 2
        : randomFloat() * Math.PI * 2;
      const speed = this.dpToPx(
        ring
          ? randomRange(TUNING.sparkSpeedMin, TUNING.sparkSpeedMax)
          : randomRange(TUNING.sparkSpeedMin * 0.3, TUNING.sparkSpeedMin * 0.85),
      );
      const sparkColor = randomFloat() < 0.3 ? color2 : color;
      const r = baseRadius * (randomFloat() * 0.5 + 0.75);
      this.sparks.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        color: sparkColor,
        alpha: 1,
        radius: r,
        initialRadius: r,
      });
    }

    // 爆発の音: ノイズの「ドン」+ 上に駆け上がるキラキラ (ごほうび感)
    if (withSound) {
      audio.burst(0.5, { volume: 0.4, cutoff: 2200 });
      audio.arpeggio([0, 4, 7, 12], { root: 523.25, step: 0.05, type: "triangle", volume: 0.3 });
    }
  }
}
