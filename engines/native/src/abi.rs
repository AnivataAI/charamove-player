//! What crosses the interface: include/charamove_player.h's types and numbers, one for one (the C program in tests/
//! reads each of them through the header and is held to what the core says).

use std::ffi::c_char;

/// `CHARAMOVE_ABI_VERSION`.
pub const ABI_VERSION: u32 = 1;

pub type Status = i32;
pub const OK: Status = 0;
pub const INVALID_ARGUMENT: Status = 1;
pub const BAD_PACKAGE: Status = 2;
pub const BROKEN: Status = 3;

#[repr(C)]
pub struct Number {
    pub name: *const c_char,
    pub rest: f32,
    pub min: f32,
    pub max: f32,
    pub unsupported: u32,
}

#[repr(C)]
pub struct Switch {
    pub name: *const c_char,
    pub rest: u32,
    pub reserved: u32,
}

#[repr(C)]
pub struct Layer {
    pub name: *const c_char,
    pub role: *const c_char,
    pub side: i32,
    pub first_vertex: u32,
    pub vertex_count: u32,
    pub first_index: u32,
    pub index_count: u32,
    pub atlas: [f32; 4],
    pub reserved: u32,
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct NeckFade {
    pub layer: i32,
    pub fade_start: f32,
    pub fade_end: f32,
    pub left: f32,
    pub right: f32,
    pub atlas: [f32; 4],
    pub columns: [[f32; 2]; 16],
}

#[repr(C)]
#[derive(Clone, Copy)]
pub struct CryingEye {
    pub layer: i32,
    pub atlas: [f32; 4],
}

#[repr(C)]
pub struct Layout {
    pub atlas: *const u8,
    pub uvs: *const f32,
    pub indices: *const u32,
    pub layers: *const Layer,
    pub star: *const u8,
    pub atlas_width: u32,
    pub atlas_height: u32,
    pub vertex_count: u32,
    pub index_count: u32,
    pub layer_count: u32,
    pub star_size: u32,
    pub canvas_width: f32,
    pub canvas_height: f32,
    pub bottom_fade: f32,
    pub neck: NeckFade,
    pub crying: [CryingEye; 2],
}

#[repr(C)]
pub struct MaskDraw {
    pub layer: u32,
    pub channel: u32,
    pub first_index: u32,
    pub index_count: u32,
    pub weight: f32,
}

#[repr(C)]
#[derive(Default)]
pub struct Draw {
    pub layer: u32,
    pub kind: u32,
    pub first_index: u32,
    pub index_count: u32,
    pub opacity: f32,
    pub tint: [f32; 3],
    pub clip: u32,
    pub crown_start: f32,
    pub crown_end: f32,
    pub crown_atlas_y: f32,
    pub crown_atlas_height: f32,
    pub by_face: u32,
    pub painted: f32,
    pub neck_fade: u32,
}

#[repr(C)]
pub struct Glint {
    pub layer: u32,
    pub after: u32,
    pub corners: [[f32; 2]; 4],
    pub tint: [f32; 3],
    pub opacity: f32,
}

#[repr(C)]
pub struct Patch {
    pub pixels: *const u8,
    pub x: u32,
    pub y: u32,
    pub width: u32,
    pub height: u32,
}

#[repr(C)]
pub struct Frame {
    pub positions: *const f32,
    pub masks: *const MaskDraw,
    pub draws: *const Draw,
    pub glints: *const Glint,
    pub patch: Patch,
    pub vertex_count: u32,
    pub mask_count: u32,
    pub draw_count: u32,
    pub glint_count: u32,
    pub missing: u32,
    pub cry_time: f32,
    pub cry: f32,
    pub reserved: u32,
    pub time: f64,
}
