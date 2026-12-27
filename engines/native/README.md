# Charamove Player from C

The player's native core (`rust/`, `FigureCore`, docs/engine-export.md §8) as a shared library with a C interface: a
figure package read, moved by its parameters and computed frame by frame, for a host that draws it with its own meshes
and shaders. It is what a game engine's plugin wraps, and belongs to no engine: anything that can call C can use it.

The interface is one header, [`include/charamove_player.h`](include/charamove_player.h). It says what each call does,
which pointers hold for how long, what may be done from which thread and how errors come back; how a frame is drawn is
in docs/engine-export.md §8.

## Building

```sh
cd engines/native
cargo build --locked --release
```

(Rust from `rust-toolchain.toml`) makes `target/release/libcharamove_player.dylib` on macOS, `libcharamove_player.so`
on Linux and `charamove_player.dll` with `charamove_player.dll.lib` on Windows. For a system that takes no shared library:
`cargo rustc --locked --release --lib --crate-type staticlib`.

## Checking it

```sh
cargo test --locked --release
```

compiles `tests/host.c`, a host in C that knows only the header, moves two figures at once as a script says (every
number at both ends of its range, every switch, a change of package) and writes down all it is handed; the test asks
`FigureCore` the same in Rust and compares every number bit for bit. The figures are the two drawn for this
repository's tests; `CHARAMOVE_PACKAGES=<package folder>:<package folder>` takes others. It also gives every misuse the
header names, and compiles the header as C++. It needs a C compiler: `cc`, on Windows `clang`, or the one `CC` names.
CI runs it on Linux, macOS and Windows.

## What it does not carry

What the core does not: the modelled gesture arms, light, tears, the thinking sticker and layers cut to others
(docs/engine-support.json). `charamove_unsupported` lists them, and a frame that shows one says so in `missing`.

## License

MIT, as the rest of this repository.
