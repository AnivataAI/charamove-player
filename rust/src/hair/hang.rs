//! Her hair hanging back from a tilt of her head (`hairHang.ts`, `RigHairHang`): gravity stays down while the head
//! tilts. What hangs back is a height's, the same all across the layer: hair side by side moves together, however high
//! each of its locks starts in the drawing. Rear hair comes away from her skull at the top of her face; front hair lies on
//! her brow, all of its layers alike, and hangs free only below her eyes.

use crate::package::{Anchors, Span};
use crate::shell::{clamp, smooth};

/// Heights the hang is worked out at, from where it starts down to the layer's lowest hair.
const STEPS: usize = 32;
/// The share of a head tilt that the lowest hair still takes.
const DRAPE_ROLL_FLOOR: f64 = 0.2;

/// Her head as it carries her hair this frame.
pub struct Carry<'a> {
    /// Her head's own roll, radians, and what her body's lean adds to it in the picture.
    pub roll: f64,
    pub body_tilt: f64,
    /// She stands: her chest has turned all of her hair by that already.
    pub standing: bool,
    pub anchors: &'a Anchors,
}

/// The share of her body's lean a point at `y` takes: none on the canvas cut, all of it from her neck up
/// (`bodyLeanShare`).
fn lean_share(a: &Anchors, y: f64) -> f64 {
    smooth((a.body_pivot.y as f64 - y) / (a.body_pivot.y as f64 - a.neck_bottom as f64).max(1.0))
}

/// The share of her head's roll her hair takes at a height (`headRollShare`): long hair below her neck rolls less with
/// the head, as its lower length rests on her body, and less again down her body as the body's own roll does.
pub(crate) fn roll_share(a: &Anchors, y: f64) -> f64 {
    if y <= a.neck_bottom as f64 {
        return 1.0;
    }
    let share = lean_share(a, y);
    let drape = (a.face.y1 as f64 - a.face.y0 as f64) * 1.5;
    if drape == 0.0 {
        return share;
    }
    share * (1.0 - (1.0 - DRAPE_ROLL_FLOOR) * smooth((y - a.neck_bottom as f64) / drape))
}

/// How much of its tilt rear hair hanging free gives up: a bob nearly all, hair down her back less (it rests on her).
const REAR_SHORT: f64 = 0.96;
const REAR_LONG: f64 = 0.57;
/// Rear hair is a bob down to this many face heights below the top of her face, and long from there on by the second.
const REAR_LONG_FROM: f64 = 1.2;
const REAR_LONG_OVER: f64 = 0.8;
/// How many times sooner hair down her back comes to hang: that slowly, it would go round with her head and show its inside.
const REAR_LONG_SOONER: f64 = 5.0;
/// Front hair at the lower lid, all of it alike: more, and it is drawn over her eyes.
const BROW: f64 = 0.135;
/// Front hair hanging free below the lid, and how far below it, in face heights, a lock must reach to hang so.
const SIDE_LOCK: f64 = 0.95;
const SIDE_LOCK_FROM: f64 = 0.02;
const SIDE_LOCK_OVER: f64 = 0.2;
/// Hair hangs free from this share of the way down from where it starts to its lowest, or from her chin if that is higher.
const FREE_AT: f64 = 0.45;
/// What each gives back at a full turn away from the side her head is tilted to, where her far eye lies against hair that
/// would fall over it; turned the other way, nothing. The fringe gives back all of that by `BROW_TURNED_AT` of a turn.
const BROW_TURNED: f64 = 0.85;
const BROW_TURNED_AT: f64 = 0.5;
const SIDE_LOCK_TURNED: f64 = 0.2;
const REAR_TURNED: f64 = 0.35;
/// The tilt, radians, from which on it counts in full to which side her head is tilted.
const TILTED: f64 = 0.1;

/// `lowerLidY`: the lower edge of her eyes, the lower of the two; the middle of her face where her package marks none.
pub(crate) fn lower_lid(a: &Anchors) -> f64 {
    let lid = |eye: Option<&crate::package::EyeAnchor>| eye.map_or(a.face.center().1, |e| e.y1) as f64;
    lid(a.eye_l.as_ref()).max(lid(a.eye_r.as_ref()))
}

/// What a hang follows as it comes to hang (`HangLag`): where it is by now and how fast it goes.
#[derive(Debug, Clone, Copy, Default)]
struct Lag {
    at: f64,
    speed: f64,
}

