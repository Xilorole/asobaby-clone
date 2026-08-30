import { GameView } from "../GameView";
import { audio } from "../../audio/AudioEngine";
import { TuningStore } from "../../tuning/TuningStore";

interface HiraganaCard {
  character: string;
  word: string;
  emoji: string;
}

/** ひらがな46音のカード (文字・単語・絵文字)。Android 版と同一。 */
const CARDS: readonly HiraganaCard[] = [
  { character: "あ", word: "あひる", emoji: "🐥" },
  { character: "い", word: "いぬ", emoji: "🐶" },
  { character: "う", word: "うし", emoji: "🐄" },
  { character: "え", word: "えんぴつ", emoji: "✏️" },
  { character: "お", word: "おに", emoji: "👹" },
  { character: "か", word: "かに", emoji: "🦀" },
  { character: "き", word: "きつね", emoji: "🦊" },
  { character: "く", word: "くま", emoji: "🐻" },
  { character: "け", word: "けいさつ", emoji: "🚔" },
  { character: "こ", word: "こおり", emoji: "🧊" },
  { character: "さ", word: "さかな", emoji: "🐟" },
  { character: "し", word: "しか", emoji: "🦌" },
  { character: "す", word: "すいか", emoji: "🍉" },
  { character: "せ", word: "せんたくき", emoji: "🫧" },
  { character: "そ", word: "そら", emoji: "☀️" },
  { character: "た", word: "たこ", emoji: "🐙" },
  { character: "ち", word: "ちょうちょ", emoji: "🦋" },
  { character: "つ", word: "つき", emoji: "🌙" },
  { character: "て", word: "てがみ", emoji: "✉️" },
  { character: "と", word: "とり", emoji: "🐦" },
  { character: "な", word: "なす", emoji: "🍆" },
  { character: "に", word: "にじ", emoji: "🌈" },
  { character: "ぬ", word: "ぬいぐるみ", emoji: "🧸" },
  { character: "ね", word: "ねこ", emoji: "🐱" },
  { character: "の", word: "のりもの", emoji: "🚗" },
  { character: "は", word: "はな", emoji: "🌸" },
  { character: "ひ", word: "ひつじ", emoji: "🐑" },
  { character: "ふ", word: "ふね", emoji: "⛵" },
  { character: "へ", word: "へび", emoji: "🐍" },
  { character: "ほ", word: "ほし", emoji: "⭐" },
  { character: "ま", word: "まいく", emoji: "🎤" },
  { character: "み", word: "みかん", emoji: "🍊" },
  { character: "む", word: "むぎ", emoji: "🌾" },
  { character: "め", word: "めがね", emoji: "👓" },
  { character: "も", word: "もみじ", emoji: "🍁" },
  { character: "や", word: "やぎ", emoji: "🐐" },
  { character: "ゆ", word: "ゆき", emoji: "❄️" },
  { character: "よ", word: "よっと", emoji: "🛥️" },
  { character: "ら", word: "らいおん", emoji: "🦁" },
  { character: "り", word: "りんご", emoji: "🍎" },
  { character: "る", word: "ぼーる", emoji: "⚽" },
  { character: "れ", word: "れもん", emoji: "🍋" },
  { character: "ろ", word: "ろけっと", emoji: "🚀" },
  { character: "わ", word: "わに", emoji: "🐊" },
  { character: "ん", word: "かばん", emoji: "👜" },
];

/** 読み上げ mp3 の置き場所 (public/ 以下がそのまま配信される)。 */
const AUDIO_BASE = "/audio/hiragana/";

/** ヒント文字色 (半透明の黒)。 */
const HINT_COLOR = "rgba(0, 0, 0, 0.4)";

/**
 * 2歳児向けのチューニング。
 *
 * このゲームは「文字をタップ → その音を聞く」だけの単純な作り。方針:
 *   - 起動した瞬間から必ず文字が出ている (待たせない)
 *   - 何度タップしても、その都度必ず読み上げる (無反応にしない)
 *   - 「つぎへ」で新しい文字にすると同時に自動で読み上げる (探さなくていい)
 *   - タップするたびに文字がふわっと弾む視覚フィードバックを付ける
 *
 * mp3 は録音した人の声なので合成できない。ファイルが無い/読めない時だけ
 * 無音を避けて合成音でフォールバックする。
 */
