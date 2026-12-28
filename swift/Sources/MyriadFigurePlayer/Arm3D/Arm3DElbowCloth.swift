import Foundation

/// The cloth a bust's bent elbow wears where its gesture's picture shows none: taken from up the forearm's sleeve, short of
/// its cuff (`arm3dElbowCloth.ts`; rust/src/arm3d/elbow_cloth.rs).
extension Arm3D {
    /// How far up the forearm (elbow 0, wrist 1) the elbow's undrawn cloth is taken from, first to last.
    private static let elbowFrom = [0.45, 0.3, 0.6]
    // The sleeve's rows looked at, a step apart, from a little up the upper arm's side of the elbow; and across each.
    private static let clothStep = 0.01, elbowRows = 10, clothAcross = 7
    /// Short of the sleeve's end by this much: its mouth's shaded lining, and past it the arm's skin.
    private static let sleeveMouth = 0.03
    /// Colours are counted in boxes this wide (0–255), each shared between the boxes nearest it.
    private static let colourBox = 20.0
    /// What of either side of a cuff's edge must be drawn, at the least: two rows of it, near enough.
    private static let fewestColours = 20
    /// How well the sleeve's colours to one side of an edge must tell from those to the other (0 not at all, 1 wholly) for it
    /// to be a cuff's: less is the folds and the print of one cloth.
    private static let cuffTold = 0.15
    /// What changes colour further from the sleeve's end than this is no cuff (a sleeve in shade at the elbow).
    private static let longestCuff = 0.5
    /// A line of the sleeve's own colour across the cuff, no wider than this many rows, is the cuff's still: past it most of a
    /// row is.
    private static let cuffLine = 6, cuffMostly = 0.5
    /// A cuff's edge runs aslant, over this many rows at most, down to where no more of a row than this is the cuff's (what
    /// goes on past them is the sleeve's: a fold's light along it); and its outline is short of it.
    private static let cuffAslant = 8, clothStray = 0.1, cuffShort = 0.02

    /// `Arm3DElbowCloth`: where a bust's elbow takes the cloth its picture does not show: how far off each piece reads it
    /// (the picture's pixels), and the line none is read past (`x * upTo.x + y * upTo.y <= upTo.z`).
    struct ElbowCloth: Sendable, Equatable {
        var shifts: [P2]
        var upTo: V3?
    }

    /// `arm3DPlainSleeve`: how far along the forearm (elbow 0, wrist 1) its sleeve is the cloth it is at the elbow: to where
    /// a cuff of another colour begins, or with none to its end (infinity for an elbow drawn bare: its skin goes on to the
    /// wrist). Read off `arm`, the gesture's arm alone (straight RGBA), where `toArm` puts the picture's points.
    static func plainSleeve(_ arm: [UInt8], _ width: Int, _ height: Int, _ shape: Shape, _ pose: Pose, _ toArm: (Double, Double) -> P2) -> Double {
        if shape.shortSleeve != nil || bareFromElbow(shape) { return .infinity }
        let fx = pose.w.x - pose.e.x, fy = pose.w.y - pose.e.y
        let seen = hypot(fx, fy)
        if seen < 1e-6 { return .infinity }
        var drawn = shape
        if let r = shape.drawnRadius { drawn.radius = r }
        let end = shape.cuff - sleeveMouth
        let last = asInt((end / clothStep + 1e-6).rounded(.down))
        var rows: [[V3]] = []
        for i in stride(from: -elbowRows, through: last, by: 1) {
            let t = Double(i) * clothStep
            let v = 0.5 + 0.5 * fmin(fmax(t, 0) / shape.cuff, 1)
            let r = sleeveRadius(drawn, v)
            let aside = sleeveAside(drawn, pose.e, pose.w, v, 0)
            var row: [V3] = []
            for j in -clothAcross...clothAcross {
                let off = 0.1 * Double(j) * r
                let px: Double = pose.e.x + fx * t + aside.x - fy / seen * off
                let py: Double = pose.e.y + fy * t + aside.y + fx / seen * off
                let at = toArm(px, py)
                let x = at.x.rounded(.down), y = at.y.rounded(.down)
                if x < 0 || y < 0 || x >= Double(width) || y >= Double(height) { continue }
                let o = (Int(y) * width + Int(x)) * 4
                if arm[o + 3] >= 128 { row.append(V3(Double(arm[o]), Double(arm[o + 1]), Double(arm[o + 2]))) }
            }
            rows.append(row)
        }
        let least = asInt(((shape.cuff - longestCuff) / clothStep - 1e-6).rounded(.up)) + elbowRows
        guard let from = cuffFrom(rows, least) else { return end }
        return Double(from - elbowRows) * clothStep - cuffShort
    }

