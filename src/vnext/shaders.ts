// The vNext shaders. A frame is drawn at several samples a pixel into two targets, a colour and a tag that says what
// is there and how near; then the lines where one thing stands in front of another are found from the tags, and all of
// it is brought down to the canvas.

import { COMING } from './glasses'
import { LIGHT } from './mesh'
import { TABLE_FROM, TABLE_STEP } from './trunk'

/** Depths reach this far either side of the figure's middle. */
export const DEPTH_RANGE = 2048
/** What is behind the head is taken this much further back: behind the whole figure, however it stands. */
export const BEHIND_ALL = 1000

/** What a tag calls a surface: its material, with a loose end of a band told apart from a band. */
export const KIND = { skin: 1, cloth: 2, band: 3, garment: 4, ornament: 5, head: 6, hand: 7, lock: 11, looseBand: 12, resting: 13 } as const

/**
 * What the search for lines and shade is told of a part besides its kind: that it is the trunk's skin, or worn on the
 * trunk over what lies close to it; that it goes on from the trunk below the waist, or is what of the trunk goes on
 * there; that this is one cloth with it whatever its colour; that it is the pelvis.
 */
export const TRAIT = { body: 1, worn: 2, below: 4, above: 8, trousers: 16, pelvis: 32 } as const

/** The part a painted head goes by in a tag: one more than a figure's own may be. */
export const HEAD_PART = 255

const TAG = /* glsl */`
// 8 bits of part, 4 of kind, 20 of depth in 256ths.
uint packTag(int part, int kind, float depth) {
  uint d = uint(clamp((depth + ${DEPTH_RANGE}.0) * 256.0, 0.0, 1048575.0));
  return uint(part) | (uint(kind) << 8) | (d << 12);
}
int partOf(uint tag) { return int(tag & 255u); }
int kindOf(uint tag) { return int((tag >> 8) & 15u); }
float depthOf(uint tag) { return float(tag >> 12) / 256.0 - ${DEPTH_RANGE}.0; }
`

/**
 * What trunk.ts carry() does, on the card, and what it does to a normal: a little square about the vertex is carried
 * along each axis, and the normal is of what those become.
 */
const CARRY = /* glsl */`
uniform highp sampler2D u_trunk;  // four texels to a height: the turn's rows, and how much breath and how far it lifts
uniform float u_middle;
void carry(inout vec3 p, inout vec3 normal) {
  float at = clamp((-p.y - float(${TABLE_FROM})) / float(${TABLE_STEP}), 0.0, float(textureSize(u_trunk, 0).y - 1) - 0.001);
  int row = int(at);
  float t = at - float(row);
  vec4 here[4], slope[4];
  for (int i = 0; i < 4; i++) {
    vec4 above = texelFetch(u_trunk, ivec2(i, row), 0);
    vec4 below = texelFetch(u_trunk, ivec2(i, row + 1), 0);
    here[i] = mix(above, below, t);
    slope[i] = (above - below) / float(${TABLE_STEP});  // to a unit up
  }
  float breath = here[3].x, lift = here[3].y;
  float swell = p.z > 0.0 ? min(1.0, p.z / 70.0 + 0.1) : 0.02;
  float across = (p.x - u_middle) * 0.012;
  vec3 alongX = vec3(1.0 + breath * 0.012, 0.0, 0.0);
  vec3 alongY = vec3(slope[3].x * across, 1.0 + slope[3].x * lift + breath * slope[3].y, slope[3].x * 7.0 * swell);
  vec3 alongZ = vec3(0.0, 0.0, 1.0 + (p.z > 0.0 && p.z < 63.0 ? breath * 0.1 : 0.0));
  vec4 q = vec4(p + breath * vec3(across, lift, 7.0 * swell), 1.0);
  mat3 turn = transpose(mat3(here[0].xyz, here[1].xyz, here[2].xyz));
  p = vec3(dot(here[0], q), dot(here[1], q), dot(here[2], q));
  vec3 a = turn * alongX;
  vec3 b = turn * alongY + vec3(dot(slope[0], q), dot(slope[1], q), dot(slope[2], q));
  vec3 c = turn * alongZ;
  normal = normal.x * cross(b, c) + normal.y * cross(c, a) + normal.z * cross(a, b);
}
`

/** Of the passes that go by the tags: what each part is. */
const TRAITS = /* glsl */`
uniform uvec4 u_traits[64];  // by a part's number: TRAIT
bool is(int part, uint trait) { return (u_traits[part >> 2][part & 3] & trait) != 0u; }
`

