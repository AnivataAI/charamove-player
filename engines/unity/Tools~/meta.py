#!/usr/bin/env python3
"""Writes the .meta file of every file and folder of the package that has none: Unity ignores an asset without one in a
package it may not write to. The id is made from the path, so a file keeps it: do not run it over a file that was renamed
(rename its .meta with it instead)."""

import hashlib
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
PACKAGE = "com.myriad-you.charamove-player"
# Not in the repository: stage.sh puts them there.
STAGED = ["LICENSE.md", "NOTICE.md", "Runtime/Libraries/macOS/libcharamove_player.dylib", "Runtime/Libraries/Windows/charamove_player.dll"]

TAIL = "  externalObjects: {}\n  userData: \n  assetBundleName: \n  assetBundleVariant: \n"
IMPORTERS = {
    ".cs": "MonoImporter:\n  externalObjects: {}\n  serializedVersion: 2\n  defaultReferences: []\n  executionOrder: 0\n  icon: {instanceID: 0}\n"
    "  userData: \n  assetBundleName: \n  assetBundleVariant: \n",
    ".asmdef": "AssemblyDefinitionImporter:\n" + TAIL,
    ".shader": "ShaderImporter:\n  externalObjects: {}\n  defaultTextures: []\n  nonModifiableTextures: []\n  preprocessorOverride: 0\n"
    "  userData: \n  assetBundleName: \n  assetBundleVariant: \n",
    ".cginc": "ShaderIncludeImporter:\n" + TAIL,
    ".md": "TextScriptImporter:\n" + TAIL,
    ".json": "PackageManifestImporter:\n" + TAIL,
}


def library(system: str, standalone: str, cpu: str) -> str:
    """A native library for the editor on `system` and for its built games."""
    return f"""PluginImporter:
  externalObjects: {{}}
  serializedVersion: 2
  iconMap: {{}}
  executionOrder: {{}}
  defineConstraints: []
  isPreloaded: 0
  isOverridable: 0
  isExplicitlyReferenced: 0
  validateReferences: 1
  platformData:
  - first:
      Any: 
    second:
      enabled: 0
      settings: {{}}
  - first:
      Editor: Editor
    second:
      enabled: 1
      settings:
        CPU: {cpu}
        DefaultValueInitialized: true
        OS: {system}
  - first:
      Standalone: {standalone}
    second:
      enabled: 1
      settings:
        CPU: {cpu}
  userData: 
  assetBundleName: 
  assetBundleVariant: 
"""


def importer(path: str, folder: bool) -> str:
    if folder:
        return "folderAsset: yes\nDefaultImporter:\n" + TAIL
    if path.endswith(".dylib"):
        return library("OSX", "OSXUniversal", "AnyCPU")
    if path.endswith(".dll"):
        return library("Windows", "Win64", "x86_64")
    return IMPORTERS[Path(path).suffix]


def main() -> None:
    # What ends in ~ Unity does not import.
    found = [p for p in HERE.rglob("*") if p.suffix != ".meta" and not any(part.endswith("~") or part.startswith(".") for part in p.relative_to(HERE).parts)]
    paths = {p.relative_to(HERE).as_posix(): p.is_dir() for p in found} | dict.fromkeys(STAGED, False)
    for path, folder in sorted(paths.items()):
        meta = HERE / (path + ".meta")
        if meta.exists():
            continue
        guid = hashlib.md5(f"{PACKAGE}/{path}".encode()).hexdigest()
        meta.write_text(f"fileFormatVersion: 2\nguid: {guid}\n{importer(path, folder)}")
        print(path)


if __name__ == "__main__":
    main()