impl Lag {
    /// `followHang`: on by `elapsed` seconds toward `target`, critically damped; onto it when it is all but there, or at
    /// once with none. Never past it, nor on the other side of upright: only coming to hang takes a moment. As her head
    /// goes back the hang goes with it, for what was left of it would add to the way her hair is thrown just then.
    fn follow(&mut self, target: f64, rate: f64, elapsed: f64) {
        let behind = self.at - target;
        // (No time, or none that is a number: at once.)
        let moves = elapsed > 0.0;
        if !moves || (behind.abs() < 1e-6 && self.speed.abs() < 1e-5) {
            *self = Lag { at: target, speed: 0.0 };
            return;
        }
        let left = (-rate * elapsed).exp();
        let pull = self.speed + rate * behind;
        self.at = target + (behind + pull * elapsed) * left;
        self.speed = (self.speed - rate * pull * elapsed) * left;
        let nearer = self.at.clamp(target.min(0.0), target.max(0.0));
        if nearer != self.at {
            *self = Lag { at: nearer, speed: 0.0 };
        }
    }
}

/// How one layer of her hair hangs back (`HairHang`).
#[derive(Debug, Clone)]
pub struct Hang {
    /// Where it starts to hang: the top of her face.
    held_y: f64,
    step_y: f64,
    /// How much of its tilt the hair between two of the heights gives up, facing front: on her brow, and hanging free.
    brow: [f64; STEPS],
    free: [f64; STEPS],
    /// What of the free share a full turn gives back.
    free_turned: f64,
    /// How much of the free share it keeps under an ornament that lies on it and on front hair (`crate::ornament_pins`).
    pub(crate) kept: f64,
    /// How fast it comes to hang as her head tilts, rad/s, critically damped. All front hair goes at one rate.
    pub(crate) rate: f64,
    /// Her head's roll and her body's lean it hangs from by now; `settled` false before the first.
    roll: Lag,
    lean: Lag,
    settled: bool,
    /// Its next step hangs it at once, and the one after that (`Hang::still`).
    still: bool,
    /// This frame's offset at each height, from the hair carried with her head.
    offsets: [[f64; 2]; STEPS + 1],
}

/// How her head and her body carry her hair down a height.
struct Shares<R: Fn(f64) -> f64, L: Fn(f64) -> f64> {
    roll: R,
    lean: L,
}

impl Hang {
    /// The hang of a layer whose lowest hair is at `bottom` and whose locks are `ratios` face heights long, her lower lids
    /// at `lid` (`bindHairHang`); none where none hangs.
    pub fn bind(ratios: impl Iterator<Item = f64>, front: bool, face: &Span, bottom: f64, lid: f64) -> Option<Hang> {
        let (held_y, chin) = (face.y0 as f64, face.y1 as f64);
        let longest = ratios.reduce(f64::max)?;
        if bottom <= held_y {
            return None;
        }
        let height = (chin - held_y).max(1.0);
        let from = if front { lid.max(held_y + 1.0) } else { held_y };
        let free_y = (from + FREE_AT * (bottom - from)).min(chin).max(from + 1.0);
        let long = if front { 0.0 } else { smooth(((bottom - held_y) / height - REAR_LONG_FROM) / REAR_LONG_OVER) };
        let share = if front { (SIDE_LOCK - BROW) * smooth(((bottom - from) / height - SIDE_LOCK_FROM) / SIDE_LOCK_OVER) } else { REAR_SHORT + (REAR_LONG - REAR_SHORT) * long };
        let step_y = (bottom - held_y) / STEPS as f64;
        let middle = |step: usize| held_y + step_y * (step as f64 + 0.5);
        Some(Hang {
            held_y,
            step_y,
            brow: std::array::from_fn(|step| if front { BROW * smooth((middle(step) - held_y) / (from - held_y)) } else { 0.0 }),
            free: std::array::from_fn(|step| share * smooth((middle(step) - from) / (free_y - from))),
            free_turned: if front { SIDE_LOCK_TURNED } else { REAR_TURNED },
            kept: 1.0,
            rate: crate::hair::hang_rate(longest, front) * (1.0 + (REAR_LONG_SOONER - 1.0) * long.powi(3)),
            roll: Lag::default(),
            lean: Lag::default(),
            settled: false,
            still: false,
            offsets: [[0.0; 2]; STEPS + 1],
        })
    }

    /// Not drawn meanwhile, it hangs at once from the pose it is next drawn in.
    pub(crate) fn unsettle(&mut self) {
        self.settled = false;
    }

    /// For a package taken in place of another: it hangs at once from the pose of its next step, and from that of the one
    /// after (bodyFrames.ts, whose `hangsStill` unsettles it once that frame's hang is worked out).
    pub(crate) fn still(&mut self) {
        (self.settled, self.still) = (false, true);
    }

