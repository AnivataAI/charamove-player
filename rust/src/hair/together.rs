//! Front hair's locks kept together (upstream `hairTogether.ts`). Front hair is cut into locks that lie on one another as
//! drawn, with only a few pixels of hair under each edge. A lock swings by its own length and from its own root, so a head
//! thrown round fast swings one far past the next, and the skin shows between them. Where locks lie together each is let
//! swing apart from how the hair there goes as a whole by a few pixels as it likes, then less and less.

use crate::hair::LINKS;

/// Freely apart, and never further apart, in shares of the face's height.
const FREE: f64 = 0.003;
const MOST: f64 = 0.007;
/// Toward its tip a lock flies loose of the rest, by this many times more at the very end, from this far along it on.
const TIP: f64 = 4.0;
const TIP_FROM: f64 = 0.75;
/// How far apart the places are that the hair's going is worked out at, in shares of the face's height.
const CELL: f64 = 0.05;
/// No more places than this: hair that would take more, over a face of next to no height, is let be.
const MOST_PLACES: f64 = 65536.0;
/// Half a lock's width, as a share of its length, for turning its width with its bend (`LOCK_HALF_WIDTH_SHARE`).
pub(crate) const LOCK_HALF_WIDTH_SHARE: f64 = 0.15;

/// Whether a layer of front hair that starts at `y` starts below the middle of the face, `cy`: it was cut off the hair it
/// lies on and has no root at the hairline to be held by (`isCutOffLock`).
pub(crate) fn is_cut_off_lock(y: f32, cy: f32) -> bool {
    y > cy
}

/// A front-hair layer as it is bound to the rest: its vertices and triangles, how each vertex follows its chains (by vertex,
/// then chain, times that chain's amplitude), how far along them it is and how firmly the hairline holds it.
pub(crate) struct Lock<'a> {
    pub rest: &'a [[f32; 2]],
    pub triangles: Vec<[usize; 3]>,
    pub weights: &'a [f32],
    pub along: &'a [f32],
    pub pins: Option<&'a [f32]>,
    pub chains: Vec<Hung>,
}

/// One of its chains: where its root is across, its amplitude and how long a link of it is.
pub(crate) struct Hung {
    pub root_x: f64,
    pub amplitude: f64,
    pub link_length: f64,
}

/// How the front hair goes as a whole, at places on a grid over it; all its locks share one (`HairGoing`).
#[derive(Debug, Clone)]
pub(crate) struct Going {
    /// What the going is made up of, this frame: how far each joint of each chain is from where it hangs, then the cosine
    /// (less one) and the sine each link has turned by.
    parts: Vec<[f64; 2]>,
    /// Where the links begin in `parts`, after every chain's joints.
    links: usize,
    /// Each place's share of those: `share[from[place]..from[place + 1]]`, each of a part.
    from: Vec<usize>,
    share: Vec<(usize, f32)>,
    /// This frame's going at each place.
    at: Vec<[f64; 2]>,
    /// The furthest one chain can bring a point by its turn, beside its offset.
    reach: f64,
    free: f64,
    most: f64,
    /// No two points of the hair are further apart than they may freely be: there is nothing to keep.
    still: bool,
}

/// One lock's vertices among the places: the four about each, its share of each, and how many times as far it may be apart
/// (`HairTogether`).
#[derive(Debug, Clone)]
pub(crate) struct Together {
    about: Vec<[(usize, f32); 4]>,
    loose: Vec<f32>,
}

/// What a place's hair goes by: how much hair there is, and its share of each part, in the order they came.
#[derive(Clone, Default)]
struct Shares {
    hair: f64,
    of: Vec<(usize, f64)>,
}

impl Shares {
    fn add(&mut self, part: usize, share: f64) {
        match self.of.iter_mut().find(|(p, _)| *p == part) {
            Some((_, sum)) => *sum += share,
            None => self.of.push((part, share)),
        }
    }
}

