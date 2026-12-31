#!/bin/sh
# Builds the native library into the package for this machine's system (Runtime/Libraries/) and packs the test figure into the
# demo (Samples~/Demo/Test.chara):
#   engines/unity/Tools~/stage.sh [--universal]
# --universal (macOS): for both Apple silicon and Intel, with the Rust targets aarch64-apple-darwin and x86_64-apple-darwin.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
native="$here/../native"
# From its own folder, for its rust-toolchain.toml.
cd "$native"
if [ "${1:-}" = --universal ]; then
  for target in aarch64-apple-darwin x86_64-apple-darwin; do cargo build --locked --release --target "$target"; done
  mkdir -p target/release
  lipo -create -output target/release/libcharamove_player.dylib \
    target/aarch64-apple-darwin/release/libcharamove_player.dylib target/x86_64-apple-darwin/release/libcharamove_player.dylib
else
  cargo build --locked --release
fi
staged=
if [ -f target/release/libcharamove_player.dylib ]; then
  cp target/release/libcharamove_player.dylib "$here/Runtime/Libraries/macOS/"
  staged=macOS
fi
if [ -f target/release/charamove_player.dll ]; then
  cp target/release/charamove_player.dll "$here/Runtime/Libraries/Windows/"
  staged=Windows
fi
if [ -z "$staged" ]; then echo "no library for macOS or Windows was built" >&2; exit 1; fi
cp "$here/../../LICENSE" "$here/LICENSE.md"
cp "$here/../../NOTICE" "$here/NOTICE.md"
rm -f "$here/Samples~/Demo/Test.chara"
if command -v zip >/dev/null; then
  (cd "$here/../../src/fixtures/test-figure" && zip -q -X "$here/Samples~/Demo/Test.chara" manifest.json atlas.png)
else
  echo "no zip here: the demo has no figure of its own" >&2
fi
echo "staged for $staged: $here"
