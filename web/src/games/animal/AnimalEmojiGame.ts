import { GameView } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

/** ❓ マーク (タップすると動物に変わる) */
interface QuestionMark {
  x: number;
  y: number;
  /** テキストサイズ (px) */
  size: number;
  /** 揺れの位相 */
  wobblePhase: number;
  /** 揺れの速度 */
  wobbleSpeed: number;
  /** 出現アニメーション 0..1 */
  scaleIn: number;
}

/** 現れた動物の絵文字 */
interface AnimalEmoji {
  emoji: string;
  x: number;
  y: number;
  size: number;
  /** 1→0 でフェードアウト */
  alpha: number;
  /** 出現時のバウンス、消える時の縮小 */
  scale: number;
  /** 経過秒 */
  lifetime: number;
}

/** 空振りしたときに出る波紋 (無反応にしないため) */
interface Ripple {
  x: number;
  y: number;
  /** 0..1 */
  progress: number;
}

/** 動物絵文字プール (Android 版と同じ 20 種) */
const ANIMAL_POOL: readonly string[] = [
  "🐶", "🐱", "🐻", "🐼", "🐸",
  "🐵", "🦁", "🐯", "🐨", "🐰",
  "🦊", "🐷", "🐮", "🐔", "🐧",
  "🐢", "🐙", "🦋", "🐝", "🐬",
];

/** ペンタトニックの半音 (どの音を鳴らしても濁らない) */
const PENTATONIC = [0, 2, 4, 7, 9];

/**
 * 2歳児向けのチューニング。
 *
 * 元の Android 版は「❓ を 1.5 秒ごとに 1 個ずつ生成」だったため、
 * 起動直後は画面に触れるものがほとんど無く、幼児には「壊れている」ように見えた。
 * また当たり判定が半径 0.7×文字サイズと狭く、狙いの甘い幼児の指では外しやすかった。
 * そこで泡ゲームと同じ考え方で次のように調整している。
 *
 *   - 起動時に画面へ ❓ を数個散らす (待たせない)
 *   - 一定数を下回ったら間隔を待たず即補充する (触るものを切らさない)
 *   - 当たり判定を広げ、外しても近くの ❓ を拾う (空振りさせない)
 *   - タップすると必ず音が鳴り、外しても波紋と柔らかい音を返す (無反応を作らない)
 *
 * 値は設定コンソール (⚙ を長押し) から実機で変更でき、localStorage に残る。
 */
const DEFAULTS = {
  minMarks: 5,
  maxMarks: 9,
  initialMarks: 6,
  spawnInterval: 0.8,
  sizeMin: 62,
  sizeMax: 92,
  emojiLifetime: 3.0,
  hitTolerance: 0.95,
  assistRadius: 80,
  rewardStreak: 5,
};

export type AnimalTuning = typeof DEFAULTS;

export const animalTuning = new TuningStore<AnimalTuning>("animal_emoji", DEFAULTS, [
  {
    title: "はてなの量",
    fields: [
      {
        key: "minMarks",
        label: "画面に保つ数",
        min: 1,
        max: 20,
        step: 1,
        unit: "個",
        help: "これを下回ると即座に補充する",
      },
      { key: "maxMarks", label: "上限", min: 1, max: 24, step: 1, unit: "個" },
      {
        key: "initialMarks",
        label: "開始時の数",
        min: 0,
        max: 20,
        step: 1,
        unit: "個",
        help: "反映には切り替え (🔀) が必要",
      },
      {
        key: "spawnInterval",
        label: "補充の間隔",
        min: 0.1,
        max: 3,
        step: 0.1,
        unit: "秒",
      },
    ],
  },
  {
    title: "大きさ・表示",
    fields: [
      { key: "sizeMin", label: "文字サイズ (最小)", min: 24, max: 140, step: 1, unit: "px" },
      { key: "sizeMax", label: "文字サイズ (最大)", min: 24, max: 180, step: 1, unit: "px" },
      {
        key: "emojiLifetime",
        label: "動物の表示時間",
        min: 1,
        max: 8,
        step: 0.5,
        unit: "秒",
      },
    ],
  },
  {
    title: "操作",
    fields: [
      {
        key: "hitTolerance",
        label: "当たり判定の甘さ",
        min: 0.5,
        max: 2,
        step: 0.05,
        unit: "×文字サイズ",
      },
      {
        key: "assistRadius",
        label: "吸い付く距離",
        min: 0,
        max: 200,
        step: 5,
        unit: "px",
        help: "外しても、この距離内の一番近い ❓ を開く",
      },
      { key: "rewardStreak", label: "ごほうびの連続数", min: 2, max: 20, step: 1, unit: "連続" },
    ],
  },
]);

