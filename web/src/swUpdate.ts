/**
 * 新しいデプロイを検知して、自動で読み込み直す。
 *
 * ## なぜ必要か
 *
 * `register()` はページ読み込み時に一度だけ更新を確認する。
 * インストール済みの PWA は起動しっぱなしで再読み込みされないことがあるので、
 * 誰かが定期的に「新しいのある?」と聞きに行かないと更新が永久に届かない。
 *
 * また `skipWaiting` + `clients.claim` は**キャッシュ**を新しいワーカーに
 * 引き渡すだけで、すでに実行中の JavaScript は古いまま動き続ける。
 * 実際に新しいコードで動かすにはページの再読み込みが要る。
 *
 * ## いつ再読み込みするか
 *
 * このアプリは2歳児が遊んでいる最中かもしれない。
 * 再読み込みするとスタート画面 (「あそぶ」) に戻ってしまう
 * — ブラウザの制約で、音声の解錠には毎回ユーザー操作が要るため。
 * 遊んでいる最中に画面が飛ぶのは、幼児にとって理不尽でしかない。
 *
 * そこで、更新を見つけても即座には再読み込みせず、
 * **邪魔にならない瞬間まで待つ**:
 *
 *   1. 画面が隠れたとき (ホームに戻った、別アプリに移った) → 即座に
 *   2. 見えているが一定時間さわられていないとき → 放置とみなして
 *
 * どちらも「遊びの最中ではない」ことがほぼ確実な瞬間。
 *
 * 依存はすべて `deps` から注入するので、テストから差し替えられる。
 */

export interface UpdateWatchDeps {
  /** 現在の登録を返す。まだ無ければ undefined。 */
  getRegistration(): Promise<{ update(): Promise<unknown> } | undefined>;
  /** すでに制御下にあるか (初回インストールでないか)。 */
  hasController(): boolean;
  onControllerChange(handler: () => void): void;
  isVisible(): boolean;
  onVisibilityChange(handler: () => void): void;
  /** 最後にユーザーが操作してからの経過ミリ秒。 */
  idleMs(): number;
  reload(): void;
  /** 更新を確認する間隔 (ミリ秒)。 */
  checkIntervalMs?: number;
  /** 再読み込みしてよいと判断する放置時間 (ミリ秒)。 */
  idleThresholdMs?: number;
  setIntervalFn?: (fn: () => void, ms: number) => unknown;
}

/** 1分ごとに確認する。問い合わせ自体は数百バイトで済む。 */
export const CHECK_INTERVAL_MS = 60_000;

/** これだけ触られていなければ、遊びの最中ではないとみなす。 */
export const IDLE_THRESHOLD_MS = 15_000;

export function startUpdateWatch(deps: UpdateWatchDeps): void {
  const checkInterval = deps.checkIntervalMs ?? CHECK_INTERVAL_MS;
  const idleThreshold = deps.idleThresholdMs ?? IDLE_THRESHOLD_MS;
  const setIntervalFn =
    deps.setIntervalFn ?? ((fn: () => void, ms: number) => setInterval(fn, ms));

  // 初回インストールは、制御者がいなかったページを掌握する。
  // ここで再読み込みすると初訪問者に無意味な往復を強いるだけなのでしない。
  const wasControlled = deps.hasController();
  let updateReady = false;
  let reloading = false;

  const reloadIfSafe = (): void => {
    if (!updateReady || reloading) return;
    // 隠れている間は誰も見ていないので、いつでも入れ替えてよい。
    // 見えている場合は、しばらく触られていないときだけ。
    if (deps.isVisible() && deps.idleMs() < idleThreshold) return;
    reloading = true;
    deps.reload();
  };

  deps.onControllerChange(() => {
    if (!wasControlled) return;
    updateReady = true;
    reloadIfSafe();
  });

  const check = (): void => {
    // 隠れている間に問い合わせても、端末を起こして
    // すぐには使えない情報を取りに行くだけになる。
    // 見えた瞬間に onVisibilityChange 側で確認する。
    if (deps.isVisible()) {
      void deps
        .getRegistration()
        .then((reg) => reg?.update())
        .catch(() => {
          // オフラインなら次の機会に確認すればよい
        });
    }
    // 待機中の更新があれば、安全な瞬間かどうかを毎回見る
    reloadIfSafe();
  };

  deps.onVisibilityChange(() => {
    // 隠れた瞬間は、待っている更新を当てる絶好の機会
    reloadIfSafe();
    check();
  });

  setIntervalFn(check, checkInterval);
}

/** 実際のブラウザ環境に配線する。 */
export function watchForUpdates(): void {
  if (!("serviceWorker" in navigator)) return;

  let lastInteraction = Date.now();
  const touch = (): void => {
    lastInteraction = Date.now();
  };
  for (const type of ["pointerdown", "pointermove", "keydown"]) {
    window.addEventListener(type, touch, { passive: true });
  }

  startUpdateWatch({
    getRegistration: () => navigator.serviceWorker.getRegistration(),
    hasController: () => navigator.serviceWorker.controller !== null,
    onControllerChange: (handler) => {
      navigator.serviceWorker.addEventListener("controllerchange", handler);
    },
    isVisible: () => !document.hidden,
    onVisibilityChange: (handler) => {
      document.addEventListener("visibilitychange", handler);
    },
    idleMs: () => Date.now() - lastInteraction,
    reload: () => {
      location.reload();
    },
  });
}