const DEFAULTS = {
  charSizeRatio: 0.58,
  emojiSizeRatio: 0.42,
  wordSizeRatio: 0.16,
  tapPulse: 0.16,
  buttonHeight: 60,
};

export type HiraganaTuning = typeof DEFAULTS;

export const hiraganaTuning = new TuningStore<HiraganaTuning>("hiragana", DEFAULTS, [
  {
    title: "文字と絵",
    fields: [
      {
        key: "charSizeRatio",
        label: "文字の大きさ",
        min: 0.3,
        max: 0.8,
        step: 0.02,
        unit: "×上半分",
      },
      {
        key: "emojiSizeRatio",
        label: "絵文字の大きさ",
        min: 0.2,
        max: 0.6,
        step: 0.02,
        unit: "×下半分",
      },
      {
        key: "wordSizeRatio",
        label: "単語の大きさ",
        min: 0.08,
        max: 0.3,
        step: 0.01,
        unit: "×下半分",
      },
    ],
  },
  {
    title: "操作 / 演出",
    fields: [
      {
        key: "tapPulse",
        label: "タップ時の弾み",
        min: 0,
        max: 0.4,
        step: 0.02,
        unit: "×拡大",
        help: "タップした要素がふくらむ量",
      },
      {
        key: "buttonHeight",
        label: "つぎへボタンの高さ",
        min: 40,
        max: 100,
        step: 2,
        unit: "px",
      },
    ],
  },
]);

/** ゲーム内から読む実体。中身だけが書き換わるので参照を保持してよい。 */
const TUNING = hiraganaTuning.values;

/**
 * ひらがな学習ゲーム。
 * 画面上半分に文字、下半分に絵文字と単語。上をタップすると文字を、
 * 下をタップすると単語を読み上げる。「つぎへ」で次の文字に切り替える。
 *
 * Android 版 `HiraganaGameView.kt` の移植。`MediaPlayer` は Web Audio
 * (`audio.playFile`) に置き換え、2歳児向けに自動読み上げと視覚演出を足した。
 */
export class HiraganaGame extends GameView {
  private currentIndex = 0;
  private previousIndex = -1;

  private topHalfY = 0;
  private btnLeft = 0;
  private btnTop = 0;
  private btnRight = 0;
  private btnBottom = 0;

  // タップ時のふわっと弾む演出 (1→0 に減衰)
  private charPulse = 0;
  private wordPulse = 0;
  private btnPulse = 0;

  /** 直近に組み立てた読み上げ URL (テスト・デバッグ用)。 */
  private lastAudioUrl = "";

  /** URL ごとの存在チェック結果キャッシュ (true=あり, false=なし)。 */
  private readonly availability = new Map<string, boolean>();

  constructor(ctx: CanvasRenderingContext2D) {
    super(ctx);
    this.gameBgColor = "#FFF9C4"; // 淡い黄色
  }

  // ─── ライフサイクル ────────────────────────────

  override startGame(): void {
    this.showRandomCard(false); // 起動時から文字が出ている状態にする
    this.startGameLoop();
  }

  override stopGame(): void {
    this.stopGameLoop();
  }

  override pauseGame(): void {
    this.stopGameLoop();
  }

  override resumeGame(): void {
    this.startGameLoop();
  }

  override getDebugStats(): Record<string, string | number> {
    const card = CARDS[this.currentIndex]!;
    return {
      "文字": card.character,
      "単語": card.word,
      "直近の音声": this.lastAudioUrl || "(なし)",
    };
  }

  // ─── サイズ変更 / レイアウト ───────────────────

  override onSizeChanged(width: number, height: number): void {
    super.onSizeChanged(width, height);
    this.updateLayout();
  }

