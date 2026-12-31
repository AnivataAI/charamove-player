import Foundation

/// What a standing figure's sleeve keeps hidden under an open garment in its turn (sleeveCover.ts). On the side turned
/// away an arm drawn behind the body's clothing goes round as a column of its own (RigTorso.figureSleeveOffsetX) while the
/// garment over it, a cardigan's front panel, is squeezed on the trunk's far side: the part of the sleeve that was painted
/// in under the panel, and never meant to be seen, would come out past its front edge over the skirt. So the sleeve is
/// drawn in under the panel, over the panel's own width and no further: what shows of it outside stays. An arm that comes
/// out past the panel's front edge as it is drawn (hands clasped, a forearm across) was meant to be seen there, and is
/// left alone.
public enum RigSleeveCover {
    /// ROWS: read in this many rows down the arm's drawing, as its column is.
    static let rows = 48
    /// DRAWN_ALPHA: a pixel at least this opaque is drawn.
    static let drawnAlpha: UInt8 = 48
    /// NEIGHBOURS: a row is taken to be covered no further than its neighbours this many rows either way.
    static let neighbours = 2
    /// FADE_ROWS: the drawing in lets go over this many rows, past the last covered one and toward one it leaves alone.
    static let fadeRows = 6.0
    /// INSET: the sleeve is kept in from the panel's front edge by this share of the panel's width, where it was drawn so far in;
    /// and it is left alone where it was drawn that far out past the edge.
    static let inset = 0.12

    /// An arm's part under the garment over it, per vertex of its mesh (SleeveCoverBinding; canvas x, at rest).
    public struct Binding: Decodable, Sendable, Equatable {
        /// The side of the body the arm is on: 1 toward +x.
        public let side: Double
        /// The garment's edge toward the body's middle, and its outer one.
        public let inner, outer: [Float]
        /// The arm's own edge toward the body's middle.
        public let arm: [Float]
        /// How much of this holds at the vertex: all where it is covered.
        public let share: [Float]

        func fits(_ count: Int) -> Bool {
            side.isFinite && [inner, outer, arm, share].allSatisfy { $0.count == count && $0.allSatisfy(\.isFinite) }
        }
        /// Whether it holds at a vertex in a turn: on the side turned away.
        func holds(_ vertex: Int, _ rotation: RigTorso.Rotation) -> Bool {
            vertex < share.count && share[vertex] > 0 && side * rotation.yawSine > 0
        }
    }

    /// A garment of the trunk, and its pixels.
    typealias Garment = (layer: RigFigureColumns.Limb, pixels: RigContactRaster)

    static func readable(_ p: RigContactRaster?) -> RigContactRaster? {
        p.flatMap { $0.width > 0 && $0.height > 0 && $0.pixels.count >= $0.width * $0.height * 4 ? $0 : nil }
    }

    /// How opaque a garment is at a point of the canvas.
    static func opacity(_ layer: RigFigureColumns.Limb, _ art: RigContactRaster, _ x: Double, _ y: Double) -> UInt8 {
        let px = floor((x - layer.x) / layer.w * Double(art.width))
        let py = floor((y - layer.y) / layer.h * Double(art.height))
        if px < 0 || py < 0 || px >= Double(art.width) || py >= Double(art.height) { return 0 }
        return art.pixels[(Int(py) * art.width + Int(px)) * 4 + 3]
    }

    /// garmentsOver: the trunk's garments, of those drawn over an arm.
    static func garments(_ layers: [RigFigureColumns.Limb], _ art: (RigFigureColumns.Limb) -> RigContactRaster?) -> [Garment] {
        layers.filter { $0.role == "topwear" && !RigLayerSemantics.isLiningPiece($0.name) && $0.w > 1 && $0.h > 1 }
            .compactMap { layer in readable(art(layer)).map { (layer: layer, pixels: $0) } }
    }

    /// The canvas the garments span, across.
    private static func span(_ over: [Garment]) -> (Double, Double) {
        (over.map { $0.layer.x }.min()!, over.map { $0.layer.x + $0.layer.w }.max()!)
    }

    /// sideOf: the side of the body an arm is on, by the garments over it: 1 toward +x.
    static func side(of arm: RigFigureColumns.Limb, _ over: [Garment]) -> Double {
        let (low, high) = span(over)
        return arm.x + arm.w / 2 >= (low + high) / 2 ? 1 : -1
    }

    /// What the rows down an arm's drawing say at each of its vertices `rest`, between them smoothly.
    static func atRows(_ values: [Double], _ sign: Double, _ source: RigFigureColumns.Limb, _ rest: [SIMD2<Float>]) -> [Float] {
        rest.map { p in
            let down = (Double(p.y) - source.y) / source.h
            let at = max(0, min(Double(rows - 1), down * Double(rows) - 0.5))
            let row = min(rows - 2, Int(floor(at)))
            let value = values[row] + (values[row + 1] - values[row]) * (at - Double(row))
            return Float(sign * value)
        }
    }

    /// The nearest row that has a value.
    static func nearest(_ values: [Double], _ row: Int) -> Int {
        for k in 1..<rows {
            if row - k >= 0, !values[row - k].isNaN { return row - k }
            if row + k < rows, !values[row + k].isNaN { return row + k }
        }
        return row
    }

