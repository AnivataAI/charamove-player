# Charamove Player for Unity

> **Not yet run in Unity.** The package is written and its declarations are checked against the C header, but its C# has
> not been compiled and no figure has been drawn with it.

A Unity package with one component, `CharamoveFigure`, which draws a Charamove figure live. The figure is computed each
frame by the player's native core through its C interface (`engines/native/`), and drawn into a picture of its own: the
irides are clipped, the layers blended and the figure faded there, in gamma space as the player does it, whatever the
project's colour space is. The scene then shows that picture as one thing.

Unity 2022.3 or later, the built-in render pipeline or URP, on macOS and 64-bit Windows, in the editor and in built games.

## Building

The native library is not in the repository. On macOS, or on Windows from Git Bash:

```sh
engines/unity/Tools~/stage.sh
```

builds it (Rust from `engines/native/rust-toolchain.toml`) into `Runtime/Libraries/` and packs the test figure for the
demo. It builds for the machine it runs on; on macOS `--universal` builds for both Apple silicon and Intel. A game for both
systems needs both libraries: run it on each and put the two files into one copy of the package, each beside its `.meta`
(Unity may delete the `.meta` of a library that is not there; the repository has it).

Then, in Unity's Package Manager, *Add package from disk…* and choose `engines/unity/package.json`.

## Using it

Put a `.chara` file into the project's `Assets` and drag it into the scene. Its inspector has every parameter with its range,
and the switches. A folder with `manifest.json` and `atlas.png`, or an export bundle, becomes a `.chara` with *Charamove →
Make a .chara of This Folder* in the folder's context menu.

```csharp
using Charamove;

var figure = GetComponent<CharamoveFigure>();
figure.SetParameter("headYaw", 0.4f);   // where she goes: she eases there
figure.SetParameter("lipCurve", 0.6f);
figure.SetSwitch("followPointer", true);
figure.SetPointer(figure.ToCanvas(world));
```

- The names are `docs/driver.json`'s (`parameters.json` in an export bundle), the same as in the other players and plugins.
  `FigureParameters.Numbers` and `.Switches` list them.
- She blinks, breathes and sways by herself: `autoBlink`, `breathing` and `idleSway` turn that off.
- `Playing` off, she moves only by `Advance(seconds)`.
- `Package` is the figure drawn. Another set in its place is a change of clothes: she goes on from where she is.
- `FigureAsset.FromFile(path)` and `FigureAsset.Of(manifest, atlasPng)` read a figure while the game runs. Reading can
  take seconds, on the thread that asks.
- A figure lies before or behind another whole, by its *Sorting Layer* and *Order in Layer* or its distance, as sprites do.
- `Resolution` is the size of her picture times her canvas's. Raise it where she is shown large; lower it to save memory: a
  picture and its mask take about 9 bytes a pixel.
- In the UI: a `RawImage` with `figure.Texture` as its texture, set once she has drawn a frame, and a material with the shader
  `Charamove/Figure UI`. Turn her `MeshRenderer` off if she is to be seen only there.

## What it does not do

- What no frame of the core carries (`docs/engine-support.json`): light, running tears, the thinking sticker, layers cut to
  others. She warns once when a figure shows one, and `Missing` names them. Gesture arms with a model, which turn in depth
  in the web player, are raised flat, as drawn, and `handWaveRateL`/`R` and `handWaveReachL`/`R` (how fast and how far
  those wave) move nothing.
- HDRP, WebGL, consoles, Android and iOS.
- Animation clips cannot key her parameters; set them from a script.

In a linear project her own layers blend in gamma space, as drawn, but her soft edges meet the scene in linear light, as
everything there does: they look slightly lighter or darker than on a web page.

## Checking it

`engines/native/tests/unity.rs` holds `Runtime/Native.cs` to the C header: every struct, constant and function, by name, order
and type. CI runs it with the C interface's own tests.
