# Charamove Player 开发说明

原生实现、改包程序、游戏引擎导出，以及开发、对照和发版流程。网页版的用法见[使用指南](guide.md)。

## 原生实现

同一个播放器的原生实现也在本仓库，与 TS 版共用 `contracts/` 与 [docs/format.md](format.md)，行为跟随 TS 版：

| 目录 | 语言与图形接口 | 说明 |
| --- | --- | --- |
| [`rust/`](../rust/README.md) | Rust，wgpu（Vulkan / GLES / Metal） | crate `myriad-figure-player`：读包、舞台 `Stage`（变形、物理、透明度）、驱动接口 `Driving` 与基础驱动 `BasicDriving`、把两者装在一起的 `FigurePlayer`、触摸命中、渲染器。也可以不用驱动，逐子步把驱动值交给 `Stage`。 |
| [`swift/`](../swift/README.md)（清单在仓库根的 `Package.swift`） | Swift，Metal（macOS 26 / iOS 26） | Swift 包 `MyriadFigurePlayer`：读包与校验、舞台 `RigSceneMotion`（变形、物理、材质）、驱动接口 `RigDriving` 与基础驱动 `RigBasicDriving`、把两者装在一起的 `RigFigurePlayer`（也可以不用它，每帧自己给 `RigPhysicalMotion.Input` 与 `RigVisibleMotion.Input`）、画出来的与三维的手势手臂、触摸命中、渲染器 `RigSceneRenderer`。`FigureJSONValue` 是单独的 product，App 可从最底层起共用这一种 JSON 值。 |

三端对照：`pnpm parity run <包目录> <输出目录> scripts/parity-cases.json` 让本播放器（无头 Chromium）、Rust（`rust/examples/render.rs`，先 `cargo build --release --example render`）和 Swift（`swift test --filter rendersAPackageForComparison`）对同一个包、同一组驱动、同一时刻各画一帧，两两按预乘逐通道比，报 max/mean（1/255 单位）、超过 1/255 的像素数、落在轮廓带、半透明处还是内部、内部差异的成团位置，并写出差异热图；`pnpm parity diff <a.png> <b.png>` 比任意两帧。三端都由同一个基础驱动缓动到驱动值：本播放器和 Rust 都经 `FigurePlayer`，Swift 经 `RigFigurePlayer`；基础驱动的驱动值逐子步与 TS 对照（`rust/fixtures/driving-oracle.json`），所以姿态帧的差异来自舞台和绘制，而不是驱动过程。三端都把每一帧画出来，比的是最后一帧，或用例列出的几个时刻。分组的用例在 `scripts/parity-cases-*.json`：手势（`gestures`）、站姿的躯干动作（`standing`）、头身与手臂（`head`）、眼眉嘴与贴纸（`face`）、打光（`light`），合起来用到 `docs/driver.json` 的每个数值；另有途中的变化（`moving`：跟随指针、唱歌、思考贴纸、灯光渐变、待机、连着几次眨眼）、设备像素比（`pixels`）和换包（`swap`，用 `--next <包目录>` 给要换上的包）。后六组画站姿包时加 `--size 1150x1533`。`pnpm variants run <输出目录>` 把仓库里的测试小人穿戴、站立后逐项改动（胸部关掉、缺一层、少一个字段……，见 `scripts/variants.ts`），每种都三端各画几帧比一遍。

原生实现同样只是渲染层：表演、说话、触摸反应与行为排程留在各 App 里。Swift 包用 `.package(url: "https://github.com/Myriad-You/charamove-player.git", …)` 依赖，Rust crate 用 git 依赖；两者在 1.0 之前都不作跨版本承诺。

## 改包程序

[`edit/`](../edit)：Rust crate `myriad-figure-edit`，把「编辑记录」（删掉一件、换色、调前后、改动法、从图片加一件、把画错层的像素划给另一件、挪关节点、换掉一层的图、标出手臂图里哪些像素是衣服的、挪手势停住的位置、给件摆动用的骨头、改头发一缕缕垂在哪、挪抬起或垂下的手臂的肩肘腕、挪头身脸转动依据的定位点、把头上一块在转满时的样子挪位和放缩、改件名）应用到一个形象包上，得出新包。加件、划归属、换图和标袖子用到的图片不放进记录，按内容哈希（PNG 字节的 SHA-256）引用，应用时由宿主一并交给它。各端保存编辑都调这一份，同一张记录在哪里做出来的包都一样；记录的格式与每一步的规则见 [docs/edit-record.md](edit-record.md)，`edit/fixtures/cases.json` 钉住它写出的字节。它只改播放内容和图集像素，不挪图集里已有各层的像素（图集放不下新图时向下加高，各层的比例坐标随之改写）；包的命名（id）由宿主算。

## 游戏引擎导出

