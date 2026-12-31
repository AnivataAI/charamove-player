import Foundation

/// Front hair's locks kept together (hairTogether.ts). Front hair is cut into locks that lie on one another as drawn, with
/// only a few pixels of hair under each edge. A lock swings by its own length and from its own root, so a head thrown
/// round fast swings one far past the next, and the skin shows between them. Where locks lie together each is let swing
/// apart from how the hair there goes as a whole by a few pixels as it likes, then less and less.
/// This is one lock's vertices among the places the going is worked out at.
struct RigHairTogether: Sendable {
    /// Freely apart, and never further apart, in shares of the face's height.
    private static let free = 0.003, most = 0.007
    /// Toward its tip a lock flies loose of the rest, by this many times more at the very end, from this far along it on.
    private static let tip = 4.0, tipFrom = 0.75
    /// How far apart the places are that the hair's going is worked out at, in shares of the face's height.
    private static let cell = 0.05
    /// No more places times chains than this, some five times what the widest hair takes: hair that would take more is let be.
    private static let mostWork = 131_072.0
    /// Half a lock's width, as a share of its length, for turning its width with its bend (LOCK_HALF_WIDTH_SHARE).
    static let lockHalfWidthShare = 0.15

    /// The four places about each vertex and its share of each, and how many times as far each may be apart.
    let places: [Int], shares: [Float], loose: [Float]
    /// How the hair goes this frame.
    var going: Going

    /// Whether a layer of front hair starts below the middle of the face: it was cut off the hair it lies on and has no
    /// root at the hairline to be held by (isCutOffLock).
    static func isCutOff(y: Double, faceCenterY: Double) -> Bool { y > faceCenterY }

    /// A front-hair layer as it is bound to the rest.
    struct Lock {
        let rest: [SIMD2<Float>], indices: [UInt16], springs: [RigHairPhysics.Spring]
        let strandWeights, alongStrand: [Float]
        let pins: [Float]?
    }
    /// How the front hair goes as a whole at each place, one frame: all its locks share it.
    struct Going: Sendable {
        var x = [Double](), y = [Double]()
        var free, most: Double
        /// No two points of the hair are further apart than they may freely be: there is nothing to keep.
        var still = true
    }
    /// What the going is made up of, bound once (HairGoing): each place's share of how far each joint of each chain is from
    /// where it hangs, then of the cosine (less one) and the sine each link has turned by.
    struct Field: Sendable {
        let links: Int, parts: Int
        let from, part: [Int], share: [Float]
        /// The furthest one chain can bring a point by its turn, beside its offset.
        let reach: Double, free, most: Double

        /// How the hair goes as a whole with its chains as they are, in the order they were bound (writeFrontHairGoing).
        func going(_ chains: [RigHairChain]) -> Going {
            var going = Going(free: free,most: most)
            var partX = [Double](repeating: 0,count: parts), partY = partX
            var joint = 0, link = links, furthest = 0.0, turned = 0.0
            for chain in chains {
                for k in 0...chain.links {
                    let x = Double(chain.offsetX[k]), y = Double(chain.offsetY[k])
                    partX[joint] = x; partY[joint] = y; joint += 1
                    furthest = max(furthest,x * x + y * y)
                }
                for k in 0..<chain.links {
                    let turn = chain.turn(along: (Double(k) + 0.5) / Double(chain.links))
                    partX[link] = cos(turn) - 1; partY[link] = sin(turn); link += 1
                    turned = max(turned,abs(turn))
                }
            }
            going.still = 2 * (furthest.squareRoot() + reach * turned) <= free
            if going.still { return going }
            going.x = .init(repeating: 0,count: from.count - 1); going.y = going.x
            for place in going.x.indices {
                var x = 0.0, y = 0.0
                for n in from[place]..<from[place + 1] {
                    let by = Double(share[n])
                    x += by * partX[part[n]]; y += by * partY[part[n]]
                }
                going.x[place] = x; going.y[place] = y
            }
            return going
        }
    }

    /// Keeps a vertex's swing by how the hair around it goes (keepTogether).
    func keep(_ swing: SIMD2<Double>, vertex: Int) -> SIMD2<Double> {
        if going.still { return swing }
        let looser = Double(loose[vertex]), free = going.free * looser, most = going.most * looser
        var x = 0.0, y = 0.0
        for k in vertex * 4..<vertex * 4 + 4 {
            let by = Double(shares[k])
            x += by * going.x[places[k]]; y += by * going.y[places[k]]
        }
        let apartX = swing.x - x, apartY = swing.y - y
        let square = apartX * apartX + apartY * apartY
        guard square > free * free else { return swing }
        let apart = square.squareRoot(), room = most - free
        let eased = room * (1 - exp((free - apart) / room))
        let kept = (free + eased) / apart
        return .init(x + apartX * kept,y + apartY * kept)
    }

