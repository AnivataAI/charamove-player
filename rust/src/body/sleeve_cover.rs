//! What a standing figure's sleeve keeps hidden under an open garment in her turn (`sleeveCover.ts`).
//! On the side turned away an arm drawn behind her clothing goes round as a column of its own
//! (`figure_sleeve_offset_x`) while the garment over it, a cardigan's front panel, is squeezed on her
//! trunk's far side: the part of the sleeve that was painted in under the panel, and never meant to be
//! seen, would come out past its front edge over her skirt. So the sleeve is drawn in under the panel,
//! over the panel's own width and no further: what shows of it outside stays. An arm that comes out past the
//! panel's front edge as it is drawn (hands clasped, a forearm across) was meant to be seen there, and is left
//! alone.

use crate::package::Layer;
use crate::pitch::Rotation;
use crate::split::Art;

/// `ROWS`: read in this many rows down the arm's drawing, as its column is.
pub(crate) const ROWS: usize = 48;
/// `DRAWN_ALPHA`: a pixel at least this opaque is drawn.
const DRAWN_ALPHA: u8 = 48;
/// `NEIGHBOURS`: a row is taken to be covered no further than its neighbours this many rows either way.
const NEIGHBOURS: usize = 2;
/// `FADE_ROWS`: the drawing in lets go over this many rows, past the last covered one and toward one it leaves alone.
const FADE_ROWS: f64 = 6.0;
/// `INSET`: the sleeve is kept in from the panel's front edge by this share of the panel's width, where
/// it was drawn so far in; and it is left alone where it was drawn that far out past the edge.
const INSET: f64 = 0.12;

/// What covers an arm, by row, read at load; each edge a distance outward from the canvas's zero.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Rows {
    side: f64,
    inner: Vec<f64>,
    outer: Vec<f64>,
    arm: Vec<f64>,
    share: Vec<f64>,
}

/// `SleeveCoverBinding`: an arm's part under the garment over it, per vertex of its mesh (canvas x, at rest).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Cover {
    /// The side of her body the arm is on: 1 toward +x.
    pub(crate) side: f64,
    /// The garment's edge toward her middle, and its outer one.
    pub(crate) inner: Vec<f32>,
    pub(crate) outer: Vec<f32>,
    /// The arm's own edge toward her middle.
    pub(crate) arm: Vec<f32>,
    /// How much of this holds at the vertex: all where it is covered.
    pub(crate) share: Vec<f32>,
}

/// How opaque a garment is at a point of the canvas.
pub(crate) fn opacity(layer: &Layer, art: &Art, x: f64, y: f64) -> u8 {
    let [lx, ly, w, h] = layer.rect();
    let px = ((x - lx) / w * art.width as f64).floor();
    let py = ((y - ly) / h * art.height as f64).floor();
    if px >= 0.0 && py >= 0.0 && px < art.width as f64 && py < art.height as f64 {
        art.pixels[(py as usize * art.width + px as usize) * 4 + 3]
    } else {
        0
    }
}

/// `garmentsOver`: her trunk's garments, of those drawn over an arm.
pub(crate) fn garments<'a>(layers: &'a [Layer], art: &dyn Fn(usize) -> Option<Art>) -> Vec<(&'a Layer, Art)> {
    layers
        .iter()
        .enumerate()
        .filter(|(_, l)| l.role == "topwear" && !crate::shoulder::lining(&l.name) && l.w > 1.0 && l.h > 1.0)
        .filter_map(|(i, l)| art(i).filter(|a| a.width > 0 && a.height > 0).map(|a| (l, a)))
        .collect()
}

/// The canvas the garments span, across.
fn span(over: &[(&Layer, Art)]) -> (f64, f64) {
    let from = over.iter().map(|(l, _)| l.rect()[0]).fold(f64::INFINITY, f64::min);
    let to = over.iter().map(|(l, _)| l.rect()[0] + l.rect()[2]).fold(f64::NEG_INFINITY, f64::max);
    (from, to)
}

/// `sideOf`: the side of her body an arm is on, by the garments over it: 1 toward +x.
pub(crate) fn side_of(arm: &Layer, over: &[(&Layer, Art)]) -> f64 {
    let (from, to) = span(over);
    let [x, _, w, _] = arm.rect();
    if x + w / 2.0 >= (from + to) / 2.0 { 1.0 } else { -1.0 }
}

/// What the rows down an arm's drawing say at each of its vertices `rest`, between them smoothly.
pub(crate) fn at_rows(values: &[f64], sign: f64, source: &Layer, rest: &[[f32; 2]]) -> Vec<f32> {
    let [_, top, _, height] = source.rect();
    rest.iter()
        .map(|p| {
            let at = ((p[1] as f64 - top) / height * ROWS as f64 - 0.5).clamp(0.0, (ROWS - 1) as f64);
            let row = (ROWS - 2).min(at.floor() as usize);
            (sign * (values[row] + (values[row + 1] - values[row]) * (at - row as f64))) as f32
        })
        .collect()
}

/// The nearest row that has a value.
pub(crate) fn nearest(values: &[f64], row: usize) -> usize {
    for k in 1..ROWS {
        if row >= k && !values[row - k].is_nan() {
            return row - k;
        }
        if row + k < ROWS && !values[row + k].is_nan() {
            return row + k;
        }
    }
    row
}