export const SURFACE_VERTEX = /* glsl */`#version 300 es
precision highp float;
layout(location = 0) in vec3 a_point;
layout(location = 1) in float a_light;
layout(location = 2) in vec3 a_drawn;
layout(location = 3) in float a_restLight;
layout(location = 4) in vec2 a_repaint;
layout(location = 5) in vec3 a_normal;  // as drawn, for what the trunk carries
layout(location = 6) in float a_side;
layout(location = 7) in vec2 a_over;    // the place of the drawing an ornament half hidden in hair is over
layout(location = 8) in float a_along;  // of an ornament: −1 or 1 where it goes on back along the head, on the left or right, up to twice that at its end
layout(location = 9) in float a_way;    // and how far back it is along its arm: 1 to 2, less than none on the left; 0 for none
${CARRY}
uniform bool u_carried;
uniform vec3 u_eye;     // the middle of the view in figure x and drawing y, and the viewer's distance
uniform vec4 u_view;    // the view's left and top in drawing units, and samples to a unit, across and down
uniform vec2 u_size;    // samples across and down
uniform float u_bias;
uniform vec2 u_armBias;       // how much nearer than that what goes back along the head is, on the left and on the right
uniform vec2 u_frontBias;     // the same of an arm and its hinge, for the front of it alone
uniform bool u_round;         // whether it goes all round the head, about this axis: what of it is turned from the viewer is behind all there is
uniform vec3 u_roundMiddle;
uniform vec3 u_roundUp;
uniform vec2 u_whole;   // the whole figure's turn, cosine and sine
uniform vec2 u_lens;    // from which drawing y to which the perspective in height goes (lens.ts)
out vec3 v_drawn;
out vec2 v_light;
out vec2 v_repaint;
out float v_depth;
out float v_side;
out vec2 v_over;
out float v_along;
out float v_way;
vec3 whole(vec3 p) { return vec3(p.x * u_whole.x + p.z * u_whole.y, p.y, p.z * u_whole.x - p.x * u_whole.y); }
void main() {
  vec3 point = a_point;
  float light = a_light;
  if (u_carried) {
    vec3 normal = a_normal;
    carry(point, normal);
    float size = length(normal);
    light = size > 0.0 ? dot(whole(normal), vec3(${LIGHT.join(', ')})) / size : 0.0;
  }
  point = whole(point - vec3(u_middle, 0.0, 0.0)) + vec3(u_middle, 0.0, 0.0);
  float near = u_eye.z / (u_eye.z - point.z);
  float level = 1.0 - smoothstep(u_lens.x, u_lens.y, -point.y) * point.z / u_eye.z;
  vec2 at = vec2((point.x - u_eye.x) * near + u_eye.x, (-point.y - u_eye.y) * level * near + u_eye.y);
  vec3 from = point - u_roundMiddle;
  bool behind = u_round && dot(from - u_roundUp * dot(from, u_roundUp), vec3(u_eye.x, -u_eye.y, u_eye.z) - point) < 0.0;
  // Rows run down the picture here; the last pass turns them the canvas's way up. w stays 1: what is painted on was
  // read from the drawing flat, without perspective of its own.
  gl_Position = vec4((at - u_view.xy) * u_view.zw / u_size * 2.0 - 1.0, -(point.z + (behind ? -${BEHIND_ALL}.0 : u_bias) + (a_along < -0.5 ? u_armBias.x : a_along > 0.5 ? u_armBias.y : 0.0) + (a_way < -0.5 ? u_frontBias.x : a_way > 0.5 ? u_frontBias.y : 0.0)) / ${DEPTH_RANGE}.0, 1.0);
  v_drawn = a_drawn;
  v_light = vec2(light, a_restLight);
  v_repaint = a_repaint;
  v_depth = point.z;
  v_side = a_side;
  v_over = a_over;
  v_along = a_along;
  v_way = a_way;
}
`

/** Reads a picture of the atlas at a place in the drawing, held to its edge. */
const PICTURES = /* glsl */`
uniform sampler2D u_atlas;
uniform sampler2D u_blood;
uniform float u_bloodShare;
struct Picture { vec4 place; vec2 at; };
vec4 texel(Picture p, vec2 drawn) {
  vec2 at = clamp(drawn - p.place.xy, vec2(0.0), p.place.zw - 1.001) + p.at + 0.5;
  return textureLod(u_atlas, at / vec2(textureSize(u_atlas, 0)), 0.0);
}
vec3 bloodied(Picture p, vec2 drawn, vec3 color) {
  if (u_bloodShare <= 0.0) return color;
  vec2 at = clamp(drawn - p.place.xy, vec2(0.0), p.place.zw - 1.001) + p.at + 0.5;
  vec4 blood = textureLod(u_blood, at / vec2(textureSize(u_blood, 0)), 0.0);
  // This picture's colours are already multiplied by its alpha (load.ts).
  return color * (1.0 - blood.a * u_bloodShare) + blood.rgb * u_bloodShare;
}
`