/// Binds the front hair's locks to one another, over a face so high; one lock alone has none to part from
/// (`bindHairTogether`).
pub(crate) fn bind(locks: &[Lock<'_>], face_height: f64) -> Option<(Going, Vec<Together>)> {
    if locks.len() < 2 {
        return None;
    }
    let cell = CELL * face_height;
    let (mut left, mut top, mut right, mut bottom) = (f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY);
    for p in locks.iter().flat_map(|lock| lock.rest) {
        let (x, y) = (p[0] as f64, p[1] as f64);
        (left, right, top, bottom) = (left.min(x), right.max(x), top.min(y), bottom.max(y));
    }
    left -= cell;
    top -= cell;
    let (across, down) = (((right - left) / cell).ceil() + 2.0, ((bottom - top) / cell).ceil() + 2.0);
    // (Written so that a size that is no number is over it too.)
    let within = cell > 0.0 && across * down <= MOST_PLACES;
    if !within {
        return None;
    }
    let (cols, rows) = (across as usize, down as usize);
    let count: usize = locks.iter().map(|lock| lock.chains.len()).sum();
    let links = count * (LINKS + 1);
    let mut field = vec![Shares::default(); cols * rows];
    let mut first = 0;
    for lock in locks {
        let n = lock.chains.len();
        each_place(lock, [left, top], cell, cols, |place, corners, by| {
            let at = |value: &dyn Fn(usize) -> f32| by[0] * value(corners[0]) as f64 + by[1] * value(corners[1]) as f64 + by[2] * value(corners[2]) as f64;
            let along = at(&|v| lock.along[v]).clamp(0.0, 1.0);
            let pin = lock.pins.map_or(0.0, |pins| at(&|v| pins[v]));
            let shares = &mut field[place];
            shares.hair += 1.0;
            for (k, chain) in lock.chains.iter().enumerate() {
                let weight = (1.0 - pin) * at(&|v| lock.weights[v * n + k]) / chain.amplitude;
                if weight.is_nan() || weight <= 0.0 {
                    continue;
                }
                let (joint, link) = ((first + k) * (LINKS + 1), links + (first + k) * LINKS);
                let down = along * LINKS as f64;
                let upper = (down.floor() as usize).min(LINKS - 1);
                shares.add(joint + upper, weight * ((upper + 1) as f64 - down));
                shares.add(joint + upper + 1, weight * (down - upper as f64));
                // As a lock's width turns with it (`Hair::apply`).
                let reach = LOCK_HALF_WIDTH_SHARE * chain.link_length * LINKS as f64;
                let across = weight * (left + (place % cols) as f64 * cell - chain.root_x).clamp(-reach, reach);
                let middle = (down - 0.5).clamp(0.0, (LINKS - 1) as f64);
                let before = (middle.floor() as usize).min(LINKS - 2);
                shares.add(link + before, across * ((before + 1) as f64 - middle));
                if middle > before as f64 {
                    shares.add(link + before + 1, across * (middle - before as f64));
                }
            }
        });
        first += n;
    }
    let parts = links + count * LINKS;
    let field = even(&even(&field, cols, rows, parts), 1, cols, parts);
    let mut from = vec![0];
    let mut share = Vec::new();
    for shares in &field {
        share.extend(shares.of.iter().map(|&(part, sum)| (part, (sum / shares.hair) as f32)));
        from.push(share.len());
    }
    let longest = locks.iter().flat_map(|lock| &lock.chains).map(|chain| chain.link_length * LINKS as f64).fold(f64::NEG_INFINITY, f64::max);
    let going = Going {
        parts: vec![[0.0; 2]; parts],
        links,
        from,
        share,
        at: vec![[0.0; 2]; field.len()],
        reach: LOCK_HALF_WIDTH_SHARE * longest,
        free: FREE * face_height,
        most: MOST * face_height,
        still: true,
    };
    let together = locks.iter().map(|lock| {
        let about = lock.rest.iter().map(|p| {
            let (x, y) = ((p[0] as f64 - left) / cell, (p[1] as f64 - top) / cell);
            let (u, v) = (x - x.floor(), y - y.floor());
            let first = y.floor() as usize * cols + x.floor() as usize;
            let about = [first, first + 1, first + cols, first + cols + 1];
            // Only by those with hair at them.
            let by = [(1.0 - u) * (1.0 - v), u * (1.0 - v), (1.0 - u) * v, u * v];
            let by: [f64; 4] = std::array::from_fn(|k| if field[about[k]].hair > 0.0 { by[k] } else { 0.0 });
            let sum = by[0] + by[1] + by[2] + by[3];
            std::array::from_fn(|k| (about[k], if sum > 0.0 { (by[k] / sum) as f32 } else { 0.0 }))
        });
        let loose = lock.along.iter().map(|&along| (1.0 + TIP * smoothstep((along as f64 - TIP_FROM) / (1.0 - TIP_FROM))) as f32);
        Together { about: about.collect(), loose: loose.collect() }
    });
    let together = together.collect();
    Some((going, together))
}

/// Each place of the grid a lock's mesh lies over, once, with the corners of the triangle it is in and its share of each.
fn each_place(lock: &Lock<'_>, [left, top]: [f64; 2], cell: f64, cols: usize, mut visit: impl FnMut(usize, [usize; 3], [f64; 3])) {
    let mut seen = std::collections::HashSet::new();
    for &corners in &lock.triangles {
        let [ax, bx, cx] = corners.map(|v| (lock.rest[v][0] as f64 - left) / cell);
        let [ay, by, cy] = corners.map(|v| (lock.rest[v][1] as f64 - top) / cell);
        let area = (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
        if area.abs() < 1e-9 {
            continue;
        }
        for row in ay.min(by).min(cy).ceil() as usize..=ay.max(by).max(cy).floor() as usize {
            for col in ax.min(bx).min(cx).ceil() as usize..=ax.max(bx).max(cx).floor() as usize {
                let (x, y) = (col as f64, row as f64);
                let second = ((x - ax) * (cy - ay) - (y - ay) * (cx - ax)) / area;
                let third = ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / area;
                let place = row * cols + col;
                if second < -1e-6 || third < -1e-6 || second + third > 1.0 + 1e-6 || !seen.insert(place) {
                    continue;
                }
                visit(place, corners, [1.0 - second - third, second, third]);
            }
        }
    }
}

/// Half of each place's and a quarter of each neighbour's `step` before and after it, in lines `length` long.
fn even(field: &[Shares], step: usize, length: usize, parts: usize) -> Vec<Shares> {
    // Where each part is among the place's own, plus one: 0 for one it has none of.
    let mut slot = vec![0usize; parts];
    let near = |place: usize| {
        let at = if step == 1 { place % length } else { place / step };
        [(if at > 0 { place - step } else { place }, 0.25), (place, 0.5), (if at + 1 < length { place + step } else { place }, 0.25)]
    };
    let mut evened = Vec::with_capacity(field.len());
    for place in 0..field.len() {
        let mut out = Shares::default();
        for (near, by) in near(place) {
            out.hair += field[near].hair * by;
            for &(part, share) in &field[near].of {
                if slot[part] == 0 {
                    out.of.push((part, share * by));
                    slot[part] = out.of.len();
                } else {
                    out.of[slot[part] - 1].1 += share * by;
                }
            }
        }
        out.of.iter().for_each(|&(part, _)| slot[part] = 0);
        evened.push(out);
    }
    evened
}

impl Going {
    /// Works out how the hair goes as a whole this frame, by each of its chains' offsets at its joints and turns at its
    /// links' middles, in the order they were bound (`writeFrontHairGoing`).
    pub(crate) fn write<'a>(&mut self, chains: impl Iterator<Item = (&'a [[f32; 2]; LINKS + 1], [f64; LINKS])>) {
        let (mut furthest, mut turned) = (0.0f64, 0.0f64);
        let (joints, links) = self.parts.split_at_mut(self.links);
        let (joints, links) = (joints.as_chunks_mut::<{ LINKS + 1 }>().0, links.as_chunks_mut::<LINKS>().0);
        for ((offsets, turns), (joints, links)) in chains.zip(joints.iter_mut().zip(links)) {
            for (part, offset) in joints.iter_mut().zip(offsets) {
                *part = offset.map(f64::from);
                furthest = furthest.max(part[0] * part[0] + part[1] * part[1]);
            }
            for (part, turn) in links.iter_mut().zip(turns) {
                *part = [turn.cos() - 1.0, turn.sin()];
                turned = turned.max(turn.abs());
            }
        }
        self.still = 2.0 * (furthest.sqrt() + self.reach * turned) <= self.free;
        if self.still {
            return;
        }
        for (at, from) in self.at.iter_mut().zip(self.from.windows(2)) {
            let mut sum = [0.0; 2];
            for &(part, share) in &self.share[from[0]..from[1]] {
                sum[0] += share as f64 * self.parts[part][0];
                sum[1] += share as f64 * self.parts[part][1];
            }
            *at = sum;
        }
    }
}

