import Foundation

/// hairHang.ts: how one layer of hair hangs back from a tilt of the head, toward the vertical: gravity stays down while
/// the head tilts. What hangs back is a height's, the same all across the layer: hair side by side moves together, however
/// high each of its locks starts in the drawing. Rear hair comes away from the skull at the top of the face; front hair
/// lies on the brow, all of its layers alike, and hangs free only below the eyes.
public struct RigHairHang: Codable, Sendable {
    /// Heights the hang is worked out at, from where it starts down to the layer's lowest hair.
    private static let steps = 32
    /// The share of a head tilt that the lowest hair still takes.
    private static let drapeRollFloor = 0.2
    /// How much of its tilt rear hair hanging free gives up: a bob nearly all, hair down the back less (it rests on her).
    private static let rearShort = 0.96, rearLong = 0.57
    /// Rear hair is a bob down to this many face heights below the top of the face, and long from there on by the second.
    private static let rearLongFrom = 1.2, rearLongOver = 0.8
    /// How many times sooner hair down the back comes to hang: that slowly, it would go round with the head and show its inside.
    private static let rearLongSooner = 5.0
    /// Front hair at the lower lid, all of it alike: more, and it is drawn over the eyes.
    private static let brow = 0.135
    /// Front hair hanging free below the lid, and how far below it, in face heights, a lock must reach to hang so.
    private static let sideLock = 0.95, sideLockFrom = 0.02, sideLockOver = 0.2
    /// Hair hangs free from this share of the way down from where it starts to its lowest, or from the chin if that is higher.
    private static let freeAt = 0.45
    /// What each gives back at a full turn away from the side the head is tilted to, where the far eye lies against hair
    /// that would fall over it; turned the other way, nothing. The fringe gives back all of that by `browTurnedAt` of a turn.
    private static let browTurned = 0.85, browTurnedAt = 0.5, sideLockTurned = 0.2, rearTurned = 0.35
    /// How far short back hair may go behind the face as it hangs, as a share of what is drawn of it beside the face:
    /// hanging from a far tilt it would all go, a tail or a braid with it, and leave the hidden side of the hair bare across
    /// the neck. Long hair, which hangs from its own weight below the chin, may the further the longer it is.
    private static let behindFace = 0.4
    /// The heights, from the lower lids to the chin, at which it is looked up what hair is drawn beside the face.
    private static let besideRows = 16
    /// How many of them, those with the least beside the face for how far it goes there, are taken together: at one alone may
    /// be a notch in the hair's outline.
    private static let besideLeast = 4
    /// The tilt, radians, it may give up however little is drawn beside the face: from a slight one it hangs as any does.
    private static let givesAnyway = 0.06
    /// The tilt, radians, from which on it counts in full to which side the head is tilted.
    private static let tilted = 0.1

    /// HairBeside: at a height where both are drawn, how far back hair is drawn out past the face on the left and right of
    /// the picture.
    struct Beside: Sendable { let y, left, right: Double }
    /// A drawing and its pixels.
    typealias Drawing = (x: Double, y: Double, w: Double, h: Double, image: RigContactRaster)
    /// drawnAcross: the left and right edge of what is drawn, at least half opaque, at height `y`; nil where nothing is.
    private static func drawnAcross(_ drawing: Drawing, _ y: Double) -> (from: Double, to: Double)? {
        let image = drawing.image, row = floor((y - drawing.y) / drawing.h * Double(image.height))
        guard row >= 0, row < Double(image.height) else { return nil }
        let at = Int(row)
        guard let first = (0..<image.width).first(where: { image.opaque($0,at) }), let last = (0..<image.width).last(where: { image.opaque($0,at) }) else { return nil }
        let from = drawing.x + Double(first) / Double(image.width) * drawing.w
        let to = drawing.x + Double(last + 1) / Double(image.width) * drawing.w
        return (from,to)
    }
    /// hairBesideFace: what of the back hair, all of its layers together, is drawn beside the face from the lower lids to the chin.
    static func besideFace(hair: [Drawing], face: Drawing, lidY: Double, chinY: Double) -> [Beside] {
        (0..<besideRows).compactMap { row in
            let y = lidY + (chinY - lidY) * (Double(row) + 0.5) / Double(besideRows), across = hair.compactMap { drawnAcross($0,y) }
            guard let face = drawnAcross(face,y), let from = across.map(\.from).min(), let to = across.map(\.to).max() else { return nil }
            return Beside(y: y,left: max(0,face.from - from),right: max(0,to - face.to))
        }
    }
    /// withinMost: what to take of a tilt to give up so that it never comes past `most`: nearly all of a small one, less and
    /// less of a far one.
    private static func within(_ most: Double?, _ tilt: Double) -> Double {
        guard let most, tilt > 0 else { return 1 }
        let over = tilt / most
        return 1 / (1 + over * over * over * over).squareRoot().squareRoot()
    }

