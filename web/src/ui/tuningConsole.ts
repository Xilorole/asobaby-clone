import type { TuningStore } from "../tuning/TuningStore";
import { bubbleTuning } from "../games/bubbles/BubblePopGame";
import { animalTuning } from "../games/animal/AnimalEmojiGame";
import { memoryTuning } from "../games/memory/MemoryCardGame";
import { fireworksTuning } from "../games/fireworks/FireworksGame";
import { hiraganaTuning } from "../games/hiragana/HiraganaGame";
import { pianoTuning } from "../games/piano/PianoGame";
import { createIcon, setIcon, type IconName } from "./icons";

/**
 * チューニング用の設定コンソール。
 *
 * 実機で動かしながらスライダーで値を詰めるためのもの。
 * 値は即座にゲームへ反映され、localStorage に保存される。
 *
 * 幼児が誤って開かないよう、設定ボタンは**長押し**でしか開かない。
 */

interface StatsSource {
  getStats(): Record<string, string | number>;
  /** いま遊んでいるゲームの id。そのゲームの設定だけを開いた状態にする。 */
  getCurrentGameId(): string | null;
}

type AnyStore = TuningStore<Record<string, number>>;
const asAny = (s: unknown): AnyStore => s as AnyStore;

// ゲームを追加したらここに足す (GameRegistry と同じ並びにしておく)
const STORES: { id: string; title: string; icon: IconName; store: AnyStore }[] = [
  { id: "bubble_pop", title: "あわあわ", icon: "droplets", store: asAny(bubbleTuning) },
  { id: "animal_emoji", title: "どうぶつ", icon: "rabbit", store: asAny(animalTuning) },
  { id: "memory_card", title: "しんけいすいじゃく", icon: "spade", store: asAny(memoryTuning) },
  { id: "fireworks", title: "はなび", icon: "sparkles", store: asAny(fireworksTuning) },
  { id: "hiragana", title: "ひらがな", icon: "languages", store: asAny(hiraganaTuning) },
  { id: "piano", title: "ピアノ", icon: "piano", store: asAny(pianoTuning) },
];