impl Together {
    /// Keeps a vertex's swing by how the hair around it goes (`keepTogether`).
    pub(crate) fn keep(&self, going: &Going, vertex: usize, [x, y]: [f64; 2]) -> [f64; 2] {
        if going.still {
            return [x, y];
        }
        let loose = self.loose[vertex] as f64;
        let (free, most) = (going.free * loose, going.most * loose);
        let (mut going_x, mut going_y) = (0.0, 0.0);
        for &(place, share) in &self.about[vertex] {
            going_x += share as f64 * going.at[place][0];
            going_y += share as f64 * going.at[place][1];
        }
        let (apart_x, apart_y) = (x - going_x, y - going_y);
        let square = apart_x * apart_x + apart_y * apart_y;
        if square.is_nan() || square <= free * free {
            return [x, y];
        }
        let apart = square.sqrt();
        let kept = (free + (most - free) * (1.0 - ((free - apart) / (most - free)).exp())) / apart;
        [going_x + apart_x * kept, going_y + apart_y * kept]
    }
}

/// Smoothstep on 0…1.
fn smoothstep(value: f64) -> f64 {
    let t = value.clamp(0.0, 1.0);
    t * t * (3.0 - 2.0 * t)
}

#[cfg(test)]
mod tests {
    use super::*;

