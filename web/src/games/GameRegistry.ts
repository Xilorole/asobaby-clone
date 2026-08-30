import type { GameInfo } from "./GameInfo";
import { BubblePopGame } from "./bubbles/BubblePopGame";
import { AnimalEmojiGame } from "./animal/AnimalEmojiGame";
import { MemoryCardGame } from "./memory/MemoryCardGame";
import { FireworksGame } from "./fireworks/FireworksGame";
import { HiraganaGame } from "./hiragana/HiraganaGame";
import { PianoGame } from "./piano/PianoGame";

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
  {
    id: "animal_emoji",
    name: "どうぶつ",
    icon: "rabbit",
    description: "はてなをタップして動物を見つけよう！",
    factory: (ctx) => new AnimalEmojiGame(ctx),
  },
  {
    id: "memory_card",
    name: "しんけいすいじゃく",
    icon: "spade",
    description: "カードをめくってペアを見つけよう！",
    factory: (ctx) => new MemoryCardGame(ctx),
  },
  {
    id: "fireworks",
    name: "はなび",
    icon: "sparkles",
    description: "タップして花火をあげよう！",
    factory: (ctx) => new FireworksGame(ctx),
  },
  {
    id: "hiragana",
    name: "ひらがな",
    icon: "languages",
    description: "ひらがなをおぼえよう！タップすると読み上げてくれるよ！",
    factory: (ctx) => new HiraganaGame(ctx),
  },
  {
    id: "piano",
    name: "ピアノ",
    icon: "piano",
    description: "けんばんをタップしておとをならそう！",
    factory: (ctx) => new PianoGame(ctx),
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
