import "./style.css";
import type { GameInfo } from "./games/GameInfo";
import type { GameView, Rect } from "./games/GameView";
import { findById, games, randomGame } from "./games/GameRegistry";
import { createGameSelection } from "./ui/gameSelection";
import { createTuningConsole } from "./ui/tuningConsole";
import { requestWakeLock, releaseWakeLock } from "./ui/wakeLock";
import { audio } from "./audio/AudioEngine";
import { watchForUpdates } from "./swUpdate";
import { setIcon } from "./ui/icons";
import { createMathGate } from "./ui/mathGate";

/**
 * ゲームホスト。
 * Android 版 `GameHostActivity` に対応する。
 * ゲームを全画面で表示し、フローティングボタンでランダム切替・ゲーム選択を提供する。
 */
class GameHost {
  private readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private currentGame: GameView | null = null;
  private currentGameId: string | null = null;

  /** 設定コンソール用。現在のゲームの統計を返す。 */
  getStats(): Record<string, string | number> {
    const base: Record<string, string | number> = {
      "ビルド": __BUILD_ID__,
      "画面サイズ": `${Math.round(this.canvas.clientWidth)}×${Math.round(this.canvas.clientHeight)}`,
    };
    return { ...base, ...(this.currentGame?.getDebugStats() ?? {}) };
  }

  /** 設定コンソール用。いま遊んでいるゲームの id。 */
  getCurrentGameId(): string | null {
    return this.currentGameId;
  }

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const ctx = canvas.getContext("2d", { alpha: false });
    if (!ctx) throw new Error("2D canvas context is not available");
    this.ctx = ctx;

    this.resize();
    window.addEventListener("resize", this.resize);
    window.visualViewport?.addEventListener("resize", this.resize);

    canvas.addEventListener("pointerdown", this.handlePointerDown);
    canvas.addEventListener("pointermove", this.handlePointerMove);
    canvas.addEventListener("pointerup", this.handlePointerUp);
    canvas.addEventListener("pointercancel", this.handlePointerUp);

