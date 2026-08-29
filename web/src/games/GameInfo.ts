import type { GameView } from "./GameView";

/** ゲーム生成ファクトリ。Android 版の `(Context) -> GameView` に対応する。 */
export type GameFactory = (ctx: CanvasRenderingContext2D) => GameView;

/** ゲームのメタデータ。 */
export interface GameInfo {
  /** 一意なID */
  readonly id: string;
  /** 表示名 (絵文字含む) */
  readonly name: string;
  /** 説明文 */
  readonly description: string;
  /** ゲーム生成ファクトリ */
  readonly factory: GameFactory;
}
