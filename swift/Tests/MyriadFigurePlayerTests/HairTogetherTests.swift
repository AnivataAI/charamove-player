import Foundation
import Testing
@testable import MyriadFigurePlayer

// Front hair's locks kept together, as hairTogether.test.ts has it: a face 500 high, so apart by 1.5 px freely, by 3.5 at
// most, and five times that at a lock's very tip.
private let free = 1.5, most = 3.5

/// Two locks bound over one another, each a grid of 4 by 8 cells on one chain, as an even slope swings them.
private struct Locks {
    let field: RigHairTogether.Field
    var locks: [RigHairTogether]
    var far = [0.0, 0.0]

    /// Each `[x0, x1, top, bottom]`.
    init?(_ boxes: [[Double]], faceHeight: Double = 500) throws {
        let locks = try boxes.map(Self.lock)
        guard let bound = RigHairTogether.bind(locks, faceHeight: faceHeight) else { return nil }
        field = bound.field; self.locks = bound.locks
    }
    private static func lock(_ box: [Double]) throws -> RigHairTogether.Lock {
        let x0 = box[0], top = box[2], width = box[1] - box[0], height = box[3] - box[2]
        var rest = [SIMD2<Float>](), along = [Float](), indices = [UInt16]()
        for row in 0...8 {
            for col in 0...4 {
                rest.append(.init(Float(x0 + width * Double(col) / 4), Float(top + height * Double(row) / 8)))
                along.append(Float(row) / 8)
                if row == 8 || col == 4 { continue }
                let a = UInt16(row * 5 + col)
                indices += [a, a + 1, a + 5, a + 1, a + 6, a + 5]
            }
        }
        let strand = RigHairPhysics.Strand(x: x0 + width / 2, rootY: top, tipY: box[3])
        let even = RigHairPhysics.Dynamics(lengthRatio: 1, amplitudeScale: 1, stiffnessScale: 1, dampingScale: 1)
        let spring = try RigHairPhysics.Spring(strand: strand, dynamics: even, phase: 0)
        return .init(rest: rest, indices: indices, springs: [spring], strandWeights: .init(repeating: 1, count: 45), alongStrand: along, pins: nil)
    }
    /// Swings each lock's tip so far aside, as an even slope from its root.
    mutating func swing(_ far: [Double]) throws {
        let chains = try far.map { far -> RigHairChain in
            let slope = (0...5).map { Float(far * Double($0) / 5) }
            var chain = try #require(try JSONSerialization.jsonObject(with: JSONEncoder().encode(RigHairChain(rootX: 0, rootY: 0, tipX: 0, tipY: 100, links: 5))) as? [String: Any])
            chain["offsetX"] = slope
            // (Hanging straight down, so that its links have not turned.)
            chain["y"] = (0...5).map { Double($0) * 20 }
            return try JSONDecoder().decode(RigHairChain.self, from: JSONSerialization.data(withJSONObject: chain))
        }
        let going = field.going(chains)
        for i in locks.indices { locks[i].going = going }
        self.far = far
    }
    /// How far aside the vertex in the middle of a lock's row goes, kept with the rest.
    func goes(_ lock: Int, _ row: Int) -> Double {
        locks[lock].keep(.init(far[lock] * Double(row) / 8, 0), vertex: row * 5 + 2).x
    }
}

@Test func locksThatSwingApartByLessThanTheyFreelyMayAreLeftExactlyAsTheySwing() throws {
    var hair = try #require(try Locks([[100, 200, 50, 250], [180, 280, 50, 250]]))
    try hair.swing([0.6, -0.6])
    #expect(hair.locks[0].going.still)
    // And where the whole swings far, but all of it alike.
    try hair.swing([30, 31])
    #expect(!hair.locks[0].going.still)
    for row in 0...8 {
        #expect(hair.goes(0, row) == 30 * Double(row) / 8)
        #expect(hair.goes(1, row) == 31 * Double(row) / 8)
    }
}