    /// A face 500 high: apart by 1.5 px freely, by 3.5 at most, and five times that at a lock's very tip.
    const FACE: f64 = 500.0;
    const APART: [f64; 2] = [1.5, 3.5];

    /// One lock's mesh, 4 by 8 cells over `[x0, x1, top, bottom]`, on one chain down its middle.
    struct Drawn {
        rest: Vec<[f32; 2]>,
        along: Vec<f32>,
        root_x: f64,
        length: f64,
    }

    fn drawn([x0, x1, top, bottom]: [f32; 4]) -> Drawn {
        let grid = || (0..=8).flat_map(|row| (0..=4).map(move |col| (row as f32, col as f32)));
        Drawn {
            rest: grid().map(|(row, col)| [x0 + (x1 - x0) * col / 4.0, top + (bottom - top) * row / 8.0]).collect(),
            along: grid().map(|(row, _)| row / 8.0).collect(),
            root_x: (x0 + x1) as f64 / 2.0,
            length: (bottom - top) as f64,
        }
    }

    fn bound(locks: &[Drawn]) -> Option<(Going, Vec<Together>)> {
        let weights = vec![1.0; 45];
        let locks: Vec<Lock<'_>> = locks
            .iter()
            .map(|lock| Lock {
                rest: &lock.rest,
                triangles: (0..32).map(|n| n / 4 * 5 + n % 4).flat_map(|a| [[a, a + 1, a + 5], [a + 1, a + 6, a + 5]]).collect(),
                weights: &weights,
                along: &lock.along,
                pins: None,
                chains: vec![Hung { root_x: lock.root_x, amplitude: 1.0, link_length: lock.length / LINKS as f64 }],
            })
            .collect();
        bind(&locks, FACE)
    }

