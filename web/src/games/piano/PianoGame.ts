import { GameView } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

interface Rgb {
  r: number;
  g: number;
  b: number;
}

/** 鍵盤1本 (画面いっぱいの縦帯) */
interface Key {
  index: number;
  /** 帯の左端 (CSS px)。隙間は描画時だけ空けるので、当たり判定は帯どうしが密着する */
  x: number;
  width: number;
  color: Rgb;
  /** 押された瞬間 1、時間とともに 0 へ落ちる。光り方と膨らみに使う */
  pressEnergy: number;
}

/** 押した所から立ちのぼる光の粒 (押した実感を出すためだけのもの) */
interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  radius: number;
  color: Rgb;
  alpha: number;
  /** ごほうび時のきらきら */
  sparkle: boolean;
}

/** 押した所から広がる波紋 */
interface Ripple {
  x: number;
  y: number;
  /** 0..1 */
  progress: number;
  color: Rgb;
}

/**
 * 木琴のようなにじ色パレット。1鍵につき1色。
 * 幼児のおもちゃの木琴は虹色に並んでいるので、それに寄せて左から暖色→寒色に流す。
 * keyCount を増やしたぶんだけ後ろの色を使う (最大8鍵)。
 */
const KEY_COLORS: readonly Rgb[] = [
  { r: 0xff, g: 0x6b, b: 0x6b }, // 赤
  { r: 0xff, g: 0x92, b: 0x2b }, // オレンジ
  { r: 0xff, g: 0xd9, b: 0x3d }, // 黄
  { r: 0x6b, g: 0xcb, b: 0x77 }, // 緑
  { r: 0x20, g: 0xc9, b: 0x97 }, // ティール
  { r: 0x4d, g: 0x96, b: 0xff }, // 青
  { r: 0xc0, g: 0x84, b: 0xfc }, // 紫
  { r: 0xff, g: 0x85, b: 0xa1 }, // ピンク
];

/** ペンタトニック (五音音階)。どの鍵を同時に叩いても不協和にならない。 */
const PENTATONIC = [0, 2, 4, 7, 9];

/** ド (C4) の周波数。baseOctave でオクターブごと上下させる基準。 */
const ROOT_C4 = 261.63;

function semitoneRatio(n: number): number {
  return Math.pow(2, n / 12);
}

/**
 * 2歳児向けのチューニング。
 *
 * この「ピアノ」には Android 版の原型が無く、5ゲームの隣に置いても
 * 浮かないよう一から設計している。設計上の勘所は次の通り。
 *
 *   - 鍵は少なく、とても大きく (keyCount)。2歳児は狙いが不正確なので、
 *     画面を数本の縦帯で埋めてしまえば「どこを叩いても必ずどれかが鳴る」。
 *     細い黒鍵のある本物のピアノは指が入らず、外して無音になるので作らない。
 *   - 音階はペンタトニックに固定 (never sounds wrong)。全部まとめて叩いても、
 *     指を滑らせても不協和にならない。ダイアトニックだと隣どうしで
 *     半音がぶつかり、幼児でも「嫌な音」を作れてしまう。
 *   - 単音では玩具っぽいので、基音にオクターブ上と12度上を薄く重ねて
 *     鉄琴のような丸い響きにする (overtoneVolume)。
 *   - 待たせない・無反応を作らない: 押した瞬間に音・光・波紋・粒が返る。
 *   - 失敗が無い: 得点も時間制限もタイムアウトも無い。
 *
 * 値は設定コンソール (⚙ を長押し) から実機で変更でき、localStorage に残る。
 */
const DEFAULTS = {
  keyCount: 5,
  baseOctave: 0,
  noteDuration: 0.5,
  volume: 0.5,
  overtoneVolume: 0.35,
  particleAmount: 12,
  rewardNotes: 24,
};

export type PianoTuning = typeof DEFAULTS;

