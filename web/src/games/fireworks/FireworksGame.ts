import { GameView } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** 玉の型。星の仕込み方が違う。 */
type Shell = "peony" | "willow" | "crackle";

/**
 * 打ち上げ中の玉。
 *
 * 実際の花火は打揚薬が筒の中で燃え尽きるので、飛び出したあとは**無動力の弾道飛行**。
 * だから重力だけで減速し、頂点で速度 0 になる。
 * 上がっている間に見える光は玉そのものではなく、点火された導火 (時限信管) の火。
 */
interface Rocket {
  x: number;
  y: number;
  /** px/秒。負が上向き */
  vy: number;
  /** 風で流される横方向の速度 */
  vx: number;
  color: Rgb;
  shell: Shell;
  /** 尾を引く間隔の残り時間 */
  trailTimer: number;
  /** 導火が燃えている残り時間。0 になると火が消え、暗いまま頂点まで惰性で上がる */
  fuse: number;
}

/**
 * 星 (光の粒)。
 *
 * 3 次元で持つ。実際の玉は球状に星を詰めてあるので、球面に一様分布させて
 * それを平面へ落とす。手前と奥へ飛んだ星は画面上ではあまり動かないため、
 * 自然に**外周が詰まって濃いリング**になる (フォアショートニング)。
 */
interface Spark {
  x: number;
  y: number;
  z: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  vz: number;
  color: Rgb;
  /** 燃え尽きたあとの色 (変化星)。null なら色は変わらない */
  color2: Rgb | null;
  /** 色が変わる残り寿命の割合 */
  shiftAt: number;
  /** 残り寿命 (秒) */
  life: number;
  maxLife: number;
  radius: number;
  /** 消え際にちかちかする星か */
  twinkles: boolean;
}

/** 導火の火の粉 */
interface TrailParticle {
  x: number;
  y: number;
  color: Rgb;
  life: number;
  maxLife: number;
  radius: number;
}

/** 開いた瞬間の閃光 */
interface Flash {
  x: number;
  y: number;
  radius: number;
  maxRadius: number;
  life: number;
  maxLife: number;
  color: Rgb;
}