    /// Swings each lock's tip so far aside, as an even slope from its root.
    fn swing(going: &mut Going, far: &[f64]) {
        let offsets: Vec<[[f32; 2]; LINKS + 1]> = far.iter().map(|far| std::array::from_fn(|k| [(far * k as f64 / LINKS as f64) as f32, 0.0])).collect();
        going.write(offsets.iter().map(|o| (o, [0.0; LINKS])));
    }

    /// How far aside the vertex in the middle of a row goes, kept with the rest, its lock's tip swung so `far`.
    fn goes(going: &Going, lock: &Together, far: f64, row: usize) -> f64 {
        lock.keep(going, row * 5 + 2, [far * row as f64 / 8.0, 0.0])[0]
    }

    #[test]
    fn locks_that_swing_apart_by_less_than_they_freely_may_are_left_exactly_as_they_swing() {
        let (mut going, locks) = bound(&[drawn([100.0, 200.0, 50.0, 250.0]), drawn([180.0, 280.0, 50.0, 250.0])]).unwrap();
        swing(&mut going, &[0.6, -0.6]);
        assert!(going.still);
        // And where the whole swings far, but all of it alike.
        swing(&mut going, &[30.0, 31.0]);
        assert!(!going.still);
        for (lock, far) in locks.iter().zip([30.0, 31.0]) {
            assert!((0..=8).all(|row| goes(&going, lock, far, row) == far * row as f64 / 8.0));
        }
    }

    #[test]
    fn a_lock_flung_past_the_one_it_lies_on_is_kept_near_it_the_closer_the_further_it_is_from_its_tip() {
        // A long lock's middle beside a short one's tip.
        let [free, most] = APART;
        let (mut going, locks) = bound(&[drawn([100.0, 220.0, 50.0, 450.0]), drawn([110.0, 210.0, 50.0, 250.0])]).unwrap();
        swing(&mut going, &[10.0, 80.0]);
        let (long, short) = (|row| goes(&going, &locks[0], 10.0, row), |row| goes(&going, &locks[1], 80.0, row));
        // At the same height: half way down the one, three quarters down the other.
        let apart = short(6) - long(3);
        assert!(apart > 2.0 * free && apart <= 2.0 * most, "{apart}");
        // The tip flies looser, and still goes further than the rest.
        let tip = short(8) - long(4);
        assert!(tip > 2.0 * most && tip <= 6.0 * most, "{tip}");
    }

    #[test]
    fn it_keeps_more_the_further_apart_they_are_without_a_jump() {
        let most = APART[1];
        let (mut going, locks) = bound(&[drawn([100.0, 200.0, 50.0, 250.0]), drawn([100.0, 200.0, 50.0, 250.0])]).unwrap();
        let mut before = 0.0;
        for far in (0..=240).map(|n| n as f64 / 4.0) {
            swing(&mut going, &[far, -far]);
            let now = goes(&going, &locks[0], far, 4);
            assert!(now >= before - 1e-6 && now - before <= 0.125 + 1e-6 && now <= most, "{far}: {before} to {now}");
            before = now;
        }
        assert!(before > most - 0.1);
    }

    #[test]
    fn one_lock_alone_and_hair_over_a_face_of_next_to_no_height_are_let_be() {
        assert!(bound(&[drawn([100.0, 200.0, 50.0, 250.0])]).is_none());
        let rest = [[0.0, 0.0], [100.0, 0.0], [0.0, 100.0]];
        let lock = || Lock { rest: &rest, triangles: vec![[0, 1, 2]], weights: &[1.0; 3], along: &[0.0, 0.0, 1.0], pins: None, chains: vec![Hung { root_x: 0.0, amplitude: 1.0, link_length: 20.0 }] };
        assert!(bind(&[lock(), lock()], 100.0).is_some());
        assert!(bind(&[lock(), lock()], 1.0).is_none() && bind(&[lock(), lock()], 0.0).is_none());
    }

    #[test]
    fn only_a_lock_that_starts_below_the_middle_of_the_face_is_one_cut_off_the_hair_it_lies_on() {
        assert_eq!([40.0, 200.0, 250.0, 260.0].map(|y| is_cut_off_lock(y, 250.0)), [false, false, false, true]);
    }
}