export function createTuningConsole(statsSource: StatsSource): {
  open: () => void;
  close: () => void;
  isOpen: () => boolean;
} {
  const overlay = document.querySelector<HTMLElement>("#tuning-console");
  const body = document.querySelector<HTMLElement>("#tuning-body");
  const statsEl = document.querySelector<HTMLElement>("#tuning-stats");
  const closeBtn = document.querySelector<HTMLButtonElement>("#btn-close-tuning");
  const resetBtn = document.querySelector<HTMLButtonElement>("#btn-reset-tuning");
  const copyBtn = document.querySelector<HTMLButtonElement>("#btn-copy-tuning");
  if (!overlay || !body || !statsEl || !closeBtn || !resetBtn || !copyBtn) {
    throw new Error("Tuning console DOM elements are missing");
  }

  let statsTimer = 0;

  const renderStats = (): void => {
    const stats = statsSource.getStats();
    statsEl.replaceChildren(
      ...Object.entries(stats).map(([k, v]) => {
        const row = document.createElement("div");
        row.className = "stat";

        const label = document.createElement("span");
        label.className = "stat-label";
        label.textContent = k;

        const value = document.createElement("span");
        value.className = "stat-value";
        value.textContent = String(v);

        row.append(label, value);
        return row;
      }),
    );
  };

  /** 展開されているゲーム。既定では「いま遊んでいるゲーム」だけが入る。 */
  const expanded = new Set<string>();

  /** 1ゲーム分のスライダー群。開かれるまで作らない。 */
  const buildGroups = (store: AnyStore): HTMLElement => {
    const wrap = document.createElement("div");
    wrap.className = "tuning-game-body";

    {
      for (const group of store.groups) {
        const groupEl = document.createElement("div");
        groupEl.className = "tuning-group";

        const groupTitle = document.createElement("h3");
        groupTitle.className = "tuning-group-title";
        groupTitle.textContent = group.title;
        groupEl.append(groupTitle);

        for (const field of group.fields) {
          const row = document.createElement("div");
          row.className = "tuning-row";

          const head = document.createElement("div");
          head.className = "tuning-head";

          const label = document.createElement("label");
          label.className = "tuning-label";
          label.textContent = field.label;
          label.htmlFor = `tune-${field.key}`;

          const valueEl = document.createElement("output");
          valueEl.className = "tuning-value";

          const format = (v: number): string => {
            const text = field.step < 1 ? v.toFixed(2) : String(v);
            return field.unit ? `${text} ${field.unit}` : text;
          };
          valueEl.textContent = format(store.values[field.key]!);

          head.append(label, valueEl);

          const slider = document.createElement("input");
          slider.type = "range";
          slider.className = "tuning-slider";
          slider.id = `tune-${field.key}`;
          slider.min = String(field.min);
          slider.max = String(field.max);
          slider.step = String(field.step);
          slider.value = String(store.values[field.key]);
          slider.addEventListener("input", () => {
            const v = Number(slider.value);
            store.set(field.key, v);
            valueEl.textContent = format(v);
            const isDefault = v === store.defaults[field.key];
            valueEl.classList.toggle("is-modified", !isDefault);
          });

          const isDefault = store.values[field.key] === store.defaults[field.key];
          valueEl.classList.toggle("is-modified", !isDefault);

          row.append(head, slider);

          if (field.help) {
            const help = document.createElement("p");
            help.className = "tuning-help";
            help.textContent = field.help;
            row.append(help);
          }

          groupEl.append(row);
        }

        wrap.append(groupEl);
      }
    }

    return wrap;
  };

  const buildSliders = (): void => {
    const sections: HTMLElement[] = [];

    for (const { id, title, icon, store } of STORES) {
      const section = document.createElement("details");
      section.className = "tuning-game";
      section.open = expanded.has(id);

      const heading = document.createElement("summary");
      heading.className = "tuning-game-title";
      heading.append(createIcon(icon), document.createTextNode(title));
      heading.append(createIcon("chevron-down"));
      section.append(heading);

      // 開いたときに初めて中身を作る。閉じたままの5本分は DOM に載せない。
      const fill = (): void => {
        if (section.querySelector(".tuning-game-body")) return;
        section.append(buildGroups(store));
      };
      if (section.open) fill();

      section.addEventListener("toggle", () => {
        if (section.open) {
          fill();
          expanded.add(id);
        } else {
          expanded.delete(id);
        }
      });

      sections.push(section);
    }

    body.replaceChildren(...sections);
  };

  const refreshSliderValues = (): void => {
    buildSliders();
  };

  const open = (): void => {
    overlay.hidden = false;
    // 開くたびに「いまのゲーム」へ合わせ直す。前に開いた別ゲームは畳む。
    const currentId = statsSource.getCurrentGameId();
    expanded.clear();
    if (currentId !== null) expanded.add(currentId);
    buildSliders();
    renderStats();
    statsTimer = window.setInterval(renderStats, 200);
  };

  const close = (): void => {
    overlay.hidden = true;
    window.clearInterval(statsTimer);
  };

  const isOpen = (): boolean => !overlay.hidden;

  setIcon(closeBtn, "x");
  closeBtn.addEventListener("click", close);

  /** アイコンは据え置きで、文字だけ差し替えられるようにする。 */
  function decorateAction(button: HTMLButtonElement, icon: IconName): (text: string) => void {
    const label = document.createElement("span");
    label.textContent = button.textContent ?? "";
    button.textContent = "";
    button.append(createIcon(icon), label);
    return (text: string) => {
      label.textContent = text;
    };
  }

  const setCopyLabel = decorateAction(copyBtn, "copy");
  decorateAction(resetBtn, "rotate-ccw");

  resetBtn.addEventListener("click", () => {
    for (const { store } of STORES) store.reset();
    refreshSliderValues();
  });

  copyBtn.addEventListener("click", () => {
    const text = STORES.map(({ title, store }) => `// ${title}\n${store.toSource()}`).join("\n\n");
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        setCopyLabel("コピーした");
        window.setTimeout(() => setCopyLabel("値をコピー"), 1200);
      })
      .catch(() => {
        // クリップボードが使えない環境では console に出す
        console.log(text);
        setCopyLabel("コンソールに出力");
        window.setTimeout(() => setCopyLabel("値をコピー"), 1200);
      });
  });

  buildSliders();

  return { open, close, isOpen };
}
