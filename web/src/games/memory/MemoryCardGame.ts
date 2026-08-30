import { GameView, type Rect } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

const STATE_FACE_DOWN = 0;
const STATE_FACE_UP = 1;
const STATE_MATCHED = 2;

interface Card {
  x: number;
  y: number;
  targetX: number;
  targetY: number;
  emoji: string;
  state: number;
  /** 0 = 裏, 1 = 表 */
  flipProgress: number;
  /** マッチした瞬間の拡大パルス 1→0 */
  matchPulse: number;
}

const PHASE_DEALING = 0;
const PHASE_PLAYING = 1;
const PHASE_CHECKING = 2;
const PHASE_GATHERING = 3;
const PHASE_WAITING = 4;

/** カードに使う絵柄。可愛い動物・食べ物中心。 */
const EMOJI_POOL: readonly string[] = [
  "🐶", "🐱", "🐻", "🐼", "🐸", "🐵", "🦁", "🐯", "🐨", "🐰",
  "🦊", "🐷", "🌸", "🌈", "⭐", "🍎", "🍰", "🎀", "🧸", "🍭",
  "🐧", "🐢", "🦋", "🐝", "🐬", "🍓", "🌻", "🎈", "🍩", "🌺",
];

// ── アニメーションの定数 (チューニング対象外) ──
const MOVE_LERP = 0.12; // 目標位置への1フレーム補間率
const TARGET_FPS = 60; // lerp の基準フレームレート
const PULSE_DECAY = 5.0; // マッチパルスの減衰速度
const SNAP_DIST = 4; // これ以下は目標へスナップ
const MENU_AREA_DP = 56; // 上部 (終了ボタン) と重ならないよう空ける帯

/**
 * 2歳児向けのチューニング。
 *
 * 元の Android 版は 5 ペア (10枚) の神経衰弱だったが、2歳児に記憶ゲームは難しい。
 * そこで「めくること自体が楽しい」「そろえるのが簡単」「叱らない」を方針にしている。
 *
 *   - ペア数を 3 に減らす (めくればすぐ揃う。達成感を早く何度も返す)
 *   - めくるたびに必ず柔らかい音を返す (マッチしなくても手応えがある)
 *   - 不一致でも責める音は出さない。伏せ直しも短時間で済ませる
 *   - 当たり判定をカードより広げる (狙いが不正確でも拾う)
 *   - チェック中のタップも無反応にしない (「壊れた」と思わせない)
 *
 * 値は設定コンソール (⚙ を長押し) から変更でき、localStorage に残る。
 * ※ ペア数・カード間隔は次のラウンドから反映される (🔀 の再配布で即時反映)。
 */
const DEFAULTS = {
  pairs: 3,
  flipDuration: 0.25,
  mismatchDelay: 0.9,
  matchPause: 0.6,
  cardGap: 10,
  hitPadding: 28,
};

export type MemoryTuning = typeof DEFAULTS;

export const memoryTuning = new TuningStore<MemoryTuning>("memory_card", DEFAULTS, [
  {
    title: "むずかしさ",
    fields: [
      {
        key: "pairs",
        label: "ペアの数",
        min: 2,
        max: 8,
        step: 1,
        unit: "組",
        help: "小さいほど簡単。反映には配り直し (🔀) が必要",
      },
      {
        key: "mismatchDelay",
        label: "はずれを見せる時間",
        min: 0.3,
        max: 2,
        step: 0.1,
        unit: "秒",
        help: "短いほど待たされない",
      },
      {
        key: "matchPause",
        label: "全部そろえた後の間",
        min: 0.2,
        max: 2,
        step: 0.1,
        unit: "秒",
      },
    ],
  },
  {
    title: "みため / そうさ",
    fields: [
      {
        key: "flipDuration",
        label: "めくる速さ",
        min: 0.1,
        max: 0.6,
        step: 0.05,
        unit: "秒",
        help: "1枚めくり切るのにかかる時間",
      },
      {
        key: "cardGap",
        label: "カードの間隔",
        min: 2,
        max: 24,
        step: 1,
        unit: "px",
        help: "反映には配り直し (🔀) が必要",
      },
      {
        key: "hitPadding",
        label: "当たり判定の余白",
        min: 0,
        max: 80,
        step: 2,
        unit: "px",
        help: "カードの外側もこの幅だけ反応する",
      },
    ],
  },
]);