/** Skin, clothes and hair: painted from the drawing, lit only by how far they have turned since it was made. */
const SURFACE_BODY = /* glsl */`
in vec3 v_drawn;
in vec2 v_light;
in vec2 v_repaint;
in float v_depth;
in float v_side;         // of the legs: 0 where the front ends, 1 at the outline, from 10 on behind
uniform Picture u_picture;
uniform Picture u_plain;
uniform Picture u_back;
uniform bvec3 u_has;     // a plain picture, a back, rings painted anew
uniform vec4 u_lifted;   // how far each arm is from hanging; the drawing x that parts them, or none below 0; its own arm's
uniform vec3 u_cut;      // the least alpha; below which alpha it gives way to what it lies on; how strongly light tells
uniform bool u_frontOnly;
uniform vec4 u_neck;     // how far the neck's sides are painted from within and the drawing y it ends at, for its turn and for its nod
uniform vec2 u_join;     // from which drawing y to which it takes to its light where two parts are one cloth; upward if the first is lower
uniform ivec2 u_tag;     // part and kind
uniform ivec3 u_low;     // of the legs and has sides to paint, a skirt, an open one
uniform vec4 u_sides;    // how far they are to be painted anew; the least alpha there; the waist; how uneven a hem is still one line
uniform highp sampler2D u_heights; // heights in the drawing by its columns: a skirt's lower edge; a sleeve's front one and back one; from where to where an arm is covered
uniform ivec2 u_table;   // the part's first row there, and how many columns
uniform ivec2 u_worn;    // a sleeve that is cloth all the way round, an arm in one
uniform Picture u_raised; // that sleeve's front once the arm is raised
uniform vec4 u_lining;   // the colour of its inside; 1 if its triangles run the way that shows the outside, -1 if the other, 0 without
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
/** A height at a column of the table, read between two. */
float height(float column, int row) {
  float at = clamp(column, 0.0, max(0.0, float(u_table.y) - 1.001));
  int i = int(at);
  row += u_table.x;
  return mix(texelFetch(u_heights, ivec2(i, row), 0).r, texelFetch(u_heights, ivec2(min(i + 1, u_table.y - 1), row), 0).r, at - float(i));
}
float hem(float x) { return height(x - u_plain.place.x, 0); }
bool inside(Picture p, vec2 drawn) {
  return all(greaterThanEqual(drawn, p.place.xy)) && all(lessThanEqual(drawn, p.place.xy + p.place.zw - 1.0));
}
/**
 * A sleeve of a raised arm: the front ends at its own edge, the back is cloth of its own down to the back's, and what
 * is seen of the inside has the colour of the inside. Whether it is that.
 */
bool raise(vec2 drawn, float back, float share, inout float alpha, inout vec3 color) {
  vec3 cloth = color;
  vec2 there = vec2(0.0);
  if (inside(u_back, drawn)) {
    vec4 own = texel(u_back, drawn);
    cloth = own.rgb;
    there.y = own.a;
  }
  if (inside(u_raised, drawn)) {
    vec4 own = texel(u_raised, drawn);
    cloth = own.rgb;
    there.x = own.a;
  }
  alpha = mix(alpha, mix(there.x, there.y, smoothstep(0.45, 0.55, back)), share);
  bool within = u_lining.w != 0.0 && drawn.y > u_picture.place.y + 0.5 * u_picture.place.w && gl_FrontFacing == (u_lining.w > 0.0);
  color = mix(color, within ? u_lining.rgb : cloth, share);
  return within;
}
/** What is carried round the side of that sleeve: as far from the edge as before, however the edge slants. */
vec4 roundRaised(vec2 at, vec2 drawn, float back, float share, vec4 round) {
  int row = back > 0.5 ? 1 : 0;
  float edge = height(drawn.x, row);
  float full = 0.3 * u_picture.place.z, none = 1.6 * (u_picture.place.z + 80.0);
  float t = clamp((none - (edge - drawn.y)) / (none - full), 0.0, 1.0);
  vec4 behind = texel(u_back, vec2(at.x, drawn.y + (height(at.x, row) - edge) * t * t * (3.0 - 2.0 * t)));
  return vec4(round.a < 200.0 / 255.0 ? behind.rgb : mix(round.rgb, behind.rgb, share), max(round.a, behind.a));
}
/**
 * Round the side of a leg or a skirt there is no drawing: as it turns, its front is carried round, first at the outline.
 * Cloth is only where it was drawn; its side takes the colour from elsewhere, never the length, but a notch at the
 * outline with cloth under it is closed.
 */
vec3 sides(vec2 drawn, inout float alpha, vec3 color) {
  bool skirt = u_low.y != 0, open = u_low.z != 0;
  float away = u_sides.x, least = u_sides.y, rim = v_repaint.y;
  if (open && rim < 0.5 && alpha < least) discard;
  if (open && rim >= 1.5) {
    vec4 inside = texel(u_plain, drawn);
    alpha = inside.a;
    color = inside.rgb;
    if (alpha < least) discard;
  }
  float edge = skirt ? hem(drawn.x) : 0.0;
  bool grows = skirt ? drawn.y < edge - 2.0 && (v_side >= 10.0 ? 11.0 - v_side : min(1.0, v_side)) > 1.1 - away
    : v_side > 5.0 ? away > 0.5 : v_side > 1.1 - away;
  bool grown = alpha < u_cut.x;
  if (grown && !grows) discard;
  if (grown) alpha = 1.0;
  float share = rim >= 1.5 ? (open ? 0.0 : 1.0) : min(1.0, rim) * away;
  if (share <= 0.004) return color;
  vec2 at = vec2(v_repaint.x, drawn.y);
  if (skirt && u_sides.w > 0.0) {
    // Folds run down to the hem, so the lower the nearer to it.
    float off = hem(at.x) - edge;
    off *= 1.0 - smoothstep(0.5 * u_sides.w, u_sides.w, abs(off));
    at.y += off * clamp((drawn.y - u_sides.z) / max(1.0, edge - u_sides.z), 0.0, 1.0);
  }
  vec4 round = u_has.x ? texel(u_plain, at) : texel(u_picture, at);
  if (!skirt && (v_side > 5.0 || grows) && round.a < least) discard;
  return round.a >= 200.0 / 255.0 ? mix(color, round.rgb, grown ? 1.0 : share) : color;
}
void main() {
  vec2 drawn = v_drawn.xy;
  vec2 inward = u_neck.xz * (1.0 - smoothstep(u_neck.yw - 14.0, u_neck.yw, vec2(drawn.y)));
  if (max(inward.x, inward.y) > 0.0) {
    // v_repaint: from where to where the neck's own colour goes at this height.
    float within = clamp(drawn.x, v_repaint.x, max(v_repaint.x, v_repaint.y));
    drawn.x = mix(drawn.x, within, max(inward.x, inward.y));
  }
  float back = v_drawn.z;
  if (u_frontOnly && back > 0.5) discard;
  vec2 into = drawn - u_picture.place.xy;
  float raised = u_worn.x != 0 ? u_lifted.w : 0.0;
  if (raised <= 0.0 && (any(lessThan(into, vec2(-1.0))) || any(greaterThan(into, u_picture.place.zw)))) discard;
  vec4 own = texel(u_picture, drawn);
  float alpha = own.a;
  vec3 color = own.rgb;
  bool within = raised > 0.0 && raise(drawn, back, raised, alpha, color);
  if (u_low.x != 0) color = sides(drawn, alpha, color);
  else if (alpha < u_cut.x) discard;
  else color = bloodied(u_picture, drawn, color);
  if (u_low.x != 0 || within) {
    // Painted already.
  }
  else if (u_has.z) {
    // Round the far side of a ring there is no drawing: what is drawn on its near side is carried round.
    float share = v_repaint.y >= 1.5 ? 1.0 : min(1.0, v_repaint.y) * u_lifted.w;
    if (share > 0.004) {
      vec2 at = vec2(v_repaint.x, drawn.y);
      vec4 round = u_has.x ? texel(u_plain, at) : texel(u_picture, at);
      if (raised > 0.0) round = roundRaised(at, drawn, back, raised, round);
      if (round.a >= 200.0 / 255.0) color = mix(color, round.rgb, share);
    }
  }
  else if (u_has.x) {
    float behind = smoothstep(0.35, 0.65, back);
    float lifted = u_lifted.z >= 0.0 ? (drawn.x < u_lifted.z ? u_lifted.x : u_lifted.y) : u_lifted.w;
    float share = max(u_has.y ? 0.0 : behind, lifted);
    if (share > 0.0) color = mix(color, bloodied(u_plain, drawn, texel(u_plain, drawn).rgb), share);
    if (u_has.y && behind > 0.0) color = mix(color, texel(u_back, drawn).rgb, behind);
  }
  float turned = max(-0.3, v_light.x) - max(-0.3, v_light.y);
  float light = clamp(1.0 + u_cut.z * turned, 0.62, 1.10);
  if (u_join.x != u_join.y) {
    float share = clamp((drawn.y - u_join.x) / (u_join.y - u_join.x), 0.0, 1.0);
    light = mix(1.0, light, share * share * (3.0 - 2.0 * share));
  }
  // Brighter runs up to white without reaching it.
  vec3 room = 1.0 - color + 0.01 / 255.0;
  color = light <= 1.0 ? color * light : color + room * (1.0 - exp(-color * (light - 1.0) / room));
  o_color = vec4(color, 1.0);
  o_tag = packTag(u_tag.x, u_tag.y, v_depth);
  float deeper = alpha < u_cut.y ? 5.0 : 0.0;
  if (u_worn.y != 0 && u_lifted.w > 0.0) {
    // An arm in its sleeve lies behind the cloth where the two would touch.
    ivec2 column = ivec2(clamp(int(floor(drawn.x + 0.5)), 0, u_table.y - 1), u_table.x);
    if (drawn.y > texelFetch(u_heights, column, 0).r + 4.0 && drawn.y < texelFetch(u_heights, column + ivec2(0, 1), 0).r - 4.0) deeper = 30.0 * u_lifted.w;
  }
  gl_FragDepth = gl_FragCoord.z + 0.5 * deeper / ${DEPTH_RANGE}.0;
}
`

