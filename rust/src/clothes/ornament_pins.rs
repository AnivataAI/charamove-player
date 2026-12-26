//! A head ornament drawn over her front hair hangs back from a tilt with the hair it is seen on (`ornamentPins.ts`). Her
//! back hair, whole behind it all, carries it, but hangs back from a tilt sooner than the hair on her brow does, and one
//! drawing may hold a clip on the fringe and a bow on a tail: each part of it hangs as the hair there does, and it goes,
//! stiff, as near to them all as it can.

use crate::attach::turn_of;
use crate::glint::js_hypot;
use crate::hang::Hang;
use crate::package::Anchors;

/// How many points across, and down, an ornament is read at for the hair it is seen on (`PIN_CELLS`).
const CELLS: usize = 7;

/// A point of an ornament as it is drawn, and the hair it is seen on there (`HairPin`).
#[derive(Debug, Clone, Copy, PartialEq)]
pub struct HairPin {
    pub at: [f64; 2],
    /// It is her front hair, not the back hair that carries the ornament.
    pub front: bool,
    /// The layer of that hair.
    pub hair: usize,
}

/// `spreadOver`: of the points an ornament is drawn at, one for each cell of a grid over them that it reaches, the nearest
/// to the cell's middle.
pub(crate) fn spread_over(samples: &[[f64; 2]]) -> Vec<[f64; 2]> {
    let [left, top, right, bottom] = samples.iter().fold([f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY], |[l, t, r, b], p| [l.min(p[0]), t.min(p[1]), r.max(p[0]), b.max(p[1])]);
    let cell = |at: f64, from: f64, to: f64| (at - from) / (to - from).max(1e-6) * CELLS as f64;
    let mut picked: Vec<(usize, [f64; 2], f64)> = Vec::new();
    for &p in samples {
        let (across, down) = (cell(p[0], left, right), cell(p[1], top, bottom));
        let [column, row] = [across, down].map(|at| (at.floor() as usize).min(CELLS - 1));
        let away = js_hypot(across - column as f64 - 0.5, down - row as f64 - 0.5);
        let key = row * CELLS + column;
        match picked.iter_mut().find(|(k, ..)| *k == key) {
            Some(nearest) if away < nearest.2 => *nearest = (key, p, away),
            Some(_) => {}
            None => picked.push((key, p, away)),
        }
    }
    picked.into_iter().map(|(_, p, _)| p).collect()
}

/// How the hair of each of her layers hangs back (`Hair::hangs`).
pub(crate) type Hangs<'a> = [(usize, &'a Hang)];

fn hang_of<'a>(hangs: &Hangs<'a>, hair: usize) -> Option<&'a Hang> {
    hangs.iter().find(|(layer, _)| *layer == hair).map(|(_, hang)| *hang)
}

/// Her hair as it hangs back this frame, and how far it sways (`[front, rear]`, `HairFrame::amplitude`).
pub(crate) struct Hung<'a> {
    pub(crate) hangs: Vec<(usize, &'a Hang)>,
    pub(crate) amplitude: [f64; 2],
}

