//! A figure as the interface holds it: the core, and what it gives laid out flat for C, kept here so that the pointers
//! handed out stay good (each `Vec` is changed only by the calls the header says end them).

use std::ffi::{CString, c_char};

use myriad_figure_player::frame::{ByFace, Channel, Clip, DrawKind, FigureCore, Frame, UNSUPPORTED, UNSUPPORTED_NUMBERS};
use myriad_figure_player::{RigError, Side};

use crate::abi;

pub struct Figure {
    core: FigureCore,
    /// A fault happened inside a call on it: it may be half changed, and is not called again.
    pub broken: bool,
    layers: Layers,
    frame: Option<Frame>,
    masks: Vec<abi::MaskDraw>,
    draws: Vec<abi::Draw>,
    glints: Vec<abi::Glint>,
}

// A figure may be used from any thread, one at a time (the header's Threads): the core may, and the pointers in the
// lists are into the figure's own memory.
const _: () = {
    const fn sent<T: Send>() {}
    sent::<FigureCore>();
    sent::<Frame>();
};

/// The layers, and the names they point to.
struct Layers {
    list: Vec<abi::Layer>,
    _names: Vec<CString>,
}

/// Text ended by a zero byte, for C; one within it (a package's text can hold it) would end it early, and is left out.
pub fn c_text(text: &str) -> CString {
    CString::new(text.replace('\0', "")).expect("no zero byte is left")
}

fn count(n: usize) -> u32 {
    u32::try_from(n).expect("a figure has fewer than 2^32 of anything")
}

impl Layers {
    fn of(core: &FigureCore) -> Layers {
        let mut names = Vec::new();
        // (A `CString`'s bytes stay where they are as the list of them grows.)
        let mut kept = |text: &str| -> *const c_char {
            names.push(c_text(text));
            names.last().expect("just put in").as_ptr()
        };
        let list = core
            .layout()
            .layers
            .iter()
            .map(|l| {
                let vertices = l.vertices.clone().unwrap_or(0..0);
                abi::Layer {
                    name: kept(&l.name),
                    role: kept(&l.role),
                    side: match l.side {
                        None => 0,
                        Some(Side::Left) => 1,
                        Some(Side::Right) => 2,
                    },
                    first_vertex: count(vertices.start),
                    vertex_count: count(vertices.len()),
                    first_index: l.triangles.start,
                    index_count: l.triangles.end - l.triangles.start,
                    atlas: l.atlas,
                    reserved: 0,
                }
            })
            .collect();
        Layers { list, _names: names }
    }
}

impl Figure {
    pub fn read(manifest: &[u8], atlas_png: &[u8], seed: u64) -> Result<Figure, RigError> {
        let core = FigureCore::read_seeded(manifest, atlas_png, seed)?;
        let layers = Layers::of(&core);
        Ok(Figure { core, broken: false, layers, frame: None, masks: Vec::new(), draws: Vec::new(), glints: Vec::new() })
    }

    pub fn core(&mut self) -> &mut FigureCore {
        &mut self.core
    }

    pub fn replace(&mut self, manifest: &[u8], atlas_png: &[u8]) -> Result<(), RigError> {
        self.core.replace(manifest, atlas_png)?;
        self.layers = Layers::of(&self.core);
        self.frame = None;
        self.masks.clear();
        self.draws.clear();
        self.glints.clear();
        Ok(())
    }

    pub fn layout(&self) -> abi::Layout {
        let layout = self.core.layout();
        let neck = layout.neck.as_ref().map_or(abi::NeckFade { layer: -1, fade_start: 0.0, fade_end: 0.0, left: 0.0, right: 0.0, atlas: [0.0; 4], columns: [[0.0; 2]; 16] }, |n| {
            abi::NeckFade { layer: index(n.layer), fade_start: n.fade_start, fade_end: n.fade_end, left: n.left, right: n.right, atlas: n.atlas, columns: n.columns }
        });
        abi::Layout {
            atlas: layout.atlas.as_ptr(),
            uvs: layout.uvs.as_ptr().cast(),
            indices: layout.indices.as_ptr(),
            layers: self.layers.list.as_ptr(),
            star: layout.star.as_ptr(),
            atlas_width: layout.atlas_width,
            atlas_height: layout.atlas_height,
            vertex_count: count(layout.uvs.len()),
            index_count: count(layout.indices.len()),
            layer_count: count(self.layers.list.len()),
            star_size: layout.star_size,
            canvas_width: layout.canvas[0],
            canvas_height: layout.canvas[1],
            bottom_fade: layout.bottom_fade.unwrap_or(0.0),
            neck,
            crying: layout.crying.map(|eye| eye.map_or(abi::CryingEye { layer: -1, atlas: [0.0; 4] }, |(layer, atlas)| abi::CryingEye { layer: index(layer), atlas })),
        }
    }