/** The shared hand: its own two pictures, toned to the figure. */
const HAND_BODY = /* glsl */`
in vec3 v_drawn;   // across and down the pictures, and how far it faces the viewer
in vec2 v_light;
in vec2 v_repaint; // height on the shared arm
in float v_depth;
uniform sampler2D u_front;
uniform sampler2D u_behind;
uniform vec3 u_handTone;  // the pictures' own
uniform vec3 u_tone;
uniform vec3 u_wristTone;
uniform ivec2 u_tag;
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
void main() {
  vec3 painted = mix(textureLod(u_behind, v_drawn.xy, 0.0).rgb, textureLod(u_front, v_drawn.xy, 0.0).rgb, smoothstep(-0.12, 0.12, v_drawn.z));
  vec3 tone = mix(u_wristTone, u_tone, smoothstep(-70.0, 60.0, v_repaint.x));
  // How light the painting is here for its own skin; shade on skin goes red, not grey.
  const vec3 LIGHTNESS = vec3(0.3, 0.59, 0.11);
  float light = dot(painted, LIGHTNESS) / dot(u_handTone, LIGHTNESS) * (0.84 + 0.16 * smoothstep(0.05, 0.3, v_light.x));
  vec3 color = tone * pow(vec3(light), vec3(0.62, 1.12, 1.18));
  vec3 room = (1.0 - tone) * 0.25 + 0.01 / 255.0;
  color = mix(tone + room * (1.0 - exp(min(vec3(0.0), tone - color) / room)), color, vec3(lessThanEqual(color, tone)));
  o_color = vec4(color, 1.0);
  o_tag = packTag(u_tag.x, u_tag.y, v_depth);
  gl_FragDepth = gl_FragCoord.z;
}
`

