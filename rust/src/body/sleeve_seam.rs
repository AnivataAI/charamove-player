//! A standing figure's sleeve and the garment it hangs behind (`sleeveSeam.ts`). The two were cut from one picture
//! and may meet edge to edge with nothing painted under. On the side turned toward the viewer the garment rounds her
//! chest as well as her trunk, and the arm, a coarser mesh and a little behind it in a quick turn, does not follow it
//! to the pixel: they part, and what is behind her shows through at the armpit. So wherever the arm's inner edge would
//! part from the garment it is drawn in under it, the rest of the sleeve following the less the further out, and its
//! outer edge not at all. (By how far they part, not by the way she faces, so nothing snaps as she turns through the
//! front with her arm still behind. What the garment hides of a sleeve on the side turned away is `sleeve_cover`'s.)

use crate::package::Layer;
use crate::sleeve_cover::{nearest, opacity, side_of, ROWS};
use crate::split::Art;

/// `SOLID_ALPHA`: a pixel at least this opaque lets nothing behind it through to speak of.
const SOLID_ALPHA: u8 = 224;
/// `TOUCH`: the two meet in a row where they are no further apart than this share of the sleeve's width, its widest.
const TOUCH: f64 = 0.02;
/// `LAP`: how far in under the garment the arm's edge is kept on the side turned toward the viewer, times the
/// turn's sine: the first share of that width, but no more than the second of its width there, or its narrow top would
/// be bent at the shoulder.
const LAP: (f64, f64) = (0.2, 0.25);
/// `MOST`: it is drawn in by no more than this share of the sleeve's width there.
const MOST: f64 = 0.5;
/// `FADE_ROWS`: it lets go over this many rows, past the last that meet.
const FADE_ROWS: f64 = 6.0;

/// Where an arm meets the garment over it, by row, read at load; each edge a distance outward from the canvas's zero.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Rows {
    side: f64,
    widest: f64,
    garment: Vec<f64>,
    arm: Vec<f64>,
    far: Vec<f64>,
    share: Vec<f64>,
}

/// `SleeveSeamBinding`: the same per vertex of the arm's mesh (canvas x, at rest).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Seam {
    /// The side of her body the arm is on: 1 toward +x.
    pub(crate) side: f64,
    /// The sleeve's width at its widest.
    pub(crate) widest: f64,
    /// The garment's outer edge, where it is solid.
    pub(crate) garment: Vec<f32>,
    /// The arm's edge toward her middle, where it is solid, and its outer one.
    pub(crate) arm: Vec<f32>,
    pub(crate) far: Vec<f32>,
    /// How much of this holds at the vertex: all where the two meet.
    pub(crate) share: Vec<f32>,
}

/// `bindSleeveSeam`: reads where an arm drawn behind her trunk's garments (`over`) meets them; none where it does not.
pub(crate) fn read(source: &Layer, own: Option<&Art>, over: &[(&Layer, Art)]) -> Option<Rows> {
    let own = own.filter(|a| a.width > 0 && a.height > 0)?;
    let [sx, sy, sw, sh] = source.rect();
    if !(sw > 1.0 && sh > 1.0) || over.is_empty() {
        return None;
    }
    let side = side_of(source, over);
    let mut arm = vec![f64::NAN; ROWS];
    let mut far = vec![f64::NAN; ROWS];
    let mut widest = 0.0f64;
    for row in 0..ROWS {
        let py = (own.height - 1).min(((row as f64 + 0.5) / ROWS as f64 * own.height as f64).floor() as usize);
        let mut inked = (0..own.width).filter(|px| own.pixels[(py * own.width + px) * 4 + 3] >= SOLID_ALPHA);
        let Some(first) = inked.next() else { continue };
        let last = inked.next_back().unwrap_or(first) + 1;
        let left = sx + first as f64 / own.width as f64 * sw;
        let right = sx + last as f64 / own.width as f64 * sw;
        arm[row] = if side > 0.0 { left } else { -right };
        far[row] = if side > 0.0 { right } else { -left };
        widest = widest.max(right - left);
    }
    let mut garment = vec![f64::NAN; ROWS];
    let mut share = vec![0.0; ROWS];
    let reach = (widest * TOUCH).ceil() as i64;
    for row in (0..ROWS).filter(|&r| !arm[r].is_nan()) {
        let y = sy + (row as f64 + 0.5) / ROWS as f64 * sh;
        // The outermost solid pixel of the garments over the arm's inner edge, or as near inward of it as counts
        // as meeting it.
        for out in (-reach..).take_while(|&out| out as f64 <= far[row] - arm[row]) {
            let at = arm[row] + out as f64;
            if over.iter().any(|(l, a)| opacity(l, a, side * (at + 0.5), y) >= SOLID_ALPHA) {
                garment[row] = at + 1.0;
                share[row] = 1.0;
            } else if out >= 0 {
                break;
            }
        }
    }
    if !share.contains(&1.0) {
        return None;
    }
    // A row where they do not meet takes the nearest one's garment that does, the less the further it is; one with
    // no arm, its neighbour's arm.
    let met = garment.clone();
    let measured = arm.clone();
    for row in 0..ROWS {
        if measured[row].is_nan() {
            let at = nearest(&measured, row);
            arm[row] = measured[at];
            far[row] = far[at];
        }
        if met[row].is_nan() {
            let at = nearest(&met, row);
            garment[row] = met[at];
            share[row] = (1.0 - row.abs_diff(at) as f64 / FADE_ROWS).max(0.0);
        }
    }
    Some(Rows { side, widest, garment, arm, far, share })
}

impl Rows {
    /// The same at the arm's vertices `rest`.
    pub(crate) fn bind(&self, source: &Layer, rest: &[[f32; 2]]) -> Seam {
        let at = |values: &[f64], sign: f64| crate::sleeve_cover::at_rows(values, sign, source, rest);
        Seam {
            side: self.side,
            widest: self.widest,
            garment: at(&self.garment, self.side),
            arm: at(&self.arm, self.side),
            far: at(&self.far, self.side),
            share: at(&self.share, 1.0),
        }
    }
}

impl Seam {
    /// Whether it holds at a vertex.
    pub(crate) fn holds(&self, vertex: usize) -> bool {
        self.share.get(vertex).is_some_and(|s| *s > 0.0)
    }

    /// `joinedSleeveX`: where a sleeve's point drawn at `x` in the turn goes to keep it joined to the garment:
    /// `arm_offset` is how far the turn takes the arm's own inner edge there, `turned` where it takes the garment's
    /// edge, and `amount` the turn's sine as far as it is shown.
    pub(crate) fn place(&self, x: f64, vertex: usize, arm_offset: f64, turned: f64, amount: f64) -> f64 {
        let side = self.side;
        let (arm, garment) = (self.arm[vertex] as f64, self.garment[vertex] as f64);
        let width = side * (self.far[vertex] as f64 - arm);
        if width.is_nan() || width <= 0.0 {
            return x;
        }
        // Outward from the garment's edge: where the arm's own is now, and where it may be at most.
        let edge = arm + arm_offset;
        let now = side * (edge - turned);
        let kept = (side * (arm - garment)).max(0.0) - (LAP.0 * self.widest).min(LAP.1 * width) * (-side * amount).max(0.0);
        if now <= kept {
            return x;
        }
        // (On past its inner edge as well, or in a mesh cell across that edge it would be drawn in too little.)
        let out = (side * (x - edge) / width).clamp(-1.0, 1.0);
        x - side * (now - kept).min(width * MOST) * (1.0 - out) * self.share[vertex] as f64
    }
}
