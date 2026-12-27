//! The cloth a bust's bent elbow wears where its gesture's picture shows none: taken from up the
//! forearm's sleeve, short of its cuff (`arm3dElbowCloth.ts`).

use super::bake::{Pass, Source};
use super::mesh::{bare_from_elbow, sleeve_aside, sleeve_radius};
use super::model::Shape;
use super::motion::Pose;

/// How far up the forearm (elbow 0, wrist 1) the elbow's undrawn cloth is taken from, first to last.
const ELBOW_FROM: [f64; 3] = [0.45, 0.3, 0.6];
// The sleeve's rows looked at, a step apart, from a little up the upper arm's side of the elbow; and across each.
const STEP: f64 = 0.01;
const ELBOW_ROWS: i32 = 10;
const ACROSS: i32 = 7;
/// The cuff's own colour is that of the rows this far short of the sleeve's end (its mouth's shaded lining left out, and
/// what lies past it: the arm's skin).
const CUFF_ROWS: [f64; 2] = [0.15, 0.03];
/// A cuff no further off the elbow's cloth than this (the three channels, 0–255, taken together as a distance) is the same cloth.
const APART: f64 = 60.0;
/// How much of a row may look like the cuff and be the sleeve still (a fold's light, a stitch).
const STRAY: f64 = 0.1;
/// A line of the sleeve's own colour across the cuff, no wider than this many rows, is the cuff's still: past it most of a row is.
const LINE: usize = 6;
const MOSTLY: f64 = 0.5;
/// What changes colour further from the sleeve's end than this is no cuff (a sleeve in shade at the elbow).
const LONGEST: f64 = 0.5;
/// Its edge runs aslant, over this many rows at most (what goes on past them is the sleeve's: a fold's light along it), and
/// its outline is short of it.
const ASLANT: usize = 8;
const SHORT: f64 = 0.02;

/// `Arm3DElbowCloth`: where a bust's elbow takes the cloth its picture does not show: how far off each piece
/// reads it (the picture's pixels), and the line none is read past (`x * up_to[0] + y * up_to[1] <= up_to[2]`).
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct ElbowCloth {
    pub(crate) shifts: Vec<[f64; 2]>,
    pub(crate) up_to: Option<[f64; 3]>,
}

/// `arm3DPlainSleeve`: how far along the forearm (elbow 0, wrist 1) its sleeve is the cloth it is at the elbow:
/// to where a cuff of another colour begins, or with none to its end (infinity for an elbow drawn bare: its skin goes
/// on to the wrist). Read off `arm`, the gesture's arm alone (straight RGBA), where `to_arm` puts the picture's points.
pub(crate) fn plain_sleeve(arm: &[u8], width: usize, height: usize, shape: &Shape, pose: &Pose, to_arm: &dyn Fn(f64, f64) -> [f64; 2]) -> f64 {
    if shape.short_sleeve.is_some() || bare_from_elbow(shape) {
        return f64::INFINITY;
    }
    let (fx, fy) = (pose.w[0] - pose.e[0], pose.w[1] - pose.e[1]);
    let seen = fx.hypot(fy);
    if seen < 1e-6 {
        return f64::INFINITY;
    }
    let drawn = match &shape.drawn_radius {
        Some(r) => Shape { radius: r.clone(), ..shape.clone() },
        None => shape.clone(),
    };
    let end = shape.cuff - CUFF_ROWS[1];
    let last = (end / STEP + 1e-6).floor() as i32;
    let rows: Vec<Vec<[f64; 3]>> = (-ELBOW_ROWS..=last)
        .map(|i| {
            let t = i as f64 * STEP;
            let v = 0.5 + 0.5 * (t.max(0.0) / shape.cuff).min(1.0);
            let r = sleeve_radius(&drawn, v);
            let [ax, ay, _] = sleeve_aside(&drawn, pose.e, pose.w, v, 0.0);
            (-ACROSS..=ACROSS)
                .filter_map(|j| {
                    let off = 0.1 * j as f64 * r;
                    let [x, y] = to_arm(pose.e[0] + fx * t + ax - fy / seen * off, pose.e[1] + fy * t + ay + fx / seen * off).map(f64::floor);
                    if x < 0.0 || y < 0.0 || x >= width as f64 || y >= height as f64 {
                        return None;
                    }
                    let o = (y as usize * width + x as usize) * 4;
                    (arm[o + 3] >= 128).then(|| [arm[o], arm[o + 1], arm[o + 2]].map(f64::from))
                })
                .collect()
        })
        .collect();
    let cuff_row = (((shape.cuff - CUFF_ROWS[0]) / STEP - 1e-6).ceil() as i32 + ELBOW_ROWS).max(0) as usize;
    let at_elbow = &rows[..rows.len().min(2 * ELBOW_ROWS as usize + 1)];
    let (Some(elbow), Some(cuff)) = (mean(at_elbow), mean(&rows[cuff_row.min(rows.len())..])) else { return end };
    if apart(&cuff, &elbow) < APART * APART {
        return end;
    }
    // (The cuff's colours at the elbow too: a pattern, no cuff to stop at.)
    if cuff_share(&at_elbow.concat(), &elbow, &cuff) > 2.0 * STRAY {
        return end;
    }
    let mut from = cuff_row;
    for i in (0..from).rev() {
        if from - i > LINE + 1 {
            break;
        }
        if cuff_share(&rows[i], &elbow, &cuff) > MOSTLY {
            from = i;
        }
    }
    for _ in 0..ASLANT {
        if from == 0 || cuff_share(&rows[from - 1], &elbow, &cuff) <= STRAY {
            break;
        }
        from -= 1;
    }
    let start = (from as i32 - ELBOW_ROWS) as f64 * STEP;
    if shape.cuff - start > LONGEST { end } else { start - SHORT }
}