/** A painted head's picture on a sheet as deep as the head is; what it covers is told by depth alone. */
export const HEAD_VERTEX = /* glsl */`#version 300 es
precision highp float;
layout(location = 0) in vec2 a_at;      // across and down the head
layout(location = 1) in vec2 a_depths;  // of the front picture, and of the back one
uniform vec4 u_place;    // the head's left, top, width and height as the viewer sees it
uniform vec4 u_pictured; // and those of what of it the pictures cover
uniform vec4 u_view;
uniform vec2 u_size;
uniform float u_back;    // 1 for the back picture
out vec2 v_at;
out float v_depth;
void main() {
  float z = mix(a_depths.x, a_depths.y, u_back);
  vec2 seen = u_place.xy + a_at * u_place.zw;
  gl_Position = vec4((seen - u_view.xy) * u_view.zw / u_size * 2.0 - 1.0, -z / ${DEPTH_RANGE}.0, 1.0);
  v_at = (seen - u_pictured.xy) / u_pictured.zw;
  v_depth = z;
}
`

/** The head once for its colours, laid over what is there, and once for its tags, where it is more than half there. */
const HEAD_BODY = /* glsl */`
in vec2 v_at;
in float v_depth;
uniform sampler2D u_head;
uniform bool u_tagging;
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
void main() {
  vec4 color = textureLod(u_head, v_at, 0.0);
  if (color.a < (u_tagging ? 0.5 : 0.5 / 255.0)) discard;
  o_color = color;
  o_tag = packTag(${HEAD_PART}, ${KIND.head}, v_depth);
}
`

/**
 * What is worn on the head: painted from the drawing, and once it has turned from further in at its sides. Its soft
 * edges are laid over what is there, so that a thin wire stays one.
 */