    /// The row of `rows` (the elbow's first) a cuff begins at: where the colours below and those above tell best from each
    /// other, whatever they are, a narrow trim's as a wide cuff's, of the places from `least` up; then down its lines and its
    /// slant. Nil with no such place.
    private static func cuffFrom(_ rows: [[V3]], _ least: Int) -> Int? {
        let (shares, boxes) = boxed(rows)
        var all = [Double](repeating: 0, count: boxes)
        for row in shares { for (box, share) in row { all[box] += share } }
        let total = colourCount(rows)
        let whole: Double = known(all, total)
        var below = [Double](repeating: 0, count: boxes)
        var above = below
        var found: Int?
        var best = 0.0, under = 0
        for from in stride(from: 1, to: rows.count, by: 1) {
            for (box, share) in shares[from - 1] { below[box] += share }
            under += rows[from - 1].count
            let over = total - under
            if from < least || under < fewestColours || over < fewestColours { continue }
            // (What is known of a colour by the side it is on, of what there is to know: the sides' information.)
            for box in 0..<boxes { above[box] = fmax(all[box] - below[box], 0) }
            let gain: Double = known(below, under) + known(above, over) - whole
            let u = Double(under), o = Double(over), t = Double(total)
            let toKnow: Double = -(u * log(u / t) + o * log(o / t))
            let told: Double = gain / toKnow
            // (As good as the best is the lower one's, whichever way its last digit fell.)
            if told < cuffTold || gain * told <= best * (1 + 1e-9) { continue }
            let edge = edgeFrom(from, least) { row in
                var n = 0.0, sum = 0.0
                for (box, share) in shares[row] {
                    sum += share
                    let inSleeve: Double = below[box]
                    if (all[box] - inSleeve) * u > inSleeve * o { n += share }
                }
                return sum == 0 ? 0 : n / sum
            }
            guard let edge else { continue }
            best = gain * told
            found = edge
        }
        return found
    }

    /// Where the cuff that tells best from row `from` begins, `cuffs` how much of a row is likelier its than the sleeve's; nil
    /// when it is none.
    private static func edgeFrom(_ from: Int, _ least: Int, _ cuffs: (Int) -> Double) -> Int? {
        var edge = from
        for i in stride(from: from - 1, through: Swift.max(least, 0), by: -1) {
            if edge - i > cuffLine + 1 { break }
            if cuffs(i) > cuffMostly { edge = i }
        }
        for _ in 0..<cuffAslant {
            if edge == 0 || cuffs(edge - 1) <= clothStray { break }
            edge -= 1
        }
        // (The cuff's still, past all that: no edge of it, but shade going on down the sleeve.)
        return edge > 0 && cuffs(edge - 1) > cuffMostly ? nil : edge
    }

    /// `arm3DElbowCloth`: where the elbow's cloth is taken from: as far up the forearm as `elbowFrom` says, nearer where the
    /// sleeve is its own cloth only to `plain`.
    static func elbowCloth(_ shape: Shape, _ pose: Pose, _ plain: Double) -> ElbowCloth {
        let fx = pose.w.x - pose.e.x, fy = pose.w.y - pose.e.y
        let seen = fmax(hypot(fx, fy), 1e-6)
        // All of the elbow, as wide as it is, taken from short of there: the folds in one piece.
        let whole = fmax(plain - sleeveRadius(shape, 0.5) / seen, 0)
        let from = whole < elbowFrom[0] ? [whole] + elbowFrom : elbowFrom
        let shifts = from.map { (along: Double) -> P2 in
            let aside = sleeveAside(shape, pose.e, pose.w, 0.5 + 0.5 * fmin(along / fmax(shape.cuff, 1e-6), 1), 0)
            return P2(fx * along + aside.x, fy * along + aside.y)
        }
        if !plain.isFinite { return ElbowCloth(shifts: shifts, upTo: nil) }
        let start: Double = (pose.e.x * fx + pose.e.y * fy) / seen
        return ElbowCloth(shifts: shifts, upTo: V3(fx / seen, fy / seen, start + plain * seen))
    }

    /// How many colours `rows` hold.
    private static func colourCount(_ rows: [[V3]]) -> Int {
        rows.reduce(0) { $0 + $1.count }
    }

    /// Each row's colours as shares of the boxes they lie in (every colour one, shared between the eight nearest it), and how
    /// many boxes there are.
    private static func boxed(_ rows: [[V3]]) -> (shares: [[(box: Int, share: Double)]], boxes: Int) {
        let side = Int((256 / colourBox).rounded(.up)) + 1
        var found: [Int: Int] = [:]
        let shares = rows.map { row -> [(box: Int, share: Double)] in
            var held: [(box: Int, share: Double)] = []
            for colour in row {
                for corner in 0..<8 {
                    var share = 1.0, key = 0
                    for c in 0..<3 {
                        let v: Double = colour[c] / colourBox
                        let low = v.rounded(.down)
                        let high = (corner >> c) & 1
                        share *= high == 1 ? v - low : 1 - (v - low)
                        key = key * side + Int(low) + high
                    }
                    if share <= 0 { continue }
                    let box = found[key] ?? found.count
                    found[key] = box
                    held.append((box: box, share: share))
                }
            }
            return held
        }
        return (shares, found.count)
    }

    /// The sum over the boxes of share · ln(share / n), `n` colours in all: 0 with all in one box, the less the more they are
    /// spread.
    private static func known(_ shares: [Double], _ n: Int) -> Double {
        var sum = 0.0
        for share in shares where share > 0 { sum += share * log(share / Double(n)) }
        return sum
    }
}