    /// What a hang follows as it comes to hang (HangLag): where it is by now and how fast it goes.
    struct Lag: Codable, Sendable {
        var at = 0.0, speed = 0.0
        /// followHang: on by `elapsed` seconds toward `target`, critically damped; onto it when it is all but there, or at
        /// once with none. Never past it, nor on the other side of upright: only coming to hang takes a moment. As the head
        /// goes back the hang goes with it, for what was left of it would add to the way the hair is thrown just then.
        mutating func follow(_ target: Double, rate: Double, elapsed: Double) {
            let behind = at - target
            guard elapsed > 0, abs(behind) >= 1e-6 || abs(speed) >= 1e-5 else { at = target; speed = 0; return }
            let left = exp(-rate * elapsed), pull = speed + rate * behind
            at = target + (behind + pull * elapsed) * left
            speed = (speed - rate * pull * elapsed) * left
            let nearer = max(min(target,0),min(max(target,0),at))
            if nearer != at { at = nearer; speed = 0 }
        }
    }
    /// Where it starts to hang: the top of the face.
    let heldY: Double
    /// Between two of the heights it is worked out at.
    let stepY: Double
    /// How much of its tilt the hair between two of them gives up, facing front: on the brow, and hanging free.
    let onBrow, free: [Double]
    /// What of the free share a full turn gives back.
    let freeTurned: Double
    /// The most tilt, radians, that hair hanging free gives up as the head tilts to the left of the picture and to its right;
    /// nil where it may give up all.
    private(set) var mostLeft, mostRight: Double?
    /// How much of the free share it keeps under an ornament that lies on it and on front hair (RigOrnamentPins).
    var kept = 1.0
    /// How fast it comes to hang as the head tilts, rad/s, critically damped. All front hair goes at one rate.
    var rate: Double
    /// The head's roll and the body's lean it hangs from by now; `settled` false before the first.
    private(set) var roll = Lag(), lean = Lag()
    private(set) var settled = false
    /// Its next step hangs it at once, and the one after that (`hangStill`).
    private var still = false
    /// This frame's offset at each of the heights, from the hair carried with the head.
    private(set) var x, y: [Double]

