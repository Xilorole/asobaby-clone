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
    ├── games/
    │   ├── GameView.ts             # ゲーム基底クラス
    │   ├── GameInfo.ts             # ゲームメタデータ
    │   ├── GameRegistry.ts         # ゲーム登録簿
    │   └── bubbles/BubblePopGame.ts
    └── ui/
        ├── gameSelection.ts        # ゲーム選択画面
        └── wakeLock.ts             # 画面スリープ抑止
```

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

## 未対応 (TODO)

- 残り 4 ゲームの移植: `animal_emoji` / `memory_card` / `fireworks` / `hiragana`
- ひらがなゲームの音声 (mp3 91 本) を Web Audio API で再生する
- Zen Maru Gothic のサブセット化 (元 TTF は 3.7MB あり、そのままでは Web に載せられない)
- 全ゲーム移植後に `android/` と Android 向けワークフローを削除する
