<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Myriad-You/charamove-player/main/docs/brand/charamove-player-flat-on-dark.svg">
    <img src="https://raw.githubusercontent.com/Myriad-You/charamove-player/main/docs/brand/charamove-player-flat.svg" alt="Charamove Player" width="480">
  </picture>
</p>

<p align="center">
  绘制 2.5D 角色并让它动起来的播放器。
</p>

<p align="center">
  <a href="https://github.com/Myriad-You/charamove-player/blob/main/README.md">English</a> · 简体中文 · <a href="https://github.com/Myriad-You/charamove-player/blob/main/README.ja.md">日本語</a>
</p>

Charamove Player 绘制的对象叫**形象**：把平面立绘分成图层后做成的 2.5D 角色，能转头、眨眼、说话，头发和衣服会随动作摆动。你给出头、眼睛和嘴的目标状态，播放器算出其余部分并逐帧画出。网页版是 npm 包 [`@charamove/player`](https://www.npmjs.com/package/@charamove/player)，Rust 版、Swift 版和 Godot 扩展也在本仓库。

> **预发布版本。** 1.0 之前，导出的名称和数据格式可能随版本变化。

## 功能

- 用约 70 个参数控制转头、歪头、身体动作，以及眼睛、眉毛和嘴的形状。
- 头发、衣服和饰品按物理规律摆动。呼吸、眨眼和待机轻晃自动进行，每一项都可以关闭。
- 用预设或自定义设置给形象打光，也可以让半身形象的下沿淡出。
- 通过可选的 `/voice` 入口（仅网页版），让嘴跟随麦克风或音频文件开合。
- 把姿势存成 JSON，再次画出，或在相邻两帧之间补帧。可以让微风和举起的手的晃动按指定时长重复，便于录制首尾相接的动画。
- 判断点击或触摸落在形象的哪个部位。

它不决定角色做什么、何时做，见[相关项目](#相关项目)；也不能把一张画做成形象。

| 版本 | 绘制方式 | 目录 |
| --- | --- | --- |
| 网页（TypeScript） | WebGL2 | [`src/`](https://github.com/Myriad-You/charamove-player/tree/main/src) |
| Rust | wgpu（Vulkan、Metal、GLES） | [`rust/`](https://github.com/Myriad-You/charamove-player/blob/main/rust/README.md) |
| Swift（macOS 26、iOS 26） | Metal | [`swift/`](https://github.com/Myriad-You/charamove-player/blob/main/swift/README.md) |
| Godot 4.4 及以上 | Godot 自带的画布 | [`engines/godot/`](https://github.com/Myriad-You/charamove-player/blob/main/engines/godot/README.md) |

Godot 扩展需要自行编译，而且还不能画出全部内容，例如光照。缺少的部分列在它的 README 中。

## 安装

```sh
pnpm add @charamove/player
```

0.5.3 及以前的包名是 `@myriad-you/figure-player`。换过来时要删掉旧包：一个应用里只能有一份播放器。

需要支持 WebGL2 的浏览器，没有运行时依赖。原生版本的安装方法见各目录的 README。

## 最小示例

一个形象由 `manifest.json` 和 `atlas.png` 组成。手上没有形象时，可以把[测试形象](https://github.com/Myriad-You/charamove-player/tree/main/src/fixtures/test-figure)的这两个文件复制到 `public/figure/` 试用。页面上要有一个用 CSS 设好尺寸的 `<canvas>`。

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

// 转头并微笑，形象会平滑过渡到这个状态
player.set({ headYaw: 0.4, lipCurve: 0.6 })
```

各入口、选项、错误码，以及 Worker 和内容安全策略的注意事项，见[使用指南](https://github.com/Myriad-You/charamove-player/blob/main/docs/guide.md)。

## 相关项目

[Charamove Performance](https://github.com/Myriad-You/charamove-performance) 建立在本播放器之上，增加了按文字说话、唱歌、触摸反应和待机行为。如果所有动作都由你自己的代码控制，只用播放器即可。

## 文档

- [使用指南](https://github.com/Myriad-You/charamove-player/blob/main/docs/guide.md)
- [开发说明](https://github.com/Myriad-You/charamove-player/blob/main/docs/development.md)：原生版本、改包与导出程序、各版本对照和发版
- [形象格式](https://github.com/Myriad-You/charamove-player/blob/main/docs/format.md)、[编辑记录](https://github.com/Myriad-You/charamove-player/blob/main/docs/edit-record.md)和[游戏引擎导出](https://github.com/Myriad-You/charamove-player/blob/main/docs/engine-export.md)（英文）
- [光照](https://github.com/Myriad-You/charamove-player/blob/main/docs/light.md)（英文）

## 开发

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

欢迎通过 [issue](https://github.com/Myriad-You/charamove-player/issues) 报告问题和提出建议。报告问题时请写明浏览器或系统版本，以及操作步骤。

## 许可

采用 [MIT](https://github.com/Myriad-You/charamove-player/blob/main/LICENSE) 许可。本项目包含或参照的第三方作品列在 [NOTICE](https://github.com/Myriad-You/charamove-player/blob/main/NOTICE) 中。

许可只涵盖代码，不包括 Charamove Player 这个名称和 `docs/brand/` 中的标志。
