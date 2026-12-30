import Foundation

/// ornamentPins.ts: a head ornament drawn over the front hair hangs back from a tilt with the hair it is seen on. The back
/// hair, whole behind it all, carries it, but hangs back from a tilt sooner than the hair on the brow does, and one drawing
/// may hold a clip on the fringe and a bow on a tail: each part of it hangs as the hair there does, and it goes, stiff, as
/// near to them all as it can.
public enum RigOrnamentPins {
    /// How many points across, and down, an ornament is read at for the hair it is seen on (PIN_CELLS).
    private static let cells = 7
    /// An ornament is on two hairs at once when at least this share of it is seen on each (ON_BOTH).
    private static let onBoth = 0.15
    /// The tilt it is judged at, radians, and how far off the hair under it, in face heights, half of it may come there.
    private static let judgedAt = Double.pi / 12, maySlip = 0.0115

    /// A point of an ornament as it is drawn, and the hair it is seen on there (HairPin): front hair, or the back hair that
    /// carries the ornament.
    public struct Pin: Sendable, Equatable {
        public let at: SIMD2<Double>, front: Bool
        /// The layer of that hair.
        public let hair: Int
    }
    /// The hair as it hangs back this frame, by layer, and how far each kind sways.
    struct Hung {
        let hangs: [Int:RigHairHang], front, rear: Double
        /// hangMove: how hair of layer `hair` at rest height `y` hangs back.
        func offset(_ hair: Int, front: Bool, y: Double) -> SIMD2<Double> {
            guard let hang = hangs[hair] else { return .zero }
            return hang.offset(y: y) * (front ? self.front : rear)
        }
        /// hangsPinned: whether any of the hair it is on hangs back this frame.
        func any(_ host: Int, _ pins: [Pin]) -> Bool { hangs[host]?.hangs == true || pins.contains { hangs[$0.hair]?.hangs == true } }
        /// hangPinned: hangs an ornament with the hair it is seen on. `origin` (where `anchor`, the point it is held at,
        /// goes) and its turn are its carry by the back hair with that hair's own hang left out; `laid`, each pin as the
        /// ornament's own key lays it.
        func hang(_ pins: [Pin], laid: [SIMD2<Double>], anchor: SIMD2<Double>, origin: inout SIMD2<Double>, cosine: inout Double, sine: inout Double) {
            let count = Double(pins.count)
            var rest = SIMD2<Double>.zero, now = rest, points = [(rest: SIMD2<Double>, now: SIMD2<Double>)]()
            points.reserveCapacity(pins.count)
            for (pin,p) in zip(pins,laid) {
                let d = p - anchor
                var to = SIMD2(origin.x + cosine * d.x - sine * d.y,origin.y + sine * d.x + cosine * d.y)
                to += offset(pin.hair,front: pin.front,y: pin.at.y)
                points.append((p,to)); rest += p / count; now += to / count
            }
            (cosine,sine) = RigAttachmentMesh.turn(points)
            let d = anchor - rest
            origin = .init(now.x + cosine * d.x - sine * d.y,now.y + sine * d.x + cosine * d.y)
        }
    }
    /// spreadOver: of the points an ornament is drawn at, one for each cell of a grid over them that it reaches: the nearest
    /// to the cell's middle.
    static func spread(over samples: [SIMD2<Double>]) -> [SIMD2<Double>] {
        guard var low = samples.first else { return [] }
        var high = low
        for p in samples { low = pointwiseMin(low,p); high = pointwiseMax(high,p) }
        let count = Double(cells)
        var order = [Int](), picked = [Int:(at: SIMD2<Double>, away: Double)]()
        for p in samples {
            let across = (p.x - low.x) / max(1e-6,high.x - low.x) * count, down = (p.y - low.y) / max(1e-6,high.y - low.y) * count
            let column = min(count - 1,floor(across)), row = min(count - 1,floor(down))
            let away = hypot(across - column - 0.5,down - row - 0.5), key = Int(row) * cells + Int(column)
            if let nearest = picked[key] { if away >= nearest.away { continue } } else { order.append(key) }
            picked[key] = (p,away)
        }
        return order.map { picked[$0]!.at }
    }
    /// The vertex of `rest` nearest to each pin, the first of them (layPins).
    static func nearest(_ pins: [Pin], _ rest: [SIMD2<Float>]) -> [Int] {
        pins.map { pin in
            var nearest = 0, least = Double.infinity
            for (i,p) in rest.enumerated() {
                let away = hypot(Double(p.x) - pin.at.x,Double(p.y) - pin.at.y)
                if away < least { least = away; nearest = i }
            }
            return nearest
        }
    }
    /// hangKept: how much of its hang the back hair can keep with this ornament on it. A drawing that is stiff and lies on
    /// both the front hair and the back hair slips on them where the two hang back by different amounts: the back hair then
    /// hangs back less, the less the more it would slip. 1 for any other.
    static func kept(_ pins: [Pin], hangs: [Int:RigHairHang], faceHeight: Double, neckPivotY: Double) -> Double {
        guard !pins.isEmpty else { return 1 }
        let front = Double(pins.count { $0.front }) / Double(pins.count)
        guard min(front,1 - front) >= onBoth else { return 1 }
        var hung = [Int:RigHairHang]()
        for pin in pins where hung[pin.hair] == nil { hung[pin.hair] = hangs[pin.hair]?.hanging(from: judgedAt,neckPivotY: neckPivotY) }
        let c = cos(judgedAt), s = sin(judgedAt)
        let points: [(rest: SIMD2<Double>, now: SIMD2<Double>)] = pins.map { pin in
            let p = pin.at, off = hung[pin.hair]?.offset(y: p.y) ?? .zero
            return (p,SIMD2(c * p.x - s * p.y + off.x,s * p.x + c * p.y + off.y))
        }
        let turn = RigAttachmentMesh.turn(points), count = Double(points.count)
        let middle = points.reduce(SIMD2<Double>.zero) { $0 + $1.rest } / count, to = points.reduce(SIMD2<Double>.zero) { $0 + $1.now } / count
        let off = points.map { point -> Double in
            let d = point.rest - middle, x = to.x + turn.cosine * d.x - turn.sine * d.y, y = to.y + turn.sine * d.x + turn.cosine * d.y
            return hypot(x - point.now.x,y - point.now.y)
        }.sorted()
        return min(1,maySlip * faceHeight / max(1e-6,off[off.count >> 1]))
    }
}