export const pianoTuning = new TuningStore<PianoTuning>("piano", DEFAULTS, [
  {
    title: "鍵盤",
    fields: [
      {
        key: "keyCount",
        label: "鍵の数",
        min: 3,
        max: 8,
        step: 1,
        unit: "本",
        help: "少ないほど1本が大きくなり、幼児でも外さない。ペンタトニックなので何本でも協和する",
      },
      {
        key: "baseOctave",
        label: "音の高さ",
        min: -1,
        max: 2,
        step: 1,
        unit: "oct",
        help: "0 がド (C4)。上げると全体が高くなる",
      },
    ],
  },
  {
    title: "音",
    fields: [
      {
        key: "noteDuration",
        label: "音の長さ",
        min: 0.15,
        max: 1.2,
        step: 0.05,
        unit: "秒",
        help: "短いと玩具っぽく、長いと連打でにごる",
      },
      { key: "volume", label: "音量", min: 0, max: 1, step: 0.05 },
      {
        key: "overtoneVolume",
        label: "倍音の量",
        min: 0,
        max: 1,
        step: 0.05,
        unit: "×",
        help: "基音に重ねるオクターブ上・12度上の強さ。上げるほど鉄琴のように丸く豊かになる",
      },
    ],
  },
  {
    title: "見た目・ごほうび",
    fields: [
      { key: "particleAmount", label: "光の粒の数", min: 0, max: 30, step: 1, unit: "粒" },
      {
        key: "rewardNotes",
        label: "ごほうびの音数",
        min: 4,
        max: 60,
        step: 1,
        unit: "音",
        help: "この数だけ鳴らすたびにキラキラ + アルペジオが出る",
      },
    ],
  },
]);

/** ゲーム内から読む実体。中身だけが書き換わるので参照を保持してよい。 */
const TUNING = pianoTuning.values;