/// `arm3DElbowCloth`: where the elbow's cloth is taken from: as far up the forearm as `ELBOW_FROM` says, nearer
/// where the sleeve is its own cloth only to `plain`.
pub(crate) fn elbow_cloth(shape: &Shape, pose: &Pose, plain: f64) -> ElbowCloth {
    let (fx, fy) = (pose.w[0] - pose.e[0], pose.w[1] - pose.e[1]);
    let seen = fx.hypot(fy).max(1e-6);
    // All of the elbow, as wide as it is, taken from short of there: the folds in one piece.
    let whole = (plain - sleeve_radius(shape, 0.5) / seen).max(0.0);
    let shifts = (whole < ELBOW_FROM[0]).then_some(whole).into_iter().chain(ELBOW_FROM).map(|along| {
        let aside = sleeve_aside(shape, pose.e, pose.w, 0.5 + 0.5 * (along / shape.cuff.max(1e-6)).min(1.0), 0.0);
        [fx * along + aside[0], fy * along + aside[1]]
    });
    ElbowCloth { shifts: shifts.collect(), up_to: plain.is_finite().then(|| [fx / seen, fy / seen, (pose.e[0] * fx + pose.e[1] * fy) / seen + plain * seen]) }
}

/// What a bust's elbow is baked from, its gesture's drawing `key`, there by `rect`: as it lies, under what of the
/// forearm is `over` it, and from up the forearm.
pub(crate) fn elbow_passes(key: &Source, rect: [f64; 4], raised: &Pose, over: Option<([f64; 2], [f64; 2], f64)>, inset: f64, cloth: &ElbowCloth) -> Vec<Pass> {
    let laid = |over, shift, up_to| Pass { src: key.clone(), rect, pose: raised.clone(), rest: 0.0, min_face: -2.0, mask_from: 0.0, vmax: 2.0, over, inset, shift, up_to };
    // Turned past what it drew of the elbow, the forearm's cloth (from up it).
    std::iter::once(laid(over, None, None)).chain(cloth.shifts.iter().map(|&shift| laid(None, Some(shift), cloth.up_to))).collect()
}

/// The mean colour of `rows`; none with too little drawn there to say.
fn mean(rows: &[Vec<[f64; 3]>]) -> Option<[f64; 3]> {
    let mut sum = [0.0; 3];
    let mut n = 0;
    for c in rows.iter().flatten() {
        for k in 0..3 {
            sum[k] += c[k];
        }
        n += 1;
    }
    (n >= 20).then(|| sum.map(|s| s / n as f64))
}

/// How far two colours are apart, squared.
fn apart(a: &[f64; 3], b: &[f64; 3]) -> f64 {
    (a[0] - b[0]) * (a[0] - b[0]) + (a[1] - b[1]) * (a[1] - b[1]) + (a[2] - b[2]) * (a[2] - b[2])
}

/// How much of `row` is nearer the cuff's colour than the elbow's (nothing drawn there: all, as the row past it).
fn cuff_share(row: &[[f64; 3]], elbow: &[f64; 3], cuff: &[f64; 3]) -> f64 {
    if row.is_empty() {
        return 1.0;
    }
    row.iter().filter(|c| apart(c, cuff) < apart(c, elbow)).count() as f64 / row.len() as f64
}