/** 破裂したあとに残る煙 */
interface Smoke {
  x: number;
  y: number;
  radius: number;
  growth: number;
  life: number;
  maxLife: number;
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
 * 花火の物理と、2歳児向けのチューニング。
 *
 * ## 現実の花火に合わせた点
 *
 * | 現実 | 実装 |
 * |---|---|
 * | 打揚薬は筒の中で燃え尽きる。飛び出した玉は無動力 | 打ち上げ後は `riseGravity` 一定の弾道。玉ごとに重力を変えない |
 * | 上昇中に見える火は導火 (時限信管) で、**頂点の手前で燃え尽きる** | `fuseDarkTime` の間は尾も玉も描かない。暗いまま惰性で上がって開く |
 * | 玉は球。星は球面に詰まっている | 星を単位球面へ一様分布させ、平面へ投影する。奥行きで大きさと明るさが変わる |
 * | 空気抵抗は速度の 2 乗。星は急減速して開ききり、あとは終端速度で落ちる | `dv/dt = -k·|v|·v`。終端速度は `√(g/k)` に自然に落ち着く |
 * | 星は燃えている間ほぼ一定の明るさで、燃え尽きると消える | 寿命の大半は明るいまま。最後だけ落ちる |
 * | 変化星は途中で色が変わる | `color2` と `shiftAt` |
 * | 破裂点に煙が残り、風で流れる | `Smoke` と `wind` |
 * | 光は一瞬で届くが、音は 340m/秒 | 開いた高さから遅延を計算して鳴らす |
 *
 * ## 2歳児向けにあえて現実から外した点
 *
 * - **上がるのが速い**。本物の尺玉は 4〜5 秒かけて上がるが、幼児は 1 秒待たされると
 *   タップと結果を結び付けられない。0.4〜0.6 秒に圧縮している
 * - **1タップ = 1発**。指の震えで増えない (`holdInterval` / `dragDistance`)
 * - **音が小さめで短い**。本物の迫力は幼児には怖い
 */
const DEFAULTS = {
  autoLaunchInterval: 1.6,
  riseGravity: 2600,
  fuseDarkTime: 0.13,
  holdInterval: 0.5,
  dragDistance: 72,
  maxRockets: 6,
  sparkCountMin: 70,
  sparkCountMax: 120,
  sparkSpeedMin: 260,
  sparkSpeedMax: 380,
  airDrag: 0.026,
  gravity: 150,
  wind: 14,
  willowChance: 0.28,
  crackleChance: 0.16,
  colorShiftChance: 0.3,
  soundDistance: 300,
  starDensity: 30,
};

export type FireworksTuning = typeof DEFAULTS;

export const fireworksTuning = new TuningStore<FireworksTuning>("fireworks", DEFAULTS, [
  {
    title: "打ち上げ",
    fields: [
      {
        key: "riseGravity",
        label: "上昇の減速",
        min: 600,
        max: 9000,
        step: 100,
        unit: "px/秒²",
        help:
          "玉は無動力なので、初速 √(2gh) と上昇時間 √(2h/g) は両方これで決まる。" +
          "小さくすると初速も下がるが、そのぶん上がるのが遅くなる。現在値は統計に出る",
      },
      {
        key: "fuseDarkTime",
        label: "導火が消えている時間",
        min: 0,
        max: 0.4,
        step: 0.01,
        unit: "秒",
        help: "本物は頂点の手前で導火が燃え尽き、玉が一瞬消えてから開く。0 にすると光ったまま開く",
      },
      {
        key: "holdInterval",
        label: "押しっぱなしの間隔",
        min: 0.15,
        max: 2,
        step: 0.05,
        unit: "秒",
        help: "指を置いたままのとき、この間隔で上がり続ける",
      },
      {
        key: "dragDistance",
        label: "なぞって次が出る距離",
        min: 20,
        max: 200,
        step: 4,
        unit: "dp",
        help: "これ以上動かすと次の1発。小さすぎると指の震えで増える",
      },
      {
        key: "maxRockets",
        label: "同時に上がる数",
        min: 1,
        max: 12,
        step: 1,
        unit: "発",
        help: "上限。連打しても画面が飽和しないようにする",
      },
      {
        key: "autoLaunchInterval",
        label: "自動で上げる間隔",
        min: 0.3,
        max: 5,
        step: 0.1,
        unit: "秒",
        help: "タップが無いとき、この間隔で自動的に花火を上げる",
      },
    ],
  },
  {
    title: "玉の開き方",
    fields: [
      { key: "sparkCountMin", label: "星の数 (最小)", min: 10, max: 220, step: 2, unit: "粒" },
      { key: "sparkCountMax", label: "星の数 (最大)", min: 10, max: 300, step: 2, unit: "粒" },
      { key: "sparkSpeedMin", label: "開く速さ (最小)", min: 30, max: 600, step: 10, unit: "px/秒" },
      { key: "sparkSpeedMax", label: "開く速さ (最大)", min: 30, max: 800, step: 10, unit: "px/秒" },
      {
        key: "airDrag",
        label: "空気抵抗",
        min: 0.002,
        max: 0.09,
        step: 0.002,
        unit: "/dp",
        help: "速度の2乗に比例する。大きいほど小さく開いてすぐ止まる",
      },
      {
        key: "gravity",
        label: "落ちる強さ",
        min: 0,
        max: 600,
        step: 10,
        unit: "px/秒²",
        help: "空気抵抗と釣り合ったところが終端速度になる",
      },
      {
        key: "wind",
        label: "風",
        min: -80,
        max: 80,
        step: 2,
        unit: "px/秒",
        help: "星と煙が横に流される。0 で無風",
      },
    ],
  },
  {
    title: "玉の種類",
    fields: [
      {
        key: "willowChance",
        label: "しだれ柳の割合",
        min: 0,
        max: 1,
        step: 0.05,
        help: "長く垂れ下がる玉。0 なら出ない",
      },
      {
        key: "crackleChance",
        label: "らいめい (パチパチ) の割合",
        min: 0,
        max: 1,
        step: 0.05,
        help: "細かくちかちか爆ぜる玉",
      },
      {
        key: "colorShiftChance",
        label: "変化星の割合",
        min: 0,
        max: 1,
        step: 0.05,
        help: "途中で色が変わる星。本物の「芯入り」や「変化菊」にあたる",
      },
    ],
  },
  {
    title: "音",
    fields: [
      {
        key: "soundDistance",
        label: "花火までの距離",
        min: 0,
        max: 900,
        step: 20,
        unit: "m",
        help: "光ってから音が届くまでの遅れになる (音速 340m/秒)。0 にすると同時に鳴る",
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

/** 音速 (m/秒)。光ってから音が届くまでの遅れに使う。 */
const SPEED_OF_SOUND = 340;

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

/** 指ごとの状態。押しっぱなし・なぞりの判定に使う。 */
interface Finger {
  x: number;
  y: number;
  /** 最後に打ち上げた位置 (なぞりの距離を測る基準) */
  lastX: number;
  lastY: number;
  /** 次に自動で上がるまでの残り時間 */
  cooldown: number;
}

/**
 * 花火ゲーム。
 * タップした列から玉がまっすぐ打ち上がり、導火が消えたあと頂点で開く。
 * 一定時間タップがないと自動で打ち上げる。
 *
 * Android 版 `FireworksGameView.kt` の移植 + 実際の花火の物理。
 */
export class FireworksGame extends GameView {
  private readonly rockets: Rocket[] = [];
  private readonly sparks: Spark[] = [];
  private readonly trails: TrailParticle[] = [];
  private readonly flashes: Flash[] = [];
  private readonly smoke: Smoke[] = [];
  private readonly stars: Star[] = [];
  private readonly fingers = new Map<number, Finger>();

  private autoLaunchTimer = 0;
  /** 同じ瞬間に複数開くとき、音が濁らないよう間引くための残り時間 */
  private soundCooldown = 0;

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#0D0D2B"; // 夜空の深い紺色
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.clearAll();
    // 星はサイズが確定してから作る (startGame 前にサイズが来る保証はない)
    this.autoLaunchTimer = TUNING.autoLaunchInterval * 0.5;
    this.setupStars();
    this.seedInitialFireworks();
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
    this.clearAll();
    this.stars.length = 0;
  }

  override pauseGame(): void {
    this.stopGameLoop();
    // 離した扱いにしないと、復帰後に押しっぱなし判定が残る
    this.fingers.clear();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  private clearAll(): void {
    this.rockets.length = 0;
    this.sparks.length = 0;
    this.trails.length = 0;
    this.flashes.length = 0;
    this.smoke.length = 0;
    this.fingers.clear();
  }

  override getDebugStats(): Record<string, string | number> {
    const dark = this.rockets.filter((r) => r.fuse <= 0).length;
    // 初速と上昇時間は riseGravity から決まるので、詰めるときに見えるようにしておく。
    // 画面の中ほど (y = 0.35H) で開く玉を代表値とする。
    const rise = Math.max(this.screenHeight + this.dpToPx(8) - this.screenHeight * 0.35, 1);
    const gravity = Math.max(TUNING.riseGravity, 100);
    const v0 = Math.sqrt(2 * gravity * rise);
    return {
      "打ち上げ中": this.rockets.length,
      "導火が消えた玉": dark,
      "初速 (中ほどで開く玉)": `${v0.toFixed(0)} px/秒`,
      "上昇時間": `${(v0 / gravity).toFixed(2)} 秒`,
      "星": this.sparks.length,
      "煙": this.smoke.length,
      "触れている指": this.fingers.size,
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
      this.burst(x, y, randomColor(), this.pickShell(), i === 0);
    }
  }

  // ─── 更新 ──────────────────────────────────────

  override updateGame(deltaTime: number): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    this.soundCooldown = Math.max(0, this.soundCooldown - deltaTime);

    // 押しっぱなしの指から、一定間隔で打ち上げ続ける。
    // 指の震えではなく時間で決めるので、じっとしていても必ず上がる。
    for (const finger of this.fingers.values()) {
      finger.cooldown -= deltaTime;
      if (finger.cooldown <= 0) {
        this.launchFrom(finger);
      }
    }

    // 自動打ち上げ (誰も触っていないとき)
    if (this.fingers.size === 0) {
      this.autoLaunchTimer += deltaTime;
      if (this.autoLaunchTimer >= TUNING.autoLaunchInterval) {
        this.autoLaunchTimer = 0;
        const tx = randomFloat() * this.screenWidth * 0.8 + this.screenWidth * 0.1;
        const ty = randomFloat() * this.screenHeight * 0.4 + this.screenHeight * 0.08;
        this.launchRocket(tx, ty);
      }
    }

    // 星のきらめき
    for (const star of this.stars) {
      star.twinkle = (star.twinkle + deltaTime * 1.5) % 1;
    }

    this.updateRockets(deltaTime);
    this.updateSparks(deltaTime);
    this.updateTrails(deltaTime);
    this.updateFlashes(deltaTime);
    this.updateSmoke(deltaTime);
  }

  private updateRockets(deltaTime: number): void {
    const gravity = TUNING.riseGravity;
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rocket = this.rockets[i]!;

      // 無動力の弾道。重力だけで減速する。
      rocket.x += rocket.vx * deltaTime;
      rocket.y += rocket.vy * deltaTime;
      rocket.vy += gravity * deltaTime;

      rocket.fuse -= deltaTime;

      // 導火が燃えているあいだだけ火の粉を落とす。
      // 燃え尽きたら玉は暗くなり、見えないまま惰性で頂点まで上がる。
      if (rocket.fuse > 0) {
        rocket.trailTimer -= deltaTime;
        if (rocket.trailTimer <= 0) {
          rocket.trailTimer = 0.012;
          this.trails.push({
            x: rocket.x + randomRange(-1, 1),
            y: rocket.y,
            color: rocket.color,
            life: 0.3,
            maxLife: 0.3,
            radius: this.dpToPx(randomRange(1.6, 2.8)),
          });
        }
      }

      // 速度が上向きでなくなった = 頂点。ここで開く。
      if (rocket.vy >= 0) {
        this.burst(rocket.x, rocket.y, rocket.color, rocket.shell, true);
        this.rockets.splice(i, 1);
      }
    }
  }

  private updateSparks(deltaTime: number): void {
    const drag = TUNING.airDrag;
    const gravity = TUNING.gravity;
    const wind = TUNING.wind;
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.px = s.x;
      s.py = s.y;

      s.x += s.vx * deltaTime;
      s.y += s.vy * deltaTime;
      s.z += s.vz * deltaTime;

      // 空気抵抗は速度の2乗に比例する (この大きさ・速さの粒ではこちらが正しい)。
      // 開いた直後に強く効いて急減速し、遅くなるとほとんど効かなくなるので、
      // 「ぱっと開いて、ふわりと落ちる」という本物の挙動になる。
      const speed = Math.hypot(s.vx, s.vy, s.vz);
      if (speed > 0) {
        const decel = drag * speed * deltaTime;
        const keep = Math.max(0, 1 - decel);
        s.vx *= keep;
        s.vy *= keep;
        s.vz *= keep;
      }
      s.vy += gravity * deltaTime;
      // 風は星を押し流す。抵抗があるので相対速度に効かせる。
      s.vx += (wind - s.vx) * Math.min(1, drag * 40 * deltaTime);

      s.life -= deltaTime;
      if (s.life <= 0) {
        this.sparks.splice(i, 1);
      }
    }
  }

  private updateTrails(deltaTime: number): void {
    for (let i = this.trails.length - 1; i >= 0; i--) {
      const t = this.trails[i]!;
      t.life -= deltaTime;
      if (t.life <= 0) this.trails.splice(i, 1);
    }
  }

  private updateFlashes(deltaTime: number): void {
    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const f = this.flashes[i]!;
      f.life -= deltaTime;
      const t = 1 - f.life / f.maxLife;
      // 一気に広がってから止まる (ease-out)
      f.radius = f.maxRadius * (1 - (1 - t) * (1 - t));
      if (f.life <= 0) this.flashes.splice(i, 1);
    }
  }

  private updateSmoke(deltaTime: number): void {
    for (let i = this.smoke.length - 1; i >= 0; i--) {
      const s = this.smoke[i]!;
      s.life -= deltaTime;
      s.radius += s.growth * deltaTime;
      s.x += TUNING.wind * deltaTime;
      // 熱で少しだけ上に昇る
      s.y -= this.dpToPx(6) * deltaTime;
      if (s.life <= 0) this.smoke.splice(i, 1);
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

    // 煙は光り物ではないので、加算合成に入る前に普通に重ねる。
    // 夜空より少しだけ明るい灰色で、後ろの星を隠す。
    for (const s of this.smoke) {
      const k = s.life / s.maxLife;
      // ふわっと出て、ゆっくり消える
      const alpha = Math.min(k * 1.6, (1 - k) * 6, 1) * 0.16;
      if (alpha <= 0.002) continue;
      const gradient = ctx.createRadialGradient(s.x, s.y, 0, s.x, s.y, Math.max(s.radius, 0.01));
      gradient.addColorStop(0, `rgba(150, 150, 175, ${alpha})`);
      gradient.addColorStop(1, "rgba(150, 150, 175, 0)");
      ctx.globalAlpha = 1;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(s.x, s.y, Math.max(s.radius, 0), 0, Math.PI * 2);
      ctx.fill();
    }

    // 光り物は加算合成にする。重なったところが白く輝き、火薬らしくなる。
    ctx.globalCompositeOperation = "lighter";

    // 閃光 (割薬が光る一瞬)
    for (const f of this.flashes) {
      const t = f.life / f.maxLife;
      const gradient = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, Math.max(f.radius, 0.01));
      gradient.addColorStop(0, rgbCss({ r: 255, g: 255, b: 255 }, t * 0.9));
      gradient.addColorStop(0.4, rgbCss(f.color, t * 0.5));
      gradient.addColorStop(1, rgbCss(f.color, 0));
      ctx.globalAlpha = 1;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(f.x, f.y, Math.max(f.radius, 0), 0, Math.PI * 2);
      ctx.fill();
    }

    // 導火の火の粉
    for (const t of this.trails) {
      const k = t.life / t.maxLife;
      ctx.globalAlpha = Math.min(Math.max(k * 0.7, 0), 1);
      ctx.fillStyle = rgbCss(t.color);
      ctx.beginPath();
      ctx.arc(t.x, t.y, Math.max(t.radius * k, 0), 0, Math.PI * 2);
      ctx.fill();
    }

    // 玉本体。導火が燃えているあいだだけ見える。
    ctx.globalAlpha = 1;
    const rocketR = this.dpToPx(3);
    for (const r of this.rockets) {
      if (r.fuse <= 0) continue; // 火が消えた玉は真っ暗で見えない
      ctx.fillStyle = rgbCss(r.color, 0.8);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rocketR * 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(r.x, r.y, rocketR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 星。点ではなく「前の位置からの線分」で描く。
    // 動きの向きに尾を引くので、丸い点を並べるより花火に見える。
    ctx.lineCap = "round";
    for (const s of this.sparks) {
      const k = s.life / s.maxLife;

      // 本物の星は燃えているあいだほぼ一定の明るさで、燃え尽きるときに消える。
      // 線形にフェードさせると「だんだん暗くなる点」に見えてしまう。
      let alpha = k < 0.28 ? (k / 0.28) ** 1.6 : 1;
      if (s.twinkles && k < 0.6) {
        alpha *= randomFloat() < 0.45 ? 0.2 : 1;
      }

      // 奥行き。手前 (z>0) は大きく明るく、奥は小さく暗い。
      const depth = 1 + s.z / this.dpToPx(900);
      ctx.globalAlpha = Math.min(Math.max(alpha * Math.min(depth, 1.3), 0), 1);
      ctx.strokeStyle = rgbCss(k > s.shiftAt || !s.color2 ? s.color : s.color2);
      ctx.lineWidth = Math.max(s.radius * 2 * depth * (0.45 + k * 0.55), 0.4);
      ctx.beginPath();
      ctx.moveTo(s.px, s.py);
      ctx.lineTo(s.x, s.y);
      ctx.stroke();
    }

    ctx.globalCompositeOperation = "source-over";
    ctx.globalAlpha = 1;
  }

  // ─── タッチ ────────────────────────────────────

  override onPointerDown(x: number, y: number, pointerId: number): void {
    const finger: Finger = { x, y, lastX: x, lastY: y, cooldown: 0 };
    this.fingers.set(pointerId, finger);
    // 触れた瞬間に必ず1発。待たせない。
    this.launchFrom(finger);
    this.autoLaunchTimer = 0;
  }

  /**
   * なぞりでも打ち上がるが、**動いた距離**で判定する。
   * 以前はイベントが来るたびに上げていたため、指の震えだけで
   * 1タップ 12 発になっていた。
   */
  override onPointerMove(x: number, y: number, pointerId: number): void {
    const finger = this.fingers.get(pointerId);
    if (!finger) return;
    finger.x = x;
    finger.y = y;
    const moved = Math.hypot(x - finger.lastX, y - finger.lastY);
    if (moved >= this.dpToPx(TUNING.dragDistance)) {
      this.launchFrom(finger);
    }
    this.autoLaunchTimer = 0;
  }

  override onPointerUp(_x: number, _y: number, pointerId: number): void {
    this.fingers.delete(pointerId);
    this.autoLaunchTimer = 0;
  }

  // ─── ロジック ──────────────────────────────────

  private launchFrom(finger: Finger): void {
    finger.lastX = finger.x;
    finger.lastY = finger.y;
    finger.cooldown = TUNING.holdInterval;
    this.launchRocket(finger.x, finger.y);
  }

  private pickShell(): Shell {
    const r = randomFloat();
    if (r < TUNING.willowChance) return "willow";
    if (r < TUNING.willowChance + TUNING.crackleChance) return "crackle";
    return "peony";
  }

  /**
   * タップした列から、まっすぐ真上へ打ち上げる。
   *
   * 打揚薬は筒の中で燃え尽きるので、飛び出したあとは無動力。
   * 高さ h に届かせるための初速は `√(2·g·h)`、上がりきる時間は `√(2h/g)`。
   * 重力 `g` は全弾で共通なので、**高い花火ほど上がるのに時間がかかる**という
   * 本物の関係がそのまま出る。
   */
  private launchRocket(targetX: number, targetY: number): void {
    if (this.rockets.length >= TUNING.maxRockets) return;

    const startY = this.screenHeight + this.dpToPx(8);
    // 低すぎる位置をタップされても、ちゃんと「上がった」と見える高さは確保する
    const highest = this.screenHeight * 0.08;
    const lowest = this.screenHeight * 0.66;
    const burstY = Math.min(Math.max(targetY, highest), lowest);
    const rise = Math.max(startY - burstY, 1);

    const gravity = Math.max(TUNING.riseGravity, 100);
    const v0 = Math.sqrt(2 * gravity * rise);
    const riseTime = v0 / gravity;

    // 導火は頂点の手前で燃え尽きる。残りは暗いまま惰性で上がる。
    const dark = Math.min(TUNING.fuseDarkTime, riseTime * 0.6);

    this.rockets.push({
      // 出発点はタップした x そのもの。斜めに飛ばない。
      x: Math.min(Math.max(targetX, this.dpToPx(6)), this.screenWidth - this.dpToPx(6)),
      y: startY,
      vy: -v0,
      // 上がっている間も風に流される
      vx: TUNING.wind * 0.35,
      color: randomColor(),
      shell: this.pickShell(),
      trailTimer: 0,
      fuse: riseTime - dark,
    });

    // 打ち上げの「ヒュルル」。導火が燃えているあいだだけ鳴らし、
    // 火が消えると音も止む。静かになった直後に開くので「間」ができる。
    audio.tone(200, Math.max(riseTime - dark, 0.05), {
      type: "sawtooth",
      volume: 0.1,
      endFreq: 900,
    });
  }

  /**
   * 頂点で開く。閃光 + 星 + 煙。
   *
   * 星は単位球面へ一様に置いてから平面へ投影する。手前と奥へ飛んだ星は
   * 画面上の見かけの速度が小さくなるため、外周だけが濃く見える。
   * これが本物の「菊」の輪郭を作っている。
   */
  private burst(x: number, y: number, color: Rgb, shell: Shell, withSound: boolean): void {
    const willow = shell === "willow";
    const crackle = shell === "crackle";
    const sparkCount = randomInt(TUNING.sparkCountMin, TUNING.sparkCountMax + 1);
    const secondary = randomColor();
    const baseRadius = this.dpToPx(randomFloat() * 1.0 + (crackle ? 1.0 : 1.5));

    this.flashes.push({
      x,
      y,
      radius: 0,
      maxRadius: this.dpToPx(willow ? 54 : 44),
      life: 0.2,
      maxLife: 0.2,
      color,
    });

    // 割薬の煙。開いた場所に残って風で流れる。
    const smokePuffs = crackle ? 2 : 4;
    for (let i = 0; i < smokePuffs; i++) {
      this.smoke.push({
        x: x + randomRange(-20, 20),
        y: y + randomRange(-20, 20),
        radius: this.dpToPx(randomRange(16, 26)),
        growth: this.dpToPx(randomRange(20, 34)),
        life: randomRange(1.6, 2.6),
        maxLife: 2.6,
      });
    }

    // 玉全体の開く速さ。1発の中では星の速度がほぼそろっているのが本物。
    const shellSpeed = randomRange(TUNING.sparkSpeedMin, TUNING.sparkSpeedMax);

    for (let i = 0; i < sparkCount; i++) {
      // 単位球面上の一様分布。z を一様に取ってから緯度の半径を決めるのが正しい
      // (角度を一様に取ると極に偏る)。
      const uz = 1 - 2 * randomFloat();
      const ring = Math.sqrt(Math.max(0, 1 - uz * uz));
      const theta = randomFloat() * Math.PI * 2;

      // 星の詰め方のばらつき。本物も完全に均一ではない。
      const speed = this.dpToPx(shellSpeed * randomRange(0.88, 1.06));

      const life = willow
        ? randomRange(1.7, 2.6) // しだれ柳は長く垂れる
        : crackle
          ? randomRange(0.5, 0.9)
          : randomRange(0.95, 1.5);

      this.sparks.push({
        x,
        y,
        z: 0,
        px: x,
        py: y,
        vx: Math.cos(theta) * ring * speed,
        // 柳は縦に潰れた形に開き、垂れ下がりが目立つ
        vy: Math.sin(theta) * ring * speed * (willow ? 0.7 : 1),
        vz: uz * speed,
        color,
        color2: randomFloat() < TUNING.colorShiftChance ? secondary : null,
        shiftAt: randomRange(0.35, 0.6),
        life,
        maxLife: life,
        radius: baseRadius * randomRange(0.75, 1.25),
        twinkles: crackle || randomFloat() < 0.25,
      });
    }

    if (withSound && this.soundCooldown <= 0) {
      this.soundCooldown = 0.07;

      // 光は一瞬で届くが、音は 340m/秒。高いところで開いた花火ほど遅れて聞こえる。
      // 画面の高さを `soundDistance` メートルと見なして距離を出す。
      const metersPerPx = TUNING.soundDistance / Math.max(this.screenHeight, 1);
      const dx = (x - this.screenWidth / 2) * metersPerPx;
      const dy = (this.screenHeight - y) * metersPerPx;
      const delay = Math.hypot(dx, dy) / SPEED_OF_SOUND;

      // 腹に響く「ドン」+ 破裂のノイズ + 上に駆け上がるキラキラ
      audio.tone(64, 0.4, { type: "sine", volume: 0.5, endFreq: 34, delay });
      audio.burst(willow ? 0.7 : 0.45, {
        volume: 0.34,
        cutoff: willow ? 1500 : 2400,
        delay,
      });
      audio.arpeggio([0, 4, 7, 12], {
        root: 523.25,
        step: 0.05,
        type: "triangle",
        volume: 0.26,
        delay,
      });
      // 遠い花火ほど、山や建物に反射した低いうなりが遅れて返る
      if (delay > 0.12) {
        audio.tone(52, 0.55, {
          type: "sine",
          volume: 0.16,
          endFreq: 30,
          delay: delay + 0.16,
        });
      }
    }
  }
}