    /// lowerLidY: the lower edge of her eyes, the lower of the two; the middle of the face where the package marks none.
    static func lowerLid(faceCenterY: Double, eyeL: RigEyeAnchor?, eyeR: RigEyeAnchor?) -> Double {
        max(eyeL?.y1 ?? faceCenterY,eyeR?.y1 ?? faceCenterY)
    }
    /// bindHairHang: the hang of a layer whose lowest hair is at `bottomY` and whose locks are `lengthRatios` face heights
    /// long, the lower lids being at `lidY`; nil where none hangs. `beside`: the back hair drawn beside the face, which it
    /// keeps there.
    public init?(lengthRatios: [Double], frontHair: Bool, faceTop: Double, faceBottom: Double, bottomY: Double, lidY: Double) {
        self.init(lengthRatios: lengthRatios,frontHair: frontHair,faceTop: faceTop,faceBottom: faceBottom,bottomY: bottomY,lidY: lidY,beside: [])
    }
    init?(lengthRatios: [Double], frontHair: Bool, faceTop: Double, faceBottom: Double, bottomY: Double, lidY: Double, beside: [Beside]) {
        guard let longest = lengthRatios.max(), bottomY > faceTop else { return nil }
        let height = max(1,faceBottom - faceTop), from = frontHair ? max(faceTop + 1,lidY) : faceTop
        let freeY = max(from + 1,min(faceBottom,from + Self.freeAt * (bottomY - from)))
        let long = frontHair ? 0 : RigShell.smooth(((bottomY - faceTop) / height - Self.rearLongFrom) / Self.rearLongOver)
        let share = frontHair ? (Self.sideLock - Self.brow) * RigShell.smooth(((bottomY - from) / height - Self.sideLockFrom) / Self.sideLockOver)
            : Self.rearShort + (Self.rearLong - Self.rearShort) * long
        let stepY = (bottomY - faceTop) / Double(Self.steps)
        let middles = (0..<Self.steps).map { faceTop + stepY * (Double($0) + 0.5) }
        heldY = faceTop; self.stepY = stepY
        onBrow = middles.map { frontHair ? Self.brow * RigShell.smooth(($0 - faceTop) / (from - faceTop)) : 0 }
        let free = middles.map { share * RigShell.smooth(($0 - from) / (freeY - from)) }
        self.free = free
        // How far it goes across, a radian given up, down to `y`.
        func across(_ y: Double) -> Double {
            let steps = max(0,min(Double(Self.steps),(y - faceTop) / stepY))
            var sum = 0.0
            for step in 0..<Self.steps where Double(step) < steps { sum += free[step] * min(1,steps - Double(step)) * stepY }
            return sum
        }
        func most(_ side: KeyPath<Beside,Double>) -> Double? {
            guard !frontHair, long < 1, !beside.isEmpty else { return nil }
            let least = beside.map { row in row[keyPath: side] / max(1e-6,across(row.y)) }.sorted().prefix(Self.besideLeast)
            return max(Self.givesAnyway,Self.behindFace * least.reduce(0,+) / Double(least.count)) / (1 - long)
        }
        // Tilted to the right it goes behind the face from its left side.
        mostLeft = most(\.right); mostRight = most(\.left)
        freeTurned = frontHair ? Self.sideLockTurned : Self.rearTurned
        rate = RigHairPhysics.hangRate(lengthRatio: longest,frontHair: frontHair) * (1 + (Self.rearLongSooner - 1) * pow(long,3))
        x = .init(repeating: 0,count: Self.steps + 1); y = x
    }
    /// headRollShare: the share of the head's roll the head's layers (`head`), or what follows the head, take at a height.
    static func rollShare(y: Double, frame f: RigSecondaryDeformation.Frame, head: Bool) -> Double {
        guard y > f.neckBottom else { return 1 }
        // Anything the canvas cuts stays on the cut, so a tilt carried below the neck fades out toward it the way the
        // torso's own lean does.
        let share = leanShare(y: y,frame: f)
        // Long hair hangs over the shoulders: it swings with a tilted head near the neck, but its lower length rests on
        // the body.
        guard head, let length = f.hairDrapeLength, length != 0 else { return share }
        return share * (1 - (1 - drapeRollFloor) * RigShell.smooth((y - f.neckBottom) / length))
    }
    private static func leanShare(y: Double, frame f: RigSecondaryDeformation.Frame) -> Double {
        guard let height = f.bodyBendHeight, height != 0 else { return 1 }
        return RigBodyPose.share(y: y,pivotY: f.bodyPivotY ?? y,bendHeight: height)
    }
    /// Not drawn meanwhile, it hangs at once from the pose it is next drawn in.
    mutating func unsettle() { settled = false }
    /// For a package taken in place of another: it hangs at once from the pose of its next step, and from that of the one
    /// after (bodyFrames.ts, whose `hangsStill` unsettles it once that step's hang is worked out).
    mutating func hangStill() { settled = false; still = true }
    /// Whether any of it hangs back this frame: upright nothing does.
    var hangs: Bool { x[Self.steps] != 0 || y[Self.steps] != 0 }

