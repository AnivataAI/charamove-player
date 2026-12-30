<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/Myriad-You/charamove-player/main/docs/brand/charamove-player-flat-on-dark.svg">
    <img src="https://raw.githubusercontent.com/Myriad-You/charamove-player/main/docs/brand/charamove-player-flat.svg" alt="Charamove Player" width="480">
  </picture>
</p>

<p align="center">
  The player that draws 2.5D characters and moves them.
</p>

<p align="center">
  English · <a href="https://github.com/Myriad-You/charamove-player/blob/main/README.zh-CN.md">简体中文</a> · <a href="https://github.com/Myriad-You/charamove-player/blob/main/README.ja.md">日本語</a>
</p>

Charamove Player draws **figures**: flat drawings split into layers, which can turn their head, blink and speak, and whose hair and clothes swing as they move. You set where the head, eyes and mouth should go, and the player works out the rest and draws each frame. The web version is the npm package [`@charamove/player`](https://www.npmjs.com/package/@charamove/player). Rust and Swift versions and a Godot extension are in this repository too.

> **Pre-release.** Until 1.0, exported names and data formats may change between versions.

## What it does

- Turns and tilts the head, moves the body, and shapes the eyes, brows and mouth from about 70 parameters.
- Swings hair, clothes and ornaments with physics. Breathing, blinking and a slight idle sway run on their own, and each can be turned off.
- Lights the figure with presets or your own settings, and fades out the lower edge of a half-body figure.
- Opens the mouth to match a microphone or an audio file, through the optional `/voice` entry (web version only).
- Saves a pose as JSON, draws it again, and fills in between two neighbouring frames. For seamless loops, it can make the breeze and the sway of a raised hand repeat in the time you set.
- Tells you which part of the figure was clicked or touched.

It does not decide what a character does or when; see [Related](#related). It also does not turn a drawing into a figure.

| Version | Draws with | Folder |
| --- | --- | --- |
| Web (TypeScript) | WebGL2 | [`src/`](https://github.com/Myriad-You/charamove-player/tree/main/src) |
| Rust | wgpu (Vulkan, Metal, GLES) | [`rust/`](https://github.com/Myriad-You/charamove-player/blob/main/rust/README.md) |
| Swift (macOS 26, iOS 26) | Metal | [`swift/`](https://github.com/Myriad-You/charamove-player/blob/main/swift/README.md) |
| Godot 4.4 or later | Godot's own canvas | [`engines/godot/`](https://github.com/Myriad-You/charamove-player/blob/main/engines/godot/README.md) |

The Godot extension has to be built from source and does not draw everything yet, such as light. Its README lists what is missing.

## Install

```sh
pnpm add @charamove/player
```

Up to 0.5.3 the package was called `@myriad-you/figure-player`. When you move over, remove the old one: an application must have only one copy of the player.

It runs in browsers with WebGL2 and has no runtime dependencies. For the native versions, follow the README in each folder; those for Rust and Swift are in Chinese.

## Minimal example

A figure is a `manifest.json` and an `atlas.png`. To try the player without one of your own, copy both files from the [test figure](https://github.com/Myriad-You/charamove-player/tree/main/src/fixtures/test-figure) into `public/figure/`. The page needs a `<canvas>` with a size set in CSS.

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

// Turn the head and smile. The figure eases into it.
player.set({ headYaw: 0.4, lipCurve: 0.6 })
```

The [guide](https://github.com/Myriad-You/charamove-player/blob/main/docs/guide.md) (in Chinese) covers every entry, option and error code, and what to know about workers and content security policies.

## Related

[Charamove Performance](https://github.com/Myriad-You/charamove-performance) is built on this player. It adds speech from text, singing, reactions to touch, and idle behaviour. Use the player alone when your own code sets every movement.

## Documentation

- [Guide](https://github.com/Myriad-You/charamove-player/blob/main/docs/guide.md) (Chinese)
- [Development](https://github.com/Myriad-You/charamove-player/blob/main/docs/development.md) (Chinese): native versions, the editing and export programs, comparison between versions, and releases
- [Figure format](https://github.com/Myriad-You/charamove-player/blob/main/docs/format.md), [edit records](https://github.com/Myriad-You/charamove-player/blob/main/docs/edit-record.md) and [export to game engines](https://github.com/Myriad-You/charamove-player/blob/main/docs/engine-export.md)
- [Light](https://github.com/Myriad-You/charamove-player/blob/main/docs/light.md)

## Develop

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
```

Bug reports and ideas are welcome as [issues](https://github.com/Myriad-You/charamove-player/issues). For a bug, include your browser or system version and the steps.

## Licence

[MIT](https://github.com/Myriad-You/charamove-player/blob/main/LICENSE). Work by others that this project includes or follows is listed in [NOTICE](https://github.com/Myriad-You/charamove-player/blob/main/NOTICE).

The licence covers the code. The name Charamove Player and the logos in `docs/brand/` are not part of it.
