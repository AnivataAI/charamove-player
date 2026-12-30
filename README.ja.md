<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Myriad-You/charamove-player/main/docs/brand/charamove-player-flat-on-dark.svg">
    <img src="https://raw.githubusercontent.com/Myriad-You/charamove-player/main/docs/brand/charamove-player-flat.svg" alt="Charamove Player" width="480">
  </picture>
</p>

<p align="center">
  2.5D キャラクターを描画し、動かすプレイヤーです。
</p>

<p align="center">
  <a href="https://github.com/Myriad-You/charamove-player/blob/main/README.md">English</a> · <a href="https://github.com/Myriad-You/charamove-player/blob/main/README.zh-CN.md">简体中文</a> · 日本語
</p>

Charamove Player が描画するデータを**フィギュア**と呼びます。平面のイラストをレイヤーに分けて動くようにした 2.5D キャラクターで、顔の向きを変え、まばたきし、話します。髪や服も動きに合わせて揺れます。頭、目、口をどう動かすかを指定すると、残りの動きはプレイヤーが計算し、1 フレームずつ描画します。Web 版は npm パッケージ [`@charamove/player`](https://www.npmjs.com/package/@charamove/player) です。Rust 版、Swift 版、Godot 拡張もこのリポジトリにあります。

> **プレリリース版です。** 1.0 までは、公開している名前やデータ形式がバージョンによって変わることがあります。

## できること

- 約 70 個のパラメータで、顔の向きや傾き、体の動き、目・眉・口の形を制御できます。
- 髪、服、飾りが物理計算で揺れます。呼吸、まばたき、待機中の小さな揺れは自動で、それぞれ止めることもできます。
- プリセットまたは独自の設定で光を当てられます。上半身のフィギュアは、下端をぼかして消すこともできます。
- 追加の `/voice`（Web 版のみ）を使うと、マイクや音声ファイルに合わせて口が動きます。
- ポーズを JSON で保存し、もう一度描画したり、隣り合う 2 フレームの間を補ったりできます。そよ風と上げた手の揺れを指定した長さで繰り返せるので、つなぎ目のないループを作りやすくなります。
- クリックやタッチがフィギュアのどの部位に当たったかを判定できます。

キャラクターが何をいつするかは決めません（[関連プロジェクト](#関連プロジェクト)）。イラストからフィギュアを作る機能もありません。

| バージョン | 描画方法 | フォルダ |
| --- | --- | --- |
| Web（TypeScript） | WebGL2 | [`src/`](https://github.com/Myriad-You/charamove-player/tree/main/src) |
| Rust | wgpu（Vulkan、Metal、GLES） | [`rust/`](https://github.com/Myriad-You/charamove-player/blob/main/rust/README.md) |
| Swift（macOS 26、iOS 26） | Metal | [`swift/`](https://github.com/Myriad-You/charamove-player/blob/main/swift/README.md) |
| Godot 4.4 以降 | Godot のキャンバス | [`engines/godot/`](https://github.com/Myriad-You/charamove-player/blob/main/engines/godot/README.md) |

Godot 拡張はソースからビルドする必要があり、光など、まだ描画できないものがあります。未対応の項目は拡張の README にまとめています。

## インストール

```sh
pnpm add @charamove/player
```

0.5.3 までのパッケージ名は `@myriad-you/figure-player` です。移行するときは古いパッケージを削除してください。一つのアプリケーションに入れられるプレーヤーは一つだけです。

WebGL2 に対応したブラウザで動作し、実行時の依存パッケージはありません。ネイティブ版の導入方法は各フォルダの README をご覧ください（Rust 版と Swift 版は中国語）。

## 最小の例

フィギュアは `manifest.json` と `atlas.png` の二つのファイルです。手元にない場合は、[テスト用フィギュア](https://github.com/Myriad-You/charamove-player/tree/main/src/fixtures/test-figure)の両ファイルを `public/figure/` にコピーして試せます。ページには、CSS で大きさを指定した `<canvas>` が必要です。

```ts
import { FigurePlayer, isAnime25DPlayback } from '@charamove/player'

const canvas = document.querySelector('canvas')!
const manifest = await (await fetch('/figure/manifest.json')).json()
const playback = manifest.anime25dPlayback
if (!isAnime25DPlayback(playback))
  throw new Error('This player cannot read the figure.')

const player = new FigurePlayer(canvas, playback)
player.resize(canvas.clientWidth, canvas.clientHeight, window.devicePixelRatio)
await player.loadAtlas('/figure/atlas.png')

let last = performance.now()
requestAnimationFrame(function frame(now) {
  player.tick((now - last) / 1000)
  last = now
  requestAnimationFrame(frame)
})

// 顔の向きを変えて微笑む。フィギュアは滑らかに移行する
player.set({ headYaw: 0.4, lipCurve: 0.6 })
```

各エントリ、オプション、エラーコード、Worker とコンテンツセキュリティポリシーに関する注意点は[使用ガイド](https://github.com/Myriad-You/charamove-player/blob/main/docs/guide.md)（中国語）にあります。

## 関連プロジェクト

[Charamove Performance](https://github.com/Myriad-You/charamove-performance) はこのプレイヤーを土台に、テキストに合わせた発話、歌、タッチへの反応、待機中の動作を加えたものです。すべての動きを自分のコードで制御する場合は、プレイヤーだけで使えます。

## ドキュメント

- [使用ガイド](https://github.com/Myriad-You/charamove-player/blob/main/docs/guide.md)（中国語）
- [開発ガイド](https://github.com/Myriad-You/charamove-player/blob/main/docs/development.md)（中国語）：ネイティブ版、編集・書き出しプログラム、各バージョンの比較、リリース手順
- [フィギュアの形式](https://github.com/Myriad-You/charamove-player/blob/main/docs/format.md)、[編集記録](https://github.com/Myriad-You/charamove-player/blob/main/docs/edit-record.md)、[ゲームエンジンへの書き出し](https://github.com/Myriad-You/charamove-player/blob/main/docs/engine-export.md)（英語）
- [光](https://github.com/Myriad-You/charamove-player/blob/main/docs/light.md)（英語）

## 開発

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

不具合の報告や提案は [issue](https://github.com/Myriad-You/charamove-player/issues) で歓迎します。不具合の報告には、ブラウザまたは OS のバージョンと手順を添えてください。

## ライセンス

[MIT](https://github.com/Myriad-You/charamove-player/blob/main/LICENSE) です。本プロジェクトが含む、または参考にした第三者の成果は [NOTICE](https://github.com/Myriad-You/charamove-player/blob/main/NOTICE) に記載しています。

ライセンスの対象はコードです。Charamove Player の名称と `docs/brand/` のロゴは含まれません。
