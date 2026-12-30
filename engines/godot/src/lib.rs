//! A figure in Godot 4 (docs/engine-export.md §6, §8): the `CharamoveFigure` node draws a figure package live
//! with what the native core (`charamove_player::FigureCore`) computes each frame, and plays a small idle over
//! what the game sets.

use godot::prelude::*;

mod figure;
pub mod idle;
mod shaders;

struct CharamoveFigureExtension;

#[gdextension]
unsafe impl ExtensionLibrary for CharamoveFigureExtension {}
