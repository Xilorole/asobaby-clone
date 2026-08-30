import { defineConfig, type Plugin } from "vite";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { createHash } from "node:crypto";

/** ビルドごとに変わる ID。CI でも一意になるよう時刻 + 乱数から作る。 */
const BUILD_ID = createHash("sha256")
  .update(`${Date.now()}-${Math.random()}`)
  .digest("hex")
  .slice(0, 12);

/**
 * `dist/sw.js` の `__BUILD_ID__` を実際の ID に置換する。
 *
 * これが無いと、アセットのハッシュだけが変わって sw.js のバイト列が
 * 前回と同一になったとき、ブラウザは「新しい Service Worker は無い」と
 * 判断して更新を配らない。インストール済みの PWA が古いまま残り続ける。
 *
 * public/ のコピーは Vite の writeBundle 中に行われるため、
 * その後に走る closeBundle で書き換える。
 */
function stampServiceWorker(): Plugin {
  return {
    name: "stamp-service-worker",
    apply: "build",
    closeBundle() {
      const swPath = resolve(__dirname, "dist/sw.js");
      const source = readFileSync(swPath, "utf8");
      if (!source.includes("__BUILD_ID__")) {
        this.warn("sw.js に __BUILD_ID__ がありません。自動更新が働かない可能性があります");
        return;
      }
      writeFileSync(swPath, source.replaceAll("__BUILD_ID__", BUILD_ID));
    },
  };
}

export default defineConfig({
  define: {
    __BUILD_ID__: JSON.stringify(BUILD_ID),
  },
  plugins: [stampServiceWorker()],
  // アイコンは Lucide の SVG を埋め込んでいる (ISC License)。
  // `/*! */` の帰属表示を minify で消さない。
  esbuild: {
    legalComments: "inline",
  },
  build: {
    target: "es2022",
    outDir: "dist",
  },
});