const ORNAMENT_BODY = /* glsl */`
in vec3 v_drawn;
in vec2 v_light;
in vec2 v_repaint;       // the drawing x its side is painted from, and how much
in float v_depth;
in vec2 v_over;          // the place of the drawing it is over, were the head as it was drawn
in float v_along;        // −1 or 1 where it goes on back along the head, on the left or right
in float v_way;          // how far back along its arm: 1 to 2, less than none on the left
uniform Picture u_picture;
uniform float u_fine;    // texels to a drawing pixel
uniform float u_sided;   // how far it has turned to a side
uniform vec2 u_turned;   // how far below its picture the one for a turned head is, and how much of that is seen
uniform ivec2 u_tag;
uniform vec4 u_view;
uniform sampler2D u_over;    // the hair that lies over it
uniform sampler2D u_face;    // the bare face
uniform sampler2D u_ears;    // the ears, some of which that is painted over
uniform bvec3 u_covered;     // whether there is such hair, whether it has gone past the face, and whether its arms go behind the ears
uniform vec4 u_arms;         // how far what goes back on the left, and on the right, has come before that hair, and how far their ends are gone, and from where along them
uniform vec4 u_away;         // how far the front of the arm on the left, and on the right, has gone behind the face, and how far the rest of either
uniform vec3 u_apart;        // up to where of that the left and the right are drawn apart from the rest, and whether those are drawn now
uniform vec2 u_fronts;       // and up to where those come before all of the hair
uniform sampler2D u_leftUnder;   // from there on, the hair the left one goes under, and the right one
uniform sampler2D u_rightUnder;
uniform bvec2 u_under;       // whether there is any for either
uniform vec2 u_ends;         // where on them those are gone into the rest of the hair as well, 0 for nowhere
uniform vec4 u_headPlace;    // where the two are as the viewer sees them
uniform Picture u_window;    // where the hair leaves it to be seen, a place on the head
uniform bool u_windowed;     // whether it has such a window
uniform float u_windowFine;  // the window's texels to a drawing pixel
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
// What is painted there, of the rows of the picture from one to another: what is on the others is no part of it.
vec4 painted(vec2 drawn, float first, float end) {
  vec2 at = (drawn - u_picture.place.xy) * u_fine + 0.5 * u_fine;
  return textureLod(u_atlas, (clamp(at, vec2(0.5, first + 0.5), vec2(u_picture.place.z, end) - 0.5) + u_picture.at) / vec2(textureSize(u_atlas, 0)), 0.0);
}
// From one colour to another, each by as much as there is of it: what is clear has none to give.
vec4 between(vec4 from, vec4 to, float share) {
  float alpha = mix(from.a, to.a, share);
  return alpha > 0.0 ? vec4(mix(from.rgb * from.a, to.rgb * to.a, share) / alpha, alpha) : from;
}
// The same of the whole picture, gone over into how it looks with the head turned as far as that is.
vec4 shown(vec2 drawn) {
  float half_ = u_turned.x * u_fine;
  vec4 color = painted(drawn, 0.0, half_ > 0.0 ? half_ : u_picture.place.w);
  return u_turned.y > 0.0 ? between(color, painted(drawn + vec2(0.0, u_turned.x), half_, u_picture.place.w), u_turned.y) : color;
}
void main() {
  // What is all at 1 may come out a little under it.
  bool apart = v_way < -0.999 ? -v_way < u_apart.x : v_way > 0.999 && v_way < u_apart.y;
  if (apart != (u_apart.z > 0.5)) discard;
  vec4 color = shown(v_drawn.xy);
  float share = v_repaint.y * u_sided;
  if (share > 0.004) color = between(color, shown(vec2(v_repaint.x, v_drawn.y)), share);
  vec2 seen = gl_FragCoord.xy / u_view.zw + u_view.xy;
  if (u_windowed) {
    vec2 in_ = (v_over - u_window.place.xy) * u_windowFine;
    bool out_ = any(lessThan(in_, vec2(0.0))) || any(greaterThan(in_, u_window.place.zw));
    color.a *= out_ ? 0.0 : textureLod(u_atlas, (clamp(in_, vec2(0.5), u_window.place.zw - 0.5) + u_window.at) / vec2(textureSize(u_atlas, 0)), 0.0).a;
  }
  if (color.a < 8.0 / 255.0) discard;
  float light = clamp(1.0 + 0.3 * (max(-0.3, v_light.x) - max(-0.3, v_light.y)), 0.7, 1.12);
  color.rgb = min(vec3(1.0), color.rgb * light) * color.a;
  vec2 at = (seen - u_headPlace.xy) / u_headPlace.zw;
  if (u_covered.y) {
    // The face too, and all that is painted on it.
    color *= 1.0 - textureLod(u_face, at, 0.0).a;
    if (color.a < 8.0 / 255.0) discard;
  }
  // The face is painted as deep as it is unturned, so its depth does not tell that an arm has gone behind it. Past its
  // lug, which is as far forward as the rims, that would show through the lens alone.
  bool isLeft = v_way < 0.0;
  float front = isLeft ? u_fronts.x : u_fronts.y;
  vec2 gone = isLeft ? u_away.xz : u_away.yw;
  if (abs(v_way) > 0.999 && gone.y > 0.0) {
    color *= 1.0 - mix(gone.x, gone.y, smoothstep(front - 0.15, front, abs(v_way))) * smoothstep(1.05, 1.15, abs(v_way));
    if (color.a < 8.0 / 255.0) discard;
  }
  if (u_covered.z && abs(v_along) > 0.5) {
    color *= 1.0 - u_arms.z * clamp((abs(v_along) - u_arms.w) / (2.0 - u_arms.w), 0.0, 1.0);
    color *= 1.0 - textureLod(u_ears, at, 0.0).a * (1.0 - textureLod(u_face, at, 0.0).a);
    if (color.a < 8.0 / 255.0) discard;
  }
  if (apart && abs(v_way) >= front) {
    // Its bend goes down behind the ear, under whatever hair is there.
    float over = u_covered.x ? textureLod(u_over, at, 0.0).a * clamp(abs(v_along) - 1.0, 0.0, 1.0) : 0.0;
    if (isLeft ? u_under.x : u_under.y) over = max(over, isLeft ? textureLod(u_leftUnder, at, 0.0).a : textureLod(u_rightUnder, at, 0.0).a);
    float end = isLeft ? u_ends.x : u_ends.y;
    if (u_covered.x && end > 0.0) over = max(over, textureLod(u_over, at, 0.0).a * smoothstep(end - ${COMING}, end, abs(v_way)));
    color *= 1.0 - over;
    if (color.a < 8.0 / 255.0) discard;
  }
  if (u_covered.x && !apart) {
    // The hair is there already: what is laid on leaves it as it was.
    vec4 over = textureLod(u_over, at, 0.0) * (1.0 - (v_along < -0.5 ? u_arms.x : v_along > 0.5 ? u_arms.y : 0.0));
    color.rgb = color.rgb * (1.0 - over.a) + over.rgb * color.a;
  }
  o_color = color;
  o_tag = packTag(u_tag.x, u_tag.y, v_depth);
}
`

