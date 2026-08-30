import type { GameView } from "./GameView";
import type { IconName } from "../ui/icons";

/** ゲーム生成ファクトリ。Android 版の `(Context) -> GameView` に対応する。 */
export type GameFactory = (ctx: CanvasRenderingContext2D) => GameView;

/** ゲームのメタデータ。 */
export interface GameInfo {
  /** 一意なID */
  readonly id: string;
  /** 表示名 */
  readonly name: string;
  /** 一覧などで使う Lucide アイコン名 */
  readonly icon: IconName;
  /** 説明文 */
  readonly description: string;
  /** ゲーム生成ファクトリ */
  readonly factory: GameFactory;
}
