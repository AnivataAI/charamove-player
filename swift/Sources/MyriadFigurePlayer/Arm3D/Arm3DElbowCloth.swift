import Foundation

/// The cloth a bust's bent elbow wears where its gesture's picture shows none: taken from up the forearm's sleeve, short of
/// its cuff (`arm3dElbowCloth.ts`; rust/src/arm3d/elbow_cloth.rs).
extension Arm3D {
    /// How far up the forearm (elbow 0, wrist 1) the elbow's undrawn cloth is taken from, first to last.
    private static let elbowFrom = [0.45, 0.3, 0.6]
    // The sleeve's rows looked at, a step apart, from a little up the upper arm's side of the elbow; and across each.
    private static let clothStep = 0.01, elbowRows = 10, clothAcross = 7
    /// The cuff's own colour is that of the rows this far short of the sleeve's end (its mouth's shaded lining left out, and
    /// what lies past it: the arm's skin).
    private static let cuffRows = (0.15, 0.03)
    /// A cuff no further off the elbow's cloth than this (the three channels, 0–255, taken together as a distance) is the same
    /// cloth.
    private static let cuffApart = 60.0
    /// How much of a row may look like the cuff and be the sleeve still (a fold's light, a stitch).
    private static let clothStray = 0.1
    /// A line of the sleeve's own colour across the cuff, no wider than this many rows, is the cuff's still: past it most of a
    /// row is.
    private static let cuffLine = 6, clothMostly = 0.5
    /// What changes colour further from the sleeve's end than this is no cuff (a sleeve in shade at the elbow).
    private static let longestCuff = 0.5
    /// Its edge runs aslant, over this many rows at most (what goes on past them is the sleeve's: a fold's light along it),
    /// and its outline is short of it.
    private static let cuffAslant = 8
    private static let cuffShort = 0.02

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
        let end = shape.cuff - cuffRows.1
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
        let cuffRow = Swift.max(asInt(((shape.cuff - cuffRows.0) / clothStep - 1e-6).rounded(.up)) + elbowRows, 0)
        let atElbow = Array(rows.prefix(2 * elbowRows + 1))
        guard let elbow = meanColour(atElbow), let cuff = meanColour(Array(rows.dropFirst(cuffRow))) else { return end }
        if apart(cuff, elbow) < cuffApart * cuffApart { return end }
        // (The cuff's colours at the elbow too: a pattern, no cuff to stop at.)
        if cuffShare(atElbow.flatMap { $0 }, elbow, cuff) > 2 * clothStray { return end }
        var from = cuffRow
        for i in stride(from: cuffRow - 1, through: 0, by: -1) {
            if from - i > cuffLine + 1 { break }
            if cuffShare(rows[i], elbow, cuff) > clothMostly { from = i }
        }
        for _ in 0..<cuffAslant {
            if from == 0 || cuffShare(rows[from - 1], elbow, cuff) <= clothStray { break }
            from -= 1
        }
        let start = Double(from - elbowRows) * clothStep
        return shape.cuff - start > longestCuff ? end : start - cuffShort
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

    /// The mean colour of `rows`; none with too little drawn there to say.
    private static func meanColour(_ rows: [[V3]]) -> V3? {
        var sum = V3.zero
        var n = 0
        for row in rows {
            for c in row { sum += c }
            n += row.count
        }
        return n < 20 ? nil : sum / Double(n)
    }

    /// How far two colours are apart, squared.
    private static func apart(_ a: V3, _ b: V3) -> Double {
        let d = a - b
        return d.x * d.x + d.y * d.y + d.z * d.z
    }

    /// How much of `row` is nearer the cuff's colour than the elbow's (nothing drawn there: all, as the row past it).
    private static func cuffShare(_ row: [V3], _ elbow: V3, _ cuff: V3) -> Double {
        if row.isEmpty { return 1 }
        var n = 0
        for c in row where apart(c, cuff) < apart(c, elbow) { n += 1 }
        return Double(n) / Double(row.count)
    }
}
