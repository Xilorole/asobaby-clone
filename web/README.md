# Asobaby Web (Azure Static Web Apps)

Android ネイティブ版 (`android/`) を Web に移植したもの。
Azure Static Web Apps に静的サイトとしてデプロイする。

## 開発

```bash
cd web
npm install
npm run dev        # 開発サーバ
npm run typecheck  # 型チェックのみ
npm run build      # 型チェック + 本番ビルド (dist/)
npm run preview    # dist/ をローカル配信
```

## 構成

```
web/
├── index.html
├── public/
│   ├── manifest.webmanifest        # PWA マニフェスト
│   ├── sw.js                       # Service Worker (インストール要件 + オフライン)
│   ├── staticwebapp.config.json    # SWA 設定 (ビルド時 dist/ にコピーされる)
│   └── icons/
└── src/
    ├── main.ts                     # ゲームホスト (Android の GameHostActivity 相当)
    ├── style.css
    ├── audio/
    │   └── AudioEngine.ts          # Web Audio による効果音合成 (mp3 を使わない)
    ├── tuning/
    │   └── TuningStore.ts          # チューニング値のストア (localStorage 永続化)
    ├── games/
    │   ├── GameView.ts             # ゲーム基底クラス
    │   ├── GameInfo.ts             # ゲームメタデータ
    │   ├── GameRegistry.ts         # ゲーム登録簿
    │   └── bubbles/BubblePopGame.ts
    └── ui/
        ├── gameSelection.ts        # ゲーム選択画面
        ├── tuningConsole.ts        # 設定コンソール (チューニング用)
        └── wakeLock.ts             # 画面スリープ抑止
```

## アイコン

