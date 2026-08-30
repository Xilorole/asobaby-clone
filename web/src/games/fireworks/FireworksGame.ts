import { GameView } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** 花火の型。開き方が変わる。 */
type Shell = "peony" | "willow";

/** 打ち上げ中のロケット。真上にだけ飛び、減速して頂点で開く。 */
interface Rocket {
  x: number;
  y: number;
  /** px/秒。負が上向き。重力で 0 に近づき、0 になった瞬間が頂点 = 開く時 */
  vy: number;
  color: Rgb;
  shell: Shell;
  /** この打ち上げ固有の減速度 (px/秒²) */
  gravity: number;
  /** 尾を引く間隔の残り時間 */
  trailTimer: number;
}

/** 開いたあとの光の粒。線分として描くので前フレームの位置を持つ。 */
interface Spark {
  x: number;
  y: number;
  px: number;
  py: number;
  vx: number;
  vy: number;
  color: Rgb;
  /** 残り寿命 (秒) */
  life: number;
  maxLife: number;
  radius: number;
  /** 空気抵抗の係数 (1秒あたりに失う割合) */
  drag: number;
  /** 消え際にちかちかする粒か */
  twinkles: boolean;
}

/** ロケットの尾 */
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
 * 移植当初は Android 版のまま「画面下のランダムな位置から、タップ地点へ
 * 斜めに等速で飛び、着いた瞬間に破裂する」だったが、これには 3 つの問題があった。
 *
 *   1. **1タップで 12 発上がった** — `onPointerMove` が来るたびに打ち上げていたため。
 *      指はぴたりと止まらないので、0.18 秒触っただけで 12 イベント = 12 発。
 *      押しっぱなしなら 1 秒で 61 発。因果が見えず、画面も飽和する
 *   2. **横から上がる** — 出発点がタップ位置と無関係なランダムだったので、
 *      端をタップすると 72px 横に流れながら斜め 16〜27° で上がる。
 *      「自分が押した場所から上がった」感じがしない
 *   3. **花火に見えない** — 等速で飛んで即破裂するので「上がって、ためて、開く」が無い。
 *      粒が一斉に同じ速さで消えるため、開いたというより弾けて終わる
 *
 * そこで次のように作り直した。
 *
 *   - **1タップ = 1発**。押しっぱなしは `holdInterval` ごと、なぞりは
 *     `dragDistance` 動くごとに追加。指の震えでは増えない
 *   - **タップした列から真上へ**。出発点の x はタップ位置そのもの
 *   - **減速して頂点で開く**。`riseTime` 秒かけて上がりきり、速度が 0 になった
 *     ところで開く。上ほどゆっくりになるので「ため」ができる
 *   - **開いたあとを作り込む**。閃光、線分で描く粒、ばらばらの寿命、消え際のちかちか
 *
 * 値は設定コンソール (右上の歯車) から実機で変更でき、localStorage に残る。
 */
const DEFAULTS = {
  autoLaunchInterval: 1.6,
  riseTime: 0.42,
  holdInterval: 0.5,
  dragDistance: 72,
  maxRockets: 6,
  sparkCountMin: 46,
  sparkCountMax: 78,
  sparkSpeedMin: 190,
  sparkSpeedMax: 300,
  gravity: 150,
  willowChance: 0.35,
  starDensity: 30,
};

export type FireworksTuning = typeof DEFAULTS;

