# vNext 播放器用法

给要把 vNext 角色放上页面或做成片子的人看。包里有什么、怎么打包，见 [vnext-format.md](vnext-format.md)。

它和 [guide.md](guide.md) 里的 `FigurePlayer` 是两个播放器：包格式不同，姿势的写法也不同。它还在开发，名字和形状随时会改，
也还没有 npm 入口：要检出这个仓库，从源码路径引用，由会读 TypeScript 的打包工具打进页面。

| 从哪里引 | 有什么 |
| --- | --- |
| `src/vnext/index.ts` | 播放器、读包、姿势 |
| `src/vnext/head.ts` | 分层画的头（脸会动）。引了它，页面才会带上 `FigurePlayer` 那一套代码 |

要准备的文件：

- 手：仓库里的 `assets/vnext-hand/`，原样放到网站上。
- 角色和它的头：用 `scripts/vnext-pack.ts` 打包（[vnext-format.md §7](vnext-format.md)）。仓库里没有现成的角色。
  放到网上时加 `--webp 90`，图只有 PNG 的四分之一左右，肉眼看不出差别；写片用 PNG 或 `--webp 100`，不损画质。
  打头包要读角色包的 PNG 图集，所以先打一份不带 `--webp` 的角色包给它对位置。
  `.bin` 和 `.json` 最好事先用 brotli 最高一档压好再发，能小到三分之一以下；`.bin` 只用 gzip 还剩三分之二左右。

只想看看包，不写页面：`tsx scripts/vnext-preview.ts <放包的目录>`，打开的页面有滑条。

## 最小例子

画布要先用 CSS 定好大小。`resize()` 只改画布的像素数，不改它在页面上占多大；不定的话，高分屏上每调一次画布就大一倍。

```html
<canvas id="figure" style="width: 400px; height: 700px"></canvas>
```

```ts
import { loadVnextHead } from './src/vnext/head'
import { loadVnextFigure, loadVnextHand, VnextPlayer } from './src/vnext/index'

const [figure, hand, head] = await Promise.all([
  loadVnextFigure('/figures/one/figure.json'),
  loadVnextHand('/hand/hand.json'), // 所有角色共用一只手，读一次就够
  loadVnextHead('/figures/one/head/head.json'),
])

const canvas = document.querySelector<HTMLCanvasElement>('#figure')!
const player = new VnextPlayer(canvas, figure, hand)
player.resize(canvas.clientWidth, canvas.clientHeight, devicePixelRatio)
await player.setHead(head)

let last = performance.now()
let frame = requestAnimationFrame(function draw(now) {
  player.tick((now - last) / 1000)
  last = now
  frame = requestAnimationFrame(draw)
})

player.set({ yaw: 10, head: { yaw: 15 } })
player.setFace({ jaw: 0.4 })

// 不用的时候
export function close() {
  cancelAnimationFrame(frame)
  player.dispose()
}
```

页面自己管时钟：每个动画帧调一次 `tick(秒数)`，不调就不动。画布在页面上的大小或屏幕的像素比变了，
再调一次 `resize()`。画布上没有角色的地方是透明的，颜色已预乘。

## 接口

### 播放器