/** A pass over every pixel, from the tags. */
export const WHOLE_VERTEX = /* glsl */`#version 300 es
void main() {
  gl_Position = vec4(gl_VertexID == 1 ? 3.0 : -1.0, gl_VertexID == 2 ? 3.0 : -1.0, 0.0, 1.0);
}
`

const HEAD = /* glsl */`#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
`

export const surfaceFragment = HEAD + TAG + PICTURES + SURFACE_BODY
export const handFragment = HEAD + TAG + HAND_BODY
export const headFragment = HEAD + TAG + HEAD_BODY
export const ornamentFragment = HEAD + TAG + PICTURES + ORNAMENT_BODY

/** Marks each sample in front of a neighbour far enough behind it: where a line is to go. */
export const linesFragment = `${HEAD}${TAG}${TRAITS}${/* glsl */`
uniform usampler2D u_tags;
uniform sampler2D u_colors;
layout(location = 0) out vec4 o_line;
/** Whether cloth goes on here from above the waist to below it. */
bool goesOn(int a, int b, ivec2 atA, ivec2 atB) {
  if (!(is(a, ${TRAIT.below}u) && is(b, ${TRAIT.above}u)) && !(is(b, ${TRAIT.below}u) && is(a, ${TRAIT.above}u))) return false;
  if (is(a, ${TRAIT.trousers}u) || is(b, ${TRAIT.trousers}u)) return true;
  vec3 apart = abs(texelFetch(u_colors, atA, 0).rgb - texelFetch(u_colors, atB, 0).rgb);
  return max(apart.r, max(apart.g, apart.b)) < 45.0 / 255.0;
}
bool pairOf(int a, int b, int x, int y) { return (a == x && b == y) || (a == y && b == x); }
/** Whether there is a line between two neighbours, first the upper or left one, and it is on the sample asked for. */
bool lineBetween(uint first, uint second, bool onFirst, ivec2 atFirst, ivec2 atSecond) {
  int a = partOf(first), b = partOf(second);
  int ka = kindOf(first), kb = kindOf(second);
  if (a == b && ka != ${KIND.hand}) return false;
  float gap = a != 0 && b != 0 ? depthOf(first) - depthOf(second) : a != 0 ? 1000.0 : -1000.0;
  if ((gap > 0.0) != onFirst) return false;
  float least = ka == ${KIND.hand} && kb == ${KIND.hand} ? 5.0
    : ka == ${KIND.skin} && kb == ${KIND.skin} ? 26.0
    : pairOf(ka, kb, ${KIND.skin}, ${KIND.hand}) ? 16.0 : 11.0;
  gap = abs(gap);
  if (gap <= least) return false;
  if (gap < 140.0 && goesOn(a, b, atFirst, atSecond)) return false;
  if (gap < 90.0 && ka == kb && a != 0 && b != 0 && (is(a, ${TRAIT.pelvis}u) || is(b, ${TRAIT.pelvis}u))) return false;
  int front = onFirst ? ka : kb;
  int behind = onFirst ? kb : ka;
  bool onSomething = (onFirst ? b : a) != 0;
  // Where the trunk's skin comes before what the trunk wears, as inside a collar, the drawing has its line at the
  // cloth's edge; the skin's own edge was cut out under it, and is ragged.
  if (onSomething && is(onFirst ? a : b, ${TRAIT.body}u) && is(onFirst ? b : a, ${TRAIT.worn}u)) return false;
  // The arms of glasses that lie on the ears are laid over the neck, whose skin there is as near as the face.
  if (behind == ${KIND.resting} && is(onFirst ? a : b, ${TRAIT.body}u)) return false;
  if (front == ${KIND.band} && onSomething && gap < 45.0) return false;
  if (front == ${KIND.cloth} && onSomething && behind == ${KIND.garment} && gap < 45.0) return false;
  return true;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(u_tags, 0) - 1;
  uint here = texelFetch(u_tags, at, 0).r;
  bool line = false;
  // A line is on what is in front. What is painted with its own outline needs none drawn.
  int kind = kindOf(here);
  if (partOf(here) != 0 && kind != ${KIND.garment} && kind != ${KIND.ornament} && kind != ${KIND.head} && kind < ${KIND.lock}) {
    line = (at.x < last.x && lineBetween(here, texelFetch(u_tags, at + ivec2(1, 0), 0).r, true, at, at + ivec2(1, 0)))
      || (at.y < last.y && lineBetween(here, texelFetch(u_tags, at + ivec2(0, 1), 0).r, true, at, at + ivec2(0, 1)))
      || (at.x > 0 && lineBetween(texelFetch(u_tags, at - ivec2(1, 0), 0).r, here, false, at - ivec2(1, 0), at))
      || (at.y > 0 && lineBetween(texelFetch(u_tags, at - ivec2(0, 1), 0).r, here, false, at - ivec2(0, 1), at));
  }
  o_line = vec4(line ? 1.0 : 0.0);
}
`}`

/** How many samples across and down go to one of the squares that tell whether there is any line in them. */
export const SQUARE = 8

