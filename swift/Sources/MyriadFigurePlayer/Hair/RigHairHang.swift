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
    /// The tilt, radians, from which on it counts in full to which side the head is tilted.
    private static let tilted = 0.1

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
    /// long, the lower lids being at `lidY`; nil where none hangs.
    public init?(lengthRatios: [Double], frontHair: Bool, faceTop: Double, faceBottom: Double, bottomY: Double, lidY: Double) {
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
        free = middles.map { share * RigShell.smooth(($0 - from) / (freeY - from)) }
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
    /// cut, with no ornament on it (hangKept's `tilted`).
    func hanging(from angle: Double, neckPivotY: Double) -> Self {
        var hang = self
        hang.kept = 1; hang.roll = .init(at: angle); hang.lean = .init()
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
        let side = RigShell.clamp((roll.at + lean.at) / Self.tilted,-1,1), away = -side * yaw
        let brow = 1 - Self.browTurned * RigShell.smooth(away / Self.browTurnedAt), free = kept * (1 - freeTurned * RigShell.smooth(away))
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
