import type { GameInfo } from "./GameInfo";
import { BubblePopGame } from "./bubbles/BubblePopGame";

/**
 * 全ゲームの登録簿。
 * 新しいゲームを追加するにはこの `games` リストにエントリを追加する。
 */
export const games: readonly GameInfo[] = [
  {
    id: "bubble_pop",
    name: "あわあわ",
    icon: "droplets",
    description: "泡をタップしてパチン！",
    factory: (ctx) => new BubblePopGame(ctx),
  },
];

/** ランダムに1つのゲームを選ぶ */
export function randomGame(): GameInfo {
  return games[Math.floor(Math.random() * games.length)]!;
}

/** ID でゲームを取得する */
export function findById(id: string): GameInfo | undefined {
  return games.find((g) => g.id === id);
}