function rgbCss(c: Rgb, alpha = 1): string {
  return `rgba(${c.r}, ${c.g}, ${c.b}, ${Math.min(Math.max(alpha, 0), 1)})`;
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

/**
 * よちよちピアノ。
 * 画面をいっぱいに分けた数本の大きな鍵を叩くと音が鳴り、光がはじける。
 * ペンタトニックなので、両手でまとめて叩いても指を滑らせても必ず良い音になる。
 *
 * Web オリジナル (Android 版なし)。既存5ゲームの作法に合わせて実装している。
 */
export class PianoGame extends GameView {
  private readonly keys: Key[] = [];
  private readonly particles: Particle[] = [];
  private readonly ripples: Ripple[] = [];

  /**
   * 押している指ごとに、今どの鍵の上にいるか。
   * 指を滑らせたとき「別の鍵に入った瞬間だけ」鳴らすために使う
   * (同じ鍵の中で指が揺れても鳴らし直さない = グリッサンド)。
   */
  private readonly activePointers = new Map<number, number>();

  /** 鳴らした音の総数。ごほうびの判定に使う。 */
  private notesPlayed = 0;

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#2A2438"; // 鍵の隙間に覗く暗い下地。虹色の鍵がくっきり光る
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.particles.length = 0;
    this.ripples.length = 0;
    this.notesPlayed = 0;
    this.layoutKeys();
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
    this.keys.length = 0;
    this.particles.length = 0;
    this.ripples.length = 0;
    this.activePointers.clear();
  }

  override pauseGame(): void {
    this.stopGameLoop();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  override getDebugStats(): Record<string, string | number> {
    return {
      "鍵の数": this.keys.length,
      "触れている指": this.activePointers.size,
      "鳴らした音": this.notesPlayed,
      "光の粒": this.particles.length,
    };
  }

  override onSizeChanged(width: number, height: number): void {
    super.onSizeChanged(width, height);
    // 回転・リサイズで帯の幅が変わるので鍵を並べ直す。
    this.layoutKeys();
  }

  /**
   * 画面幅を keyCount 等分して縦帯を並べる。
   * 当たり判定は帯どうしを密着させ (隙間ゼロ)、画面内のどの点も
   * ちょうど1つの鍵に必ず当たるようにする — 外して無音を作らないため。
   * 隙間は描画のときだけ空ける。
   */
  private layoutKeys(): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    const count = Math.max(1, Math.round(TUNING.keyCount));
    // pressEnergy は並べ直しても引き継ぎたい (リサイズで光が消えないように)
    const prevEnergy = this.keys.map((k) => k.pressEnergy);
    this.keys.length = 0;

    for (let i = 0; i < count; i++) {
      // 端数は最後の鍵に寄せず、境界を i*w/(i+1)*w で切ることで密着させる
      const x0 = (this.screenWidth * i) / count;
      const x1 = (this.screenWidth * (i + 1)) / count;
      this.keys.push({
        index: i,
        x: x0,
        width: x1 - x0,
        color: KEY_COLORS[i % KEY_COLORS.length]!,
        pressEnergy: prevEnergy[i] ?? 0,
      });
    }
  }

  /** タップ位置がどの鍵かを返す。画面 (= 鍵盤全体) の外なら null。 */
  private keyAt(x: number, y: number): Key | null {
    if (this.keys.length === 0) return null;
    if (x < 0 || y < 0 || x >= this.screenWidth || y >= this.screenHeight) return null;
    const count = this.keys.length;
    const index = Math.min(count - 1, Math.max(0, Math.floor((x / this.screenWidth) * count)));
    return this.keys[index] ?? null;
  }

  /**
   * 鍵の周波数。ペンタトニックを積み上げるので、鍵が5本を超えても
   * 次のオクターブへ (0,2,4,7,9,12,14,16...) 続き、常に協和する。
   */
  frequencyForKey(index: number): number {
    const root = ROOT_C4 * Math.pow(2, Math.round(TUNING.baseOctave));
    const octave = Math.floor(index / PENTATONIC.length);
    const step = PENTATONIC[index % PENTATONIC.length]! + 12 * octave;
    return root * semitoneRatio(step);
  }

  // ─── 更新 ──────────────────────────────────────

  override updateGame(deltaTime: number): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    // keyCount をコンソールで変えたら即反映する (実機で詰めやすいように)
    if (this.keys.length !== Math.max(1, Math.round(TUNING.keyCount))) {
      this.layoutKeys();
    }

    // 押した光を減衰させる (約0.3秒で消える)
    for (const key of this.keys) {
      if (key.pressEnergy > 0) {
        key.pressEnergy = Math.max(0, key.pressEnergy - deltaTime * 3.2);
      }
    }

    this.updateParticles(deltaTime);
    this.updateRipples(deltaTime);
  }

  private updateParticles(deltaTime: number): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i]!;
      p.x += p.vx * deltaTime;
      p.y += p.vy * deltaTime;
      p.vy += 260 * deltaTime; // 立ちのぼってから軽く落ちる
      p.alpha -= deltaTime * 1.6;
      p.radius = Math.max(0, p.radius - deltaTime * 6);
      if (p.alpha <= 0 || p.radius <= 0) {
        this.particles.splice(i, 1);
      }
    }
  }

  private updateRipples(deltaTime: number): void {
    for (let i = this.ripples.length - 1; i >= 0; i--) {
      const r = this.ripples[i]!;
      r.progress += deltaTime * 2.4;
      if (r.progress >= 1) {
        this.ripples.splice(i, 1);
      }
    }
  }

  // ─── 描画 ──────────────────────────────────────

  protected override onDraw(): void {
    super.onDraw();
    const ctx = this.ctx;

    const gap = this.dpToPx(6); // 鍵の間に覗く下地の幅
    const radius = this.dpToPx(20);
    const inset = this.dpToPx(8);

    for (const key of this.keys) {
      this.drawKey(key, gap, radius, inset);
    }

    // 波紋 (鍵の上に重ねる)
    for (const r of this.ripples) {
      const rad = this.dpToPx(20) + r.progress * this.dpToPx(90);
      ctx.globalAlpha = (1 - r.progress) * 0.55;
      ctx.strokeStyle = rgbCss(lightenColor(r.color, 0.6));
      ctx.lineWidth = this.dpToPx(5) * (1 - r.progress) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, rad, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 光の粒
    for (const p of this.particles) {
      ctx.globalAlpha = Math.min(Math.max(p.alpha, 0), 1);
      ctx.fillStyle = p.sparkle ? "#FFFFFF" : rgbCss(p.color);
      ctx.beginPath();
      ctx.arc(p.x, p.y, Math.max(p.radius, 0), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawKey(key: Key, gap: number, radius: number, inset: number): void {
    const ctx = this.ctx;
    const x = key.x + gap / 2;
    const w = Math.max(1, key.width - gap);
    const y = inset;
    const h = Math.max(1, this.screenHeight - inset * 2);

    // 押されている鍵は明るく光り、少し膨らむ (押した実感)
    const energy = key.pressEnergy;
    const lit = lightenColor(key.color, 0.18 + 0.5 * energy);
    const dark = lightenColor(key.color, 0);

    // 押されたときだけ発光 (影) を付ける
    ctx.save();
    if (energy > 0) {
      ctx.shadowColor = rgbCss(lightenColor(key.color, 0.4), 0.9);
      ctx.shadowBlur = this.dpToPx(30) * energy;
    }

    // 縦のグラデーションで鉄琴のバーらしい立体感を出す
    const grad = ctx.createLinearGradient(x, y, x, y + h);
    grad.addColorStop(0, rgbCss(lit));
    grad.addColorStop(1, rgbCss(dark));
    ctx.fillStyle = grad;
    this.roundRectPath(x, y, w, h, radius);
    ctx.fill();
    ctx.restore();

    // 上端のつやハイライト
    ctx.globalAlpha = 0.35 + 0.4 * energy;
    ctx.fillStyle = "#FFFFFF";
    this.roundRectPath(x + w * 0.12, y + h * 0.04, w * 0.76, h * 0.12, radius * 0.5);
    ctx.fill();
    ctx.globalAlpha = 1;
  }

  private roundRectPath(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const rr = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rr, y);
    ctx.arcTo(x + w, y, x + w, y + h, rr);
    ctx.arcTo(x + w, y + h, x, y + h, rr);
    ctx.arcTo(x, y + h, x, y, rr);
    ctx.arcTo(x, y, x + w, y, rr);
    ctx.closePath();
  }

  // ─── タッチ ────────────────────────────────────

  override onPointerDown(x: number, y: number, pointerId: number): void {
    const key = this.keyAt(x, y);
    if (!key) return;
    this.activePointers.set(pointerId, key.index);
    this.hitKey(key, x, y);
  }

  /**
   * 指を滑らせると、またいだ鍵を順に鳴らす (グリッサンド)。
   * ただし同じ鍵の中で指が細かく揺れても鳴らし直さないよう、
   * 「入っている鍵が変わった瞬間」だけ発火させる。
   */
  override onPointerMove(x: number, y: number, pointerId: number): void {
    const current = this.activePointers.get(pointerId);
    if (current === undefined) return; // 押していない指の移動は無視
    const key = this.keyAt(x, y);
    if (!key || key.index === current) return;
    this.activePointers.set(pointerId, key.index);
    this.hitKey(key, x, y);
  }

  override onPointerUp(_x: number, _y: number, pointerId: number): void {
    // その指だけ離す。他の指の押下状態には触れない (両手で遊べる)。
    this.activePointers.delete(pointerId);
  }

  // ─── 発音・演出 ────────────────────────────────

  private hitKey(key: Key, x: number, y: number): void {
    key.pressEnergy = 1;
    this.playNote(key.index);

    this.ripples.push({ x, y, progress: 0, color: key.color });
    this.emitParticles(key, x, y, false);

    this.notesPlayed++;
    if (TUNING.rewardNotes > 0 && this.notesPlayed % Math.round(TUNING.rewardNotes) === 0) {
      audio.reward();
      this.emitParticles(key, x, y, true);
    }
  }

  /**
   * 1音を合成する。単発の `tone` だけだと玩具っぽいので層を重ねる:
   *   - 基音: triangle で芯を出し、末尾にわずかな下降を付けて木琴の打撃感にする
   *   - オクターブ上 / 12度上: sine で薄く足すと倍音が増えて丸く豊かになる
   * どちらもペンタトニックの基音の整数倍なので、重ねても濁らない。
   */
  private playNote(index: number): void {
    const freq = this.frequencyForKey(index);
    const dur = TUNING.noteDuration;
    const vol = TUNING.volume;
    if (vol <= 0) return;

    audio.tone(freq, dur, { type: "triangle", volume: vol, endFreq: freq * 0.98 });

    const over = TUNING.overtoneVolume;
    if (over > 0) {
      // 倍音は短めにして、基音より先に消えるようにする (アタックだけ明るくする)
      audio.tone(freq * 2, dur * 0.7, { type: "sine", volume: vol * over });
      audio.tone(freq * 3, dur * 0.5, { type: "sine", volume: vol * over * 0.4 });
    }
  }

  private emitParticles(key: Key, x: number, y: number, sparkle: boolean): void {
    const count = sparkle ? Math.round(TUNING.particleAmount) + 8 : Math.round(TUNING.particleAmount);
    for (let i = 0; i < count; i++) {
      const angle = -Math.PI / 2 + (randomFloat() - 0.5) * 1.4; // ほぼ真上へ噴き上げる
      const speed = randomRange(120, 320);
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        radius: this.dpToPx(randomRange(3, 7)),
        color: key.color,
        alpha: 1,
        sparkle: sparkle && i % 2 === 0,
      });
    }
  }
}