    /// Binds the front hair's locks to one another, over a face so high; one lock alone has none to part from
    /// (bindHairTogether).
    static func bind(_ locks: [Lock], faceHeight: Double) -> (field: Field, locks: [RigHairTogether])? {
        guard locks.count >= 2 else { return nil }
        let size = cell * faceHeight
        var left = Double.infinity, top = Double.infinity, right = -Double.infinity, bottom = -Double.infinity
        for lock in locks {
            for p in lock.rest {
                left = min(left,Double(p.x)); right = max(right,Double(p.x))
                top = min(top,Double(p.y)); bottom = max(bottom,Double(p.y))
            }
        }
        left -= size; top -= size
        let across = ((right - left) / size).rounded(.up) + 2, down = ((bottom - top) / size).rounded(.up) + 2
        // (A size that is no number is over it too.)
        let chains = locks.flatMap { lock in lock.springs.map(\.chain) }
        guard size > 0, across * down * Double(chains.count) <= mostWork else { return nil }
        let grid = Grid(left: left,top: top,cell: size,cols: Int(across),rows: Int(down))
        let joints = chains.reduce(0) { $0 + $1.links + 1 }, parts = joints + chains.reduce(0) { $0 + $1.links }
        var field = [Shares](repeating: .init(),count: grid.cols * grid.rows)
        var joint = 0, link = joints
        for lock in locks {
            grid.eachPlace(lock) { place, corners, by in
                field[place].hair += 1
                add(lock,at: grid.left + Double(place % grid.cols) * grid.cell,corners: corners,by: by,joint: joint,link: link,to: &field[place])
            }
            for spring in lock.springs { joint += spring.chain.links + 1; link += spring.chain.links }
        }
        field = even(field,step: grid.cols,length: grid.rows,parts: parts)
        field = even(field,step: 1,length: grid.cols,parts: parts)
        var from = [0], part = [Int](), share = [Float]()
        for shares in field {
            for one in shares.of { part.append(one.part); share.append(Float(one.share / shares.hair)) }
            from.append(part.count)
        }
        let longest = chains.map { $0.linkLength * Double($0.links) }.max() ?? 0
        let made = Field(links: joints,parts: parts,from: from,part: part,share: share,reach: lockHalfWidthShare * longest,free: free * faceHeight,most: most * faceHeight)
        let resting = Going(free: made.free,most: made.most)
        return (made,locks.map { among($0,grid: grid,field: field,going: resting) })
    }