@Test func aLockFlungPastTheOneItLiesOnIsKeptNearItTheCloserTheFurtherItIsFromItsTip() throws {
    // A long lock's middle beside a short one's tip.
    var hair = try #require(try Locks([[100, 220, 50, 450], [110, 210, 50, 250]]))
    try hair.swing([10, 80])
    // At the same height: half way down the one, three quarters down the other.
    let apart = hair.goes(1, 6) - hair.goes(0, 3)
    #expect(apart > 2 * free && apart <= 2 * most)
    // The tip flies looser, and still goes further than the rest.
    let tip = hair.goes(1, 8) - hair.goes(0, 4)
    #expect(tip > 2 * most && tip <= 6 * most)
}

@Test func locksAreKeptMoreTheFurtherApartTheyAreWithoutAJump() throws {
    var hair = try #require(try Locks([[100, 200, 50, 250], [100, 200, 50, 250]]))
    var before = 0.0
    for step in 0...240 {
        let far = Double(step) / 4
        try hair.swing([far, -far])
        let now = hair.goes(0, 4)
        #expect(now >= before - 1e-6 && now - before <= 0.125 + 1e-6 && now <= most, "\(far): \(before) to \(now)")
        before = now
    }
    #expect(before > most - 0.1)
}

@Test func oneLockAloneAndHairOverAFaceOfNextToNoHeightAreLetBe() throws {
    #expect(try Locks([[100, 200, 50, 250]]) == nil)
    let two = [[100.0, 200, 50, 250], [180, 280, 50, 250]]
    #expect(try Locks(two, faceHeight: 0) == nil)
    #expect(try Locks(two, faceHeight: 1) == nil)
    #expect(try Locks(two, faceHeight: 10) == nil)
}

@Test func onlyALockThatStartsBelowTheMiddleOfTheFaceIsOneCutOffTheHairItLiesOn() {
    #expect([40.0, 200, 250, 260].map { RigHairTogether.isCutOff(y: $0, faceCenterY: 250) } == [false, false, false, true])
}

/// As her scene binds them: a lock that starts below the middle of her face, 130, is not held at the hairline, and all
/// her front hair's locks go by one another.
@Test func frontHairCutOffTheHairItLiesOnIsHeldByNoHairline() throws {
    func lock(_ name: String, _ y: Double) throws -> JSONValue {
        let strands = [100.0, 200].map { #"{"x": \#($0), "rootY": \#(y + 1), "tipY": \#(y + 119)}"# }.joined(separator: ",")
        return try JSONValue.parse(#"""
            {"name": "\#(name)", "role": "front-hair", "group": "head", "side": null, "fade": null, "phys": "hair",
             "x": 60, "y": \#(y), "w": 180, "h": 120, "z": 0, "depth": 1, "atlas": {"x": 0, "y": 0, "w": 0.5, "h": 0.5}, "strands": [\#(strands)]}
            """#)
    }
    var document = try JSONDecoder().decode(JSONValue.self, from: playback([try lock("front-hair-1", 120), try lock("front-hair-2", 140)])).object
    var shell = document["shellProfile"]!.object, hair = shell["hair"]!.object, pin = hair["hairlinePin"]!.object
    pin["enabled"] = .bool(true); pin["mode"] = .string("strand-roots")
    hair["hairlinePin"] = .object(pin); shell["hair"] = .object(hair); document["shellProfile"] = .object(shell)
    let asset = try RigPreviewAsset(playbackData: try JSONEncoder().encode(JSONValue.object(document)), atlasData: png(width: 64, height: 64))
    let bindings = try asset.prepareSceneBindings()
    let locks = bindings.layers.map(\.local.secondary)
    #expect(locks.map { $0.input.hairlinePinWeights != nil } == [true, false])
    #expect(bindings.frontHair != nil && locks.allSatisfy { $0.hairTogether != nil })
}
