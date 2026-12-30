import Foundation

/// Remaining CPU binding stages of layerGpuBinding.ts, consuming actual compiled geometry.
public struct RigSceneBindings: Sendable {
    public struct Layer: Sendable {
        public let id: Int, policy: RigLayerDeformationPolicy
        public var local: RigLocalDeformation.Binding, hair: RigHairMotion?, deformationPlan: RigDeformationCache.Plan
        public var earwear: RigEarwearPhysics? = nil
        /// A split garment's piece swinging on its own as what it is (`piecePhysics`, layerGpuAssembly.ts `pieceSwing`).
        public var pieceSwing: RigPieceSwing? = nil
        public let frameOpacity: Double, retainWhenHidden: Bool, cryDirection: Int
        /// A standing piece that keeps its anchor rides it whole, its vertices as drawn (standOnLimb).
        public internal(set) var hangsWhole = false
        /// Whether its vertices move this frame by its own deformation (the layer's `localDynamic`).
        public var localDynamic: Bool { policy.localDynamic && !hangsWhole }
        /// Whether it swings on its own, as a split garment's piece (`piecePhysics`) or what hangs from where it is held
        /// (`earwearPhysics`: an earring, a charm, a piece cut out of its layer, a head ornament's chains).
        public var swingsOnItsOwn: Bool { pieceSwing != nil || swingsOver || earwear != nil }
        /// Whether it swings over its carry by chains it is given (`RigAttachmentBindings.Entry.swing`).
        var swingsOver = false
    }
    public let geometry: RigSceneGeometry, chestWeightField: RigChestPhysics.WeightField?
    public var layers: [Layer], hosts: [Int:RigLayerAttachment.Host], surfaces: RigSurfaceBindings
    /// How the front hair goes as a whole, where it is in several locks (hairTogether.ts).
    let frontHair: RigHairTogether.Field?
    public let texturePatches: [RigAtlasPixels.Patch]
    /// `chestWeights`: the topwear's skin weights to the chest (nil: the whole topwear is the chest's); the package's own,
    /// as the web player weights it, come with `RigPreviewAsset.prepareSceneBindings()`.
    public init(geometry: RigSceneGeometry, chestWeights: RigChestPhysics.WeightField? = nil) throws {
        let document = geometry.artwork.document, a = document.anchors
        var layers = [Layer](), hosts = [Int:RigLayerAttachment.Host](), surfaceLayers = [RigSurfaceBindings.Layer](), limbSources = [Int:RigFigureColumns.Limb]()
        // A standing figure's bones carry every layer (bindFigureLayer, layerGpuAssembly.ts:186, e235667a5).
        let figure = RigFigureSkeleton.rest(a)
        // A standing figure turns by its legs' and shoes' keys only (playbackBodyKeys, layerGpuAssembly.ts:183, 1196e1684); its legs
        // lean from their soles (standingLegOf, 512c58b37).
        let bodyKeys = RigBodyTurnKeyforms.playbackKeys(document)
        // The package's layers as its limbs' hems and drawing order are read from them (bindLimbColumn, layerGpuAssembly.ts:275).
        let limbs = document.drawnOrder.map { id in
            let l = document.layers[id]
            return RigFigureColumns.Limb(name: l.name,role: l.role,x: l.x,y: l.y,w: l.w,h: l.h,z: l.z,id: id)
        }
        // (Each in a function of its own: what it holds would otherwise stay on the stack under the surfaces bound after,
        // and a debug build's would not fit them on a background thread's 512 KB.)
        let hairBeside = Self.backHairBesideFace(geometry)
        for g in geometry.layers { try Self.bind(g,geometry: geometry,hairBeside: hairBeside,chestWeights: chestWeights,figure: figure,bodyKeys: bodyKeys,limbs: limbs,layers: &layers,hosts: &hosts,surfaceLayers: &surfaceLayers,limbSources: &limbSources) }
        let hung = RigPartSplit.parted(document.partProfile,cut: geometry.artwork.plan.renderSources.filter(\.cut).compactMap { RigPartSplit.cutIndex($0.source.name) })
        let surfaces = try RigSurfaceBindings(layers: surfaceLayers,images: geometry.artwork.images,anchors: .init(neckTop: a.neckTop,neckBottom: a.neckBottom),chestWeights: chestWeights,canvasWidth: document.pixelCanvas.width,turnKeyforms: document.turnKeyforms,bodyTurnKeyforms: bodyKeys,standingLeg: RigBodyTurnKeyforms.standingLeg(a),hanging: .init(parts: hung,face: a.face),torsoImages: geometry.artwork.unplained,wornTop: geometry.artwork.wornTop,limbs: .init(layers: limbs,sources: limbSources,images: geometry.artwork.images),chained: Self.chained(layers))
        for i in layers.indices { Self.take(surfaces.attachments.entries[i],into: &layers[i],hosts: &hosts) }
        Self.alignHairHangs(&layers,hosts: &hosts,pins: surfaces.attachments.pins,anchors: a)
        frontHair = Self.bindHairTogether(&layers,hosts: &hosts,faceHeight: a.face.y1 - a.face.y0)
        for i in layers.indices where surfaces.uncacheable.contains(layers[i].id) { layers[i].deformationPlan.cacheable = false }
        texturePatches = try geometry.artwork.texturePatches(shoulderContactIDs: Set(surfaces.contacts.keys))
        self.geometry = geometry; self.chestWeightField = chestWeights; self.layers = layers; self.hosts = hosts; self.surfaces = surfaces
    }
    /// What a layer has of its attachment, once bound. (On its own: off the stack while the surfaces are bound, the deepest
    /// making her goes.)
    private static func take(_ entry: RigAttachmentBindings.Entry, into layer: inout Layer, hosts: inout [Int:RigLayerAttachment.Host]) {
        layer.earwear = entry.earwear
        // What stands on a standing limb stands by its bones and column (standOnLimb); what keeps its anchor rides it whole.
        if let limb = entry.limb { layer.local.stand(on: limb); hosts[layer.id]!.binding = layer.local.secondary }
        layer.hangsWhole = entry.hangsWhole
        // What swings by chains it is given over its carry swings there (RigAttachmentBindings), not over its own vertices.
        if !entry.swing.isEmpty { layer.pieceSwing = nil; layer.swingsOver = true }
    }
    /// alignHairHangs (ornamentPins.ts): fits the hangs of her hair to one another, once her ornaments are bound. All front
    /// hair comes to hang at one rate, the slowest of them, so that a fringe and the locks beside it stay together
    /// meanwhile; and all back hair hangs back only as far as the ornaments lying on both can follow.
    private static func alignHairHangs(_ layers: inout [Layer], hosts: inout [Int:RigLayerAttachment.Host], pins: [[RigOrnamentPins.Pin]], anchors a: RigPlaybackDocument.Anchors) {
        var hangs = [Int:RigHairHang](), rate: Double?
        for layer in layers {
            guard let hang = layer.local.secondary.input.hairHang else { continue }
            hangs[layer.id] = hang
            if layer.local.source.role == "front-hair" { rate = min(rate ?? hang.rate,hang.rate) }
        }
        let kept = pins.map { RigOrnamentPins.kept($0,hangs: hangs,faceHeight: a.face.y1 - a.face.y0,neckPivotY: a.neckPivot.y) }.reduce(1,min)
        for i in layers.indices where hangs[layers[i].id] != nil {
            let front = layers[i].local.source.role == "front-hair", back = layers[i].local.source.role == "back-hair"
            layers[i].hair?.alignHang(rate: front ? rate : nil,kept: back ? kept : nil)
            if let hair = layers[i].hair { layers[i].local = hair.binding }
            hosts[layers[i].id]!.binding = layers[i].local.secondary
        }
    }
    /// bindHairTogether (hairTogether.ts): binds the front hair's locks to one another.
    private static func bindHairTogether(_ layers: inout [Layer], hosts: inout [Int:RigLayerAttachment.Host], faceHeight: Double) -> RigHairTogether.Field? {
        var locks = [RigHairTogether.Lock](), at = [Int]()
        for (i,layer) in layers.enumerated() {
            guard let hair = layer.hair, hair.mesh.frontHair, let springs = hair.springs, !springs.isEmpty,
                  let weights = hair.mesh.strandWeights, let along = hair.mesh.alongStrand else { continue }
            locks.append(.init(rest: hair.mesh.rest,indices: hair.mesh.indices,springs: springs,strandWeights: weights,alongStrand: along,pins: layer.local.secondary.input.hairlinePinWeights))
            at.append(i)
        }
        guard let bound = RigHairTogether.bind(locks,faceHeight: faceHeight) else { return nil }
        for (i,together) in zip(at,bound.locks) {
            layers[i].hair!.keepTogether(together); layers[i].local = layers[i].hair!.binding
            hosts[layers[i].id]!.binding = layers[i].local.secondary
        }
        return bound.field
    }
    /// How the front hair goes as a whole this frame, before any of it is moved (writeFrontHairGoing).
    mutating func writeFrontHairGoing() {
        guard let frontHair else { return }
        let locks = layers.indices.filter { layers[$0].local.secondary.hairTogether != nil }
        let going = frontHair.going(locks.flatMap { i in layers[i].hair!.springs!.map(\.chain) })
        for i in locks { layers[i].hair!.goTogether(going) }
    }
    /// The layers that swing by chains the package gives them.
    private static func chained(_ layers: [Layer]) -> [Int:RigAttachmentBindings.Chained] {
        var chained = [Int:RigAttachmentBindings.Chained]()
        for layer in layers { if let swing = layer.pieceSwing, swing.given { chained[layer.id] = .init(swing: swing,whole: !layer.localDynamic) } }
        return chained
    }
    /// What of the back hair is drawn beside the face, which it keeps there as it hangs from a tilt (RigHairHang); empty with no face.
    private static func backHairBesideFace(_ geometry: RigSceneGeometry) -> [RigHairHang.Beside] {
        let document = geometry.artwork.document, a = document.anchors
        func drawings(_ role: String) -> [RigHairHang.Drawing] {
            document.layers.indices.filter { document.layers[$0].role == role }.compactMap { i in
                let s = document.layers[i]
                return geometry.artwork.images[i].map { (x: s.x,y: s.y,w: s.w,h: s.h,image: $0) }
            }
        }
        guard let face = drawings("face").first else { return [] }
        return RigHairHang.besideFace(hair: drawings("back-hair"),face: face,lidY: RigHairHang.lowerLid(faceCenterY: a.face.cy,eyeL: a.eyeL,eyeR: a.eyeR),chinY: a.face.y1)
    }
    /// One layer of `init`: its own deformation, its hair and piece, and itself as what hangs from it reads it.
    private static func bind(_ g: RigSceneGeometry.Layer, geometry: RigSceneGeometry, hairBeside: [RigHairHang.Beside], chestWeights: RigChestPhysics.WeightField?, figure: RigFigureSkeleton.Rest?, bodyKeys: RigTurnKeyforms.Keyforms?, limbs: [RigFigureColumns.Limb], layers: inout [Layer], hosts: inout [Int:RigLayerAttachment.Host], surfaceLayers: inout [RigSurfaceBindings.Layer], limbSources: inout [Int:RigFigureColumns.Limb]) throws {
        let document = geometry.artwork.document, profile = document.shellProfile, a = document.anchors, shellEnabled = profile.enabled && profile.blend > 0
        let s = g.entry.source, mesh = g.grid, shellMode = RigShellMode.forLayer(group: s.group,role: s.role), torsoMode = RigTorso.mode(group: s.group,role: s.role)
        // A skirt cut in pieces (its lining behind the legs) swings as the one skirt (aa341cc52 skirtSpan).
        let span = s.baseRole == "bottomwear" ? Self.skirtSpan(document.layers,s) : (y: s.y,h: s.h)
        let standing = RigStanding.bind(baseRole: s.baseRole,x: s.x,y: span.y,width: s.w,height: span.h,side: s.side,group: s.group,anchors: a)
        let bodyTurnKeyform = RigBodyTurnKeyforms.bind(bodyKeys,part: .init(s),rest: g.rest,leg: RigBodyTurnKeyforms.standingLeg(a))
        let figureSkin = RigFigureSkeleton.bindSkin(baseRole: s.baseRole,x: s.x,y: s.y,w: s.w,h: s.h,side: s.side,group: s.group,rest: figure)
        let partSways = figure != nil ? RigPartSway.bind(document.partProfile,layer: s.name,canvas: document.pixelCanvas) : nil
        let limb = RigFigureColumns.Limb(name: s.name,role: s.role,x: s.x,y: s.y,w: s.w,h: s.h,z: s.z,id: g.id)
        limbSources[g.id] = limb
        let figureColumn = figureSkin != nil ? RigFigureColumns.bindLimb(rest: g.rest,source: limb,layers: limbs,
                                                                         art: { $0.map { $0.id.flatMap { geometry.artwork.images[$0] } } ?? geometry.artwork.images[g.id] },ground: RigBodyTurnKeyforms.standingLeg(a)) : nil
        let policy = RigLayerDeformationPolicy(.init(baseRole: s.baseRole,fade: s.fade,hairPhysics: s.phys == "hair",hasBangWeights: mesh.bangWeights != nil,hasFrontHairParallax: mesh.frontHairParallaxScale != nil,hasCollarContact: g.collarContact != nil,shellDeformation: shellMode != nil && shellEnabled,torsoShellDeformation: bodyTurnKeyform != nil || torsoMode != nil && shellEnabled && document.torsoProfile.enabled && document.torsoProfile.blend > 0,rigidAttachment: standing == nil && s.rigidAttachment,standing: standing != nil))
        let weights = s.role == "topwear" ? chestWeights.map { field in g.rest.map { Float(field.sample(x: Double($0.x) / max(1,document.pixelCanvas.width),y: Double($0.y) / max(1,document.pixelCanvas.width))) } } : nil
        // (A lock cut off the hair it lies on has no root at the hairline to be held by.)
        let held = shellMode == .frontHair && s.role == "front-hair" && !RigHairTogether.isCutOff(y: s.y,faceCenterY: a.face.cy)
        let pins = held ? RigShell.pinWeights(rest: g.rest,strands: s.strands.map { .init(x: $0.x,rootY: $0.rootY) },width: s.w,height: s.h,rows: mesh.rows,profile: profile) : nil
        let corrections = s.rigidAttachment ? nil : RigPoseCorrection.bind(profile.poseCorrections,surface: shellMode,rest: g.rest,head: profile.head)
        // liftNeckOverBody: what fades into the body's skin stays with the body; the neck goes with the head
        // only above it, and over at least a third of its follow span.
        var neckFollowBottom: Double?
        if let neck = geometry.artwork.neckLayout.surface, neck.neckID == g.id {
            let followTop = a.neckBottom - max(1,a.neckBottom - max(a.neckTop,a.face.y1)), fadeTop = s.y + neck.fadeStart * s.h
            if fadeTop < a.neckBottom { neckFollowBottom = max(fadeTop,followTop + (a.neckBottom - followTop) / 3) }
        }
        // A front collar beside the neck goes with the body, not the neck (685546a77).
        let collarNeckWeights = s.role == "collar-front" ? document.layers.firstIndex(where: { $0.role == "neck" }).flatMap { n in RigCollarMotion.frontCollarNeckWeights(rest: g.rest,neck: document.layers[n],image: geometry.artwork.images[n]) } : nil
        let own = Self.own(s,document: document,rest: g.rest)
        let secondary = try RigSecondaryDeformation.Binding(.init(source: s.secondarySource,baseRole: s.baseRole,shaderGlobalTransform: policy.shaderGlobalTransform,collarContact: g.collarContact != nil,frontHair: mesh.frontHair,frontHairParallaxScale: mesh.frontHairParallaxScale,chestWeights: weights,bangWeights: mesh.bangWeights,strandWeights: mesh.strandWeights,alongStrand: mesh.alongStrand,springs: mesh.springs?.map(\.sample),shellMode: shellMode,hairlinePinWeights: pins,torsoShellMode: torsoMode,arm: g.arm,armMesh: g.armMesh,handwearAnchorX: geometry.linkedArmAnchorX,standing: standing,turnFeature: g.entry.cut ? nil : geometry.turnFeatures[g.entry.originalID],neckFollowBottom: neckFollowBottom,turnKeyform: own != nil ? own!.key : RigTurnKeyforms.bind(document.turnKeyforms,part: .init(s),rest: g.rest),bodyTurnKeyform: bodyTurnKeyform,figureSkin: figureSkin,figurePitch: figureSkin != nil ? RigFigurePitch.bind(baseRole: s.baseRole,group: s.group) : nil,partSways: partSways,collarNeckWeights: collarNeckWeights,figureColumn: figureColumn,
                                                                    hairHang: mesh.springs.flatMap { springs in RigHairHang(lengthRatios: springs.map { $0.lengthRatio ?? $0.amplitudeScale },frontHair: mesh.frontHair,faceTop: a.face.y0,faceBottom: a.face.y1,bottomY: s.y + s.h,lidY: RigHairHang.lowerLid(faceCenterY: a.face.cy,eyeL: a.eyeL,eyeR: a.eyeR),beside: hairBeside) }),vertexCount: g.rest.count,poseCorrections: corrections)
        let eye = s.side == "L" ? a.eyeL : s.side == "R" ? a.eyeR : nil
        var local = try RigLocalDeformation.Binding(source: s.feature,eye: eye,secondary: secondary)
        // Its lifted highlight looks with it.
        if local.feature?.kind == .iris || local.feature?.kind == .highlight, let eye { local.keyedGaze = RigKeyedGaze.bind(document.turnKeyforms,source: .init(s),eye: eye) }
        if let own { local.own = own.layer; if let gaze = own.gaze { local.keyedGaze?.iris = gaze } }
        let dependencies = RigDeformationCache.dependencies(.init(baseRole: s.baseRole,fade: s.fade,shaderGlobalTransform: policy.shaderGlobalTransform,localDynamic: policy.localDynamic,upstreamFeatureKind: local.feature?.kind,expressionDeformationKind: local.expression?.kind,mouthDeformationKind: local.mouth,keyedGaze: local.keyedGaze != nil,ownFace: local.own?.part != nil))
        var hair: RigHairMotion?
        if mesh.springs != nil {
            guard g.rest == mesh.rest, g.indices == mesh.indices else { throw FigureError.invalid(String(localized: "rigAsset.error.hairMeshRebind", defaultValue: "发束网格不能在绑定后替换")) }
            hair = try .init(mesh: mesh,strands: s.strands,physical: s.phys == "hair",binding: local,tails: s.tails)
        }
        var hostMesh: RigAttachmentMesh
        if let collar = geometry.collar, s.renderKind == .neck { hostMesh = try .init(rest: collar.mesh.rest,indices: collar.mesh.indices) }
        // On a garment along its drawing, its even cells (layerAttachment.ts `hostIndices ?? indices`).
        else { hostMesh = try .init(rest: g.rest,indices: g.hostIndices ?? g.indices,ownTriangles: g.hostIndices != nil) }
        try hostMesh.update(deformed: hostMesh.rest,transform: [1,0,0,0,1,0,0,0,1])
        let host = RigLayerAttachment.Host(source: .init(layer: s,id: g.id),binding: secondary,mesh: hostMesh)
        hosts[g.id] = host; surfaceLayers.append(.init(host: host,policy: policy))
        layers.append(.init(id: g.id,policy: policy,local: local,hair: hair,deformationPlan: .init(cacheable: policy.shaderGlobalTransform && policy.localDynamic,dependencyMask: dependencies),frameOpacity: (s.fade ?? "").isEmpty ? 1 : 0,retainWhenHidden: s.name.hasPrefix("eyewhite"),cryDirection: s.fade == "eyeCry" ? (s.side == "L" ? -1 : 1) : 0))
        // Its piece's label in the table: the first of its id (`pieceSwing`).
        let label = document.pieces?.first { $0.id == s.piece }?.label
        layers[layers.count - 1].pieceSwing = RigPieceSwing.forLayer(s,profile: document.partProfile,label: label,rest: g.rest,indices: g.indices,face: (a.face.y0,a.face.y1))
    }
    /// What a layer is to her own eyes and mouth, if anything (layerGpuAssembly.ts `ownPart`, `ownIris`): how that moves it,
    /// its turn key, and, for an iris, the one its gaze goes by.
    private static func own(_ s: RigPlaybackDocument.Layer, document: RigPlaybackDocument, rest: [SIMD2<Float>]) -> (layer: RigOwnLayer, key: RigTurnKeyforms.Bound?, gaze: RigTurnKeyforms.Bound?)? {
        guard let face = document.drawing?.ownFace else { return nil }
        let keys = document.turnKeyforms, a = document.anchors
        func anchor(_ side: RigOwnFace.Side) -> RigEyeAnchor? { side == .left ? a.eyeL : a.eyeR }
        let drawn = face.part(s.name)
        if let drawn, { if case .eye(let side, _) = drawn { anchor(side) != nil } else { true } }() {
            return (.init(part: drawn,shutting: RigOwnTurn.bindShutting(keys,.init(s),rest: rest,own: drawn,of: face),stretch: RigOwnTurn.bindStretch(keys,.init(s),x: s.x,y: s.y,rest: rest,own: drawn,of: face)),
                    RigOwnTurn.bind(keys,.init(s),rest: rest,own: drawn,of: face),nil)
        }
        // What is drawn in an own eye: the iris it goes with, whose highlight is a layer of its own.
        guard let side: RigOwnFace.Side = s.side == "L" ? .left : s.side == "R" ? .right : nil, s.role == "irides", s.fade == "eyeOpen", face.eye(side) != nil, let eye = anchor(side),
              let iris = document.layers.first(where: { $0.side == s.side && $0.role == "irides" && !RigFeatureDeformation.isIrisHighlight($0.feature) }) else { return nil }
        let glint = RigFeatureDeformation.isIrisHighlight(s.feature) ? s.feature.center : nil
        let named = RigTurnKeyforms.Part(group: s.group,role: s.role,side: s.side,name: iris.name,mounted: s.layerMount != nil,ownKey: s.ownKey)
        return (.init(),RigOwnTurn.bindIris(keys,.init(s),side: side,iris: iris.feature,eye: eye,glint: glint,at: rest),
                RigOwnTurn.bindIris(keys,named,side: side,iris: iris.feature,eye: eye,glint: nil,at: [.init(Float(eye.icx),Float(eye.icy))]))
    }
    /// layerGpuAssembly.ts skirtSpan (aa341cc52): the bounds every layer of a skirt spans together.
    static func skirtSpan(_ layers: [RigPlaybackDocument.Layer], _ source: RigPlaybackDocument.Layer) -> (y: Double, h: Double) {
        var top = source.y, bottom = source.y + source.h
        for layer in layers where layer.group == source.group && layer.baseRole == "bottomwear" {
            top = RigTurnKeyforms.jsMin(top,layer.y); bottom = RigTurnKeyforms.jsMax(bottom,layer.y + layer.h)
        }
        return top == source.y && bottom == source.y + source.h ? (source.y,source.h) : (top,bottom - top)
    }
    /// The layers (by id) that swing on their own (`Layer.swingsOnItsOwn`): a modelled arm's picture's foot is not
    /// followed by them (`arm3DFootOf`).
    var swingingOnTheirOwn: Set<Int> { Set(layers.filter(\.swingsOnItsOwn).map(\.id)) }
    public func makeHeadTurn() -> RigHeadTurn.State {
        .init(silhouette: geometry.headSilhouette,radians: RigHeadTurn.turnRadians(keyed: geometry.artwork.document.turnKeyforms != nil),requests: layers.compactMap { $0.local.secondary.headTurnRequest })
    }
}
extension RigPreviewAsset {
    /// The bindings as the package's player binds them (playerPackage.ts:74): a chest that is enabled and whose profile
    /// takes its weights from the figure's geometry (not `ai-vision`, chestProfileUsesGeometryWeights) is weighted by the
    /// package's own skin, the topwear's weights to the chest bone in the manifest's `bones` and `parts`
    /// (buildChestWeightField). Without a manifest, or with no such grid in it, the whole topwear is the chest's.
    public func prepareSceneBindings() throws -> RigSceneBindings {
        let geometry = try prepareSceneGeometry()
        return try .init(geometry: geometry,chestWeights: geometry.artwork.document.chestProfile.usesGeometryWeights ? manifestChestWeightField() : nil)
    }
    /// With the chest weighted by `chestWeights` instead (nil: the whole topwear is the chest's).
    public func prepareSceneBindings(chestWeights: RigChestPhysics.WeightField?) throws -> RigSceneBindings { try .init(geometry: prepareSceneGeometry(),chestWeights: chestWeights) }
    /// buildChestWeightField over the manifest as it was read, nil without a manifest or without the bone or the part in
    /// it. It need not be a whole package: nil too where a vertex has no list of joints or of weights (as the Rust port
    /// has it), or there are more of them than a whole package may have (reading them takes the square of their number);
    /// a weight that is no number is none. (Only the first topwear part is ever read, so only it is projected. A package
    /// compiled by the host keeps its numbers as float32, so its weights are not the decimal text the web reads, to the
    /// last bit.)
    private func manifestChestWeightField() throws -> RigChestPhysics.WeightField? {
        guard let v = manifestFields else { return nil }
        func number(_ v: JSONValue) -> Double { v.finiteNumber ?? .nan }
        let topwear = v["parts"].array.first { $0["id"].string == "a25d-topwear" }
        if let vertices = topwear?["vertices"].array {
            let most = try RigHostPlaybackValidation.number(RigContract.read()["limits"]["maxVerticesPerPart"]) ?? 0
            guard Double(vertices.count) <= most, vertices.allSatisfy({ RigHostPlaybackValidation.array($0["joints"]) != nil && RigHostPlaybackValidation.array($0["weights"]) != nil }) else { return nil }
        }
        return RigChestPhysics.WeightField.build(.init(
            bones: v["bones"].array.map { .init(id: $0["id"].string ?? "") },
            parts: topwear.map { part in
                [.init(id: "a25d-topwear",vertices: part["vertices"].array.map {
                    .init(position: .init(x: number($0["position"]["x"]),y: number($0["position"]["y"])),
                          joints: $0["joints"].array.map { Int(exactly: number($0)) ?? -1 },weights: $0["weights"].array.map { $0.finiteNumber ?? 0 })
                })]
            } ?? []))
    }
}