  private updateLayout(): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;
    this.topHalfY = this.screenHeight * 0.5;
    const btnHeight = this.dpToPx(TUNING.buttonHeight);
    const btnMarginH = this.dpToPx(40);
    const btnMarginB = this.dpToPx(24);
    this.btnLeft = btnMarginH;
    this.btnRight = this.screenWidth - btnMarginH;
    this.btnBottom = this.screenHeight - btnMarginB;
    this.btnTop = this.btnBottom - btnHeight;
  }

  // ─── カード切り替え ────────────────────────────

  /** 直前と違うカードをランダムに選ぶ。`speak` が true なら文字も読み上げる。 */
  private showRandomCard(speak: boolean): void {
    let next = this.currentIndex;
    if (CARDS.length > 1) {
      do {
        next = Math.floor(Math.random() * CARDS.length);
      } while (next === this.previousIndex);
    }
    this.previousIndex = next;
    this.currentIndex = next;
    this.charPulse = 1;
    if (speak) this.speakCharacter();
  }

  // ─── 読み上げ ──────────────────────────────────

  /** ファイル名部分を必ず percent-encode して URL を組み立てる。 */
  private audioUrl(prefix: string, value: string): string {
    return AUDIO_BASE + encodeURIComponent(`${prefix}_${value}.mp3`);
  }

  /**
   * 読み上げる。ファイルがあれば録音音声、無ければ合成音で必ず何か鳴らす
   * (無音にしない)。存在チェックの結果は URL 単位でキャッシュする。
   */
  private async speak(url: string, fallback: () => void): Promise<void> {
    this.lastAudioUrl = url;
    try {
      const known = this.availability.get(url);
      if (known === false) {
        fallback();
        return;
      }
      if (known === undefined) {
        // まだ確認していない URL。存在を確かめてからキャッシュする。
        let ok = false;
        try {
          const res = await fetch(url, { method: "HEAD" });
          ok = res.ok;
        } catch {
          ok = false; // ネットワークエラー等は「無い」扱い
        }
        this.availability.set(url, ok);
        if (!ok) {
          fallback();
          return;
        }
      }
      await audio.playFile(url);
    } catch {
      // 何が起きてもゲームは止めない
      fallback();
    }
  }

  private speakCharacter(): void {
    const card = CARDS[this.currentIndex]!;
    const url = this.audioUrl("char", card.character);
    void this.speak(url, () => this.tone(card.character));
  }

  private speakWord(): void {
    const card = CARDS[this.currentIndex]!;
    const url = this.audioUrl("word", card.word);
    void this.speak(url, () => this.tone(card.word));
  }

  /** 音声が無い時のフォールバック。文字列から穏やかな音階を作る。 */
  private tone(seed: string): void {
    let sum = 0;
    for (let i = 0; i < seed.length; i++) sum += seed.charCodeAt(i);
    const pentatonic = [0, 2, 4, 7, 9];
    const step = pentatonic[sum % pentatonic.length]!;
    audio.tone(392 * Math.pow(2, step / 12), 0.35, { type: "triangle", volume: 0.4 });
  }

  // ─── 更新 (演出の減衰のみ) ─────────────────────

  override updateGame(deltaTime: number): void {
    const decay = deltaTime * 4;
    if (this.charPulse > 0) this.charPulse = Math.max(this.charPulse - decay, 0);
    if (this.wordPulse > 0) this.wordPulse = Math.max(this.wordPulse - decay, 0);
    if (this.btnPulse > 0) this.btnPulse = Math.max(this.btnPulse - decay, 0);
  }

  // ─── 描画 ──────────────────────────────────────

  protected override onDraw(): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;
    const ctx = this.ctx;

    // 背景 (上=黄色 / 下=水色)
    ctx.fillStyle = "#FFF9C4";
    ctx.fillRect(0, 0, this.screenWidth, this.topHalfY);
    ctx.fillStyle = "#E3F2FD";
    ctx.fillRect(0, this.topHalfY, this.screenWidth, this.screenHeight - this.topHalfY);

    // 区切り線
    ctx.strokeStyle = "#BDBDBD";
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(0, this.topHalfY);
    ctx.lineTo(this.screenWidth, this.topHalfY);
    ctx.stroke();

    this.drawCharacter();
    this.drawEmojiAndWord();
    this.drawNextButton();
  }

  private drawCharacter(): void {
    const ctx = this.ctx;
    const card = CARDS[this.currentIndex]!;
    const cx = this.screenWidth / 2;

    const baseSize = this.topHalfY * TUNING.charSizeRatio;
    const size = baseSize * (1 + this.charPulse * TUNING.tapPulse);
    ctx.font = this.zenFont(size);
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#1A237E"; // 濃い紺色
    ctx.fillText(card.character, cx, this.topHalfY / 2);

    // タップヒント
    ctx.font = this.zenFont(this.dpToPx(15));
    ctx.textBaseline = "bottom";
    ctx.fillStyle = HINT_COLOR;
    ctx.fillText("👆 タップして よもう", cx, this.topHalfY - this.dpToPx(14));
  }

  private drawEmojiAndWord(): void {
    const ctx = this.ctx;
    const card = CARDS[this.currentIndex]!;
    const cx = this.screenWidth / 2;

    const areaTop = this.topHalfY;
    const areaBottom = this.btnTop;
    const areaHeight = areaBottom - areaTop;

    // 絵文字
    const emojiSize = Math.min(areaHeight * TUNING.emojiSizeRatio, this.dpToPx(120));
    const emojiCenterY = areaTop + areaHeight * 0.38;
    ctx.font = this.zenFont(emojiSize * (1 + this.wordPulse * TUNING.tapPulse));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#000000";
    ctx.fillText(card.emoji, cx, emojiCenterY);

    // 単語
    const wordSize = Math.min(
      Math.max(areaHeight * TUNING.wordSizeRatio, this.dpToPx(24)),
      this.dpToPx(48),
    );
    ctx.font = this.zenFont(wordSize * (1 + this.wordPulse * TUNING.tapPulse));
    ctx.fillStyle = "#1B5E20"; // 濃い緑
    ctx.fillText(card.word, cx, emojiCenterY + emojiSize * 0.52);

    // タップヒント
    ctx.font = this.zenFont(this.dpToPx(15));
    ctx.textBaseline = "bottom";
    ctx.fillStyle = HINT_COLOR;
    ctx.fillText("👆 タップして きこう", cx, this.btnTop - this.dpToPx(10));
  }

  private drawNextButton(): void {
    const ctx = this.ctx;
    const cx = this.screenWidth / 2;
    const w = this.btnRight - this.btnLeft;
    const h = this.btnBottom - this.btnTop;
    const pulse = 1 + this.btnPulse * 0.06;

    ctx.save();
    ctx.translate(cx, (this.btnTop + this.btnBottom) / 2);
    ctx.scale(pulse, pulse);
    const r = this.dpToPx(30);
    ctx.fillStyle = "#FF7043"; // 明るいオレンジ
    this.roundRect(-w / 2, -h / 2, w, h, r);
    ctx.fill();

    ctx.font = this.zenFont(this.dpToPx(22));
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#FFFFFF";
    ctx.fillText("つぎへ  ▶", 0, 0);
    ctx.restore();
  }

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

  // ─── タッチ ────────────────────────────────────

  override onPointerDown(x: number, y: number, _pointerId: number): void {
    if (this.screenWidth === 0 || this.screenHeight === 0) return;

    if (y < this.topHalfY) {
      // 上半分: 文字を読み上げる (何度でも)
      this.charPulse = 1;
      this.speakCharacter();
    } else if (
      x >= this.btnLeft &&
      x <= this.btnRight &&
      y >= this.btnTop &&
      y <= this.btnBottom
    ) {
      // つぎへ: 次の文字にして、そのまま読み上げる
      this.btnPulse = 1;
      this.showRandomCard(true);
    } else {
      // 下半分: 単語を読み上げる
      this.wordPulse = 1;
      this.speakWord();
    }
  }
}