    document.addEventListener("visibilitychange", this.handleVisibilityChange);
  }

  // ─── サイズ管理 ────────────────────────────────

  /** CSS px と実ピクセルの差 (devicePixelRatio) を canvas バッファ側で吸収する。 */
  private readonly resize = (): void => {
    const dpr = window.devicePixelRatio || 1;
    const width = this.canvas.clientWidth;
    const height = this.canvas.clientHeight;
    if (width === 0 || height === 0) return;

    this.canvas.width = Math.round(width * dpr);
    this.canvas.height = Math.round(height * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    this.currentGame?.onSizeChanged(width, height);
    this.publishReservedRects();
  };

  /**
   * canvas の上に重なっている操作ボタンの位置をゲームに伝える。
   * ボタンが開閉すると占有面積が変わるので、そのたびに呼び直す。
   */
  publishReservedRects(): void {
    if (!this.currentGame) return;
    const canvasRect = this.canvas.getBoundingClientRect();
    const rects: Rect[] = [];
    for (const el of document.querySelectorAll<HTMLElement>("[data-reserved]")) {
      if (el.hidden || el.offsetParent === null) continue;
      const r = el.getBoundingClientRect();
      if (r.width === 0 || r.height === 0) continue;
      rects.push({
        x: r.left - canvasRect.left,
        y: r.top - canvasRect.top,
        width: r.width,
        height: r.height,
      });
    }
    this.currentGame.setReservedRects(rects);
  }

  // ─── 入力 ──────────────────────────────────────

  private toLocal(event: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private readonly handlePointerDown = (event: PointerEvent): void => {
    this.canvas.setPointerCapture(event.pointerId);
    const { x, y } = this.toLocal(event);
    this.currentGame?.onPointerDown(x, y, event.pointerId);
  };

  private readonly handlePointerMove = (event: PointerEvent): void => {
    // 押していない状態の移動は送らない (マウスのホバー、指を離した後など)
    if (event.buttons === 0) return;
    const { x, y } = this.toLocal(event);
    this.currentGame?.onPointerMove(x, y, event.pointerId);
  };

  private readonly handlePointerUp = (event: PointerEvent): void => {
    const { x, y } = this.toLocal(event);
    this.currentGame?.onPointerUp(x, y, event.pointerId);
  };

  // ─── ライフサイクル ────────────────────────────

  private readonly handleVisibilityChange = (): void => {
    if (document.hidden) {
      this.currentGame?.pauseGame();
      void releaseWakeLock();
    } else {
      this.currentGame?.resumeGame();
      void requestWakeLock();
    }
  };

  // ─── ゲーム管理 ────────────────────────────────

  loadGame(gameId: string): void {
    const gameInfo = findById(gameId);
    if (!gameInfo) return;
    this.setGame(gameInfo);
  }

  switchToRandomGame(): void {
    // 現在と違うゲームを選ぶ (2つ以上ある場合)
    const candidates =
      games.length > 1 && this.currentGameId !== null
        ? games.filter((g) => g.id !== this.currentGameId)
        : games;
    const gameInfo = candidates[Math.floor(Math.random() * candidates.length)] ?? randomGame();
    this.setGame(gameInfo);
  }

  private setGame(gameInfo: GameInfo): void {
    this.currentGame?.stopGame();

    const game = gameInfo.factory(this.ctx);
    this.currentGameId = gameInfo.id;
    this.currentGame = game;

    game.onSizeChanged(this.canvas.clientWidth, this.canvas.clientHeight);
    this.publishReservedRects();
    game.startGame();

    history.replaceState(null, "", `#${gameInfo.id}`);
    document.title = `Asobaby — ${gameInfo.name}`;
  }
}

// ─── ブートストラップ ──────────────────────────

function boot(): void {
  const canvas = document.querySelector<HTMLCanvasElement>("#game-canvas");
  const startGate = document.querySelector<HTMLElement>("#start-gate");
  const btnStart = document.querySelector<HTMLButtonElement>("#btn-start");
  const btnRandom = document.querySelector<HTMLButtonElement>("#btn-random");
  const btnSelect = document.querySelector<HTMLButtonElement>("#btn-select");
  const btnSound = document.querySelector<HTMLButtonElement>("#btn-sound");
  const btnTune = document.querySelector<HTMLButtonElement>("#btn-tune");
  if (!canvas || !startGate || !btnStart || !btnRandom || !btnSelect || !btnSound || !btnTune) {
    throw new Error("Required DOM elements are missing");
  }

  setIcon(btnTune, "settings");
  setIcon(btnSound, "volume-2");
  setIcon(btnRandom, "shuffle");
  setIcon(btnSelect, "layout-grid");
  const startIcon = document.querySelector(".start-icon");
  if (startIcon) setIcon(startIcon, "play");

  const host = new GameHost(canvas);
  const selection = createGameSelection((gameId) => host.loadGame(gameId));
  const tuning = createTuningConsole(host);

  btnRandom.addEventListener("click", () => host.switchToRandomGame());
  btnSelect.addEventListener("click", () => selection.open());

  /**
   * 設定コンソールはかけ算を解かないと開かない。
   *
   * 以前は長押し (0.7 秒) にしていたが、幼児は「押すと何か起きる」ものを
   * 見つけると繰り返し押すので、いつかは押し続けてしまう。
   * 押しても解けないものを挟むほうが確実だった。
   */
  const gate = createMathGate({ onPass: () => tuning.open() });
  btnTune.addEventListener("click", () => gate.open());
  btnTune.addEventListener("contextmenu", (e) => e.preventDefault());

  btnSound.addEventListener("click", () => {
    const muted = !audio.isMuted();
    audio.setMuted(muted);
    setIcon(btnSound, muted ? "volume-x" : "volume-2");
    btnSound.setAttribute("aria-label", muted ? "音を出す" : "音を消す");
  });

  /**
   * ブラウザは初回のユーザー操作まで音声再生を許可しないため、
   * 「あそぶ」ボタンを踏ませてから開始する。
   * ここで AudioContext の解錠と wakeLock の取得もまとめて行う。
   */
  btnStart.addEventListener(
    "click",
    () => {
      startGate.hidden = true;
      audio.unlock();
      void requestWakeLock();

      const requestedGameId = location.hash.replace(/^#/, "");
      if (requestedGameId && findById(requestedGameId)) {
        host.loadGame(requestedGameId);
      } else {
        host.switchToRandomGame();
      }
    },
    { once: true },
  );
}

boot();

// Service Worker の登録 (PWA インストールとオフライン動作のため)
if ("serviceWorker" in navigator && import.meta.env.PROD) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("/sw.js").then(() => {
      // 新しいデプロイを拾って、遊びの邪魔にならない瞬間に適用する
      watchForUpdates();
    });
  });
}