export const fireworksTuning = new TuningStore<FireworksTuning>("fireworks", DEFAULTS, [
  {
    title: "打ち上げ",
    fields: [
      {
        key: "riseTime",
        label: "上がってから開くまで",
        min: 0.15,
        max: 1.2,
        step: 0.01,
        unit: "秒",
        help: "タップから花が咲くまでの時間。高さによらず一定になる",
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
    title: "花火の開き方",
    fields: [
      { key: "sparkCountMin", label: "光の数 (最小)", min: 10, max: 200, step: 2, unit: "粒" },
      { key: "sparkCountMax", label: "光の数 (最大)", min: 10, max: 250, step: 2, unit: "粒" },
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
      {
        key: "willowChance",
        label: "しだれ柳の割合",
        min: 0,
        max: 1,
        step: 0.05,
        help: "0 なら全部まん丸 (牡丹)、1 なら全部しだれる。混ざると見飽きない",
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
 * タップした列から花火がまっすぐ打ち上がり、頂点で開く。
 * 一定時間タップがないと自動で花火を打ち上げる。
 *
 * Android 版 `FireworksGameView.kt` の移植 + 2歳児向けの作り直し。
 */
export class FireworksGame extends GameView {
  private readonly rockets: Rocket[] = [];
  private readonly sparks: Spark[] = [];
  private readonly trails: TrailParticle[] = [];
  private readonly flashes: Flash[] = [];
  private readonly stars: Star[] = [];
  private readonly fingers = new Map<number, Finger>();

  private autoLaunchTimer = 0;
  /** 同じフレームに複数開くとき、音が濁らないよう間引くための残り時間 */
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
    this.fingers.clear();
  }

  override getDebugStats(): Record<string, string | number> {
    return {
      "打ち上げ中": this.rockets.length,
      "光の粒": this.sparks.length,
      "触れている指": this.fingers.size,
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
  }

  private updateRockets(deltaTime: number): void {
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const rocket = this.rockets[i]!;

      rocket.y += rocket.vy * deltaTime;
      rocket.vy += rocket.gravity * deltaTime;

      // 尾は一定の「時間」ごとに置く。上ほど遅くなるので、
      // 頂点付近で粒が詰まり、自然に「ためて開く」ように見える。
      rocket.trailTimer -= deltaTime;
      if (rocket.trailTimer <= 0) {
        rocket.trailTimer = 0.012;
        this.trails.push({
          x: rocket.x + randomRange(-1, 1),
          y: rocket.y,
          color: rocket.color,
          life: 0.32,
          maxLife: 0.32,
          radius: this.dpToPx(randomRange(1.6, 2.8)),
        });
      }

      // 速度が上向きでなくなった = 頂点。ここで開く。
      if (rocket.vy >= 0) {
        this.burst(rocket.x, rocket.y, rocket.color, rocket.shell, true);
        this.rockets.splice(i, 1);
      }
    }
  }

  private updateSparks(deltaTime: number): void {
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i]!;
      s.px = s.x;
      s.py = s.y;
      s.x += s.vx * deltaTime;
      s.y += s.vy * deltaTime;
      s.vy += TUNING.gravity * deltaTime;
      const keep = Math.max(0, 1 - s.drag * deltaTime);
      s.vx *= keep;
      s.vy *= keep;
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

    // 光り物は加算合成にする。重なったところが白く輝き、火薬らしくなる。
    ctx.globalCompositeOperation = "lighter";

    // 閃光 (開いた瞬間の「ドン」)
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

    // ロケットの尾
    for (const t of this.trails) {
      const k = t.life / t.maxLife;
      ctx.globalAlpha = Math.min(Math.max(k * 0.7, 0), 1);
      ctx.fillStyle = rgbCss(t.color);
      ctx.beginPath();
      ctx.arc(t.x, t.y, Math.max(t.radius * k, 0), 0, Math.PI * 2);
      ctx.fill();
    }

    // ロケット本体 (白い芯 + 色のにじみ)
    ctx.globalAlpha = 1;
    const rocketR = this.dpToPx(3);
    for (const r of this.rockets) {
      ctx.fillStyle = rgbCss(r.color, 0.8);
      ctx.beginPath();
      ctx.arc(r.x, r.y, rocketR * 1.8, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#FFFFFF";
      ctx.beginPath();
      ctx.arc(r.x, r.y, rocketR, 0, Math.PI * 2);
      ctx.fill();
    }

    // 光の粒。点ではなく「前の位置からの線分」で描く。
    // 動きの向きに尾を引くので、丸い点を並べるより花火に見える。
    ctx.lineCap = "round";
    for (const s of this.sparks) {
      const k = s.life / s.maxLife;
      let alpha = k < 0.35 ? k / 0.35 : 1;
      // 消え際のちかちか (線香花火のぱちぱち)
      if (s.twinkles && k < 0.55) {
        alpha *= randomFloat() < 0.5 ? 0.25 : 1;
      }
      ctx.globalAlpha = Math.min(Math.max(alpha, 0), 1);
      ctx.strokeStyle = rgbCss(s.color);
      ctx.lineWidth = Math.max(s.radius * 2 * (0.4 + k * 0.6), 0.5);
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
    return randomFloat() < TUNING.willowChance ? "willow" : "peony";
  }

  /**
   * タップした列から、まっすぐ真上へ打ち上げる。
   *
   * 速度は「`riseTime` 秒で上がりきって、ちょうど速度 0 になる」ように決める。
   * 高さ h・時間 T なら初速 `2h/T`、減速度 `2h/T²`。
   * どこをタップしても**タップから開くまでが必ず同じ時間**になるので、
   * 幼児がタップと結果を結び付けやすい。
   */
  private launchRocket(targetX: number, targetY: number): void {
    if (this.rockets.length >= TUNING.maxRockets) return;

    const startY = this.screenHeight + this.dpToPx(8);
    // 低すぎる位置をタップされても、ちゃんと「上がった」と見える高さは確保する
    const highest = this.screenHeight * 0.08;
    const lowest = this.screenHeight * 0.66;
    const burstY = Math.min(Math.max(targetY, highest), lowest);
    const rise = startY - burstY;

    const t = Math.max(TUNING.riseTime, 0.05);
    const gravity = (2 * rise) / (t * t);
    const v0 = (2 * rise) / t;

    this.rockets.push({
      // 出発点はタップした x そのもの。斜めに飛ばない。
      x: Math.min(Math.max(targetX, this.dpToPx(6)), this.screenWidth - this.dpToPx(6)),
      y: startY,
      vy: -v0,
      color: randomColor(),
      shell: this.pickShell(),
      gravity,
      trailTimer: 0,
    });

    // 打ち上げの「ヒュルル」。上がっていく間ずっと鳴るので、開くまでの間が持つ。
    audio.tone(200, t * 0.95, { type: "sawtooth", volume: 0.1, endFreq: 900 });
  }

  /** 頂点で開く。閃光 + 粒。 */
  private burst(x: number, y: number, color: Rgb, shell: Shell, withSound: boolean): void {
    const willow = shell === "willow";
    const sparkCount = randomInt(TUNING.sparkCountMin, TUNING.sparkCountMax + 1);
    const secondary = randomColor();
    const baseRadius = this.dpToPx(randomFloat() * 1.2 + 1.6);

    this.flashes.push({
      x,
      y,
      radius: 0,
      maxRadius: this.dpToPx(willow ? 54 : 44),
      life: 0.22,
      maxLife: 0.22,
      color,
    });

    for (let i = 0; i < sparkCount; i++) {
      // 等間隔の角度に少しだけ揺らぎを足す。完全な等間隔は人工物に見え、
      // 完全なランダムは偏って穴が空くので、その中間にする。
      const angle = ((i + randomRange(-0.35, 0.35)) / sparkCount) * Math.PI * 2;
      // 球殻を平面に落とした見え方にする。外周が濃く、中心が薄くなる。
      const shellSpeed = randomRange(TUNING.sparkSpeedMin, TUNING.sparkSpeedMax);
      const speed = this.dpToPx(shellSpeed * (0.55 + 0.45 * Math.sqrt(randomFloat())));

      const life = willow
        ? randomRange(1.5, 2.4) // しだれ柳は長く垂れる
        : randomRange(0.75, 1.35);

      this.sparks.push({
        x,
        y,
        px: x,
        py: y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed * (willow ? 0.75 : 1),
        color: randomFloat() < 0.25 ? secondary : color,
        life,
        maxLife: life,
        radius: baseRadius * randomRange(0.7, 1.3),
        // 柳は空気抵抗を強くして早めに垂れ下がらせる
        drag: willow ? 1.6 : 0.7,
        twinkles: randomFloat() < 0.3,
      });
    }

    if (withSound && this.soundCooldown <= 0) {
      this.soundCooldown = 0.07;
      // 腹に響く「ドン」+ 破裂のノイズ + 上に駆け上がるキラキラ
      audio.tone(64, 0.4, { type: "sine", volume: 0.5, endFreq: 34 });
      audio.burst(willow ? 0.7 : 0.45, { volume: 0.34, cutoff: willow ? 1500 : 2400 });
      audio.arpeggio([0, 4, 7, 12], {
        root: 523.25,
        step: 0.05,
        type: "triangle",
        volume: 0.26,
      });
    }
  }
}