[`export/`](../export)：Rust crate `myriad-figure-export`，把一个形象包写成给游戏引擎用的导出包（文件夹或 zip）：原样的包、驱动参数清单（`docs/driver.json`）、可选的序列帧、播放器的许可。各端导出都调这一份；目录结构、`bundle.json` 字段、序列帧索引和各引擎的接法见 [docs/engine-export.md](engine-export.md)。命令行：`cargo run --release --manifest-path export/Cargo.toml -- [--zip] [--frames <目录>] [--name <名字>] [--package-id <id>] <包目录> <输出>`。序列帧由本播放器画出、从画布读回（`recordFigureFrames`，在 `@myriad-you/figure-player/workbench`）：待机呼吸、眨眼、五个口型、几种表情和八个方向的转头；命令行 `pnpm record-frames <包目录> <输出目录> [--software] [--check]` 用无头 Chromium 录（见 docs/engine-export.md §4.1）。`src/fixtures/test-figure/` 是 `scripts/test-figure.ts` 用图形画出的测试形象，CI 用它，不含任何人的美术。引擎插件用的原生核心是 `rust/` 的 `FigureCore`：每帧按驱动参数和时间算出各层顶点、UV、不透明度、绘制顺序和裁剪关系，引擎自己画；它还画不了的部分列在 `docs/engine-support.json`，导出包的 `parameters.json` 里是 `engineCore`（见 docs/engine-export.md §8）。Godot 4 插件在 [`engines/godot/`](../engines/godot)：Rust 写的 GDExtension，一个 `MyriadFigure` 节点读包、把参数作为属性、用 Godot 自己的画布按序画出各层（虹膜由眼白遮罩裁剪），自带眨眼、呼吸和轻微晃动；`engines/godot/stage.sh` 构建并放进示例工程，CI 在 Linux 和 macOS 上构建并用 Godot 4.7.2 跑冒烟测试。

其他引擎走 C 接口：[`engines/native/`](../engines/native) 把同一个核心编成动态库，头文件是 `engines/native/include/charamove_player.h`，用法见 [docs/engine-export.md §8.1](engine-export.md)。改接口时头文件、`src/` 和 `tests/host.c` 要一起改；测试会用系统的 C 编译器编出一个宿主程序，把它读到的每个数和 Rust 核心的逐位比对，CI 在 Linux、macOS、Windows 上都跑。引擎里的帧用 `FigureCore::read_for_frames` 读：带立体手臂的形象改用画出来的平面手臂。

## 开发、契约同步与发布

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build   # 生成 dist/ 下五个入口的 ESM、.d.ts 与 source map
pnpm check-gl --software   # 真 WebGL2 上编译网页播放器的着色器、画每种光（需先 pnpm exec playwright install chromium）
```

- **真 GL 检查**：单元测试用的是不编译着色器的替身 WebGL，着色器编不过（比如用了 GLSL 保留字）只在真 GL 上暴露，而播放器遇到光照、胸像淡出、转圈贴纸的着色器链接失败时会照常画下去、只是不画那一步。`pnpm check-gl`（`scripts/check-gl.ts`）在浏览器的真 WebGL2 上画测试形象：不打光、每个光照预设和一个全开的光（带光照图集）、胸像淡出、转圈贴纸、图集三种取样变体并切回默认；再画一个带建模手臂的形象（`armFigure.test-support.ts`）把两侧手臂举起来。以下情况都算失败：任何着色器编译或程序链接失败；`getError` 不为零；预期的程序没有全部链接过（各取样变体、部件占比、光照、胸像淡出、贴纸，以及手臂的 9 个程序）；某种光或贴纸没让画面有任何变化；某一帧什么都没画，或取样变体那几帧里人物不到完整时的一半；手臂退回平面画法；部件占比图（`renderParts`）盖住的地方和那一帧不一样、三组加起来不是整个人物，或者画完后那一帧没有原样回来；图集在页面上或读图线程里读出的像素和留在 CPU 上的画布不一样，读图线程没有读成，或图集里没有半透明像素。其中像素的差别只有带显卡的 Chromium 才看得出，软件渲染、Firefox、WebKit 的两种画布读出来一样；读法本身由单元测试守着。`--software` 用无头外壳里的 SwiftShader（CI 这样跑），不加时 Chromium 用完整浏览器的新无头模式、走本机 GPU（打印的渲染器名可核对）。`--engine firefox|webkit` 换引擎，`--headed` 开窗口画（Linux CI 上 Firefox 无头没有 WebGL，在 xvfb 里这样跑）。

- **源码目录**：三端用同一套文件夹名，TypeScript 在 `src/`、Rust 在 `rust/src/`、Swift 在 `swift/Sources/MyriadFigurePlayer/`（首字母大写）。新文件放进对应的夹子。Rust 的新模块还要在 `rust/src/lib.rs` 加一条带 `#[path]` 的声明（`arm3d/` 里的在 `arm3d/mod.rs` 声明，`stage` 的两个子模块在 `stage/stage.rs` 声明）。测试：TypeScript 的和被测文件放在一起，Rust 的在 `rust/src/tests/`、`rust/src/arm3d/tests.rs`，或写在模块文件里，Swift 的在 `swift/Tests/`；几端共用的用例在 `src/fixtures/` 和 `rust/fixtures/`。

  | 文件夹 | 内容 |
  | --- | --- |
  | `package` | 读包：版本、校验、数据类型、图层语义（TypeScript 的 `package/manifest` 是清单的契约与校验） |
  | `bind` | 载入时做一次的准备：读图集像素、把包编成能画的图层（TypeScript、Swift） |
  | `mesh` | 图层与衣服的网格 |
  | `head` | 转头、头壳、关键形、姿势修正 |
  | `face` | 眼、眉、嘴、表情图形、贴纸脸 |
  | `hair` | 头发 |
  | `clothes` | 衣服与饰物、拆件、部件摆动 |
  | `body` | 躯干、骨架、站姿、胸 |
  | `skin` | 动起来才露出来的皮肤与接缝 |
  | `arms` | 平面的手臂与手势 |
  | `arm3d` | 建模的手势臂 |
  | `motion` | 驱动、眨眼、待机晃动、惯性、动作幅度 |
  | `stage` | 每一帧怎么拼起来、换包 |
  | `pose` | 存帧：姿势数据、PNG 与序列帧 |
  | `light` | 灯光 |
  | `render` | 绘制、着色器、图集取样 |
  | `player` | 自己走动的播放器、帧时钟、触摸命中、逐帧数值 |
  | `edit` | 编辑与调姿势用（TypeScript、Swift） |
  | `performance`、`voice` | 表演词表、按声音动嘴（只有 TypeScript） |