    /// What a place's hair goes by: how much hair there is, and its share of each part, in the order they came.
    private struct Shares {
        var hair = 0.0, of = [(part: Int, share: Double)]()
        /// (A lock comes to a place once, each time with parts of its own.)
        mutating func add(_ part: Int, _ share: Double) { of.append((part,share)) }
    }
    /// The places, `cell` apart.
    private struct Grid {
        let left, top, cell: Double, cols, rows: Int
        /// Each place a lock's mesh lies over, once, with the corners of the triangle it is in and its share of each.
        func eachPlace(_ lock: Lock, visit: (Int, SIMD3<Int>, SIMD3<Double>) -> Void) {
            var seen = Set<Int>()
            for t in stride(from: 0,to: lock.indices.count,by: 3) {
                let corners = SIMD3(Int(lock.indices[t]),Int(lock.indices[t + 1]),Int(lock.indices[t + 2]))
                let a = place(lock.rest[corners.x]), b = place(lock.rest[corners.y]), c = place(lock.rest[corners.z])
                let abX = b.x - a.x, abY = b.y - a.y, acX = c.x - a.x, acY = c.y - a.y
                let area = abX * acY - abY * acX
                if abs(area) < 1e-9 { continue }
                let firstRow = Int(min(a.y,b.y,c.y).rounded(.up)), lastRow = Int(max(a.y,b.y,c.y).rounded(.down))
                let firstCol = Int(min(a.x,b.x,c.x).rounded(.up)), lastCol = Int(max(a.x,b.x,c.x).rounded(.down))
                guard firstRow <= lastRow, firstCol <= lastCol else { continue }
                for row in firstRow...lastRow {
                    for col in firstCol...lastCol {
                        let x = Double(col) - a.x, y = Double(row) - a.y
                        let second = (x * acY - y * acX) / area, third = (abX * y - abY * x) / area
                        if second < -1e-6 || third < -1e-6 || second + third > 1 + 1e-6 { continue }
                        if seen.insert(row * cols + col).inserted { visit(row * cols + col,corners,SIMD3(1 - second - third,second,third)) }
                    }
                }
            }
        }
        /// A point in cells from the first place.
        func place(_ p: SIMD2<Float>) -> SIMD2<Double> { .init((Double(p.x) - left) / cell,(Double(p.y) - top) / cell) }
    }
    /// Adds what a lock's hair at a place, `x` across, goes by: its chains' parts from `joint` and `link` on.
    private static func add(_ lock: Lock, at x: Double, corners: SIMD3<Int>, by: SIMD3<Double>, joint: Int, link: Int, to shares: inout Shares) {
        func at(_ values: [Float], _ stride: Int = 1, _ k: Int = 0) -> Double {
            let first = by.x * Double(values[corners.x * stride + k])
            let second = by.y * Double(values[corners.y * stride + k])
            let third = by.z * Double(values[corners.z * stride + k])
            return first + second + third
        }
        let along = max(0,min(1,at(lock.alongStrand))), pin = lock.pins.map { at($0) } ?? 0
        var joint = joint, link = link
        for (k,spring) in lock.springs.enumerated() {
            let chain = spring.chain
            defer { joint += chain.links + 1; link += chain.links }
            let weight = (1 - pin) * at(lock.strandWeights,lock.springs.count,k) / spring.amplitudeScale
            guard weight > 0 else { continue }
            let down = along * Double(chain.links), upper = min(chain.links - 1,Int(down.rounded(.down)))
            shares.add(joint + upper,weight * (Double(upper + 1) - down))
            shares.add(joint + upper + 1,weight * (down - Double(upper)))
            // As a lock's width turns with it (RigSecondaryDeformation.hair).
            let reach = lockHalfWidthShare * chain.linkLength * Double(chain.links)
            let across = weight * max(-reach,min(reach,x - spring.rootX))
            let middle = max(0,min(Double(chain.links - 1),down - 0.5))
            let before = min(max(0,chain.links - 2),Int(middle.rounded(.down)))
            shares.add(link + before,across * (Double(before + 1) - middle))
            if middle > Double(before) { shares.add(link + before + 1,across * (middle - Double(before))) }
        }
    }
    /// Half of each place's and a quarter of each neighbour's `step` before and after it, in lines `length` long.
    private static func even(_ field: [Shares], step: Int, length: Int, parts: Int) -> [Shares] {
        // Where each part is among the place's own; -1 for one it has none of.
        var slot = [Int](repeating: -1,count: parts)
        return field.indices.map { place in
            var out = Shares()
            let at = step == 1 ? place % length : place / step
            let near = [at > 0 ? place - step : place,place,at + 1 < length ? place + step : place]
            for (from,by) in zip(near,[0.25,0.5,0.25]) {
                out.hair += field[from].hair * by
                for one in field[from].of {
                    if slot[one.part] < 0 { slot[one.part] = out.of.count; out.of.append((one.part,one.share * by)) }
                    else { out.of[slot[one.part]].share += one.share * by }
                }
            }
            for one in out.of { slot[one.part] = -1 }
            return out
        }
    }
    /// A lock's vertices among the places.
    private static func among(_ lock: Lock, grid: Grid, field: [Shares], going: Going) -> RigHairTogether {
        var places = [Int](), shares = [Float]()
        places.reserveCapacity(lock.rest.count * 4); shares.reserveCapacity(lock.rest.count * 4)
        for p in lock.rest {
            let at = grid.place(p), col = at.x.rounded(.down), row = at.y.rounded(.down), u = at.x - col, v = at.y - row
            let first = Int(row) * grid.cols + Int(col)
            let about = [first,first + 1,first + grid.cols,first + grid.cols + 1]
            // Only by those with hair at them.
            var by = [(1 - u) * (1 - v),u * (1 - v),(1 - u) * v,u * v]
            for k in 0..<4 where !(field[about[k]].hair > 0) { by[k] = 0 }
            let sum = by[0] + by[1] + by[2] + by[3]
            places += about; shares += by.map { sum > 0 ? Float($0 / sum) : 0 }
        }
        let loose = lock.alongStrand.map { along -> Float in
            let t = max(0,min(1,(Double(along) - tipFrom) / (1 - tipFrom)))
            return Float(1 + tip * (t * t * (3 - 2 * t)))
        }
        return .init(places: places,shares: shares,loose: loose,going: going)
    }
}