/** ゲーム内から読む実体。中身だけが書き換わるので参照を保持してよい。 */
const TUNING = memoryTuning.values;

function randomFloat(): number {
  return Math.random();
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function shuffle<T>(arr: T[]): T[] {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = out[i]!;
    out[i] = out[j]!;
    out[j] = tmp;
  }
  return out;
}

/**
 * カードめくりゲーム (神経衰弱)。
 * ペアの絵柄カードを画面に並べ、2枚めくって同じならそのまま表になる。
 * 全部そろうと中央に集まり、新しい絵柄で配り直す。
 *
 * Android 版 `MemoryCardGameView.kt` の移植 + 2歳児向けの調整。
 */
export class MemoryCardGame extends GameView {
  private readonly cards: Card[] = [];
  private phase = PHASE_DEALING;
  private checkTimer = 0;
  private waitTimer = 0;
  private firstIndex = -1;
  private secondIndex = -1;
  private needsInit = true;

  private cardW = 0;
  private cardH = 0;
  private cornerR = 0;
  private emojiSize = 0;
  private cols = 2;
  private rows = 3;

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#F5F0E6"; // 温かみのあるクリーム色
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.cards.length = 0;
    this.needsInit = true;
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
    this.cards.length = 0;
    this.firstIndex = -1;
    this.secondIndex = -1;
    this.phase = PHASE_DEALING;
    this.needsInit = true;
  }

  override pauseGame(): void {
    this.stopGameLoop();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  override getDebugStats(): Record<string, string | number> {
    const matched = this.cards.filter((c) => c.state === STATE_MATCHED).length;
    const phaseName =
      ["配布中", "プレイ中", "判定中", "集約中", "待機中"][this.phase] ?? "?";
    return {
      "カード数": this.cards.length,
      "そろった": matched,
      "配置": `${this.cols}×${this.rows}`,
      "状態": phaseName,
    };
  }

  // ─── 初期化 / レイアウト ───────────────────────

  private cardCount(): number {
    return Math.max(2, Math.floor(TUNING.pairs)) * 2;
  }

  private setupCards(): void {
    this.calcDimensions();

    const paired = this.makeDeck();
    const positions = this.makePositions();
    const cx = this.screenWidth / 2;
    const cy = this.screenHeight / 2;

    this.cards.length = 0;
    for (let i = 0; i < paired.length; i++) {
      this.cards.push({
        x: cx,
        y: cy,
        targetX: positions[i]!.x,
        targetY: positions[i]!.y,
        emoji: paired[i]!,
        state: STATE_FACE_DOWN,
        flipProgress: 0,
        matchPulse: 0,
      });
    }

    this.phase = PHASE_DEALING;
    this.firstIndex = -1;
    this.secondIndex = -1;
    this.needsInit = false;
  }

  /** ペア数ぶんの絵柄を選び、2枚ずつにしてシャッフルした山を作る。 */
  private makeDeck(): string[] {
    const pairs = Math.max(2, Math.floor(TUNING.pairs));
    const chosen = shuffle(EMOJI_POOL.slice()).slice(0, pairs);
    return shuffle([...chosen, ...chosen]);
  }

  /**
   * カード枚数と画面の向きから、カードが一番大きく収まる格子を選ぶ。
   * (元の版は 10 枚固定で 2×5 / 5×2 だったが、ペア数を可変にしたため一般化した。)
   * カード枚数を割り切れる列数だけを候補にし、余りのない格子にする。
   */
  private calcDimensions(): void {
    const n = this.cardCount();
    const gap = this.dpToPx(TUNING.cardGap);
    const menuH = this.dpToPx(MENU_AREA_DP);
    // 下部の操作ボタンに潜り込まないよう、その帯も除く
    const bottomInset = this.reservedInset("bottom");
    const usableW = this.screenWidth;
    const usableH = this.screenHeight - menuH - bottomInset;

    let best = { cols: 1, rows: n, area: -Infinity, w: 0, h: 0 };
    for (let cols = 1; cols <= n; cols++) {
      if (n % cols !== 0) continue;
      const rows = n / cols;
      let w = (usableW - gap * (cols + 1)) / cols;
      let h = (usableH - gap * (rows + 1)) / rows;
      if (w <= 0 || h <= 0) continue;
      // 縦横比を程よく保つ (極端に細長いカードを避ける)
      if (w / h > 1.4) w = h * 1.4;
      else if (h / w > 1.6) h = w * 1.6;
      const area = w * h;
      if (area > best.area) best = { cols, rows, area, w, h };
    }

    this.cols = best.cols;
    this.rows = best.rows;
    this.cardW = best.w;
    this.cardH = best.h;
    this.cornerR = this.dpToPx(10);
    this.emojiSize = Math.min(this.cardW, this.cardH) * 0.45;
  }

  /** 格子の各セルに1枚ずつ、わずかな揺らぎを付けて配置する。 */
  private makePositions(): { x: number; y: number }[] {
    const cols = this.cols;
    const rows = this.rows;
    const gap = this.dpToPx(TUNING.cardGap);
    const menuH = this.dpToPx(MENU_AREA_DP);
    // カードの大きさと同じ前提で格子を組む (等間隔・端の余白も gap)。
    // 実際に使う幅 = cardW*cols + gap*(cols+1)。中央に寄せて余りを均す。
    const bottomInset = this.reservedInset("bottom");
    const gridW = this.cardW * cols + gap * (cols + 1);
    const gridH = this.cardH * rows + gap * (rows + 1);
    const offX = (this.screenWidth - gridW) / 2;
    const offY = menuH + (this.screenHeight - menuH - bottomInset - gridH) / 2;
    const stepX = this.cardW + gap;
    const stepY = this.cardH + gap;
    // 隣と重ならないよう、揺らぎは隙間 (gap) の 3 割まで (両側で最大 gap*0.6 < gap)。
    const jitter = gap * 0.3;

    const out: { x: number; y: number }[] = [];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const jx = (randomFloat() - 0.5) * 2 * jitter;
        const jy = (randomFloat() - 0.5) * 2 * jitter;
        const px = clamp(
          offX + gap + this.cardW / 2 + c * stepX + jx,
          this.cardW / 2,
          this.screenWidth - this.cardW / 2,
        );
        const py = clamp(
          offY + gap + this.cardH / 2 + r * stepY + jy,
          this.cardH / 2 + menuH,
          this.screenHeight - bottomInset - this.cardH / 2,
        );
        out.push({ x: px, y: py });
      }
    }
    return shuffle(out);
  }

  // ─── 毎フレーム更新 ────────────────────────────

  override updateGame(deltaTime: number): void {
    if (this.needsInit) {
      if (this.screenWidth > 0 && this.screenHeight > 0) this.setupCards();
      else return;
    }
    if (this.cards.length === 0) return;

    const flipSpeed = 1 / Math.max(TUNING.flipDuration, 0.05);

    for (const card of this.cards) {
      // 目標位置へ寄せる
      const dx = card.targetX - card.x;
      const dy = card.targetY - card.y;
      if (Math.abs(dx) < SNAP_DIST && Math.abs(dy) < SNAP_DIST) {
        card.x = card.targetX;
        card.y = card.targetY;
      } else {
        const f = Math.min(MOVE_LERP * deltaTime * TARGET_FPS, 1);
        card.x += dx * f;
        card.y += dy * f;
      }

      // めくりアニメーション
      if (card.state === STATE_FACE_DOWN) {
        if (card.flipProgress > 0)
          card.flipProgress = Math.max(card.flipProgress - flipSpeed * deltaTime, 0);
      } else {
        if (card.flipProgress < 1)
          card.flipProgress = Math.min(card.flipProgress + flipSpeed * deltaTime, 1);
      }

      // マッチパルスの減衰
      if (card.matchPulse > 0)
        card.matchPulse = Math.max(card.matchPulse - PULSE_DECAY * deltaTime, 0);
    }

    switch (this.phase) {
      case PHASE_DEALING:
        if (this.cards.every((c) => c.x === c.targetX && c.y === c.targetY))
          this.phase = PHASE_PLAYING;
        break;
      case PHASE_CHECKING:
        this.checkTimer -= deltaTime;
        if (this.checkTimer <= 0) this.resolveCheck();
        break;
      case PHASE_GATHERING: {
        const cx = this.screenWidth / 2;
        const cy = this.screenHeight / 2;
        if (
          this.cards.every(
            (c) => Math.abs(c.x - cx) < SNAP_DIST && Math.abs(c.y - cy) < SNAP_DIST,
          )
        ) {
          this.phase = PHASE_WAITING;
          this.waitTimer = TUNING.matchPause;
        }
        break;
      }
      case PHASE_WAITING:
        this.waitTimer -= deltaTime;
        if (this.waitTimer <= 0) this.newRound();
        break;
    }
  }

  private resolveCheck(): void {
    const a = this.cards[this.firstIndex];
    const b = this.cards[this.secondIndex];

    if (a && b) {
      if (a.emoji === b.emoji) {
        a.state = STATE_MATCHED;
        b.state = STATE_MATCHED;
        a.matchPulse = 1;
        b.matchPulse = 1;
        audio.reward(); // そろったら必ずごほうび
      } else {
        // はずれ。責めず、そっと伏せ直すだけ
        a.state = STATE_FACE_DOWN;
        b.state = STATE_FACE_DOWN;
        audio.tone(300, 0.14, { type: "sine", volume: 0.16, endFreq: 240 });
      }
    }

    this.firstIndex = -1;
    this.secondIndex = -1;

    if (this.cards.every((c) => c.state === STATE_MATCHED)) {
      this.phase = PHASE_GATHERING;
      const cx = this.screenWidth / 2;
      const cy = this.screenHeight / 2;
      for (const c of this.cards) {
        c.targetX = cx;
        c.targetY = cy;
      }
    } else {
      this.phase = PHASE_PLAYING;
    }
  }

  private newRound(): void {
    // 全部そろえた達成のごほうび
    audio.arpeggio([0, 4, 7, 12], { volume: 0.4 });
    this.calcDimensions();
    const paired = this.makeDeck();
    const positions = this.makePositions();

    // ペア数が変わっていれば枚数を作り直す
    if (paired.length !== this.cards.length) {
      this.setupCards();
      return;
    }

    for (let i = 0; i < this.cards.length; i++) {
      const c = this.cards[i]!;
      c.emoji = paired[i]!;
      c.state = STATE_FACE_DOWN;
      c.flipProgress = 0;
      c.matchPulse = 0;
      c.targetX = positions[i]!.x;
      c.targetY = positions[i]!.y;
    }

    this.firstIndex = -1;
    this.secondIndex = -1;
    this.phase = PHASE_DEALING;
  }

  // ─── タッチ ────────────────────────────────────

  override onPointerDown(x: number, y: number, _pointerId: number): void {
    // 判定中でもタップを無反応にしない。柔らかい音を返して「効いている」感を出す。
    if (this.phase !== PHASE_PLAYING) {
      audio.tone(560, 0.08, { type: "sine", volume: 0.14 });
      return;
    }

    const pad = TUNING.hitPadding;
    const hw = this.cardW / 2 + pad;
    const hh = this.cardH / 2 + pad;

    // 当たり判定を広げているので、重なった場合は一番近い伏せカードを選ぶ
    let best = -1;
    let bestDist = Infinity;
    for (let i = 0; i < this.cards.length; i++) {
      const c = this.cards[i]!;
      if (c.state !== STATE_FACE_DOWN) continue;
      if (x >= c.x - hw && x <= c.x + hw && y >= c.y - hh && y <= c.y + hh) {
        const d = Math.hypot(x - c.x, y - c.y);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
    }
    if (best < 0) {
      // 何も無いところでも小さく反応する (無反応を作らない)
      audio.tone(500, 0.07, { type: "sine", volume: 0.12 });
      return;
    }

    this.flipCard(best);
  }

  /** カードを1枚めくる。めくること自体に必ず手応え (音) を返す。 */
  private flipCard(index: number): void {
    const card = this.cards[index]!;

    if (this.firstIndex < 0) {
      this.firstIndex = index;
      card.state = STATE_FACE_UP;
      audio.tone(523.25, 0.12, { type: "sine", volume: 0.3 });
    } else if (this.secondIndex < 0 && index !== this.firstIndex) {
      this.secondIndex = index;
      card.state = STATE_FACE_UP;
      // 2枚目は少し高い音で「めくった」感を出す
      audio.tone(659.25, 0.12, { type: "sine", volume: 0.3 });
      this.phase = PHASE_CHECKING;
      this.checkTimer = TUNING.mismatchDelay;
    }
  }

  // ─── 描画 ──────────────────────────────────────

  protected override onDraw(): void {
    super.onDraw();
    for (const card of this.cards) this.drawCard(card);
  }

  private drawCard(card: Card): void {
    const ctx = this.ctx;
    const hw = this.cardW / 2;
    const hh = this.cardH / 2;

    const angle = card.flipProgress * Math.PI;
    const sx = Math.abs(Math.cos(angle));
    if (sx < 0.02) return; // 真横 → 描かない

    const pulse = 1 + card.matchPulse * 0.12;
    const showFront = card.flipProgress >= 0.5;

    // 影
    const so = this.dpToPx(3);
    ctx.fillStyle = "rgba(0, 0, 0, 0.157)";
    this.roundRect(
      card.x - hw * sx * pulse + so,
      card.y - hh * pulse + so,
      hw * sx * pulse * 2,
      hh * pulse * 2,
      this.cornerR,
    );
    ctx.fill();

    ctx.save();
    ctx.translate(card.x, card.y);
    ctx.scale(sx * pulse, pulse);

    if (showFront) {
      // 表面
      ctx.fillStyle = "#FFFFFF";
      this.roundRect(-hw, -hh, hw * 2, hh * 2, this.cornerR);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = card.state === STATE_MATCHED ? "#FFC832" : "#C8C8C8";
      this.roundRect(-hw, -hh, hw * 2, hh * 2, this.cornerR);
      ctx.stroke();
      if (card.state === STATE_MATCHED) {
        ctx.fillStyle = "rgba(255, 215, 0, 0.137)";
        this.roundRect(-hw, -hh, hw * 2, hh * 2, this.cornerR);
        ctx.fill();
      }
      this.drawEmoji(card.emoji);
    } else {
      // 裏面
      ctx.fillStyle = "#6495ED"; // コーンフラワーブルー
      this.roundRect(-hw, -hh, hw * 2, hh * 2, this.cornerR);
      ctx.fill();
      ctx.lineWidth = 2.5;
      ctx.strokeStyle = "#4677D2";
      this.roundRect(-hw, -hh, hw * 2, hh * 2, this.cornerR);
      ctx.stroke();
      // 内側の飾り枠
      const inset = this.dpToPx(5);
      ctx.strokeStyle = "#82AFFF";
      this.roundRect(-hw + inset, -hh + inset, (hw - inset) * 2, (hh - inset) * 2, Math.max(this.cornerR - 2, 0));
      ctx.stroke();
      this.drawEmoji("❓");
    }

    ctx.restore();
  }

  private drawEmoji(text: string): void {
    const ctx = this.ctx;
    ctx.font = this.zenFont(this.emojiSize);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    ctx.fillText(text, 0, 0);
  }

  /** 角丸矩形のパスを引く (fill/stroke は呼び出し側)。 */
  private roundRect(x: number, y: number, w: number, h: number, r: number): void {
    const ctx = this.ctx;
    const radius = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + radius, y);
    ctx.arcTo(x + w, y, x + w, y + h, radius);
    ctx.arcTo(x + w, y + h, x, y + h, radius);
    ctx.arcTo(x, y + h, x, y, radius);
    ctx.arcTo(x, y, x + w, y, radius);
    ctx.closePath();
  }

  // ─── サイズ変更 ────────────────────────────────

  override setReservedRects(rects: readonly Rect[]): void {
    super.setReservedRects(rects);
    // ボタンの位置が分かってから組み直さないと、下に潜ったままになる
    if (this.screenWidth > 0 && this.screenHeight > 0) {
      this.onSizeChanged(this.screenWidth, this.screenHeight);
    }
  }

  override onSizeChanged(width: number, height: number): void {
    super.onSizeChanged(width, height);
    if (width > 0 && height > 0 && this.cards.length > 0) {
      this.calcDimensions();
      // 集約・待機中は、回転しても完了できるよう新しい中心へ寄せ直す
      // (ランダム再配置すると集約が完了しなくなるため)。
      if (this.phase === PHASE_GATHERING || this.phase === PHASE_WAITING) {
        const cx = width / 2;
        const cy = height / 2;
        for (const c of this.cards) {
          c.targetX = cx;
          c.targetY = cy;
        }
      } else {
        const positions = this.makePositions();
        for (let i = 0; i < this.cards.length; i++) {
          this.cards[i]!.targetX = positions[i]!.x;
          this.cards[i]!.targetY = positions[i]!.y;
        }
      }
    }
  }
}