- **打包与发版**：`package.json` 顶层 `exports` 指向 `src/` 以支持从 Git 直接消费源码；`publishConfig.exports` 会在打包发布时切换为 `dist/`，因此必须使用 `pnpm pack` / `pnpm publish`（`npm pack` 不会替换 `exports`）。`.github/workflows/release.yml` 在推送版本 tag（`v*.*.*`）时执行校验与 npm OIDC 可信发布（带 provenance）；若 `package.json` 含 `private: true`、版本仍为 `0.0.0`、tag 与版本不一致或提交不在 `main` 上，会在构建前中止。发布前还要求被标的提交推上 `main` 时那次 CI 已经跑完、最新一轮的每一项（含 rust、swift、swift-debug）都通过（`scripts/check-release-ci.sh`）；找不到那次 CI、还在跑或有一项没过都会中止并写明原因，CI 补绿（取消的任务用 `gh run rerun <id> --failed` 重跑）后重跑发布流水线即可。
- **第三方许可打包说明**：每个编译产物 JS 头部均保留 `/*! ... */` 第三方署名注释，[LICENSE](../LICENSE) 末尾附有第三方 MIT 全文，[NOTICE](../NOTICE) 列出源码归属。webpack（terser）压缩会提取至 `*.LICENSE.txt`；Vite 8 默认剥离许可注释，请开启 `build.license: true` 以生成包含本包及第三方完整许可的 `.vite/license.md`。
- **共享契约副本**：`contracts/merope_rig_contract.json`、`contracts/merope_performance_contract.json` 与 `contracts/figure_package_conformance.json` 是 [Myriad-You/myriad-core](https://github.com/Myriad-You/myriad-core) 对应契约与一致性文件的逐字节副本，**禁止直接手改**。副本来源提交记录在 `contracts/core-revision`，由 `src/performance/vocabulary.contract.test.ts` 与 CI 脚本 `scripts/check-contract-copies.sh` 逐字校验。
- **驱动参数清单**：`docs/driver.json` 列出每个驱动字段的静止值、范围和版本 1 的旧名，给其他语言的宿主（引擎插件、原生播放器）读。它由 `driverManifest()` 写出，`src/motion/driverManifest.test.ts` 校验两者一致（`DRIVER_MANIFEST_UPDATE=1 pnpm test` 重写），Rust 端 `rust/src/tests/tests.rs`、Swift 端 `swift/Tests/MyriadFigurePlayerTests/PlayerTests.swift` 双向校验各自旧名表：每个键的静止值和范围与它一致，它里的每个数值也都是各自的一个键。它是各端参数范围的唯一清单，游戏引擎导出包里的 `parameters.json` 就是它，末尾加上原生核心还不支持的部分（`engineCore`，来自 `docs/engine-support.json`）。JS 宿主可用 `@myriad-you/figure-player/driver.json` 取到它。
