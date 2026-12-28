//! Where her brows are drawn among her layers (`browsOverFace`, browsOverFace.ts).

use crate::package::{Layer, Playback};

/// `browsOverFace`: no brow of her head is drawn under her face (docs/format.md §5.2). An import orders the layers it cuts
/// a drawing into by how far off it finds each, and a brow half under the fringe can come out farther off than the
/// face: such brows are drawn just over it, in their own order. Read once each layer has what the package says of it
/// (`pose_key::keep`), by which one without a `z` takes its new place's.
pub(crate) fn brows_over_face(playback: &mut Playback) {
    let layers = &mut playback.layers;
    let is = |layer: &Layer, role: &str| layer.head() && layer.role == role;
    let Some(face) = layers.iter().position(|l| is(l, "face")) else { return };
    if !layers[..face].iter().any(|l| is(l, "eyebrow")) {
        return;
    }
    let (brows, mut under): (Vec<Layer>, Vec<Layer>) = layers.drain(..=face).partition(|l| is(l, "eyebrow"));
    under.extend(brows);
    layers.splice(0..0, under);
    for (index, layer) in layers.iter_mut().enumerate() {
        if layer.said.as_ref().is_some_and(|said| !said.contains_key("z")) {
            layer.z = index as f32;
        }
    }
}