    /// writeHairHang: works out this frame's hang: down the hair from where it starts, each piece as the head's roll carries
    /// it (it takes less of the roll lower down, `rollShare`) turned back by its share of the tilt it is left with, so it
    /// keeps its length. The body's lean adds `bodyTilt` to the roll: down a bust less and less of it (the shader turns
    /// the layer afterwards), and all of it down a `standing` figure's hair, which its chest has turned already.
    ///
    /// The hair comes to hang over a moment: `elapsed` seconds on from the last frame it hangs from a tilt that lags the
    /// head's, so that a head stopped short swings it to where it will rest, not past it; it never hangs from more of a tilt
    /// than the head has. With none it hangs there at once.
    public mutating func write(frame f: RigSecondaryDeformation.Frame, elapsed: Double = 0) { write(frame: f,bodyTilt: f.bodyTilt,standing: f.figure != nil,elapsed: elapsed) }
    mutating func write(frame f: RigSecondaryDeformation.Frame, bodyTilt: Double, standing: Bool, elapsed: Double = 0) {
        let head = f.headRoll ?? 0, elapsed = settled ? elapsed : 0
        roll.follow(head,rate: rate,elapsed: elapsed); lean.follow(bodyTilt,rate: rate,elapsed: elapsed)
        settled = !still; still = false
        workOut(roll: head,bodyTilt: bodyTilt,standing: standing,yaw: f.expression.angleX,neckPivotY: f.neckPivotY,
                rollShare: { Self.rollShare(y: $0,frame: f,head: true) },leanShare: { standing ? 1 : Self.leanShare(y: $0,frame: f) })
    }
    /// It hanging at rest from a head tilted by `angle` alone about `neckPivotY`, nothing below it for it to rest on and no
    /// cut, with no ornament on it and none of it kept beside the face, which differs from side to side (hangKept's `tilted`).
    func hanging(from angle: Double, neckPivotY: Double) -> Self {
        var hang = self
        hang.mostLeft = nil; hang.mostRight = nil; hang.kept = 1; hang.roll = .init(at: angle); hang.lean = .init()
        hang.workOut(roll: angle,bodyTilt: 0,standing: false,yaw: 0,neckPivotY: neckPivotY,rollShare: { _ in 1 },leanShare: { _ in 1 })
        return hang
    }
    private mutating func workOut(roll head: Double, bodyTilt: Double, standing: Bool, yaw: Double, neckPivotY: Double, rollShare: (Double) -> Double, leanShare: (Double) -> Double) {
        if head == 0 && bodyTilt == 0 && roll.at == 0 && lean.at == 0 {
            for step in x.indices { x[step] = 0; y[step] = 0 }
            return
        }
        func carried(_ y: Double) -> SIMD2<Double> {
            let angle = head * rollShare(y)
            return .init(-(y - neckPivotY) * sin(angle),(y - neckPivotY) * cos(angle))
        }
        let hungFrom = roll.at + lean.at, side = RigShell.clamp(hungFrom / Self.tilted,-1,1), away = -side * yaw
        let brow = 1 - Self.browTurned * RigShell.smooth(away / Self.browTurnedAt), loose = kept * (1 - freeTurned * RigShell.smooth(away))
        let free = loose * Self.within(hungFrom > 0 ? mostRight : mostLeft,abs(hungFrom) * loose)
        var above = carried(heldY), across = 0.0, down = 0.0
        for step in 1...Self.steps {
            let at = heldY + stepY * Double(step), middle = at - stepY / 2, below = carried(at)
            let dx = below.x - above.x, dy = below.y - above.y, leaning = leanShare(middle)
            var tilt = atan2(-dx,dy) + bodyTilt * leaning
            tilt += (roll.at - head) * rollShare(middle)
            tilt += (lean.at - bodyTilt) * leaning
            let turn = -tilt * (onBrow[step - 1] * brow + self.free[step - 1] * free), sine = sin(turn), cosine = cos(turn)
            across += dx * cosine - dy * sine - dx
            down += dx * sine + dy * cosine - dy
            // Upright it reaches lower than it did aslant: hair the canvas cuts still ends on the cut.
            x[step] = standing ? across * cos(bodyTilt) - down * sin(bodyTilt) : across
            y[step] = standing ? across * sin(bodyTilt) + down * cos(bodyTilt) : down * leanShare(at)
            above = below
        }
    }
    /// easeTiltThrow: `root`'s motion less the part of a tilt's throw its lock does not feel. A tilt swings the crown a long
    /// way round the neck, and hair that is falling to hang from it as it goes would fly past where it rests. A turn, a nod
    /// and the body throw it as before.
    static func easeTiltThrow(_ support: SIMD2<Double>, root: SIMD2<Double>, frame f: RigSecondaryDeformation.Frame) -> SIMD2<Double> {
        let roll = f.headRoll ?? 0
        guard roll != 0 else { return support }
        let spared = 1 - RigHairPhysics.tiltThrow, angle = roll * rollShare(y: root.y,frame: f,head: true), s = sin(angle), c = cos(angle)
        let dx = root.x - f.neckPivotX, dy = root.y - f.neckPivotY
        return .init(support.x - spared * (dx * c - dy * s - dx),support.y - spared * (dx * s + dy * c - dy))
    }
    /// hairHangOffset: the hang's offset at rest height `at`.
    public func offset(y at: Double) -> SIMD2<Double> {
        let last = x.count - 1, position = max(0,min(Double(last),(at - heldY) / stepY))
        let index = min(last - 1,Int(floor(position))), t = position - Double(index)
        return .init(x[index] + (x[index + 1] - x[index]) * t,y[index] + (y[index + 1] - y[index]) * t)
    }
}
