let wakeLock: WakeLockSentinel | null = null;

/** 画面のスリープを抑止する。未対応ブラウザでは黙って何もしない。 */
export async function requestWakeLock(): Promise<void> {
  if (!("wakeLock" in navigator)) return;
  if (wakeLock !== null) return;
  try {
    wakeLock = await navigator.wakeLock.request("screen");
    wakeLock.addEventListener("release", () => {
      wakeLock = null;
    });
  } catch {
    // 権限拒否やバッテリーセーバー時は諦める (ゲーム自体は続行できる)
    wakeLock = null;
  }
}

/** スリープ抑止を解除する。 */
export async function releaseWakeLock(): Promise<void> {
  if (wakeLock === null) return;
  try {
    await wakeLock.release();
  } catch {
    // 解除失敗は無視してよい
  }
  wakeLock = null;
}
