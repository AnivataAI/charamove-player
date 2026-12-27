/// Where her brows are drawn among her layers (`browsOverFace`, browsOverFace.ts).
enum RigBrowOrder {
    /// browsOverFace: no brow of her head is drawn under her face (docs/format.md §5.2). An import orders the layers it cuts
    /// a drawing into by how far off it finds each, and a brow half under the fringe can come out farther off than the
    /// face: such brows are drawn just over it, in their own order. The places in `layers`, in the order they are drawn.
    static func drawn(_ layers: [(role: String, group: String?)]) -> [Int] {
        let order = Array(layers.indices)
        func head(_ role: String) -> (Int) -> Bool { { layers[$0].role == role && layers[$0].group == "head" } }
        guard let face = order.first(where: head("face")) else { return order }
        let under = order[..<face], brows = under.filter(head("eyebrow"))
        if brows.isEmpty { return order }
        return under.filter { !brows.contains($0) } + [face] + brows + order[(face + 1)...]
    }
}