    /// bindSleeveCover: reads what covers an arm drawn behind the trunk's garments, for the points in `rest`; nil when
    /// nothing does. `own`: the arm's pixels; `art`: another layer's.
    public static func bind(rest: [SIMD2<Float>], source: RigFigureColumns.Limb, own: RigContactRaster?, layers: [RigFigureColumns.Limb], art: (RigFigureColumns.Limb) -> RigContactRaster?) -> Binding? {
        guard let own = readable(own), source.w > 1, source.h > 1 else { return nil }
        let over = garments(layers, art)
        if over.isEmpty { return nil }
        let side = Self.side(of: source, over)
        let (low, high) = span(over)
        let from = Int(floor(low)), to = Int(ceil(high))
        // Every edge as a distance outward from the canvas's zero, so that "inner" is the smaller on either side.
        var inner = [Double](repeating: .nan, count: rows), outer = inner, arm = inner
        for row in 0..<rows {
            let down = (Double(row) + 0.5) / Double(rows)
            let y = source.y + down * source.h
            let py = min(own.height - 1, Int(floor(down * Double(own.height))))
            var first = -1, last = -1
            for px in 0..<own.width where own.pixels[(py * own.width + px) * 4 + 3] >= drawnAlpha {
                if first < 0 { first = px }
                last = px + 1
            }
            if first < 0 { continue }
            let left = source.x + Double(first) / Double(own.width) * source.w
            let right = source.x + Double(last) / Double(own.width) * source.w
            arm[row] = side > 0 ? left : -right
            // The run of cloth across this row that covers most of the arm.
            var most = 0.0
            var start: Double?
            for column in from...to {
                let x = Double(column)
                let cloth = column < to && over.contains { opacity($0.layer, $0.pixels, x + 0.5, y) >= drawnAlpha }
                if cloth {
                    if start == nil { start = x }
                    continue
                }
                guard let began = start else { continue }
                let covered = min(x, right) - max(began, left)
                if covered > most {
                    most = covered
                    inner[row] = side > 0 ? began : -x
                    outer[row] = side > 0 ? x : -began
                }
                start = nil
            }
        }
        let covered = inner, measured = arm
        var share = [Double](repeating: 0, count: rows), edge = share
        for row in 0..<rows where !covered[row].isNaN {
            share[row] = 1
            edge[row] = covered[row]
            for k in max(0, row - neighbours)...min(rows - 1, row + neighbours) where !covered[k].isNaN {
                // (Never past its own outer edge.)
                edge[row] = max(edge[row], min(covered[k], outer[row] - 1))
            }
        }
        if !share.contains(1) { return nil }
        // A row with nothing over it takes the nearest one's that has, the less the further it is; one with no arm, its
        // neighbour's arm.
        for row in 0..<rows {
            if measured[row].isNaN { arm[row] = measured[nearest(measured, row)] }
            if !covered[row].isNaN { continue }
            let at = nearest(covered, row)
            edge[row] = edge[at]
            outer[row] = outer[at]
            share[row] = max(0, 1 - Double(abs(row - at)) / fadeRows)
        }
        for row in 0..<rows {
            let past = (edge[row] - arm[row]) / ((outer[row] - edge[row]) * inset)
            share[row] *= max(0, min(1, 1 - past))
        }
        // (From row to row no faster than it lets go, or the arm would be sheared there.)
        for row in 1..<rows { share[row] = min(share[row], share[row - 1] + 1 / fadeRows) }
        for row in (0..<rows - 1).reversed() { share[row] = min(share[row], share[row + 1] + 1 / fadeRows) }
        func bound(_ values: [Double], _ sign: Double) -> [Float] { atRows(values, sign, source, rest) }
        return .init(side: side, inner: bound(edge, side), outer: bound(outer, side), arm: bound(arm, side), share: bound(share, 1))
    }

    /// coveredSleeveX: where a covered sleeve's point drawn at `x` in the turn goes: `armOffset` is how far the turn takes
    /// the arm's own inner edge there (`cover.arm`). The garment over it goes round on the trunk's cylinder.
    public static func place(_ x: Double, vertex: Int, cover: Binding, armOffset: Double, profile: RigTorsoProfile, rotation: RigTorso.Rotation, blend: Double, depthScale: Double) -> Double {
        let side = cover.side
        let inner = Double(cover.inner[vertex]), outer = Double(cover.outer[vertex]), arm = Double(cover.arm[vertex])
        func turned(_ x: Double) -> Double { x + RigTorso.offsetX(x, profile: profile, rotation: rotation, blend: blend, depthScale: depthScale) }
        let width = side * (outer - inner)
        let edge = turned(inner)
        let panel = side * (turned(outer) - edge)
        if !(width > 0 && panel > 0) { return x }
        // Outward from the panel's front edge: how far in the arm's own edge is now, and how far it may be.
        let now = side * (arm + armOffset - edge)
        let kept = min(side * (arm - inner) * panel / width, panel * inset)
        let at = side * (x - edge)
        if now >= kept || at >= panel { return x }
        let drawnIn = panel - (panel - at) * (panel - kept) / (panel - now)
        return x + side * (drawnIn - at) * Double(cover.share[vertex])
    }
}
