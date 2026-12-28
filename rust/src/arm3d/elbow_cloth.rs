//! The cloth a bust's bent elbow wears where its gesture's picture shows none: taken from up the
//! forearm's sleeve, short of its cuff (`arm3dElbowCloth.ts`).

use std::collections::HashMap;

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
/// Short of the sleeve's end by this much: its mouth's shaded lining, and past it the arm's skin.
const MOUTH: f64 = 0.03;
/// Colours are counted in boxes this wide (0–255), each shared between the boxes nearest it.
const BOX: f64 = 20.0;
/// What of either side of a cuff's edge must be drawn, at the least: two rows of it, near enough.
const FEWEST: usize = 20;
/// How well the sleeve's colours to one side of an edge must tell from those to the other (0 not at all, 1 wholly) for it
/// to be a cuff's: less is the folds and the print of one cloth.
const TOLD: f64 = 0.15;
/// What changes colour further from the sleeve's end than this is no cuff (a sleeve in shade at the elbow).
const LONGEST: f64 = 0.5;
/// A line of the sleeve's own colour across the cuff, no wider than this many rows, is the cuff's still: past it most of a row is.
const LINE: i32 = 6;
const MOSTLY: f64 = 0.5;
/// A cuff's edge runs aslant, over this many rows at most, down to where no more of a row than this is the cuff's (what
/// goes on past them is the sleeve's: a fold's light along it); and its outline is short of it.
const ASLANT: usize = 8;
const STRAY: f64 = 0.1;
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
    let end = shape.cuff - MOUTH;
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
    match cuff_from(&rows, ((shape.cuff - LONGEST) / STEP - 1e-6).ceil() as i32 + ELBOW_ROWS) {
        Some(from) => (from - ELBOW_ROWS) as f64 * STEP - SHORT,
        None => end,
    }
}

/// The row of `rows` (the elbow's first) a cuff begins at: where the colours below and those above tell best from each
/// other, whatever they are, a narrow trim's as a wide cuff's, of the places from `least` up; then down its lines and its
/// slant. None with no such place.
fn cuff_from(rows: &[Vec<[f64; 3]>], least: i32) -> Option<i32> {
    let (shares, boxes) = boxed(rows);
    let mut all = vec![0.0; boxes];
    for &(at, share) in shares.iter().flatten() {
        all[at] += share;
    }
    let total = count(rows);
    let whole = known(all.iter().copied(), total);
    let mut below = vec![0.0; boxes];
    let (mut found, mut best, mut under) = (None, 0.0, 0);
    for from in 1..rows.len() {
        for &(at, share) in &shares[from - 1] {
            below[at] += share;
        }
        under += rows[from - 1].len();
        let over = total - under;
        if (from as i32) < least || under < FEWEST || over < FEWEST {
            continue;
        }
        // (What is known of a colour by the side it is on, of what there is to know: the sides' information.)
        let gain = known(below.iter().copied(), under) + known(all.iter().zip(&below).map(|(a, b)| (a - b).max(0.0)), over) - whole;
        let (u, o, t) = (under as f64, over as f64, total as f64);
        let told = gain / -(u * (u / t).ln() + o * (o / t).ln());
        // (As good as the best is the lower one's, whichever way its last digit fell.)
        if told < TOLD || gain * told <= best * (1.0 + 1e-9) {
            continue;
        }
        let cuffs = |row: i32| {
            let (mut n, mut sum) = (0.0, 0.0);
            for &(at, share) in &shares[row as usize] {
                sum += share;
                if (all[at] - below[at]) * u > below[at] * o {
                    n += share;
                }
            }
            if sum == 0.0 { 0.0 } else { n / sum }
        };
        if let Some(edge) = edge_from(from as i32, least, cuffs) {
            best = gain * told;
            found = Some(edge);
        }
    }
    found
}

/// Where the cuff that tells best from row `from` begins, `cuffs` how much of a row is likelier its than the sleeve's;
/// none when it is none.
fn edge_from(from: i32, least: i32, cuffs: impl Fn(i32) -> f64) -> Option<i32> {
    let mut edge = from;
    let mut i = from - 1;
    while i >= least.max(0) && edge - i <= LINE + 1 {
        if cuffs(i) > MOSTLY {
            edge = i;
        }
        i -= 1;
    }
    for _ in 0..ASLANT {
        if edge == 0 || cuffs(edge - 1) <= STRAY {
            break;
        }
        edge -= 1;
    }
    // (The cuff's still, past all that: no edge of it, but shade going on down the sleeve.)
    if edge > 0 && cuffs(edge - 1) > MOSTLY { None } else { Some(edge) }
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

/// How many colours `rows` hold.
fn count(rows: &[Vec<[f64; 3]>]) -> usize {
    rows.iter().map(Vec::len).sum()
}

/// Each row's colours as shares of the boxes they lie in (every colour one, shared between the eight nearest it), and how
/// many boxes there are.
fn boxed(rows: &[Vec<[f64; 3]>]) -> (Vec<Vec<(usize, f64)>>, usize) {
    let side = (256.0 / BOX).ceil() as usize + 1;
    let mut found = HashMap::new();
    let shares = rows
        .iter()
        .map(|row| {
            let mut held = Vec::with_capacity(8 * row.len());
            for colour in row {
                for corner in 0..8 {
                    let (mut share, mut key) = (1.0, 0);
                    for (c, v) in colour.iter().enumerate() {
                        let v = v / BOX;
                        let low = v.floor();
                        let high = corner >> c & 1;
                        share *= if high == 1 { v - low } else { 1.0 - (v - low) };
                        key = key * side + low as usize + high;
                    }
                    if share > 0.0 {
                        let next = found.len();
                        held.push((*found.entry(key).or_insert(next), share));
                    }
                }
            }
            held
        })
        .collect();
    (shares, found.len())
}

/// The sum over the boxes of share · ln(share / n), `n` colours in all: 0 with all in one box, the less the more they are spread.
fn known(shares: impl Iterator<Item = f64>, n: usize) -> f64 {
    shares.map(|share| if share > 0.0 { share * (share / n as f64).ln() } else { 0.0 }).sum()
}