impl Hung<'_> {
    /// `hangMove`: how hair of layer `hair` at rest height `y` hangs back.
    fn offset(&self, hair: usize, front: bool, y: f64) -> [f64; 2] {
        let sway = self.amplitude[if front { 0 } else { 1 }];
        hang_of(&self.hangs, hair).map_or([0.0; 2], |hang| hang.offset(y).map(|v| v * sway))
    }

    /// The same of her back hair, layer `host`, which carries the ornament.
    pub(crate) fn behind(&self, host: usize, y: f64) -> [f64; 2] {
        self.offset(host, false, y)
    }

    /// `hangsPinned`: whether any of the hair it is on hangs back this frame. Upright nothing does.
    pub(crate) fn any(&self, host: usize, pins: &[HairPin]) -> bool {
        std::iter::once(host).chain(pins.iter().map(|p| p.hair)).any(|hair| hang_of(&self.hangs, hair).is_some_and(Hang::hangs))
    }

    /// `hangPinned`: hangs an ornament with the hair it is seen on. `carry` (where the point it is held at, `anchor`, goes,
    /// and its turn's cosine and sine) is its carry by her back hair with that hair's own hang left out; `laid`, each pin as
    /// the ornament's own key lays it.
    pub(crate) fn hang(&self, pins: &[HairPin], laid: &[[f64; 2]], anchor: [f64; 2], (origin, c, s): ([f64; 2], f64, f64)) -> ([f64; 2], f64, f64) {
        let count = pins.len() as f64;
        let mut centre = [0.0; 4];
        let points: Vec<([f64; 2], [f64; 2])> = pins
            .iter()
            .zip(laid)
            .map(|(pin, &p)| {
                let (x, y) = (p[0] - anchor[0], p[1] - anchor[1]);
                let by = self.offset(pin.hair, pin.front, pin.at[1]);
                let to = [origin[0] + c * x - s * y + by[0], origin[1] + s * x + c * y + by[1]];
                for (sum, v) in centre.iter_mut().zip([p[0], p[1], to[0], to[1]]) {
                    *sum += v / count;
                }
                (p, to)
            })
            .collect();
        let [c, s] = turn_of(&points);
        let (x, y) = (anchor[0] - centre[0], anchor[1] - centre[1]);
        ([centre[2] + c * x - s * y, centre[3] + s * x + c * y], c, s)
    }
}

/// An ornament is on two hairs at once when at least this share of it is seen on each (`ON_BOTH`).
const ON_BOTH: f64 = 0.15;
/// The tilt it is judged at, radians, and how far off the hair under it, in face heights, half of it may come there.
const JUDGED_AT: f64 = std::f64::consts::PI / 12.0;
const MAY_SLIP: f64 = 0.0115;

/// `hangKept`: how much of its hang her back hair can keep with this ornament on it. A drawing that is stiff and lies on
/// both her front hair and her back hair slips on them where the two hang back by different amounts: her back hair then
/// hangs back less, the less the more it would slip. 1 for any other.
pub(crate) fn hang_kept(pins: &[HairPin], hangs: &Hangs<'_>, anchors: &Anchors) -> f64 {
    let front = pins.iter().filter(|p| p.front).count() as f64 / pins.len() as f64;
    // (Of no pins, no number.)
    if front.is_nan() || front.min(1.0 - front) < ON_BOTH {
        return 1.0;
    }
    let mut hung: Vec<(usize, Option<Hang>)> = Vec::new();
    for pin in pins {
        if !hung.iter().any(|(at, _)| *at == pin.hair) {
            hung.push((pin.hair, hang_of(hangs, pin.hair).map(|hang| hang.tilted(JUDGED_AT, anchors))));
        }
    }
    let (s, c) = JUDGED_AT.sin_cos();
    let points: Vec<([f64; 2], [f64; 2])> = pins
        .iter()
        .map(|pin| {
            let [x, y] = pin.at;
            let off = hung.iter().find(|(at, _)| *at == pin.hair).and_then(|(_, hang)| hang.as_ref()).map_or([0.0; 2], |hang| hang.offset(y));
            (pin.at, [c * x - s * y + off[0], s * x + c * y + off[1]])
        })
        .collect();
    let [c, s] = turn_of(&points);
    let mean = |of: fn(&([f64; 2], [f64; 2])) -> f64| points.iter().map(of).sum::<f64>() / points.len() as f64;
    let (x, y, to_x, to_y) = (mean(|p| p.0[0]), mean(|p| p.0[1]), mean(|p| p.1[0]), mean(|p| p.1[1]));
    let mut off: Vec<f64> = points
        .iter()
        .map(|(p, to)| {
            let (dx, dy) = (p[0] - x, p[1] - y);
            js_hypot(to_x + c * dx - s * dy - to[0], to_y + s * dx + c * dy - to[1])
        })
        .collect();
    off.sort_by(f64::total_cmp);
    (MAY_SLIP * (anchors.face.y1 as f64 - anchors.face.y0 as f64) / off[off.len() >> 1].max(1e-6)).min(1.0)
}
