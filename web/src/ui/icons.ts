/*! Icons from Lucide (https://lucide.dev) — Copyright (c) Lucide Contributors, ISC License */
/**
 * アイコン。
 *
 * 絵文字をやめて [Lucide](https://lucide.dev) (ISC License) に統一した。
 * 絵文字は端末ごとにデザインも字面の大きさもばらばらで、⚙ だけ妙に小さく
 * 見える、といったことが起きる。Lucide はすべて 24×24 のグリッド上に
 * 同じ線幅で描かれているので、並べたときに大きさが揃う。
 *
 * `lucide-static` は **devDependency** で、SVG は `?raw` でビルド時に
 * 文字列として埋め込まれる。実行時の依存は増えない。
 */

import settings from "lucide-static/icons/settings.svg?raw";
import volume2 from "lucide-static/icons/volume-2.svg?raw";
import volumeX from "lucide-static/icons/volume-x.svg?raw";
import shuffle from "lucide-static/icons/shuffle.svg?raw";
import layoutGrid from "lucide-static/icons/layout-grid.svg?raw";
import x from "lucide-static/icons/x.svg?raw";
import droplets from "lucide-static/icons/droplets.svg?raw";
import play from "lucide-static/icons/play.svg?raw";
import copy from "lucide-static/icons/copy.svg?raw";
import chevronDown from "lucide-static/icons/chevron-down.svg?raw";
import rotateCcw from "lucide-static/icons/rotate-ccw.svg?raw";
import rabbit from "lucide-static/icons/rabbit.svg?raw";
import spade from "lucide-static/icons/spade.svg?raw";
import sparkles from "lucide-static/icons/sparkles.svg?raw";
import languages from "lucide-static/icons/languages.svg?raw";
import piano from "lucide-static/icons/piano.svg?raw";

const SOURCES = {
  settings,
  "volume-2": volume2,
  "volume-x": volumeX,
  shuffle,
  "layout-grid": layoutGrid,
  x,
  droplets,
  play,
  copy,
  "chevron-down": chevronDown,
  "rotate-ccw": rotateCcw,
  rabbit,
  spade,
  sparkles,
  languages,
  piano,
} as const;

export type IconName = keyof typeof SOURCES;

/**
 * 固定の `width`/`height` を外して、CSS (`.icon`) から大きさを決められるようにする。
 * これをしないと 24px に固定され、ボタンごとに見た目の大きさが揃わない。
 */
function normalize(source: string): string {
  return source
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/\s(width|height)="24"/g, "")
    .replace(/class="lucide[^"]*"/, 'class="icon"')
    .replace(/\s+/g, " ")
    .trim();
}

const CACHE = new Map<IconName, string>();

/** アイコンの SVG 文字列を返す。 */
export function iconMarkup(name: IconName): string {
  let markup = CACHE.get(name);
  if (markup === undefined) {
    markup = normalize(SOURCES[name]);
    CACHE.set(name, markup);
  }
  return markup;
}

/** 要素の中身をアイコンに差し替える。 */
export function setIcon(element: Element, name: IconName): void {
  element.innerHTML = iconMarkup(name);
}

/** アイコンだけを持つ `<span>` を作る。 */
export function createIcon(name: IconName): HTMLSpanElement {
  const span = document.createElement("span");
  span.className = "icon-slot";
  span.setAttribute("aria-hidden", "true");
  span.innerHTML = iconMarkup(name);
  return span;
}