/** ゲーム内から読む実体。中身だけが書き換わるので参照を保持してよい。 */
const TUNING = animalTuning.values;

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
 * はてな → 動物絵文字ゲーム。
 * ❓ をタップすると動物の絵文字が現れ、時間経過でフェードアウトして消える。
 *
 * Android 版 `AnimalEmojiGameView.kt` の移植 + 2歳児向けの調整。
 */
export class AnimalEmojiGame extends GameView {
  private readonly questionMarks: QuestionMark[] = [];
  private readonly animalEmojis: AnimalEmoji[] = [];
  private readonly ripples: Ripple[] = [];
  private spawnTimer = 0;

  /** 連続ヒット数。開くたびに音階を上げてごほうび感を出す */
  private streak = 0;
  /** 直近のヒットからの経過秒。途切れたら streak をリセットする */
  private sinceLastReveal = 0;

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#FFF8E1"; // 温かみのあるクリーム色
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.questionMarks.length = 0;
    this.animalEmojis.length = 0;
    this.ripples.length = 0;
    this.spawnTimer = 0;
    this.streak = 0;
    this.sinceLastReveal = 0;
    this.fillInitialMarks();
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
    this.questionMarks.length = 0;
    this.animalEmojis.length = 0;
    this.ripples.length = 0;
  }

  override pauseGame(): void {
    this.stopGameLoop();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  override getDebugStats(): Record<string, string | number> {
    return {
      "画面のはてな": this.questionMarks.length,
      "表示中の動物": this.animalEmojis.length,
      "連続ヒット": this.streak,
    };
  }

  override onSizeChanged(width: number, height: number): void {
    const hadNoSize = this.screenWidth === 0 || this.screenHeight === 0;
    super.onSizeChanged(width, height);
    // 初回にサイズが確定した時点で、まだ ❓ が無ければ散らす
    if (hadNoSize && this.questionMarks.length === 0) {
      this.fillInitialMarks();
    }
  }

  /** 起動直後に待たせないよう、画面へ ❓ を散らしておく。 */
  private fillInitialMarks(): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;
    for (let i = 0; i < TUNING.initialMarks; i++) {
      const qm = this.createQuestionMark(true);
      if (!qm) continue;
      qm.scaleIn = 1; // 最初から触れるよう出現アニメを飛ばす
      this.questionMarks.push(qm);
    }
  }

  // ─── 更新 ──────────────────────────────────────

  override updateGame(deltaTime: number): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    // 連続ヒットの途切れ判定
    this.sinceLastReveal += deltaTime;
    if (this.sinceLastReveal > 2.5) {
      this.streak = 0;
    }

    this.updateSpawning(deltaTime);
    this.updateQuestionMarks(deltaTime);
    this.updateAnimals(deltaTime);
    this.updateRipples(deltaTime);
  }

  private updateSpawning(deltaTime: number): void {
    // 触るものが無い時間を作らないため、下限を割ったら間隔を待たず即補充する。
    if (this.questionMarks.length < TUNING.minMarks) {
      const deficit = TUNING.minMarks - this.questionMarks.length;
      for (let i = 0; i < deficit; i++) {
        // 下限の補充は「空白を作らない」ことを最優先し、
        // 空きが見つからなければ重なってでも必ず 1 個置く。
        const qm = this.createQuestionMark(true);
        if (qm) this.questionMarks.push(qm);
      }
    }

    this.spawnTimer += deltaTime;
    while (this.spawnTimer >= TUNING.spawnInterval) {
      this.spawnTimer -= TUNING.spawnInterval;
      if (this.questionMarks.length < TUNING.maxMarks) {
        const qm = this.createQuestionMark();
        if (qm) this.questionMarks.push(qm);
      }
    }
  }

  private updateQuestionMarks(deltaTime: number): void {
    for (const qm of this.questionMarks) {
      qm.wobblePhase += qm.wobbleSpeed * deltaTime;
      if (qm.scaleIn < 1) {
        qm.scaleIn = Math.min(qm.scaleIn + deltaTime * 3, 1);
      }
    }
  }

  private updateAnimals(deltaTime: number): void {
    const lifetime = TUNING.emojiLifetime;
    for (let i = this.animalEmojis.length - 1; i >= 0; i--) {
      const emoji = this.animalEmojis[i]!;
      emoji.lifetime += deltaTime;

      // 出現アニメーション (最初の 0.3 秒) — 弾むイージング
      if (emoji.lifetime < 0.3) {
        const t = Math.min(emoji.lifetime / 0.3, 1);
        emoji.scale = t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
      } else {
        emoji.scale = 1;
      }

      // フェードアウト (最後の 1 秒)
      const fadeStart = lifetime - 1;
      if (emoji.lifetime > fadeStart) {
        emoji.alpha = Math.min(Math.max((lifetime - emoji.lifetime) / 1, 0), 1);
        emoji.scale = 0.8 + 0.2 * emoji.alpha; // 少し縮小
      }

      if (emoji.lifetime >= lifetime) {
        this.animalEmojis.splice(i, 1);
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

    this.drawBackgroundDots();

    // 波紋 (絵文字の下に描く)
    for (const r of this.ripples) {
      const radius = 12 + r.progress * 54;
      ctx.globalAlpha = (1 - r.progress) * 0.35;
      ctx.strokeStyle = "#E0A030";
      ctx.lineWidth = 4 * (1 - r.progress) + 1;
      ctx.beginPath();
      ctx.arc(r.x, r.y, radius, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // 動物絵文字 (❓ の下に)
    for (const emoji of this.animalEmojis) {
      this.drawAnimalEmoji(emoji);
    }

    // ❓
    for (const qm of this.questionMarks) {
      this.drawQuestionMark(qm);
    }
  }

  private drawBackgroundDots(): void {
    const ctx = this.ctx;
    const spacing = this.dpToPx(30);
    const dotRadius = this.dpToPx(2);
    ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
    for (let x = spacing / 2; x < this.screenWidth; x += spacing) {
      for (let y = spacing / 2; y < this.screenHeight; y += spacing) {
        ctx.beginPath();
        ctx.arc(x, y, dotRadius, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawQuestionMark(qm: QuestionMark): void {
    const ctx = this.ctx;
    const wobbleOffset = Math.sin(qm.wobblePhase) * this.dpToPx(3);
    const scale = qm.scaleIn;
    const drawX = qm.x + wobbleOffset;
    const drawY = qm.y;

    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = this.zenFont(qm.size);

    // 影
    ctx.save();
    ctx.translate(drawX + this.dpToPx(2), drawY + this.dpToPx(2));
    ctx.scale(scale, scale);
    ctx.globalAlpha = 0.12;
    ctx.fillStyle = "#000000";
    ctx.fillText("❓", 0, qm.size * 0.35);
    ctx.restore();

    // 本体
    ctx.save();
    ctx.translate(drawX, drawY);
    ctx.scale(scale, scale);
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#000000";
    ctx.fillText("❓", 0, qm.size * 0.35);
    ctx.restore();
  }

  private drawAnimalEmoji(emoji: AnimalEmoji): void {
    const ctx = this.ctx;
    ctx.textAlign = "center";
    ctx.textBaseline = "alphabetic";
    ctx.font = this.zenFont(emoji.size);

    ctx.save();
    ctx.translate(emoji.x, emoji.y);
    ctx.scale(emoji.scale, emoji.scale);
    ctx.globalAlpha = Math.min(Math.max(emoji.alpha, 0), 1);
    ctx.fillStyle = "#000000";
    ctx.fillText(emoji.emoji, 0, emoji.size * 0.35);
    ctx.restore();
    ctx.globalAlpha = 1;
  }

  // ─── タッチ ────────────────────────────────────

  override onPointerDown(x: number, y: number, _pointerId: number): void {
    const target = this.findTarget(x, y, TUNING.assistRadius);
    if (target) {
      const idx = this.questionMarks.indexOf(target);
      if (idx >= 0) this.questionMarks.splice(idx, 1);
      this.revealAnimal(target.x, target.y, target.size);
      return;
    }
    // 空振り。それでも必ず何かを返す (無反応にしない)
    this.ripples.push({ x, y, progress: 0 });
    audio.miss();
    this.streak = 0;
  }

  /**
   * タップ位置から開く ❓ を選ぶ。
   * まず通常の当たり判定、外れたら `assist` の距離内で最も近い ❓ を拾う。
   * 幼児の指は狙いが不正確なので寛容に判定する。
   * まだ出現アニメが半分未満の ❓ は対象にしない (見えていないものは開けない)。
   */
  private findTarget(x: number, y: number, assist: number): QuestionMark | null {
    let nearest: QuestionMark | null = null;
    let nearestDist = Infinity;

    for (let i = this.questionMarks.length - 1; i >= 0; i--) {
      const qm = this.questionMarks[i]!;
      if (qm.scaleIn < 0.5) continue;

      const dist = Math.hypot(x - qm.x, y - qm.y);
      if (dist <= qm.size * TUNING.hitTolerance) {
        return qm;
      }
      if (dist < nearestDist) {
        nearestDist = dist;
        nearest = qm;
      }
    }

    return assist > 0 && nearestDist <= assist ? nearest : null;
  }

  private revealAnimal(x: number, y: number, size: number): void {
    const emoji = ANIMAL_POOL[randomInt(0, ANIMAL_POOL.length)]!;
    this.animalEmojis.push({
      emoji,
      x,
      y,
      size: size * 1.3, // 少し大きめに表示
      alpha: 1,
      scale: 0,
      lifetime: 0,
    });

    // 音: 開くたびに音階を駆け上がってごほうび感を出す
    const idx = this.streak % PENTATONIC.length;
    const octave = 12 * Math.floor(this.streak / PENTATONIC.length);
    const step = Math.min(PENTATONIC[idx]! + octave, 24);
    const freq = 523.25 * Math.pow(2, step / 12);
    audio.tone(freq, 0.22, { type: "triangle", volume: 0.45, endFreq: freq * 1.5 });

    this.streak++;
    this.sinceLastReveal = 0;
    if (this.streak > 0 && this.streak % TUNING.rewardStreak === 0) {
      audio.reward();
    }
  }

  // ─── ❓ の生成 ─────────────────────────────────

  /**
   * ❓ を 1 つ作る。既存の ❓ や動物と重ならない位置を探す。
   * 数回試して空きが見つからない場合、`force` なら重なってでも置き、
   * そうでなければ null を返す (通常の補充は無理に重ねない)。
   */
  private createQuestionMark(force = false): QuestionMark | null {
    if (this.screenWidth === 0 || this.screenHeight === 0) return null;
    const size = this.dpToPx(randomRange(TUNING.sizeMin, TUNING.sizeMax));
    const margin = size;

    let fallback: QuestionMark | null = null;
    for (let attempt = 0; attempt < 12; attempt++) {
      const x = randomFloat() * (this.screenWidth - margin * 2) + margin;
      const y = randomFloat() * (this.screenHeight - margin * 2) + margin;
      const mark: QuestionMark = {
        x,
        y,
        size,
        wobblePhase: randomFloat() * Math.PI * 2,
        wobbleSpeed: randomFloat() * 2 + 1,
        scaleIn: 0,
      };
      fallback = mark;
      const tooClose =
        this.questionMarks.some((q) => Math.hypot(x - q.x, y - q.y) < size * 1.5) ||
        this.animalEmojis.some((a) => Math.hypot(x - a.x, y - a.y) < size * 1.5);
      if (!tooClose) {
        return mark;
      }
    }
    return force ? fallback : null;
  }
}
