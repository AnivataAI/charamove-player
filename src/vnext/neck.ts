// Puts a painted head (face.ts) on a figure's neck: how far it is turned in a pose, and where its pictures lie.

import type { HeadPainter, HeadTurn, Region } from './face'
import type { VnextManifest } from './format'
import type { VnextPose } from './pose'
import type { TrunkMotion } from './trunk'
import { DEG } from './math'

/** How deep in the neck the head turns: as TrunkMotion turns the figure's own. */
const PIVOT_DEPTH = 10

/** The trunk's own turn where the head sits on it, and the head's on top of that. */
export function headTurnOn(trunk: TrunkMotion, pose: Readonly<VnextPose>, pivotY: number): HeadTurn {
  // The trunk's lean fades out only well below the neck, so that all of it is there.
  return {
    yaw: trunk.yawAt(-pivotY) + (pose.head.yaw + trunk.hipYaw + pose.turn) * DEG,
    nod: (pose.forward + pose.head.nod) * DEG,
    roll: (pose.side + pose.head.roll) * DEG,
  }
}

/** Where the head's pictures lie as the viewer sees them, the point it turns about held on the neck. */
export function headPlace(trunk: TrunkMotion, { center: [cx, cy], distance, offsetX }: VnextManifest['drawing'], { pivot }: Pick<HeadPainter, 'pivot'>, region: Readonly<Region>): Region {
  // The drawing shows a point nearer the viewer larger, and further from the middle, than it is.
  const drawn = distance / (distance - PIVOT_DEPTH)
  const x = pivot[0] + offsetX
  const y = pivot[1]
  const held = Float64Array.of((x - cx) / drawn + cx, -((y - cy) / drawn + cy), PIVOT_DEPTH)
  trunk.carry(held, 0)
  trunk.turnWhole(held, 0)
  const near = distance / (distance - held[2]!)
  const scale = near / drawn
  return {
    x: (held[0]! - cx) * near + cx + (region.x + offsetX - x) * scale,
    y: (-held[1]! - cy) * near + cy + (region.y - y) * scale,
    w: region.w * scale,
    h: region.h * scale,
  }
}