    pub fn step(&mut self, seconds: f64) -> abi::Frame {
        let frame = self.frame.insert(self.core.step(seconds));
        self.masks.clear();
        // (A draw of several runs of triangles is as many draws, one after the other.)
        self.masks.extend(frame.masks.iter().flat_map(|m| {
            m.triangles.iter().map(|run| abi::MaskDraw {
                layer: count(m.layer),
                channel: match m.channel {
                    Channel::LeftEye => 0,
                    Channel::RightEye => 1,
                    Channel::FaceSilhouette => 2,
                    Channel::FaceCoverage => 3,
                },
                first_index: run.start,
                index_count: run.end - run.start,
                weight: m.weight,
            })
        }));
        self.draws.clear();
        self.draws.extend(frame.draws.iter().map(draw));
        self.glints.clear();
        self.glints.extend(frame.glints.iter().map(|g| abi::Glint { layer: count(g.layer), after: count(g.after), corners: g.corners, tint: g.tint, opacity: g.opacity }));
        let patch = frame.atlas_patch.as_ref().map_or(abi::Patch { pixels: std::ptr::null(), x: 0, y: 0, width: 0, height: 0 }, |p| {
            let [x, y, width, height] = p.block;
            abi::Patch { pixels: p.pixels.as_ptr(), x, y, width, height }
        });
        abi::Frame {
            positions: frame.positions.as_ptr().cast(),
            masks: self.masks.as_ptr(),
            draws: self.draws.as_ptr(),
            glints: self.glints.as_ptr(),
            patch,
            vertex_count: count(frame.positions.len()),
            mask_count: count(self.masks.len()),
            draw_count: count(self.draws.len()),
            glint_count: count(self.glints.len()),
            missing: UNSUPPORTED.iter().enumerate().filter(|(_, part)| frame.missing.contains(part)).fold(0, |bits, (i, _)| bits | 1 << i),
            cry_time: frame.cry[0],
            cry: frame.cry[1],
            reserved: 0,
            time: frame.time,
        }
    }
}

fn index(layer: usize) -> i32 {
    i32::try_from(layer).expect("a figure has fewer than 2^31 layers")
}

fn draw(d: &myriad_figure_player::frame::Draw) -> abi::Draw {
    let mut flat = abi::Draw {
        layer: count(d.layer),
        kind: match d.kind {
            DrawKind::Own => 0,
            DrawKind::Behind => 1,
            DrawKind::Crown => 2,
            DrawKind::BrowOverHair => 3,
        },
        first_index: d.triangles.start,
        index_count: d.triangles.end - d.triangles.start,
        opacity: d.opacity,
        tint: d.tint,
        neck_fade: u32::from(d.neck_fade),
        ..Default::default()
    };
    match d.clip {
        Clip::None => {}
        Clip::Eye(Side::Left) => flat.clip = 1,
        Clip::Eye(Side::Right) => flat.clip = 2,
        Clip::Crown { start, end, atlas_y, atlas_h } => {
            flat.clip = 3;
            (flat.crown_start, flat.crown_end, flat.crown_atlas_y, flat.crown_atlas_height) = (start, end, atlas_y, atlas_h);
        }
        Clip::FaceCoverage => flat.clip = 4,
    }
    match d.by_face {
        None => {}
        Some(ByFace::On { painted }) => (flat.by_face, flat.painted) = (1, painted),
        Some(ByFace::Past { painted }) => (flat.by_face, flat.painted) = (2, painted),
    }
    flat
}

/// `docs/driver.json`'s numbers and switches and `UNSUPPORTED`, by their names in Rust and for C, made once and kept.
pub struct Parameters {
    pub number_names: Vec<String>,
    pub switch_names: Vec<String>,
    pub numbers: Vec<abi::Number>,
    pub switches: Vec<abi::Switch>,
    pub unsupported: Vec<*const c_char>,
}

// The pointers are to text that is never changed nor let go.
unsafe impl Send for Parameters {}
unsafe impl Sync for Parameters {}

pub fn parameters() -> &'static Parameters {
    static LIST: std::sync::LazyLock<Parameters> = std::sync::LazyLock::new(|| {
        let manifest: serde_json::Value = serde_json::from_str(include_str!("../../../docs/driver.json")).expect("docs/driver.json is JSON");
        let listed = |of: &str| manifest[of].as_array().expect("docs/driver.json lists them").clone();
        let name = |v: &serde_json::Value| v["name"].as_str().expect("each has a name").to_owned();
        let kept = |text: &str| -> *const c_char { c_text(text).into_raw() };
        let (numbers, switches) = (listed("numbers"), listed("switches"));
        let f = |v: &serde_json::Value| v.as_f64().expect("each has its rest and range") as f32;
        Parameters {
            number_names: numbers.iter().map(name).collect(),
            switch_names: switches.iter().map(name).collect(),
            numbers: numbers
                .iter()
                .map(|n| abi::Number {
                    name: kept(&name(n)),
                    rest: f(&n["rest"]),
                    min: f(&n["min"]),
                    max: f(&n["max"]),
                    unsupported: u32::from(UNSUPPORTED_NUMBERS.contains(&name(n).as_str())),
                })
                .collect(),
            switches: switches.iter().map(|s| abi::Switch { name: kept(&name(s)), rest: u32::from(s["rest"].as_bool().expect("each has its rest")), reserved: 0 }).collect(),
            unsupported: UNSUPPORTED.iter().map(|part| kept(part)).collect(),
        }
    });
    &LIST
}

const _: () = assert!(UNSUPPORTED.len() <= 32, "Frame::missing has a bit for each");