[Lucide](https://lucide.dev) (ISC License) に統一している。

以前は絵文字を直接書いていたが、絵文字は端末ごとにデザインも字面の大きさも違うため、
並べたときに揃わない (⚙ だけ小さく見える、など)。Lucide は全アイコンが 24×24 の
グリッド上に同じ線幅で描かれているので、単純に並べるだけで揃う。

`lucide-static` は **devDependency**。SVG は `?raw` でビルド時に文字列として
埋め込まれるので、実行時の依存は増えない (`dependencies` は空のまま)。

- 追加するとき: `src/ui/icons.ts` の `SOURCES` に `?raw` の import を足す
- 大きさは SVG 側では決めず、置かれた文脈の CSS (`.fab .icon` など) で決める
  — `icons.ts` が `width`/`height` 属性を外している

## 音について

効果音は mp3 を持たず、`AudioEngine` が Web Audio のオシレーターで合成している。
バンドルサイズが増えず、ピッチを連続的に変えられるため
「大きい泡ほど低い音」のような物理と一致した音を出せる。

音階はペンタトニック (五音音階) を使っているので、どの順で鳴っても不協和にならない。

ブラウザは初回のユーザー操作まで音を鳴らさないため、
起動時の「あそぶ」ボタンで `audio.unlock()` を呼んでいる。

## 2歳児向けのチューニング (`BubblePopGame` の `TUNING`)

移植元の Android 版は「泡ゼロから 0.4 秒ごとに1個ずつ画面下から生成」だったため、
起動直後は画面に触れるものが無かった。幼児にとって数秒の空白は
「壊れている」のと同じなので、次の方針で調整している。

| 方針 | 実装 |
|---|---|
| 待たせない | 起動時に画面全体へ 14 個散らす (`initialBubbles`) |
| 触るものを切らさない | 常時 14 個を下回ったら間隔を待たず即補充 (`minBubbles`)。
補充は画面下端の外ではなく**画面内**にわかせるので、消しきっても空白ができない |
| 供給を絶やさない | 補充間隔 0.11 秒 (`spawnInterval`)、上限 24 個 |
| 空振りさせない | 当たり判定を半径の 1.45 倍に拡大 (`hitTolerance`)、
さらに 70px 以内の最も近い泡を拾う (`assistRadius`) |
| 1タップ = 1個 | `pointermove` は前回位置から 48px 動くまで反応しない (`dragPopDistance`)。
これが無いとタップ時の指の揺れで複数割れる。なぞり中は補正を切って実際に触れた泡だけ割る |
| 無反応を作らない | 外しても波紋 + 控えめな音を返す |
| ごほうびを返す | 連続ヒットで音階が上がり、5 連続でアルペジオ + きらきら |
| 指の届く大きさに | 半径を 20〜45px から 46〜87px へ拡大 |
| 上りきる前に触れる | 上昇速度 36〜143px/s。さらに 9px/s² で加速するので、
上へ行くほど速く抜けていく (`riseAcceleration`) |
| 消しきらせない | 実測: 0.1 秒ごとに1回タップする連打 (実際の幼児より速い) を
60 秒続けても、画面の泡は最少 13 個で切れなかった |
| 見切れさせない | 横方向を画面内にクランプ |
| なぞっても遊べる | ドラッグ中も `dragPopDistance` ごとに割れる |
| 両手で遊べる | `pointerId` ごとに状態を持ち、複数の指を同時に扱える |

## Android 版からの対応関係

| Android | Web |
|---|---|
| `Choreographer` フレームコールバック | `requestAnimationFrame` |
| `Canvas` / `Paint` | `CanvasRenderingContext2D` |
| `invalidate()` | 不要 (rAF が回り続ける) |
| `onTouchEvent` | `PointerEvent` (`pointerId` 付き) |
| `onSizeChanged` | `resize` / `visualViewport` の resize |
| dp | CSS px (`dpToPx` は恒等変換のフックとして残置) |
| `Activity` の onPause / onResume | `visibilitychange` |
| `hideSystemUI()` (イマーシブ) | PWA `display: standalone` + CSS |
| `MediaPlayer` | Web Audio API (ひらがなゲーム移植時に対応) |
| `UpdateActivity` (APK 自己更新) | 不要 (SWA が常に最新を配信) |

## ゲームを追加する

1. `src/games/<game_id>/<GameName>Game.ts` を作り `GameView` を継承する
2. `src/games/GameRegistry.ts` の `games` にエントリを追加する

`GameView` が要求するのは `startGame` / `stopGame` / `pauseGame` / `resumeGame` の 4 つ。
毎フレーム処理は `updateGame(deltaTime)`、描画は `onDraw()` で `super.onDraw()` を先に呼ぶ。

## 幼児向けの対策 (Web 固有)

- ピンチ / ダブルタップズーム、プルトゥリフレッシュ、テキスト選択、長押しメニューを CSS で封じている
- `100dvh` と `env(safe-area-inset-*)` でアドレスバー・ノッチに対応
- 初回タップの「あそぶ」ゲートで音声の自動再生ブロックを解錠し、`wakeLock` を取得する
- PWA (`display: standalone`) でインストールさせ、ブラウザ UI ごと隠す前提

## デプロイ

`.github/workflows/azure-static-web-apps.yml` が `web/**` の変更で発火する。
リポジトリシークレット `AZURE_STATIC_WEB_APPS_API_TOKEN` が必要。
PR には自動でプレビュー環境が作られ、クローズ時に破棄される。

### 自動更新 (強制配信)

新しいデプロイは、インストール済みの PWA にも自動で当たる。仕組みは `src/swUpdate.ts`。

1. **ビルドIDを刻む** — `vite.config.ts` の `stampServiceWorker` プラグインが
   `dist/sw.js` の `__BUILD_ID__` を毎ビルド異なる値に置換する。
   これが無いと、アセットのハッシュだけ変わって `sw.js` のバイト列が前回と同一のとき、
   ブラウザは「新しいワーカーは無い」と判断して更新を永久に配らない。
2. **定期的に確認** — 60秒ごと、および画面が見えた瞬間に `registration.update()`。
3. **邪魔にならない瞬間に再読み込み** — `skipWaiting` はキャッシュを入れ替えるだけで、
   実行中の JS は古いまま。実際に反映するにはページの再読み込みが要る。
   ただし再読み込みするとスタート画面 (「あそぶ」) に戻ってしまう
   — 音声の解錠にはブラウザの制約で毎回ユーザー操作が要るため。
   そこで **画面が隠れたとき** (即座) か **15秒操作がないとき** まで待つ。
   遊んでいる最中に画面が飛ぶことはない。
4. **初回インストール時は再読み込みしない** — 初訪問者に無意味な往復をさせない。

`sw.js` と `index.html` は `staticwebapp.config.json` で `no-cache` にしてある
(CDN に古い `sw.js` が居座ると 1. が無意味になる)。
現在動いているビルドIDは設定コンソール (⚙ 長押し) の統計に出る。

## 未対応 (TODO)

- 残り 4 ゲームの移植: `animal_emoji` / `memory_card` / `fireworks` / `hiragana`
- ひらがなゲームの音声 (mp3 91 本) を Web Audio API で再生する (合成ではなく実ファイル)
- Zen Maru Gothic のサブセット化 (元 TTF は 3.7MB あり、そのままでは Web に載せられない)
- 全ゲーム移植後に `android/` と Android 向けワークフローを削除する

## 設定コンソール (チューニング用)

実機で遊びながらパラメータを詰めるための画面。

**開き方**: 右下の ⚙ ボタンを **0.7 秒長押し**。
幼児が誤って開かないよう、単発のタップでは開かない。

できること:

- スライダーで値を変更 → **即座にゲームへ反映**される
- 上部に現在の状態 (画面の泡の数、平均速度、画面を横切る時間、連続ヒット) を 0.2 秒ごとに表示
- 既定値から変えた項目は数値がオレンジになる
- **値をコピー** — 現在値をソースに貼れる形でクリップボードへ
- **既定値に戻す**

変更は `localStorage` (`asobaby.tuning.<game_id>`) に保存され、次回起動時も維持される。
壊れた保存値や未知のキーは読み飛ばすので、スキーマを変えても落ちない。

詰めた値を恒久化するには、「値をコピー」して
`src/games/bubbles/BubblePopGame.ts` の `DEFAULTS` に貼り戻す。

### ゲームに設定項目を足す

1. ゲームのファイルで `TuningStore` を作り、`DEFAULTS` とスライダー定義 (`groups`) を書く
2. `const TUNING = store.values` で実体を掴む (参照は変わらないので保持してよい)
3. `src/ui/tuningConsole.ts` の `STORES` にストアを登録する
4. 必要なら `getDebugStats()` を override して現在値を表示する