| 方法 | 做什么 |
| --- | --- |
| `new VnextPlayer(canvas, figure, hand, { samples, cloth })` | `samples` 是每个像素横竖各取几个样，1 到 4，默认 2。1 省显卡，边缘会有锯齿。`cloth: true` 让裙子、袖子和敞开的外衣按布料摆动，不写就跟着身体走。外衣还要包里有 `hems`，见格式说明 §3.5。还在试，费不少处理器 |
| `resize(宽, 高, devicePixelRatio)` | 宽高是 CSS 像素。它设画布的 `width` 和 `height`，页面不要自己改这两个 |
| `setView({ x, y, scale } \| null)` | 看哪里：画布正中对着哪一点，原画的一个像素占几个 CSS 像素。`y` 从原画顶边往下数，`x` 是原画的横坐标加 `figure.manifest.drawing.offsetX`，人的正中是 `drawing.center[0]`。`null` 是垂着手的整个人刚好放下，手举高或张开可能出画 |
| `tick(秒数)` | 往前走并画一帧。间隔超过 0.25 秒按 0.25 秒算 |
| `set(姿势的一部分, { immediate })` | 要一个姿势，会缓过去；`immediate` 是下一帧就到。没写的值不变 |
| `get()` | 要的是什么姿势，不是眼前画着的 |
| `setBreathing(开关)` | 是否自己呼吸，默认开。关了以后按 `set({ breath })` |
| `setHead(head \| null)` | 换上分层画的头，或摘掉。连着要几个，算最后那个 |
| `setFace(脸的一部分, { immediate })` | 动脸。没有分层画的头时什么也不做，也不会记着：换了头要重新给 |
| `replaceFigure(figure)` | 换人，姿势不变，立刻画出来。新的画不了就抛错，旧的留着。头会摘掉，要给新角色再调一次 `setHead()` |
| `drawPose(姿势, 秒数, { cut, face })` | 照给的姿势画一帧，不缓动，写片用，见下 |
| `getPose()` | 最后画的那一帧，是能存成 JSON 的数据；还没画过是 `null` |
| `renderPose(帧)` | 把存下的一帧再画出来。松着的东西对不上，或不是同一个分层画的头，返回 `false`，什么也不变。别的角色不保证都认得出，存的时候记下是谁的 |
| `dispose()` | 放掉显卡上的东西。`figure` 和 `hand` 还能给别的播放器用 |

### 读包和姿势

| 函数 | 做什么 |
| --- | --- |
| `loadVnextFigure(url, { signal })`、`loadVnextHand`、`loadVnextHead` | 读 `figure.json`、`hand.json`、`head.json` 和同目录的其他文件（头的侧面可以放在下一层文件夹），只有头的图集要到 `setHead()` 才去取。`signal` 用来中途取消，管不到那张图集 |
| `closeVnext(figure 或 hand)` | 放掉它的图。先 `dispose()` 所有用着它的播放器 |
| `standingPose()` | 照原画站着、两手垂下的姿势 |
| `patchPose(姿势, 一部分)` | 改几个值，得到新的姿势 |
| `blendVnextPoses(a, b, 0…1)` | 两个姿势之间 |
| `VNEXT_HAND_SHAPES` | 现成的手形：`relaxed`、`soft`、`open`、`fist`，抄一份填进 `left.fingers` 或 `right.fingers`：`VNEXT_HAND_SHAPES.fist.map(f => [...f])` |

## 姿势

全是普通数字，角度用度。左右都是**看画的人**的左右，不是角色自己的。每个值的细节写在 `src/vnext/pose.ts`。

| 值 | 意思 |
| --- | --- |
| `turn` | 整个人连脚一起转，正数朝画面右边 |
| `yaw`、`side`、`forward` | 上身转（正数朝画面右边）、侧倾（正数朝画面**左**边）、前倾 |
| `head: { yaw, nod, roll }` | 头在上身之上再转（正数朝右）、低头（正数）、歪头（正数朝**左**） |
| `left`、`right` | 两只手臂：`elbow` 肘在肩的哪个方向，`forearm` 小臂的转法，`twist` 手绕小臂转，`wrist` 手腕，`fingers` 手指 |
| `hip`、`leftFoot`、`rightFoot` | 胯和脚。脚放哪儿就在哪儿，膝盖自己弯。没有腿的角色写了也没用 |
| `breath` | 0 呼完，1 吸满 |
| `wind` | 吹动松着的东西，大约 −1 到 1 |
| `blood` | 血迹露出多少，0 到 1；包里没有就没用 |

- 抬手的写法可以从这个起步：`left: { elbow: [0.55, 0.75, -0.35], forearm: [28, 0, -3], twist: 0 }`。
- 分层画的头左右最多约 30°（包里没有转头数据时 11°），上下 11°，侧歪 24°。算的是最后看到的角度：整个人、胯、上身和头的加在一起。
  整个人已经转了 30°，头就不会再转了。超过了头停在那里，身体照常转。
- 上身和整个人合起来转过约 45° 以后，露出来的地方原画没有画，不要用。
- 播放器不挡穿插：一条腿穿过另一条、脚踩进地里，都照画。

