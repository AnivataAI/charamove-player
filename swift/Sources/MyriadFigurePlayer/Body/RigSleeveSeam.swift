import Foundation

/// A standing figure's sleeve and the garment it hangs behind (sleeveSeam.ts). The two were cut from one picture and may
/// meet edge to edge with nothing painted under. On the side turned toward the viewer the garment rounds the chest as well as
/// the trunk, and the arm, a coarser mesh and a little behind it in a quick turn, does not follow it to the pixel: they part,
/// and what is behind her shows through at the armpit. So wherever the arm's inner edge would part from the garment it is
/// drawn in under it, the rest of the sleeve following the less the further out, and its outer edge not at all. (By how far
/// they part, not by the way she faces, so nothing snaps as she turns through the front with her arm still behind. What the
/// garment hides of a sleeve on the side turned away is RigSleeveCover's.)
public enum RigSleeveSeam {
    /// SOLID_ALPHA: a pixel at least this opaque lets nothing behind it through to speak of.
    static let solidAlpha: UInt8 = 224
    /// TOUCH: the two meet in a row where they are no further apart than this share of the sleeve's width, its widest.
    static let touch = 0.02
    /// LAP: how far in under the garment the arm's edge is kept on the side turned toward the viewer, times the turn's sine: the
    /// first share of that width, but no more than the second of its width there, or its narrow top would be bent at the shoulder.
    static let lap = (0.2, 0.25)
    /// MOST: it is drawn in by no more than this share of the sleeve's width there.
    static let most = 0.5
    /// FADE_ROWS: it lets go over this many rows, past the last that meet.
    static let fadeRows = 6.0

    /// Where an arm meets the garment over it, per vertex of its mesh (SleeveSeamBinding; canvas x, at rest).
    public struct Binding: Decodable, Sendable, Equatable {
        /// The side of the body the arm is on: 1 toward +x.
        public let side: Double
        /// The sleeve's width at its widest.
        public let widest: Double
        /// The garment's outer edge, where it is solid.
        public let garment: [Float]
        /// The arm's edge toward the body's middle, where it is solid, and its outer one.
        public let arm, far: [Float]
        /// How much of this holds at the vertex: all where the two meet.
        public let share: [Float]

        func fits(_ count: Int) -> Bool {
            side.isFinite && widest.isFinite && [garment, arm, far, share].allSatisfy { $0.count == count && $0.allSatisfy(\.isFinite) }
        }
        /// Whether it holds at a vertex.
        func holds(_ vertex: Int) -> Bool {
            vertex < share.count && share[vertex] > 0
        }
    }

    /// bindSleeveSeam: reads where an arm drawn behind the trunk's garments meets them, for the points in `rest`; nil where
    /// it does not. `own`: the arm's pixels; `art`: another layer's.
    public static func bind(rest: [SIMD2<Float>], source: RigFigureColumns.Limb, own: RigContactRaster?, layers: [RigFigureColumns.Limb], art: (RigFigureColumns.Limb) -> RigContactRaster?) -> Binding? {
        guard let own = RigSleeveCover.readable(own), source.w > 1, source.h > 1 else { return nil }
        let over = RigSleeveCover.garments(layers, art)
        if over.isEmpty { return nil }
        let rows = RigSleeveCover.rows
        let side = RigSleeveCover.side(of: source, over)
        // Every edge as a distance outward from the canvas's zero.
        var arm = [Double](repeating: .nan, count: rows), far = arm, garment = arm
        var share = [Double](repeating: 0, count: rows)
        var widest = 0.0
        for row in 0..<rows {
            let down = (Double(row) + 0.5) / Double(rows)
            let py = min(own.height - 1, Int(floor(down * Double(own.height))))
            var first = -1, last = -1
            for px in 0..<own.width where own.pixels[(py * own.width + px) * 4 + 3] >= solidAlpha {
                if first < 0 { first = px }
                last = px + 1
            }
            if first < 0 { continue }
            let left = source.x + Double(first) / Double(own.width) * source.w
            let right = source.x + Double(last) / Double(own.width) * source.w
            arm[row] = side > 0 ? left : -right
            far[row] = side > 0 ? right : -left
            widest = max(widest, right - left)
        }
        let reach = Int(ceil(widest * touch))
        for row in 0..<rows where !arm[row].isNaN {
            let down = (Double(row) + 0.5) / Double(rows)
            let y = source.y + down * source.h
            // The outermost solid pixel of the garments over the arm's inner edge, or as near inward of it as counts as
            // meeting it.
            var out = -reach
            while Double(out) <= far[row] - arm[row] {
                let at = arm[row] + Double(out)
                let x = side * (at + 0.5)
                if over.contains(where: { RigSleeveCover.opacity($0.layer, $0.pixels, x, y) >= solidAlpha }) {
                    garment[row] = at + 1
                    share[row] = 1
                } else if out >= 0 {
                    break
                }
                out += 1
            }
        }
        if !share.contains(1) { return nil }
        // A row where they do not meet takes the nearest one's garment that does, the less the further it is; one with no
        // arm, its neighbour's arm.
        let met = garment, measured = arm
        for row in 0..<rows {
            if measured[row].isNaN {
                let at = RigSleeveCover.nearest(measured, row)
                arm[row] = measured[at]
                far[row] = far[at]
            }
            if !met[row].isNaN { continue }
            let at = RigSleeveCover.nearest(met, row)
            garment[row] = met[at]
            share[row] = max(0, 1 - Double(abs(row - at)) / fadeRows)
        }
        func bound(_ values: [Double], _ sign: Double) -> [Float] { RigSleeveCover.atRows(values, sign, source, rest) }
        return .init(side: side, widest: widest, garment: bound(garment, side), arm: bound(arm, side), far: bound(far, side), share: bound(share, 1))
    }

    /// joinedSleeveX: where a sleeve's point drawn at `x` in the turn goes to keep it joined to the garment: `armOffset` is
    /// how far the turn takes the arm's own inner edge there (`seam.arm`), `turned` where it takes the garment's edge
    /// (`seam.garment`), and `amount` the turn's sine as far as it is shown.
    public static func place(_ x: Double, vertex: Int, seam: Binding, armOffset: Double, turned: Double, amount: Double) -> Double {
        let side = seam.side
        let arm = Double(seam.arm[vertex]), garment = Double(seam.garment[vertex])
        let width = side * (Double(seam.far[vertex]) - arm)
        if !(width > 0) { return x }
        // Outward from the garment's edge: where the arm's own is now, and where it may be at most.
        let edge = arm + armOffset
        let now = side * (edge - turned)
        let lapped = min(lap.0 * seam.widest, lap.1 * width) * max(0, -side * amount)
        let kept = max(0, side * (arm - garment)) - lapped
        if now <= kept { return x }
        // (On past its inner edge as well, or in a mesh cell across that edge it would be drawn in too little.)
        let out = max(-1, min(1, side * (x - edge) / width))
        return x - side * min(now - kept, width * most) * (1 - out) * Double(seam.share[vertex])
    }
}
