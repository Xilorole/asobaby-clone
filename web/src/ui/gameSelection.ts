import { games } from "../games/GameRegistry";
import { createIcon } from "./icons";

/**
 * ゲーム選択画面。
 * Android 版 `GameSelectionActivity` に対応する。
 */
export function createGameSelection(onSelect: (gameId: string) => void): {
  open: () => void;
  close: () => void;
} {
  const overlay = document.querySelector<HTMLElement>("#game-selection");
  const list = document.querySelector<HTMLUListElement>("#game-list");
  const closeBtn = document.querySelector<HTMLButtonElement>("#btn-close-selection");
  if (!overlay || !list || !closeBtn) {
    throw new Error("Game selection DOM elements are missing");
  }

  const close = (): void => {
    overlay.hidden = true;
  };
  const open = (): void => {
    overlay.hidden = false;
  };

  for (const game of games) {
    const item = document.createElement("li");

    const button = document.createElement("button");
    button.type = "button";
    button.className = "game-card";

    const icon = createIcon(game.icon);
    icon.classList.add("game-icon");

    const name = document.createElement("span");
    name.className = "game-name";
    name.textContent = game.name;

    const description = document.createElement("span");
    description.className = "game-description";
    description.textContent = game.description;

    button.append(icon, name, description);
    button.addEventListener("click", () => {
      close();
      onSelect(game.id);
    });

    item.append(button);
    list.append(item);
  }

  closeBtn.addEventListener("click", close);

  return { open, close };
}