/** Marks each square of samples with a line in it, so that where there is none near, none is looked for. */
export const squaresFragment = `${HEAD}${/* glsl */`
uniform sampler2D u_lines;
layout(location = 0) out vec4 o_any;
void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * ${SQUARE};
  ivec2 to = min(from + ${SQUARE}, textureSize(u_lines, 0));
  float most = 0.0;
  for (int y = from.y; y < to.y; y++) {
    for (int x = from.x; x < to.x; x++) most = max(most, texelFetch(u_lines, ivec2(x, y), 0).r);
  }
  o_any = vec4(most);
}
`}`

/** Brings the samples down to the canvas: the lines inked, a little shade beside what lies on skin, cloth or bands. */
export const finishFragment = `${HEAD}${TAG}${TRAITS}${/* glsl */`
uniform sampler2D u_colors;
uniform sampler2D u_lines;
uniform sampler2D u_squares;  // where there are any lines
uniform usampler2D u_tags;
uniform int u_samples;   // to a pixel, each way
uniform int u_pen;       // half a line's width, in samples
uniform ivec4 u_shade;   // where to look for what throws a shade: two places, x and y each
layout(location = 0) out vec4 o_color;
uniform vec4 u_neckInk;  // the colour of the line round the neck, and whether it has one of its own
uniform vec3 u_neck;     // where that is, in samples from the top left, and how far it reaches
const vec3 INK = vec3(52.0, 34.0, 32.0) / 255.0;
const vec3 SHADE = vec3(0.10, 0.14, 0.13) * 0.7;
float shadeFrom(ivec2 at, ivec2 off, uint here, int kind) {
  ivec2 from = at + off;
  if (from.x < 0 || from.y < 0) return 0.0;
  uint tag = texelFetch(u_tags, from, 0).r;
  int k = kindOf(tag);
  if (partOf(tag) == 0 || k == ${KIND.skin} || k == ${KIND.head} || partOf(tag) == partOf(here)) return 0.0;
  // Cloth that goes on from above the waist to below it throws no shade there, nor does the seat on the legs of its trousers.
  if (is(partOf(tag), ${TRAIT.pelvis}u) && k == kind || is(partOf(here), ${TRAIT.below}u) && is(partOf(tag), ${TRAIT.above}u)) return 0.0;
  float gap = depthOf(tag) - depthOf(here);
  return gap > (kind == ${KIND.band} || kind == ${KIND.looseBand} ? 14.0 : 3.0) && gap < 90.0 ? 1.0 : 0.0;
}
/** The colour of the line there is at a sample, and 1; or none. */
vec4 inked(ivec2 at, ivec2 last) {
  for (int y = -u_pen; y <= u_pen; y++) {
    for (int x = -u_pen; x <= u_pen; x++) {
      ivec2 p = at + ivec2(x, y);
      if (float(x * x + y * y) > float(u_pen * u_pen) + 0.3 || any(lessThan(p, ivec2(0))) || any(greaterThan(p, last))) continue;
      if (texelFetch(u_lines, p, 0).r <= 0.5) continue;
      if (u_neckInk.a == 0.0 || !is(partOf(texelFetch(u_tags, p, 0).r), ${TRAIT.body}u)) return vec4(INK, 1.0);
      return vec4(mix(u_neckInk.rgb, INK, smoothstep(0.9, 1.4, length(vec2(0.5, 1.0) * vec2(at.x - int(u_neck.x), max(0, at.y - int(u_neck.y)))) / u_neck.z)), 1.0);
    }
  }
  return vec4(0.0);
}
/** Whether any of a pixel's samples can have a line on it. */
bool lined(ivec2 first, ivec2 last) {
  ivec2 from = max(first - u_pen, 0) / ${SQUARE};
  ivec2 to = min(first + u_samples - 1 + u_pen, last) / ${SQUARE};
  for (int y = from.y; y <= to.y; y++) {
    for (int x = from.x; x <= to.x; x++) {
      if (texelFetch(u_squares, ivec2(x, y), 0).r > 0.5) return true;
    }
  }
  return false;
}
void main() {
  ivec2 last = textureSize(u_tags, 0) - 1;
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  pixel.y = (last.y + 1) / u_samples - 1 - pixel.y;
  bool near = lined(pixel * u_samples, last);
  vec4 sum = vec4(0.0);
  for (int y = 0; y < u_samples; y++) {
    for (int x = 0; x < u_samples; x++) {
      ivec2 at = pixel * u_samples + ivec2(x, y);
      vec4 line = near ? inked(at, last) : vec4(0.0);
      if (line.a > 0.0) {
        sum += line;
        continue;
      }
      uint here = texelFetch(u_tags, at, 0).r;
      // Colours are premultiplied; one of a head's soft edges may be over nothing.
      vec4 color = texelFetch(u_colors, at, 0);
      int kind = kindOf(here);
      if (partOf(here) != 0 && (kind <= ${KIND.band} || kind == ${KIND.looseBand})) {
        color.rgb *= 1.0 - SHADE * (shadeFrom(at, u_shade.xy, here, kind) + shadeFrom(at, u_shade.zw, here, kind));
      }
      sum += color;
    }
  }
  o_color = sum / float(u_samples * u_samples);
}
`}`