    /// Whether any of it hangs back this frame.
    pub(crate) fn hangs(&self) -> bool {
        self.offsets[STEPS] != [0.0; 2]
    }

    /// Works out this frame's hang (`writeHairHang`): down the hair from where it starts, each piece as her head's roll
    /// carries it turned back by its share of the tilt it is left with, so it keeps its length. `yaw`: her head's turn, as
    /// a share of its full turn. It comes to hang over a moment: `elapsed` seconds on from the last frame it hangs from a
    /// tilt that lags her head's, never from more of one than her head has; with none it hangs there at once.
    pub fn write(&mut self, carry: &Carry<'_>, yaw: f64, elapsed: f64) {
        let a = carry.anchors;
        let elapsed = if self.settled { elapsed } else { 0.0 };
        self.roll.follow(carry.roll, self.rate, elapsed);
        self.lean.follow(carry.body_tilt, self.rate, elapsed);
        self.settled = !std::mem::take(&mut self.still);
        // Down a bust less and less of the lean, which turns the layer afterwards; all of it down a standing figure's hair.
        let lean = |y: f64| if carry.standing { 1.0 } else { lean_share(a, y) };
        self.work_out([carry.roll, carry.body_tilt], carry.standing, yaw, a.neck_pivot.y as f64, &Shares { roll: |y| roll_share(a, y), lean });
    }

    /// It hanging at rest from a head tilted by `roll` alone on `a`'s neck, nothing below it for it to rest on and no cut,
    /// with no ornament on it (`hangKept`'s `tilted`).
    pub(crate) fn tilted(&self, roll: f64, a: &Anchors) -> Hang {
        let mut hang = Hang { kept: 1.0, roll: Lag { at: roll, speed: 0.0 }, lean: Lag::default(), ..self.clone() };
        hang.work_out([roll, 0.0], false, 0.0, a.neck_pivot.y as f64, &Shares { roll: |_| 1.0, lean: |_| 1.0 });
        hang
    }

    fn work_out(&mut self, [roll, body_tilt]: [f64; 2], standing: bool, yaw: f64, neck_pivot: f64, shares: &Shares<impl Fn(f64) -> f64, impl Fn(f64) -> f64>) {
        if roll == 0.0 && body_tilt == 0.0 && self.roll.at == 0.0 && self.lean.at == 0.0 {
            self.offsets = [[0.0; 2]; STEPS + 1];
            return;
        }
        let carried = |y: f64| {
            let (s, c) = (roll * (shares.roll)(y)).sin_cos();
            let from_neck = y - neck_pivot;
            [-from_neck * s, from_neck * c]
        };
        let side = clamp((self.roll.at + self.lean.at) / TILTED, -1.0, 1.0);
        let away = -side * yaw;
        let brow = 1.0 - BROW_TURNED * smooth(away / BROW_TURNED_AT);
        let free = self.kept * (1.0 - self.free_turned * smooth(away));
        let (tilt_s, tilt_c) = body_tilt.sin_cos();
        let mut above = carried(self.held_y);
        let (mut across, mut down) = (0.0, 0.0);
        for step in 1..=STEPS {
            let y = self.held_y + self.step_y * step as f64;
            let middle = y - self.step_y / 2.0;
            let below = carried(y);
            let (dx, dy) = (below[0] - above[0], below[1] - above[1]);
            let lean = (shares.lean)(middle);
            let tilt = (-dx).atan2(dy) + body_tilt * lean + (self.roll.at - roll) * (shares.roll)(middle) + (self.lean.at - body_tilt) * lean;
            let (s, c) = (-tilt * (self.brow[step - 1] * brow + self.free[step - 1] * free)).sin_cos();
            across += dx * c - dy * s - dx;
            down += dx * s + dy * c - dy;
            // Upright it reaches lower than it did aslant: hair the canvas cuts still ends on the cut.
            self.offsets[step] = if standing { [across * tilt_c - down * tilt_s, across * tilt_s + down * tilt_c] } else { [across, down * (shares.lean)(y)] };
            above = below;
        }
    }

    /// The hang's offset at rest height `y` (`hairHangOffset`).
    pub fn offset(&self, y: f64) -> [f64; 2] {
        let position = clamp((y - self.held_y) / self.step_y, 0.0, STEPS as f64);
        let index = (position.floor() as usize).min(STEPS - 1);
        let t = position - index as f64;
        let (a, b) = (self.offsets[index], self.offsets[index + 1]);
        [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
    }
}
