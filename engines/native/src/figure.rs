//! A figure as the interface holds it: the core, and what it gives laid out flat for C, kept here so that the pointers
//! handed out stay good (each `Vec` is changed only by the calls the header says end them).

use std::ffi::{CString, c_char};

use myriad_figure_player::frame::{AtlasPatch, ByFace, Channel, Clip, Draw, DrawKind, FigureCore, Frame, Glint, MaskDraw, NeckFade, UNSUPPORTED, UNSUPPORTED_NUMBERS};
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
        let core = FigureCore::read_for_frames(manifest, atlas_png, seed)?;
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
            neck: neck(layout.neck.as_ref()),
            crying: layout.crying.map(crying),
        }
    }

    pub fn step(&mut self, seconds: f64) -> abi::Frame {
        let frame = self.frame.insert(self.core.step(seconds));
        self.masks.clear();
        self.masks.extend(frame.masks.iter().flat_map(masks));
        self.draws.clear();
        self.draws.extend(frame.draws.iter().map(draw));
        self.glints.clear();
        self.glints.extend(frame.glints.iter().map(glint));
        abi::Frame {
            positions: frame.positions.as_ptr().cast(),
            masks: self.masks.as_ptr(),
            draws: self.draws.as_ptr(),
            glints: self.glints.as_ptr(),
            patch: patch(frame.atlas_patch.as_ref()),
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

fn neck(fade: Option<&NeckFade>) -> abi::NeckFade {
    fade.map_or(abi::NeckFade { layer: -1, fade_start: 0.0, fade_end: 0.0, left: 0.0, right: 0.0, atlas: [0.0; 4], columns: [[0.0; 2]; 16] }, |n| abi::NeckFade {
        layer: index(n.layer),
        fade_start: n.fade_start,
        fade_end: n.fade_end,
        left: n.left,
        right: n.right,
        atlas: n.atlas,
        columns: n.columns,
    })
}

fn crying(eye: Option<(usize, [f32; 4])>) -> abi::CryingEye {
    eye.map_or(abi::CryingEye { layer: -1, atlas: [0.0; 4] }, |(layer, atlas)| abi::CryingEye { layer: index(layer), atlas })
}

/// A mask draw of several runs of triangles is as many draws, one after the other.
fn masks(m: &MaskDraw) -> impl Iterator<Item = abi::MaskDraw> {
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
}

fn glint(g: &Glint) -> abi::Glint {
    abi::Glint { layer: count(g.layer), after: count(g.after), corners: g.corners, tint: g.tint, opacity: g.opacity }
}

fn patch(patch: Option<&AtlasPatch>) -> abi::Patch {
    patch.map_or(abi::Patch { pixels: std::ptr::null(), x: 0, y: 0, width: 0, height: 0 }, |p| {
        let [x, y, width, height] = p.block;
        abi::Patch { pixels: p.pixels.as_ptr(), x, y, width, height }
    })
}

fn draw(d: &Draw) -> abi::Draw {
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

#[cfg(test)]
mod tests {
    use super::*;

    /// What the figures tests/host.rs moves have none of, each value its own, so that no two changed places.
    #[test]
    fn what_the_tests_figures_lack_is_laid_out_as_it_is() {
        let n = neck(Some(&NeckFade { layer: 3, fade_start: 0.1, fade_end: 0.2, left: 0.3, right: 0.4, atlas: [0.5, 0.6, 0.7, 0.8], columns: std::array::from_fn(|i| [i as f32, i as f32 + 0.5]) }));
        assert_eq!((n.layer, n.fade_start, n.fade_end, n.left, n.right, n.atlas), (3, 0.1, 0.2, 0.3, 0.4, [0.5, 0.6, 0.7, 0.8]));
        assert_eq!((n.columns[0], n.columns[15]), ([0.0, 0.5], [15.0, 15.5]));
        let eye = crying(Some((9, [0.1, 0.2, 0.3, 0.4])));
        assert_eq!((eye.layer, eye.atlas), (9, [0.1, 0.2, 0.3, 0.4]));
        assert_eq!((neck(None).layer, crying(None).layer, patch(None).pixels.is_null()), (-1, -1, true));

        let pixels = std::sync::Arc::new(vec![7; 3 * 4 * 4]);
        let p = patch(Some(&AtlasPatch { block: [1, 2, 3, 4], pixels: pixels.clone() }));
        assert_eq!((p.pixels, p.x, p.y, p.width, p.height), (pixels.as_ptr(), 1, 2, 3, 4));

        let g = glint(&Glint { layer: 5, after: 6, corners: [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0], [7.0, 8.0]], tint: [0.1, 0.2, 0.3], opacity: 0.4 });
        assert_eq!((g.layer, g.after, g.corners, g.tint, g.opacity), (5, 6, [[1.0, 2.0], [3.0, 4.0], [5.0, 6.0], [7.0, 8.0]], [0.1, 0.2, 0.3], 0.4));

        let runs: Vec<_> = masks(&MaskDraw { layer: 2, triangles: vec![3..9, 12..15], channel: Channel::FaceCoverage, weight: 0.5 }).map(|m| (m.layer, m.channel, m.first_index, m.index_count, m.weight)).collect();
        assert_eq!(runs, [(2, 3, 3, 6, 0.5), (2, 3, 12, 3, 0.5)]);
        let channels = [Channel::LeftEye, Channel::RightEye, Channel::FaceSilhouette, Channel::FaceCoverage];
        for (i, channel) in channels.into_iter().enumerate() {
            let one = masks(&MaskDraw { layer: 0, triangles: vec![0..3, 3..6], channel, weight: 1.0 }).next().unwrap();
            assert_eq!(one.channel, i as u32);
        }
    }

    /// Each kind, clip and place by the face as the header numbers them.
    #[test]
    fn a_draw_is_laid_out_as_it_is() {
        let of = |kind, clip, by_face, neck_fade| draw(&Draw { layer: 1, kind, triangles: 6..18, opacity: 0.5, tint: [0.1, 0.2, 0.3], clip, by_face, neck_fade });
        let d = of(DrawKind::Behind, Clip::None, Some(ByFace::On { painted: 0.25 }), true);
        assert_eq!((d.layer, d.first_index, d.index_count, d.opacity, d.tint), (1, 6, 12, 0.5, [0.1, 0.2, 0.3]));
        assert_eq!((d.kind, d.clip, d.by_face, d.painted, d.neck_fade), (1, 0, 1, 0.25, 1));
        let d = of(DrawKind::Own, Clip::Eye(Side::Left), Some(ByFace::Past { painted: 0.75 }), false);
        assert_eq!((d.kind, d.clip, d.by_face, d.painted, d.neck_fade), (0, 1, 2, 0.75, 0));
        let d = of(DrawKind::Crown, Clip::Crown { start: 0.1, end: 0.2, atlas_y: 0.3, atlas_h: 0.4 }, None, false);
        assert_eq!((d.kind, d.clip, d.crown_start, d.crown_end, d.crown_atlas_y, d.crown_atlas_height, d.by_face, d.painted), (2, 3, 0.1, 0.2, 0.3, 0.4, 0, 0.0));
        assert_eq!((of(DrawKind::BrowOverHair, Clip::FaceCoverage, None, false).kind, of(DrawKind::Own, Clip::FaceCoverage, None, false).clip), (3, 4));
        assert_eq!(of(DrawKind::Own, Clip::Eye(Side::Right), None, false).clip, 2);
    }
}