/// `bindSleeveCover`: reads what covers an arm drawn behind her trunk's garments (`over`); none when nothing does.
pub(crate) fn read(source: &Layer, own: Option<&Art>, over: &[(&Layer, Art)]) -> Option<Rows> {
    let own = own.filter(|a| a.width > 0 && a.height > 0)?;
    let [sx, sy, sw, sh] = source.rect();
    if !(sw > 1.0 && sh > 1.0) {
        return None;
    }
    if over.is_empty() {
        return None;
    }
    let side = side_of(source, over);
    let (from, to) = span(over);
    let (from, to) = (from.floor() as i64, to.ceil() as i64);
    let mut inner = vec![f64::NAN; ROWS];
    let mut outer = vec![f64::NAN; ROWS];
    let mut arm = vec![f64::NAN; ROWS];
    for row in 0..ROWS {
        let down = (row as f64 + 0.5) / ROWS as f64;
        let y = sy + down * sh;
        let py = (own.height - 1).min((down * own.height as f64).floor() as usize);
        let mut inked = (0..own.width).filter(|px| own.pixels[(py * own.width + px) * 4 + 3] >= DRAWN_ALPHA);
        let Some(first) = inked.next() else { continue };
        let last = inked.next_back().unwrap_or(first) + 1;
        let left = sx + first as f64 / own.width as f64 * sw;
        let right = sx + last as f64 / own.width as f64 * sw;
        arm[row] = if side > 0.0 { left } else { -right };
        // The run of cloth across this row that covers most of the arm.
        let mut most = 0.0;
        let mut start: Option<f64> = None;
        for x in from..=to {
            let cloth = x < to && over.iter().any(|(l, a)| opacity(l, a, x as f64 + 0.5, y) >= DRAWN_ALPHA);
            let x = x as f64;
            match (cloth, start) {
                (true, None) => start = Some(x),
                (false, Some(began)) => {
                    let covered = x.min(right) - began.max(left);
                    if covered > most {
                        most = covered;
                        inner[row] = if side > 0.0 { began } else { -x };
                        outer[row] = if side > 0.0 { x } else { -began };
                    }
                    start = None;
                }
                _ => {}
            }
        }
    }
    let covered = inner;
    let measured = arm.clone();
    let mut share = vec![0.0; ROWS];
    let mut edge = vec![0.0f64; ROWS];
    for row in (0..ROWS).filter(|&r| !covered[r].is_nan()) {
        share[row] = 1.0;
        edge[row] = covered[row];
        // (Never past its own outer edge.)
        for beside in covered[row.saturating_sub(NEIGHBOURS)..=(ROWS - 1).min(row + NEIGHBOURS)].iter().filter(|x| !x.is_nan()) {
            edge[row] = edge[row].max(beside.min(outer[row] - 1.0));
        }
    }
    if !share.contains(&1.0) {
        return None;
    }
    // A row with nothing over it takes the nearest one's that has, the less the further it is; one with no
    // arm, its neighbour's arm.
    for row in 0..ROWS {
        if measured[row].is_nan() {
            arm[row] = measured[nearest(&measured, row)];
        }
        if !covered[row].is_nan() {
            continue;
        }
        let at = nearest(&covered, row);
        edge[row] = edge[at];
        outer[row] = outer[at];
        share[row] = (1.0 - row.abs_diff(at) as f64 / FADE_ROWS).max(0.0);
    }
    for row in 0..ROWS {
        share[row] *= (1.0 - (edge[row] - arm[row]) / ((outer[row] - edge[row]) * INSET)).clamp(0.0, 1.0);
    }
    // (From row to row no faster than it lets go, or the arm would be sheared there.)
    for row in 1..ROWS {
        share[row] = share[row].min(share[row - 1] + 1.0 / FADE_ROWS);
    }
    for row in (0..ROWS - 1).rev() {
        share[row] = share[row].min(share[row + 1] + 1.0 / FADE_ROWS);
    }
    Some(Rows { side, inner: edge, outer, arm, share })
}

impl Rows {
    /// The same at the arm's vertices `rest`.
    pub(crate) fn bind(&self, source: &Layer, rest: &[[f32; 2]]) -> Cover {
        let at = |values: &[f64], sign: f64| at_rows(values, sign, source, rest);
        Cover { side: self.side, inner: at(&self.inner, self.side), outer: at(&self.outer, self.side), arm: at(&self.arm, self.side), share: at(&self.share, 1.0) }
    }
}

impl Cover {
    /// Whether it holds at a vertex in a turn: on the side turned away.
    pub(crate) fn holds(&self, vertex: usize, rotation: &Rotation) -> bool {
        self.share.get(vertex).is_some_and(|s| *s > 0.0) && self.side * rotation.sine > 0.0
    }

    /// `coveredSleeveX`: where a covered sleeve's point drawn at `x` in the turn goes: `arm_offset` is how
    /// far the turn takes the arm's own inner edge there, `turned` where it takes the garment over it (round on her
    /// trunk's cylinder).
    pub(crate) fn place(&self, x: f64, vertex: usize, arm_offset: f64, turned: impl Fn(f64) -> f64) -> f64 {
        let side = self.side;
        let (inner, outer, arm) = (self.inner[vertex] as f64, self.outer[vertex] as f64, self.arm[vertex] as f64);
        let width = side * (outer - inner);
        let edge = turned(inner);
        let panel = side * (turned(outer) - edge);
        if !(width > 0.0 && panel > 0.0) {
            return x;
        }
        // Outward from the panel's front edge: how far in the arm's own edge is now, and how far it may be.
        let now = side * (arm + arm_offset - edge);
        let kept = (side * (arm - inner) * panel / width).min(panel * INSET);
        let at = side * (x - edge);
        if now >= kept || at >= panel {
            return x;
        }
        let drawn_in = panel - (panel - at) * (panel - kept) / (panel - now);
        x + side * (drawn_in - at) * self.share[vertex] as f64
    }
}
