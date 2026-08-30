import type { TuningStore } from "../tuning/TuningStore";
import { bubbleTuning } from "../games/bubbles/BubblePopGame";

/**
 * チューニング用の設定コンソール。
 *
 * 実機で動かしながらスライダーで値を詰めるためのもの。
 * 値は即座にゲームへ反映され、localStorage に保存される。
 *
 * 幼児が誤って開かないよう、⚙ ボタンは**長押し**でしか開かない。
 */

interface StatsSource {
  getStats(): Record<string, string | number>;
}

// 将来ゲームが増えたらここに足す
const STORES: { title: string; store: TuningStore<Record<string, number>> }[] = [
  { title: "🫧 あわあわ", store: bubbleTuning as unknown as TuningStore<Record<string, number>> },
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

  const buildSliders = (): void => {
    const fragments: HTMLElement[] = [];

    for (const { title, store } of STORES) {
      const section = document.createElement("section");
      section.className = "tuning-game";

      const heading = document.createElement("h2");
      heading.className = "tuning-game-title";
      heading.textContent = title;
      section.append(heading);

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

        section.append(groupEl);
      }

      fragments.push(section);
    }

    body.replaceChildren(...fragments);
  };

  const refreshSliderValues = (): void => {
    for (const { store } of STORES) {
      for (const group of store.groups) {
        for (const field of group.fields) {
          const slider = document.querySelector<HTMLInputElement>(`#tune-${field.key}`);
          if (slider) slider.value = String(store.values[field.key]);
        }
      }
    }
    buildSliders();
  };

  const open = (): void => {
    overlay.hidden = false;
    renderStats();
    statsTimer = window.setInterval(renderStats, 200);
  };

  const close = (): void => {
    overlay.hidden = true;
    window.clearInterval(statsTimer);
  };

  const isOpen = (): boolean => !overlay.hidden;

  closeBtn.addEventListener("click", close);

  resetBtn.addEventListener("click", () => {
    for (const { store } of STORES) store.reset();
    refreshSliderValues();
  });

  copyBtn.addEventListener("click", () => {
    const text = STORES.map(({ title, store }) => `// ${title}\n${store.toSource()}`).join("\n\n");
    void navigator.clipboard
      ?.writeText(text)
      .then(() => {
        copyBtn.textContent = "コピーした";
        window.setTimeout(() => {
          copyBtn.textContent = "値をコピー";
        }, 1200);
      })
      .catch(() => {
        // クリップボードが使えない環境では console に出す
        console.log(text);
        copyBtn.textContent = "コンソールに出力";
        window.setTimeout(() => {
          copyBtn.textContent = "値をコピー";
        }, 1200);
      });
  });

  buildSliders();

  return { open, close, isOpen };
}
