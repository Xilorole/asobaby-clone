/**
 * すべてのゲームの基底クラス。
 * ゲームループ、ライフサイクル管理、ユーティリティを提供する。
 *
 * Android 版 `GameView` (android/.../games/GameView.kt) の移植。
 * Choreographer によるフレームコールバックは `requestAnimationFrame` に置き換えている。
 */
/** 画面上の矩形 (CSS px)。 */
export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export abstract class GameView {
  /** 背景色 (draw で自動描画) */
  gameBgColor = "#FFFFFF";

  /** 画面幅 (CSS px) — resize 後に有効 */
  protected screenWidth = 0;

  /** 画面高さ (CSS px) — resize 後に有効 */
  protected screenHeight = 0;

  /**
   * 画面上に浮いている操作ボタンが占める矩形 (CSS px)。
   *
   * ボタンは canvas の上に重なるので、ゲーム側が知らないと
   * 触れないカードや泡がその下に潜り込んでしまう。
   * 実際、神経衰弱の右下のカードは面積の 1/4 が隠れていた。
   *
   * 格子を組むゲームはここを避けて配置する。
   * 泡や花火のように「どこにあってもいい」ものは無視してよい。
   */
  protected reservedRects: readonly Rect[] = [];

  protected readonly ctx: CanvasRenderingContext2D;

  private lastFrameTime = 0;
  private gameLoopRunning = false;
  private rafId = 0;

  constructor(ctx: CanvasRenderingContext2D) {
    this.ctx = ctx;
  }

  // ─── 抽象メソッド ──────────────────────────────

  /** ゲーム開始 (初期化含む) */
  abstract startGame(): void;

  /** ゲーム停止 (リソース解放) */
  abstract stopGame(): void;

  /** 一時停止 */
  abstract pauseGame(): void;

  /** 再開 */
  abstract resumeGame(): void;

  /** 毎フレーム更新。deltaTime は前フレームからの経過秒数。 */
  updateGame(_deltaTime: number): void {}

  // ─── サイズ管理 ────────────────────────────────

  /** ホストからサイズ変更を通知する (CSS px)。 */
  onSizeChanged(width: number, height: number): void {
    this.screenWidth = width;
    this.screenHeight = height;
  }

  /**
   * 操作ボタンが占める領域をホストから受け取る。
   * ボタンの開閉などで変わるので、変わるたびに呼ばれる。
   */
  setReservedRects(rects: readonly Rect[]): void {
    this.reservedRects = rects;
  }

  /**
   * 指定した辺から確保しておくべき余白を返す。
   * 例: 右下にボタンがあるなら `reservedInset("bottom")` がその高さを返す。
   *
   * 矩形との交差ではなく辺ごとの余白にするのは、
   * 格子を組むゲームが「この帯は使わない」と単純に決められるようにするため。
   */
  protected reservedInset(side: "top" | "bottom" | "left" | "right"): number {
    let inset = 0;
    for (const r of this.reservedRects) {
      const from =
        side === "top"
          ? r.y + r.height
          : side === "bottom"
            ? this.screenHeight - r.y
            : side === "left"
              ? r.x + r.width
              : this.screenWidth - r.x;
      inset = Math.max(inset, from);
    }
    return Math.max(0, inset);
  }

  // ─── 描画 ──────────────────────────────────────

  /**
   * 1フレーム分を描画する。
   * サブクラスは `super.onDraw()` を呼んでから独自の描画を行う。
   */
  protected onDraw(): void {
    this.ctx.fillStyle = this.gameBgColor;
    this.ctx.fillRect(0, 0, this.screenWidth, this.screenHeight);
  }

  // ─── 入力 ──────────────────────────────────────

  /** タップ / ポインタ押下。座標は CSS px。 */
  onPointerDown(_x: number, _y: number, _pointerId: number): void {}

  /** ポインタ移動。 */
  onPointerMove(_x: number, _y: number, _pointerId: number): void {}

  /** ポインタ解放。 */
  onPointerUp(_x: number, _y: number, _pointerId: number): void {}

  /** 設定コンソールに表示する現在値 (チューニング用)。 */
  getDebugStats(): Record<string, string | number> {
    return {};
  }

  // ─── ゲームループ ─────────────────────────────

  /** ゲームループを開始する */
  protected startGameLoop(): void {
    if (this.gameLoopRunning) return;
    this.gameLoopRunning = true;
    this.lastFrameTime = 0;
    this.rafId = requestAnimationFrame(this.frameCallback);
  }

  /** ゲームループを停止する */
  protected stopGameLoop(): void {
    this.gameLoopRunning = false;
    cancelAnimationFrame(this.rafId);
  }

  private readonly frameCallback = (now: number): void => {
    if (!this.gameLoopRunning) return;
    const deltaTime = this.lastFrameTime === 0 ? 0 : (now - this.lastFrameTime) / 1000;
    this.lastFrameTime = now;
    // 一時停止明けなどの巨大なジャンプを避けるためにクランプする
    const clampedDelta = Math.min(deltaTime, 0.1);
    this.updateGame(clampedDelta);
    this.onDraw();
    this.rafId = requestAnimationFrame(this.frameCallback);
  };

  // ─── ユーティリティ ───────────────────────────

  /**
   * dp を px に変換する。
   * Web では CSS px が Android の dp とほぼ等価なため恒等変換だが、
   * 移植元のコードをそのまま保つためのフックとして残している。
   */
  dpToPx(dp: number): number {
    return dp;
  }

  /** ゼン丸ゴシック Bold のフォント指定を返す。 */
  zenFont(sizePx: number): string {
    return `${sizePx}px "Zen Maru Gothic", sans-serif`;
  }
}