脸的值和 `FigurePlayer` 相同，名字和范围见 [driver.json](driver.json)，意思见 `src/motion/driver.ts`，只是没有管头和身体的那些，
那些归姿势。眨眼（`autoBlink`）和发丝的微风（`hairWind`）
默认自己动，不要就设成 `false`；`physics` 设成 `false`，头发就完全不晃，
姿势的 `wind` 也吹不动它。

## 写片

片子的每一帧由宿主写，用 `drawPose`，不用 `set` 和 `tick`：

```ts
for (let i = 0; i < frames; i++) {
  player.drawPose(poseAt(i / fps), 1 / fps, { cut: i === 0, face: faceAt(i / fps) })
  await save(canvas) // 趁画完马上取，等到下一个动画帧画布可能已经清空
}
```

- 第一帧和每次切镜头写 `cut: true`：头发和松着的东西从静止开始，不带上一个镜头的晃动。这一帧比别的帧慢。
- `face` 也不缓动，但下巴和头发还有一点自己的弹性，对口型时嘴会稍微跟在后面。
- 头发里的微风和眨眼按播放器自己的时钟走，同一段写两遍会不一样。要每遍都一样，每帧的 `face` 里写上
  `autoBlink: false, hairWind: false`，眨眼自己用 `lidL`、`lidR` 写，风用姿势的 `wind` 写。
- `drawPose` 不自己呼吸，要呼吸就写 `breath`。
- 眼泪（`eyeCry`）和首饰闪光也按时钟走，不由 `face` 逐帧定。
- 帧率不同，松着的东西会差几个像素以内。

## 存一帧

`getPose()` 给出的数据包括姿势、松着的东西晃到了哪里、头和脸的样子。在同一个角色、同样的画布大小和视野下，`renderPose()` 画回来看不出差别，
只少了首饰上的闪光，它只在现场播放时有。开了 `cloth` 时例外：袖子、外衣和缝在衣服上的小件没有存，画回来是它们眼前的样子，和原来那一帧会有出入。`JSON.stringify` 可以直接存，带分层画的头时一帧约 150 KB。

接着 `tick()` 时，身体从那一帧往 `set()` 最后要的姿势走，呼吸回到播放器自己的节拍，脸和头发接的是画这一帧之前的样子。

## 出错和丢上下文

| 什么时候 | 会怎样 |
| --- | --- |
| 浏览器没有 WebGL2 | `new VnextPlayer` 抛 `FigureError`，代码是 `anime25dWebglFailed` |
| 包写错了 | `load…` 抛 `VnextPackageError`，`field` 说是哪一项。头里那份播放文档写错时是 `FigureError` |
| 角色要的手比给的大，多半是配另一只手打的包 | `new VnextPlayer`、`replaceFigure` 抛 `VnextPackageError`。大小相同的另一只手查不出来 |
| 显卡放不下，比如图集太大 | `new VnextPlayer`、`replaceFigure` 抛 `FigureError`，代码是 `anime25dPlaybackFailed` |
| 姿势里有不是数字的值，手指缺了，或肘和肩在同一点 | `set`、`drawPose`、`renderPose` 抛 `VnextPackageError`。整条手臂没写是 `TypeError` |
| 文件取不到 | `load…` 抛普通的 `Error`，写着路径和状态码。头的图集取不到，是 `setHead()` 抛错 |
| 显卡上下文丢了 | 什么都不用做，回来以后自己重画。只是头丢了，这段时间先画角色自带的头。头的图集再也读不出来时就一直这样，控制台有一条警告 |

## 一页放几个

- 一个播放器占一个 WebGL 上下文，带分层画的头再占一个。浏览器一页能开的有限（WebKit 是 16 个），换人用 `replaceFigure()`，不要每次新建播放器。
- `figure` 和 `hand` 可以同时给几个播放器用。
- 看不见的角色不要 `tick`，它就不花时间。

## 快慢

2026-12-29 在一台同时忙着别的事的 Apple M4 上，用桌面 Chromium 量的，四个带分层头的角色，每帧全身都在动：

- 800×960 和 1080×1920 全身都是 60 帧。
- 1080×1920 时页面每帧再多用 3 毫秒处理器，三个仍是 60 帧，后发占得很大的一个掉到 53 到 60 帧。
- 手机没有量过。

觉得慢，先把 `samples` 降到 1，再把 `resize()` 的 `devicePixelRatio` 封顶到 2。
