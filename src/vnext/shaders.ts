// The vNext shaders. A frame is drawn at several samples a pixel into two targets, a colour and a tag that says what
// is there and how near; then the lines where one thing stands in front of another are found from the tags, and all of
// it is brought down to the canvas.

import { EDGE_STEP, EDGE_STEPS, EDGE_TEXEL, MOST_EDGES } from './edgemarks'
import { EVEN_LINES } from './evenlines'
import { AROUND_OVER } from './format'
import { COMING } from './glasses'
import { FACING, MARK_SKIN, MOST_LIT, MOST_SEAMS, RAMP } from './lit'
import { LIGHT } from './mesh'
import { TABLE_FROM, TABLE_STEP } from './trunk'

/** Depths reach this far either side of the figure's middle. */
export const DEPTH_RANGE = 2048
/** A gem on a coat's shoulder is held so much nearer, in drawing pixels. */
export const GEM_AHEAD = 40
/** What is behind the head is taken this much further back: behind the whole figure, however it stands. */
export const BEHIND_ALL = 1000

/** What a tag calls a surface: its material, with a loose end of a band told apart from a band. */
export const KIND = { skin: 1, cloth: 2, band: 3, garment: 4, ornament: 5, head: 6, hand: 7, lock: 11, looseBand: 12, resting: 13 } as const

/**
 * What the search for lines and shade is told of a part besides its kind: that it is the trunk's skin, or worn on the
 * trunk over what lies close to it; that it goes on from the trunk below the waist, or is what of the trunk goes on
 * there; that this is one cloth with it whatever its colour; that it is the pelvis; that it is an arm or a hand, and on
 * which side; that it is a hand; that it is a cape; that it was taken apart from one drawing and hangs on what is worn as a sheet;
 * that it lies on a leg or a foot and goes with it.
 */
export const TRAIT = { body: 1, worn: 2, below: 4, above: 8, trousers: 16, pelvis: 32, onLeft: 64, onRight: 128, hand: 256, cape: 512, sheet: 1024, onLeg: 2048 } as const

/** In what is told of a part (TRAIT), from this bit on: how much nearer it is held than it is, more by as much as makes it never less than nothing. */
export const BIAS_BIT = 16
export const LEAST_BIAS = 1024

/** Of what is lit as she was drawn: which place of the drawing a sample shows, in halves of its pixels, and how far that faced the viewer there. */
export const PLACE = /* glsl */`
// Of the strip that shows how thick a garment is where it ends (edgecard.ts), which the drawing has not and which has a line of its own.
const uint NOWHERE_DRAWN = 0xffffff00u;
uint packPlace(vec2 drawn, float toward) {
  uvec2 at = uvec2(clamp((drawn + 300.0) * 2.0 + 0.5, 0.0, 4094.0));
  return uint(clamp(toward, 0.0, 1.0) * 255.0 + 0.5) | (at.x << 8) | (at.y << 20);
}
vec2 placeOf(uint place) { return vec2(float((place >> 8) & 4095u), float(place >> 20)) * 0.5 - 300.0; }
float towardOf(uint place) { return float(place & 255u) / 255.0; }
`
/**
 * How far one garment lies on the next otherwise than she was drawn, 0 to 1: how much further it is, in the drawing,
 * from what is seen here to what is seen there than it is now; or that one of the two faced away there and has come to
 * light. As drawn it is nothing wherever one looks: what lines and shade the drawing has between them are in it.
 */
const MOVED = /* glsl */`
uniform usampler2D u_places;
uniform vec4 u_moved;   // how far she has turned from how she was drawn, and how far each arm is from hanging so, 0 to 1; and whether anything has moved at all
uniform float u_scale;  // samples to a drawing pixel
uniform vec2 u_withdrawn; // how much of the line that is drawn between each sleeve and what it hangs beside has been taken from there, 0 to 1
uniform float u_armpit; // where in the drawing that is
float biasOf(int part) { return float(int(u_traits[part >> 2][part & 3] >> ${BIAS_BIT}) - ${LEAST_BIAS}); }
/** How much nearer one is seen to lie than the other. */
float nearer(uint one, uint other) { return depthOf(one) - depthOf(other) + biasOf(partOf(one)) - biasOf(partOf(other)); }
float moved(ivec2 a, ivec2 b, int partA, int partB) {
  uint one = texelFetch(u_places, a, 0).r, other = texelFetch(u_places, b, 0).r;
  // Such a strip is seen only once she has moved.
  if (max(one, other) >= NOWHERE_DRAWN) return 1.0;
  float slid = length(placeOf(other) - placeOf(one) - vec2(b - a) / u_scale);
  bool left = is(partA, ${TRAIT.onLeft}u) || is(partB, ${TRAIT.onLeft}u), right = is(partA, ${TRAIT.onRight}u) || is(partB, ${TRAIT.onRight}u);
  float all = max(u_moved.x, max(left ? u_moved.y : 0.0, right ? u_moved.z : 0.0));
  // What goes round an arm is sewn to the rest above the armpit, one cloth with it; from there down it hangs by itself.
  float loose = 1.0;
  if (is(partA, ${TRAIT.onLeft | TRAIT.onRight}u)) loose = smoothstep(10.0, 45.0, placeOf(one).y - u_armpit);
  if (is(partB, ${TRAIT.onLeft | TRAIT.onRight}u)) loose = min(loose, smoothstep(10.0, 45.0, placeOf(other).y - u_armpit));
  // As much as is gone of the line it was drawn with is made up for.
  float gone = left != right && (is(partA, ${TRAIT.worn}u) || is(partB, ${TRAIT.worn}u)) ? left ? u_withdrawn.x : u_withdrawn.y : 0.0;
  return loose * max(gone, max(u_moved.w * smoothstep(2.5, 8.0, slid), all * (1.0 - smoothstep(0.2, 0.55, min(towardOf(one), towardOf(other))))));
}
/** Whether one of two neighbours is such a strip, that has its own line: next to nothing of one is left there, to tell that a shade is looked for. */
bool edged(ivec2 a, ivec2 b) { return max(texelFetch(u_places, a, 0).r, texelFetch(u_places, b, 0).r) >= NOWHERE_DRAWN; }
bool isGarment(uint tag) { return partOf(tag) != 0 && (kindOf(tag) == ${KIND.garment} || kindOf(tag) == ${KIND.cloth}); }
/** Whether one garment lies on another there, and they are no one cloth that goes on. */
bool laid(uint here, uint there, ivec2 at, ivec2 next) {
  int a = partOf(here), b = partOf(there);
  if (a == b || !isGarment(here) || !isGarment(there)) return false;
  return !is(a, ${TRAIT.pelvis}u) && !is(b, ${TRAIT.pelvis}u) && !goesOn(a, b, at, next);
}
`

/** The part a painted head goes by in a tag: one more than a figure's own may be. */
export const HEAD_PART = 255

/** How far behind its place the far wall of a cuff goes, so that the wrist is before it: no more, or a cuff that lies on her chest has it behind her shirt. */
const CUFF_WALL = '8.0'

export const TAG = /* glsl */`
// 8 bits of part, 4 of kind, 20 of depth in 256ths.
uint packTag(int part, int kind, float depth) {
  uint d = uint(clamp((depth + ${DEPTH_RANGE}.0) * 256.0, 0.0, 1048575.0));
  return uint(part) | (uint(kind) << 8) | (d << 12);
}
int partOf(uint tag) { return int(tag & 255u); }
int kindOf(uint tag) { return int((tag >> 8) & 15u); }
float depthOf(uint tag) { return float(tag >> 12) / 256.0 - ${DEPTH_RANGE}.0; }
`

/** With hands painted by their shape: a tag's kind tells which finger it is of as well, by numbers no other kind has. To all else that is a hand. */
const FINGER_KINDS = [8, 9, 10, 13, 14] as const
/** And the back of the hand itself. */
const HAND_BACK = 15
const FINGERS_TAG = TAG.replace('int kindOf(uint tag) { return int((tag >> 8) & 15u); }', `int fingerKind(int finger) { return finger < 3 ? ${FINGER_KINDS[0]} + finger : ${FINGER_KINDS[3] - 3} + finger; }
int kindOf(uint tag) {
  int kind = int((tag >> 8) & 15u);
  return kind >= ${FINGER_KINDS[0]} && kind <= ${FINGER_KINDS[2]} || kind >= ${FINGER_KINDS[3]} ? ${KIND.hand} : kind;
}
/** The least three bits of a hand's depth tell how far it is skin apart there, and so may have a line: 0 where it goes on into the rest of the hand. */
uint withApart(uint tag, float apart) { return (tag & ~(7u << 12)) | (uint(clamp(apart, 0.0, 1.0) * 7.0 + 0.5) << 12); }
float apartOf(uint tag) { return float((tag >> 12) & 7u) / 7.0; }
bool onHandsBack(uint tag) { return int((tag >> 8) & 15u) == ${HAND_BACK}; }
/** Which finger, from 1 on; 0 for the palm and for all that is no hand. */
int fingerOf(uint tag) {
  int kind = int((tag >> 8) & 15u);
  return kindOf(tag) != ${KIND.hand} || kind == ${KIND.hand} || kind == ${HAND_BACK} ? 0 : kind <= ${FINGER_KINDS[2]} ? kind - ${FINGER_KINDS[0] - 1} : kind - ${FINGER_KINDS[3] - 4};
}`)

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

/** How far each vertex faces the viewer, and up, now and as drawn, besides how far it faces the light. */
const LIT_VERTEX = /* glsl */`layout(location = 10) in vec2 a_ways;
layout(location = 11) in vec2 a_restWays;
uniform vec3 u_from;    // where her light comes from
uniform float u_shown;  // how far what was drawn facing away has come to be seen, 0 to 1
out vec4 v_ways;
out float v_rested;     // how far it faced the viewer as drawn
`
const LIT_CARRIED = /* glsl */`
    ways = size > 0.0 ? whole(normal).zy / size : vec2(0.0);`
const LIT_TOLD = /* glsl */`
  v_ways = vec4(ways, a_restWays);
  v_rested = a_restWays.x;
  // What was drawn facing away has on it what the drawing has before it there, in the light that has.
  float hidden = 2.0 * u_shown * min(0.0, a_restWays.x);
  v_light.y -= hidden * u_from.z;
  v_ways.z -= hidden;`

/** With `lit`, of a figure that tells how she was lit (lit.ts). */
function surfaceVertex(lit: boolean, held = false, painted = false): string {
  return /* glsl */`#version 300 es
precision highp float;
layout(location = 0) in vec3 a_point;
layout(location = 1) in float a_light;
layout(location = 2) in vec3 a_drawn;
layout(location = 3) in float a_restLight;
layout(location = 4) in vec2 a_repaint;
layout(location = 5) in vec3 a_normal;  // as drawn, for what the trunk carries
layout(location = 6) in float a_side; // of the legs; of a sleeve the drawing x its back's own picture is read at
layout(location = 7) in vec2 a_over;    // the place of the drawing an ornament half hidden in hair is over; of an open sleeve, whether the cloth round here shows its outside; of a coat of cloth, how far within it is and how far between the outer edges of its fronts
layout(location = 8) in float a_along;  // of an ornament: −1 or 1 where it goes on back along the head, on the left or right, up to twice that at its end
layout(location = 12) in vec2 a_round;  // of an unrolled sleeve: where round it, as a cosine and a sine
layout(location = 9) in float a_way;    // and how far back it is along its arm: 1 to 2, less than none on the left; 0 for none
${lit ? LIT_VERTEX : ''}${painted ? 'layout(location = 14) in vec4 a_on;\nlayout(location = 15) in vec3 a_nail;\nout vec4 v_on;\nout vec3 v_nail;\nout vec3 v_normal;\n' : ''}${CARRY}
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
${lit ? 'uniform float u_ahead;  // by how much it is put nearer here than it is: its fragments take that back, and are only ever deeper than told here\n' : ''}uniform vec2 u_whole;   // the whole figure's turn, cosine and sine
uniform vec2 u_lens;    // from which drawing y to which the perspective in height goes (lens.ts)
uniform float u_kept;   // of clothes: how much of it was drawn into them, and is there again as she turns
out vec3 v_drawn;
out vec2 v_light;
out vec2 v_repaint;
out float v_depth;
out float v_side;
out vec2 v_over;
out float v_along;
out float v_way;
out vec2 v_round;
vec3 whole(vec3 p) { return vec3(p.x * u_whole.x + p.z * u_whole.y, p.y, p.z * u_whole.x - p.x * u_whole.y); }
void main() {
  vec3 point = a_point;
  float light = a_light;${lit ? '\n  vec2 ways = a_ways;' : ''}
  if (u_carried) {
    vec3 normal = a_normal;
    carry(point, normal);
    float size = length(normal);
    light = size > 0.0 ? dot(whole(normal), ${lit ? 'u_from' : `vec3(${LIGHT.join(', ')})`}) / size : 0.0;${lit ? LIT_CARRIED : ''}
  }
  float drawnAt = mix(point.z, abs(point.z), smoothstep(0.02, 0.2, 1.0 - u_whole.x)); // her back has what her front was drawn with
  point = whole(point - vec3(u_middle, 0.0, 0.0)) + vec3(u_middle, 0.0, 0.0);
  float near = u_eye.z / (u_eye.z - point.z);
  float level = 1.0 - smoothstep(u_lens.x, u_lens.y, -point.y) * (point.z + u_kept * (drawnAt - point.z)) / u_eye.z;
  vec2 at = vec2((point.x - u_eye.x) * near + u_eye.x, (-point.y - u_eye.y) * level * near + u_eye.y);
  vec3 from = point - u_roundMiddle;
  bool behind = u_round && dot(from - u_roundUp * dot(from, u_roundUp), vec3(u_eye.x, -u_eye.y, u_eye.z) - point) < 0.0;
  // Rows run down the picture here; the last pass turns them the canvas's way up. w stays 1: what is painted on was
  // read from the drawing flat, without perspective of its own.
  gl_Position = vec4((at - u_view.xy) * u_view.zw / u_size * 2.0 - 1.0, -(point.z + (behind ? -${BEHIND_ALL}.0 : u_bias) + ${held ? '-a_along' : '(a_along < -0.5 ? u_armBias.x : a_along > 0.5 ? u_armBias.y : 0.0)'} + (a_way < -0.5 ? u_frontBias.x : a_way > 0.5 ? u_frontBias.y : 0.0)${lit ? ' + u_ahead' : ''}) / ${DEPTH_RANGE}.0, 1.0);
  v_drawn = a_drawn;
  v_light = vec2(light, a_restLight);${lit ? LIT_TOLD : ''}
  v_repaint = a_repaint;
  v_depth = point.z;
  v_side = a_side;
  v_over = a_over;
  v_along = a_along;
  v_way = a_way;
  v_round = a_round;${painted ? '\n  v_on = a_on;\n  v_nail = a_nail;\n  v_normal = whole(a_normal);' : ''}
}
`
}

export const SURFACE_VERTEX = surfaceVertex(false)
export const LIT_SURFACE_VERTEX = surfaceVertex(true)
export const PAINTED_HAND_VERTEX = surfaceVertex(false, false, true)
/** Of what tells at each of its vertices how much further from the viewer than it is it is held (edge.ts). */
export const HELD_VERTEX = surfaceVertex(false, true)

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

/** The inside of a coat as light as this, where only its outside was painted; and by how much less again right behind her. */
const INSIDE = 0.8
const DEEP_IN = 0.3
/** From where to where between the outer edges of a coat's fronts its inside begins to be that, in drawing pixels. */
const PAST_EDGE = ['0.5', '2.5'] as const
/** Over how much of the way from the outline to the middle of its back a sleeve's back comes in. */
const PAST_OUTLINE = 0.35
/** Over how much of that way what is drawn there gives way to the cloth alone. */
const CLOTH_OUTLINE = 0.04
/** The same as PAST_OUTLINE for a sleeve that has plain cloth: how far repainted() has that before it reads the other half. */
const PAST_CLOTH = 0.21
/** How much of the way over which a forearm takes to its own light its own painting comes back in. */
const WRIST_CLEAR = 0.3

/** Where along its turn from the light the middle of a garment's shade is; and from where on it is in its full light. */
const SHADE_AT = 0.15
const FULL_LIGHT = [0.7, 1] as const
/** So much of what a gleam would add there it takes away again where it has gone. */
const GLEAM_GOES = 0.25
/** And so much of the shine that is painted. */
const PAINTED_GOES = 0.75
/** Of how much lighter it gets, so much is seen on what was taken apart from one drawing: small and thin, it would flare up whole. */
export const SHEET_FLARES = 0.2
/** How much of what the drawing has of shade and of light a small piece has across it, and over how much of a turn, against its shade, the one goes over into the other. */
const PIECES = '0.7'
const EDGE = '0.6'
/** Added to a mark with none but the same round it. */
const EVEN_MARK = 128
/** How light a garment is by which way it faces, against its middle tone; and how much lighter or darker it is so than it was drawn. */
export const LIT_BODY = /* glsl */`
in vec4 v_ways;            // how far it faces the viewer, and up, now and as drawn
uniform sampler2D u_marks; // of which garment each place of the atlas is, half as fine
uniform vec4 u_garments[${MOST_LIT * 4}];
uniform int u_garment;     // the one most of the part is of, or less than 0
uniform float u_flares;    // how much of what light it gains is seen on what shines and is no metal
uniform sampler2D u_shape; // which way each small piece leans, a quarter as fine as the atlas
uniform vec2 u_yaw;        // how far she has turned: its cosine and sine; none where no lean is told
uniform vec3 u_from;       // where her light comes from
uniform vec3 u_half;       // how much is half way from the light to the viewer of the sum of the two; and how far that is up
/** A place of the marks as evenMarks left it. */
int markAt(vec2 at) { return int(texelFetch(u_marks, ivec2(at), 0).r * 255.0 + 0.5); }
/** Of which garment that is: less than 0 for none told. */
int garmentOf(int mark) {
  mark &= ${MARK_SKIN & 127};
  return mark == ${MARK_SKIN & 127} ? -1 : mark == 0 ? u_garment : mark - 1;
}
float further(vec2 lean, vec2 yaw) {
  return lean.x * (u_from.x * yaw.x - u_from.z * yaw.y) + lean.y * u_from.y;
}
/** What faces so the light, the viewer, and up, on a piece that leans by so much: across it goes round with her. */
vec3 leaning(vec3 facing, vec2 lean, vec2 yaw) {
  return facing * sqrt(max(0.0, 1.0 - dot(lean, lean))) + vec3(further(lean, yaw), -yaw.y * lean.x, lean.y);
}
/** \`facing\` the light, the viewer, and up, and how much further its lean has it to the light: how light it is of itself, how much its nap and its gloss add, and how near it is to where it shines. */
vec3 lightness(vec3 facing, float further, vec4 tones, vec4 takes, float threads) {
  float to = facing.x;
  float own = 1.0 - tones.x * (1.0 - smoothstep(${SHADE_AT} - takes.x, ${SHADE_AT} + takes.x, to)) + tones.y * smoothstep(${FULL_LIGHT.map(v => v.toFixed(1)).join(', ')}, to);
  // Of a small piece the one side is in the light and the other in shade, wherever the whole of it faces.
  float edge = 2.0 * smoothstep(-${EDGE} * takes.x, ${EDGE} * takes.x, further) - 1.0;
  own *= 1.0 + ${PIECES} * edge * (edge < 0.0 ? tones.x : tones.y / ${FACING});
  float side = 1.0 - clamp(facing.y, 0.0, 1.0);
  float adds = takes.y * side * side * side * smoothstep(-0.2, 0.4, to);
  float gleam = 0.0;
  if (takes.z > 0.0) {
    float midway = (to + facing.y) * u_half.x;
    float along = (u_half.y - facing.z * midway) / sqrt(max(0.05, 1.0 - facing.z * facing.z));
    gleam = mix(midway, sqrt(max(0.0, 1.0 - along * along)) * smoothstep(0.3, 0.9, midway), threads);
    adds += takes.z * smoothstep(1.0 - 2.0 * takes.w, 1.0, gleam);
  }
  return vec3(own, adds, gleam);
}
/** No darker and no lighter than the drawing has that garment: what is in shade there already goes into no other. */
float relit(int garment, vec3 color, vec2 lean) {
  vec4 tones = u_garments[garment * 4], tint = u_garments[garment * 4 + 1], takes = u_garments[garment * 4 + 2];
  float threads = u_garments[garment * 4 + 3].x;
  lean *= u_garments[garment * 4 + 3].y;
  vec3 now = lightness(leaning(vec3(v_light.x, v_ways.xy), lean, u_yaw), further(lean, u_yaw), tones, takes, threads);
  vec3 drawn = lightness(leaning(vec3(v_light.y, v_ways.zw), lean, vec2(1.0, 0.0)), further(lean, vec2(1.0, 0.0)), tones, takes, threads);
  // Where the drawing has a gleam is not told: one that goes takes little with it.
  float gleam = now.y - drawn.y;
  float light = now.x / drawn.x;
  float here = max(dot(color, vec3(0.299, 0.587, 0.114)), 0.004) / tint.w;
  // What is painted lightest on a thing that shines is its shine: it does not stay where it was painted as that turns.
  if (takes.z > 0.0) light *= mix(1.0, 1.0 / max(1.0, here), ${PAINTED_GOES} * smoothstep(0.01, 0.1, abs(now.z - drawn.z)));
  light += gleam < 0.0 ? ${GLEAM_GOES} * gleam : gleam;
  // Far lighter than there is of such a thing is something else beside it.
  if (takes.z > 0.0) light = mix(light, 1.0, smoothstep(1.06, 1.25, here / tones.w));
  if (takes.z > 0.0 && u_garments[garment * 4 + 3].z == 0.0) light = min(light, mix(1.0, light, u_flares));
  return clamp(light, min(1.0, tones.z / here), max(1.0, tones.w / here));
}
`

const LIT_LIGHT = /* glsl */`  vec3 tint = mix(u_shadeTone, u_skinShade, skin);
  if (u_garment >= 0) {
    bool behind = u_has.y && back > 0.5;
    vec4 place = behind ? u_back.place : u_picture.place;
    vec2 at = clamp(drawn - place.xy, vec2(0.0), place.zw - 1.0) + 0.5, from = behind ? u_back.at : u_picture.at;
    vec2 lean = u_yaw == vec2(0.0) || behind || unrolled > 0.0 ? vec2(0.0) : (texture(u_shape, (at + from) * 0.25 / vec2(textureSize(u_shape, 0))).rg * 255.0 - 128.0) / 127.0;
    if (dot(lean, lean) < 0.000001) lean = vec2(0.0);
    // One garment goes over into the next evenly, over the places of the marks round here: no step from one to another is seen, however near the view.
    vec2 mark = floor((at + from) * 0.5), off = fract((at + from) * 0.5) - 0.5;
    vec2 parts[3] = vec2[3](0.5 * (0.5 - off) * (0.5 - off), 0.75 - off * off, 0.5 * (0.5 + off) * (0.5 + off));
    int marked = markAt(mark), own = garmentOf(marked), last = -2;
    bool hard = own >= 0 && u_garments[own * 4 + 3].z > 0.0;
    float covered = 0.0;
    vec4 one = vec4(0.0), all = vec4(0.0);
    // Where all round here is one garment it is asked for once.
    bool even = marked >= ${EVEN_MARK};
    for (int i = 0; i < (even ? 1 : 9); i++) {
      ivec2 to = ivec2(i % 3, i / 3);
      float share = even ? 1.0 : parts[to.x].x * parts[to.y].y;
      int garment = even ? own : garmentOf(markAt((clamp(2.0 * (mark + vec2(to)) - 1.0 - from, vec2(1.0), place.zw - 1.0) + from) * 0.5));
      if (garment == own) covered += share;
      // What is small and hard ends where it is marked: what lies beside it is not lit as that is.
      if (hard || (garment >= 0 && u_garments[garment * 4 + 3].z > 0.0)) garment = own;
      if (garment != last) one = garment >= 0 ? vec4(u_garments[garment * 4 + 1].rgb, relit(garment, color, lean)) : vec4(u_skinShade, clamp(1.0 + u_skinLight.x * turned, u_skinLight.y, 1.06));
      last = garment;
      all += share * one;
    }
    light = all.w;
    tint = all.rgb;
    if (hard) {
      light = mix(1.0, light, smoothstep(0.5, 1.0, covered));
      // Where its shine was painted white, it goes from white to its own colour before it goes dark: never to grey.
      tint = max(vec3(0.0), tint - 0.55 * smoothstep(1.05, 1.25, dot(color, vec3(0.299, 0.587, 0.114)) / u_garments[own * 4 + 1].w));
    }
  }
  // As drawn it is to be the drawing to the last bit, however the card rounds.
  if (abs(light - 1.0) < 0.001) light = 1.0;
`

/** Skin, clothes and hair: painted from the drawing, lit only by how far they have turned since it was made. */
/** `onTrial` whether the package says how its garments are made: then lines in cloth that is drawn out are evened, and in the crook of an arm its cloth gives way. What is drawn as before is so to the last word. */
function surfaceBody(lit: boolean, onTrial: boolean): string {
  const read = (picture: string, at: string) => onTrial ? `along(${picture}, ${at}, g_out)` : `texel(${picture}, ${at})`
  return /* glsl */`
in vec3 v_drawn;
in vec2 v_light;
in vec2 v_repaint;
in float v_depth;
in float v_side;         // of the legs: 0 where the front ends, 1 at the outline, from 10 on behind; of a sleeve the drawing x its back is read at
in vec2 v_over;          // of an open sleeve, whether the cloth round here shows its outside, more than nothing, or its inside; of a coat, how far within it here is, 0 to 1, and how far between the outer edges of its fronts
uniform Picture u_picture;
uniform Picture u_plain;
uniform Picture u_back;
uniform Picture u_behind; // of a skirt or a leg: its far side as it is seen from without
uniform bool u_seenBehind;
uniform bool u_flanks; // whether its sides are laid out flat in that picture
uniform float u_farOwn; // how much of its far side ends where that does itself
uniform float u_aroundBack; // how much of what of its front lies at her side is painted as its back goes on, now that she has turned
uniform bvec3 u_has;     // a plain picture, a back, rings painted anew
${lit ? LIT_BODY : ''}uniform vec4 u_lifted;   // how far each arm is from hanging; the drawing x that parts them, or none below 0; its own arm's
uniform Picture u_coat;  // of the coat of cloth a skirt is under, as drawn
uniform float u_aside;   // whether that has come away from it, 0 to 1
uniform vec4 u_cut;      // the least alpha; below which alpha it gives way to what it lies on; how strongly light tells; the least light
uniform vec3 u_shadeTone; // how a shade goes: cool on cloth, warm on skin, never grey
uniform sampler2D u_skinOn; // of what is worn: where its picture shows her skin
uniform bool u_showsSkin; // whether it does
uniform vec3 u_skinShade; // u_shadeTone, and u_cut's strength and least of light, for that
uniform vec2 u_skinLight;
uniform bool u_frontOnly;
uniform vec4 u_neck;     // how far the neck's sides are painted from within and the drawing y it ends at, for its turn and for its nod
uniform vec2 u_join;     // from which drawing y to which it takes to its light where two parts are one cloth; upward if the first is lower
uniform vec4 u_wrist;    // of an arm: the colour the shared hand begins with, and 1
uniform ivec2 u_tag;     // part and kind
uniform ivec3 u_low;     // of the legs and has sides to paint, a skirt (1) or a garment with marked places (2), an open one
uniform vec4 u_sides;    // how far they are to be painted anew; the least alpha there; the waist; how uneven a hem is still one line
uniform highp sampler2D u_heights; // heights in the drawing by its columns: a skirt's lower edge; a sleeve's front one and back one; from where to where an arm is covered
uniform ivec2 u_table;   // the part's first row there, and how many columns
${onTrial ? `uniform vec3 u_crease;    // of a sleeve: how far down the drawing what gives way in the crook of its arm is, how far to both sides of that it does, and how much
` : ''}uniform ivec2 u_worn;    // a sleeve that is cloth all the way round, an arm in one
uniform bool u_sideCloth; // of such a sleeve: its plain cloth is what is past the outline
uniform Picture u_raised; // that sleeve's front once the arm is raised
uniform float u_ragged;    // how much a cape's edge is evened out, that was cut out along a sleeve and is seen only once that is raised
uniform Picture u_around; // all of that sleeve unrolled, its place's x and y the drawing y it begins at and how far down it goes
in vec2 v_round;          // where round it
uniform float u_folded;  // of a sleeve or a coat that is cloth and may fold over, u_lining's 1 or -1
uniform float u_hollow;  // from where down the drawing one can see into a sleeve, or under a coat's front; told as less than nothing for a sleeve that is open
uniform bool u_shows;    // whether v_over tells which side of it is seen
${lit ? 'uniform float u_ahead;   // by how much nearer than it is its vertices were put\n' : ''}uniform float u_behindSleeve; // how much nearer a coat's sleeves are held than the coat: not where the coat's inside is seen
uniform vec4 u_lining;   // the colour of its inside; 1 if its triangles run the way that shows the outside, -1 if the other, 0 without
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;${lit ? '\nlayout(location = 2) out uint o_place;\nin float v_rested;' : ''}
/** A height at a column of the table, read between two. */
float height(float column, int row) {
  float at = clamp(column, 0.0, max(0.0, float(u_table.y) - 1.001));
  int i = int(at);
  row += u_table.x;
  return mix(texelFetch(u_heights, ivec2(i, row), 0).r, texelFetch(u_heights, ivec2(min(i + 1, u_table.y - 1), row), 0).r, at - float(i));
}
float hem(float x) { return height(x - u_plain.place.x, 0); }
/** The same with its steps from fold to fold smoothed out: what is carried round the side is not to jump with them. */
float evenHem(float x) {
  float sum = 0.0;
  for (int i = -4; i <= 4; i++) sum += hem(x + 11.0 * float(i)) * (5.0 - abs(float(i)));
  return sum / 25.0;
}
bool inside(Picture p, vec2 drawn) {
  return all(greaterThanEqual(drawn, p.place.xy)) && all(lessThanEqual(drawn, p.place.xy + p.place.zw - 1.0));
}
/** Whether its inside is seen here. A crease that has turned over by itself goes by what it lies in. */
bool inner(float facing) { return u_shows ? v_over.x < 0.0 : gl_FrontFacing == (facing > 0.0); }
/**
 * A sleeve of a raised arm: the front ends at its own edge, the back is cloth of its own down to the back's, and what
 * is seen of the inside has the colour of the inside. Whether it is that.
 */
bool raise(vec2 drawn, float back, float share, inout float alpha, inout vec3 color) {
  vec3 cloth = color;
  vec2 there = vec2(0.0);
  if (inside(u_back, drawn)) {
    vec4 own = ${read('u_back', 'drawn')};
    cloth = own.rgb;
    there.y = own.a;
  }
  if (inside(u_raised, drawn)) {
    vec4 own = ${read('u_raised', 'drawn')};
    cloth = own.rgb;
    there.x = own.a;
  }
  // An open sleeve's two outlines are not to be mixed: where the one ends and the other does not, nothing is half there. Half way up the
  // one takes over from the other, and what was not painted before is as the other has it at once.
  float other = mix(there.x, there.y, smoothstep(0.45, 0.55, back));
  // Its sides are drawn only as far as nothing lay before them: what comes to light there as it goes up is whole.
  bool open = u_hollow < 0.0, midway = share >= 0.5, side = v_repaint.y > 0.5;
  if (open && (midway || side) && alpha < u_cut.x) share = 1.0;
  if (!open) alpha = mix(alpha, other, share);
  else if (midway) alpha = other;
  else if (side) alpha = max(alpha, other);
  bool within = u_lining.w != 0.0 && drawn.y > abs(u_hollow) && inner(u_lining.w);
  color = mix(color, within ? u_lining.rgb : cloth, share);
  return within;
}
/**
 * What is carried round the side of that sleeve: as far from the edge as before, however the edge slants. Its back's own
 * picture is read once from the one side to the other, not from both sides to the middle: a print would face itself there.
 */
vec4 roundRaised(vec2 at, vec2 drawn, float back, float share, vec4 round) {
  int row = back > 0.5 ? 1 : 0;
  float edge = height(drawn.x, row);
  float full = 0.3 * u_picture.place.z, none = 1.6 * (u_picture.place.z + 80.0);
  float t = clamp((none - (edge - drawn.y)) / (none - full), 0.0, 1.0);
  vec4 behind = ${read('u_back', 'vec2(v_side, drawn.y + (height(v_side, row) - edge) * t * t * (3.0 - 2.0 * t))')};
  return vec4(round.a < 200.0 / 255.0 ? behind.rgb : mix(round.rgb, behind.rgb, u_hollow < 0.0 ? smoothstep(0.0, 0.5, share) : share), max(round.a, behind.a));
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
  // Its far side seen from the inside is its lining; from the outside it is the same cloth as the front.
  bool lined = skirt && u_lining.w != 0.0 && rim >= 1.5 && gl_FrontFacing == (u_lining.w > 0.0);
  bool within = open && rim >= 1.5;
  if (within) {
    vec4 inside = texel(u_plain, drawn);
    alpha = inside.a;
    color = inside.rgb;
    // What hangs from the near hem alone, a charm or a tassel, is not in the outline of the far side's own picture.
    if (skirt && u_has.y) alpha = min(alpha, texel(u_back, drawn).a);
    if (alpha < least) discard;
    if (skirt && u_lining.w != 0.0) within = lined;
  }
  if (lined) color = texel(u_back, drawn).rgb;
  float edge = skirt ? hem(drawn.x) : 0.0;
  if (skirt && !open) {
    // At its outline a step of a point in the lower edge would be a tooth once the side is turned to us.
    edge = mix(edge, evenHem(drawn.x), smoothstep(0.2, 0.7, away) * min(1.0, rim));
    if (rim > 0.0 && away > 0.5 && drawn.y > edge) discard;
  }
  bool grows = skirt ? drawn.y < edge - 2.0 && (v_side >= 10.0 ? 11.0 - v_side : min(1.0, v_side)) > 1.1 - away
    : v_side > 5.0 ? away > 0.5 : v_side > 1.1 - away;
  bool grown = alpha < u_cut.x;
  if (grown && !grows) discard;
  if (grown) alpha = 1.0;
  // Where the picture of a skirt's far side has nothing, there that ends, seen from without or from within.
  if (skirt && u_seenBehind && rim > 1.4 && inside(u_behind, drawn) && texel(u_behind, drawn).a < 0.1) discard;
  float share = rim >= 1.5 ? (within || lined ? 0.0 : 1.0) : min(1.0, rim) * away;
  if (share <= 0.004) return color;
  vec2 at = vec2(v_repaint.x, drawn.y);
  if (skirt && u_sides.w > 0.0 && !u_flanks) {
    // Folds run down to the hem, so the lower the nearer to it.
    float even = evenHem(at.x) - evenHem(drawn.x);
    even *= 1.0 - smoothstep(0.5 * u_sides.w, u_sides.w, abs(even));
    // What trims the hem stays as far from it as it was drawn, fold by fold.
    float off = mix(even, hem(at.x) - edge, open ? 0.0 : smoothstep(0.75, 0.9, (drawn.y - u_sides.z) / max(1.0, edge - u_sides.z)));
    at.y += off * clamp((drawn.y - u_sides.z) / max(1.0, edge - u_sides.z), 0.0, 1.0);
  }
  vec4 round = u_flanks ? texel(u_behind, at) : u_has.x ? texel(u_plain, at) : texel(u_picture, at);
  if (!skirt && (v_side > 5.0 || grows) && round.a < least) discard;
  color = round.a >= 200.0 / 255.0 ? mix(color, round.rgb, grown ? 1.0 : share) : color;
  if (u_seenBehind && rim > 1.0 && !within && !lined && inside(u_behind, drawn)) {
    vec4 behind = texel(u_behind, drawn);
    // Of a leg of any clearness: how much of it is there its cloth says. A skirt's gives way to the front that is carried round where it is drawn squeezed together.
    if (behind.a > 0.03) color = mix(color, behind.rgb, smoothstep(1.0, 1.4, rim) * (skirt ? smoothstep(0.3, 1.0, behind.a) : 1.0));
  }
  return color;
}
void main() {
  vec2 drawn = v_drawn.xy;${onTrial ? `
  // Asked before anything is discarded: only here are neighbours sure to be there. As she stands no sleeve is raised, and it is the drawing to the point.
  g_out = drawnOut(dFdx(v_drawn.xy), dFdy(v_drawn.xy)) * (u_worn.x != 0 ? smoothstep(0.0, 0.3, u_lifted.w) : 0.0);` : ''}
  vec2 inward = u_neck.xz * (1.0 - smoothstep(u_neck.yw - 14.0, u_neck.yw, vec2(drawn.y)));
  if (max(inward.x, inward.y) > 0.0) {
    // v_repaint: from where to where the neck's own colour goes at this height.
    float within = clamp(drawn.x, v_repaint.x, max(v_repaint.x, v_repaint.y));
    drawn.x = mix(drawn.x, within, max(inward.x, inward.y));
  }
  float back = v_drawn.z;
  if (u_frontOnly && back > 0.5) discard;
  bool over = u_folded != 0.0 && inner(u_folded);
  // Into a sleeve one sees by its end alone: where the cloth has gone through itself elsewhere, what it went through is seen.
  // Into an open one one sees past that as well, and it is to have no hole there.
  bool farWall = false;
  if (over && drawn.y <= abs(u_hollow)) {
    // Of a lifted sleeve that wall is there still, only behind whatever it went through: else a wide cuff has a hole in it that all behind is seen by.
    if (u_worn.x != 0 && u_hollow >= 0.0) {
      if (u_lifted.w <= 0.0) discard;
      farWall = true;
    }
    else over = false;
  }
  vec2 into = drawn - u_picture.place.xy;
  float raised = u_worn.x != 0 ? u_lifted.w : 0.0;
  if (raised <= 0.0 && (any(lessThan(into, vec2(-1.0))) || any(greaterThan(into, u_picture.place.zw)))) discard;
  vec4 own = ${read('u_picture', 'drawn')};
  float alpha = own.a;
  vec3 color = own.rgb;
  // What is worn round her and has a picture of its back is there as far as that goes, not only as far as its front: once she has
  // turned, for till then the two share an outline, and it is the front's.
  if (u_farOwn > 0.0 && u_has.x && u_has.y && u_low.x == 0 && u_worn.x == 0 && back > 0.5 && inside(u_back, drawn)) alpha = max(alpha, texel(u_back, drawn).a * u_farOwn);
  // Where the coat was drawn over a skirt, the drawing's skirt has a line of the coat's edge, to be seen once that swings aside.
  if (u_aside > 0.0 && inside(u_coat, drawn)) {
    vec2 edge = vec2(texel(u_coat, drawn + vec2(3.0, 0.0)).a - texel(u_coat, drawn - vec2(3.0, 0.0)).a, texel(u_coat, drawn + vec2(0.0, 3.0)).a - texel(u_coat, drawn - vec2(0.0, 3.0)).a);
    float steep = length(edge);
    if (steep > 0.1) {
      // A line is what is neither of the one side's colour nor of the other's, nor between them.
      vec4 one = texel(u_picture, drawn + edge / steep * 4.0);
      vec4 other = texel(u_picture, drawn - edge / steep * 4.0);
      if (min(one.a, other.a) > 0.5) color = mix(color, clamp(color, min(one.rgb, other.rgb), max(one.rgb, other.rgb)), u_aside * smoothstep(0.1, 0.5, steep));
    }
  }
  if (u_ragged > 0.0) {
    float full = 0.0;
    for (int i = 0; i < 25; i++) {
      vec2 by = into + (vec2(i % 5, i / 5) - 2.0) * vec2(1.5, 3.0);
      if (all(greaterThanEqual(by, vec2(-0.5))) && all(lessThan(by, u_picture.place.zw - 0.5))) full += texel(u_picture, by + u_picture.place.xy).a / 25.0;
    }
    if (full < 0.85 * u_ragged) discard;
  }
  bool within = raised > 0.0 && raise(drawn, back, raised, alpha, color);
  if (u_low.x != 0) color = sides(drawn, alpha, color);
  else if (alpha < u_cut.x) discard;
  else color = bloodied(u_picture, drawn, color);
  if (u_low.x != 0 || within) {
    // Painted already.
  }
  else if (u_has.z) {
    // Round the far side of a ring there is no drawing: what is drawn on its near side is carried round.
    // Past the outline it comes in by how far round that is, so that both sides of the outline are the same there.
    // A sleeve with plain cloth has that read back inward only so far, and by there its back is all there is: a cord round the arm would break off between them.
    float past = smoothstep(0.0, u_sideCloth ? ${PAST_CLOTH} : ${PAST_OUTLINE}, v_repaint.y - 1.0);
    // Under that a hanging sleeve has its plain cloth from the outline on: what is drawn there would face itself, half a clasp a whole one.
    // The two are as good as one colour at the outline. A pack whose plain cloth has the print too is as it was.
    if (u_sideCloth) {
      vec4 cloth = texel(u_plain, drawn);
      if (cloth.a >= 200.0 / 255.0) color = mix(color, cloth.rgb, smoothstep(0.0, ${CLOTH_OUTLINE}, v_repaint.y - 1.0));
    }
    float share = mix(min(1.0, v_repaint.y) * max(u_lifted.w, u_sides.x), 1.0, past);
    if (share > 0.004) {
      vec2 at = vec2(v_repaint.x, drawn.y);
      vec4 round = u_has.x ? ${read('u_plain', 'at')} : ${read('u_picture', 'at')};
      if (u_worn.x != 0) round = roundRaised(at, drawn, back, max(raised, past), round);
      else if (u_has.y && back > 0.5 && inside(u_back, drawn)) {
        // What lies over a shoulder has a far side of its own as well: from the outline on it is that.
        vec4 far = texel(u_back, drawn);
        if (far.a >= 200.0 / 255.0) round = mix(round, vec4(far.rgb, 1.0), past);
      }
      if (round.a >= 200.0 / 255.0) color = mix(color, round.rgb, share);
    }
  }
  else if (u_has.x) {
    float behind = smoothstep(0.35, 0.65, back);
    float lifted = u_lifted.z >= 0.0 ? (drawn.x < u_lifted.z ? u_lifted.x : u_lifted.y) : u_lifted.w;
    float share = max(u_has.y ? 0.0 : behind, lifted);
    if (share > 0.0) color = mix(color, bloodied(u_plain, drawn, ${read('u_plain', 'drawn')}.rgb), share);
    // The front of a coat that has swung open shows its inside: without a colour for that it is as plain as its back.
    if (u_has.y && over && u_worn.x == 0) behind = 1.0;
    if (u_has.y && behind > 0.0) color = mix(color, texel(u_back, drawn).rgb, behind);
  }
  // As she stands there is none of it: it is the drawing to the point.
  float unrolled = u_around.place.z > 0.0 && !within ? smoothstep(0.0, 0.5, raised) : 0.0;
  // Where it comes out of the trunk it is as it is there: it was drawn as one cloth with that.
  unrolled *= smoothstep(30.0, 190.0, drawn.y - u_around.place.x);
  if (unrolled > 0.0) {
    float turn = fract(atan(v_round.y, v_round.x) / 6.283185307179586);
    vec2 to = vec2(${AROUND_OVER}.0 - 0.5 + turn * (u_around.place.z - ${2 * AROUND_OVER}.0), (drawn.y - u_around.place.x) / u_around.place.y * u_around.place.w - 0.5);
    vec4 cloth = texel(Picture(vec4(0.0, 0.0, u_around.place.zw), u_around.at), to);
    // Its inside is in the shade but for the lip of its end, which is as thick as the picture's alpha tells.
    if (over) cloth.rgb *= mix(vec3(0.74, 0.68, 0.82), vec3(1.0), clamp(cloth.a * 4.0 - 3.0, 0.0, 1.0));
    color = mix(color, cloth.rgb, unrolled);
  }
  if (u_aroundBack > 0.0 && back < 0.5) {
    vec4 on = texel(u_back, vec2(v_repaint.x, drawn.y));
    if (on.a >= 200.0 / 255.0) color = mix(color, on.rgb, v_repaint.y * u_aroundBack);
  }
  // Into the end of a sleeve from behind one sees the inside of its front: that has none of the front's prints, but the colour of its lining, or of the cloth of its back.
  if (over && u_worn.x != 0 && !within && back < 0.5 && inside(u_back, drawn)) {
    vec4 lining = texel(u_back, drawn);
    // The front of a cuff may hang lower than its back does: there it is as the nearest of that above it.
    for (float up = 4.0; up <= 64.0 && lining.a < 200.0 / 255.0; up += 4.0) lining = texel(u_back, drawn - vec2(0.0, up));
    // What is told of it unrolled has its own inside.
    color = mix(u_lining.w != 0.0 ? u_lining.rgb : lining.a >= 200.0 / 255.0 ? lining.rgb : color, color, unrolled);
  }
  bool coat = over && u_worn.x == 0;
  float lined = coat ? smoothstep(${PAST_EDGE[0]}, ${PAST_EDGE[1]}, v_over.y) : 0.0;
  if (u_lining.w != 0.0) color = mix(color, u_lining.rgb, lined);
  float turned = max(-0.3, v_light.x) - max(-0.3, v_light.y);
  // The drawing has its own light already: what a turn adds is a hint of it.
  float skin = u_showsSkin ? textureLod(u_skinOn, (into + 0.5) / u_picture.place.zw, 0.0).r * (1.0 - smoothstep(0.35, 0.65, back)) : 0.0;
  vec2 tells = mix(u_cut.zw, u_skinLight, skin);
  float light = clamp(1.0 + tells.x * turned, tells.y, 1.06);
${lit ? LIT_LIGHT : ''}  // What goes all round has no light painted on it: it takes hers from the way it faces.
  if (unrolled > 0.0) light = mix(light, mix(0.84, 1.06, smoothstep(-0.35, 0.85, v_light.x)), unrolled);
  // Cloth folded over shows its inside: its light was worked out for the other face, and it is in a little shade.
  if (over) light = max(light, 0.86);
  // Into a coat less light comes the further in; and what is painted as its outside is darker for its inside at once.
  if (coat) light = mix(light, min(1.0, light) * (u_lining.w != 0.0 ? 1.0 : ${INSIDE}) * (1.0 - ${DEEP_IN} * v_over.x), lined);
  if (u_join.x != u_join.y) {
    float share = clamp((drawn.y - u_join.x) / (u_join.y - u_join.x), 0.0, 1.0);
    light = mix(1.0, light, share * share * (3.0 - 2.0 * share));
    // What a cuff's shade or a bracelet's edge left on the skin stops short of the hand too: there it is as plain as that begins.
    color = mix(color, u_wrist.rgb, u_wrist.a * (1.0 - smoothstep(0.0, ${WRIST_CLEAR}, share)));
  }
  if (farWall) light *= 0.88;
  // Brighter runs up to white without reaching it.
  vec3 room = 1.0 - color + 0.01 / 255.0;
  color = light <= 1.0 ? color * pow(vec3(light), ${lit ? 'tint' : 'mix(u_shadeTone, u_skinShade, skin)'}) : color + room * (1.0 - exp(-color * (light - 1.0) / room));
  o_color = vec4(color, 1.0);
  // The far wall of a cuff is behind the wrist that comes out of it, however near the two lie: else the one is seen through the other in crumbs, and has a line along it here and none there.
  float behindAll = over ? ${CUFF_WALL} * unrolled : 0.0;
  o_tag = packTag(u_tag.x, u_tag.y, v_depth - behindAll);${lit ? '\n  o_place = packPlace(v_drawn.xy, v_rested);' : ''}
  // By its end, where one does see in, that wall goes only a little behind: a cuff that lies on her chest would else have it behind her shirt.
  float wall = mix(${CUFF_WALL}, 60.0, smoothstep(80.0, 220.0, abs(u_hollow) - drawn.y));
  float deeper = max(alpha < u_cut.y ? 5.0 : farWall ? wall : 0.0, behindAll);
  // What the drawing hides of a skirt is marked: it stays behind what hides it, however near the two lie.
  if (u_low.y == 1 && abs(alpha - 190.0 / 255.0) < 0.025) deeper = 12.0;
  // A gem on a coat's own shoulder is marked too: it lies on top of what the arm carries there.
  if (u_low.y == 2 && abs(alpha - 225.0 / 255.0) < 0.02) deeper = -${GEM_AHEAD}.0;
${onTrial ? `  // In the crook of a bent arm its cloth lies on itself, and of two layers that touch, now the one would be seen and now the other:
  // the upper arm's gives way. The forearm's stays where it is, or it would come through what else is there.
  if (u_worn.x != 0) deeper += u_crease.z * max(0.0, 1.0 - abs(drawn.y - u_crease.x) / u_crease.y);
` : ''}  // A sleeve goes before the coat it lies on, not before the wall of it that it is outside of.
  deeper -= u_behindSleeve * lined;
  if (u_worn.y != 0 && u_lifted.w > 0.0) {
    // An arm in its sleeve lies behind the cloth where the two would touch.
    ivec2 column = ivec2(clamp(int(floor(drawn.x + 0.5)), 0, u_table.y - 1), u_table.x);
    if (drawn.y > texelFetch(u_heights, column, 0).r + 4.0 && drawn.y < texelFetch(u_heights, column + ivec2(0, 1), 0).r - 4.0) deeper = 30.0 * u_lifted.w;
  }
  gl_FragDepth = gl_FragCoord.z + 0.5 * ${lit ? 'max(0.0, deeper + u_ahead)' : 'deeper'} / ${DEPTH_RANGE}.0;
}
`
}

/** On the shared arm, from where to where the hand goes over from the forearm's skin to its own colour and painting: below the arm's own end, or, that being in a cuff, as soon as it is out of it. */
const HAND_OWN = [20, 105]
const HAND_OWN_CUFFED = [-70, 60]

/** The shared hand: its own two pictures, toned to the figure. */
const HAND_BODY = /* glsl */`
in vec3 v_drawn;   // across and down the pictures, and how far it faces the viewer
in vec2 v_light;
in vec2 v_repaint; // height on the shared arm; 1 where a hanging hand shades itself, down to -1 at a flushed tip
in float v_depth;
uniform sampler2D u_front;
uniform sampler2D u_behind;
uniform vec3 u_handTone;  // the pictures' own
uniform vec3 u_tone;
uniform vec3 u_wristTone;
uniform ivec2 u_tag;
uniform float u_hangs;    // how nearly the arm hangs as drawn
uniform float u_shaded;   // the same, going more slowly
uniform float u_line;     // half a line's width between fingers, in samples
const float RIM = 0.8;
uniform float u_inCuff;   // how nearly the arm hangs as drawn, in a sleeve: the root of the hand is inside the cuff then
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
void main() {
  vec3 painted = mix(textureLod(u_behind, v_drawn.xy, 0.0).rgb, textureLod(u_front, v_drawn.xy, 0.0).rgb, smoothstep(-0.12, 0.12, v_drawn.z));
  vec2 from = mix(vec2(${HAND_OWN.join('.0, ')}.0), vec2(${HAND_OWN_CUFFED.join('.0, ')}.0), u_inCuff);
  float own = smoothstep(from.x, from.y, v_repaint.x);
  vec3 tone = mix(u_wristTone, u_tone, own);
  // How light the painting is here for its own skin; shade on skin goes red, not grey.
  const vec3 LIGHTNESS = vec3(0.3, 0.59, 0.11);
  float light = dot(painted, LIGHTNESS) / dot(u_handTone, LIGHTNESS) * (0.93 + 0.07 * smoothstep(-0.3, 0.3, v_light.x));
  // Its root is the forearm's own skin, plain as that is there; the painting comes in little by little.
  light = mix(1.0, light, own);
  vec3 color = tone * pow(vec3(light), vec3(0.62, 1.12, 1.18));
  vec3 room = (1.0 - tone) * 0.25 + 0.01 / 255.0;
  color = mix(tone + room * (1.0 - exp(min(vec3(0.0), tone - color) / room)), color, vec3(lessThanEqual(color, tone)));
  // The hollow of the palm begins at a rim, with a line along it as round any edge.
  float rim = v_drawn.z - RIM, hollow = smoothstep(0.1, 0.4, v_repaint.y), fine = max(fwidth(v_drawn.z), 1e-4);
  // The three fingers lie in the first one's shade only as they hang behind it: what of them the turning hand brings to the light comes out of it.
  float lit = smoothstep(0.05, 0.5, max(-0.3, v_light.x) - max(-0.3, v_light.y));
  float shaded = max(smoothstep(0.5, 0.9, v_repaint.y) * (1.0 - lit), hollow * smoothstep(-fine, fine, rim));
  float line = hollow * (1.0 - smoothstep(0.5, 0.8, v_repaint.y)) * (1.0 - smoothstep(0.5, 1.5, abs(rim) / fine / u_line));
  color *= mix(vec3(1.0), vec3(0.94, 0.82, 0.83), shaded * u_shaded);
  color *= mix(vec3(1.0), vec3(0.86, 0.60, 0.62), line * smoothstep(0.7, 1.0, u_hangs));
  color *= mix(vec3(1.0), vec3(1.0, 0.92, 0.925), smoothstep(0.0, 1.0, -v_repaint.y) * (0.4 + 0.6 * u_shaded));
  o_color = vec4(color, 1.0);
  bool inside = u_hangs > 0.5 && hollow > 0.3 && rim > 0.0 && v_repaint.y < 0.7;
  o_tag = packTag(u_tag.x, inside ? ${KIND.skin} : u_tag.y, v_depth);
  // Where the two lie on one another it is the forearm that shows, not now one and now the other.
  gl_FragDepth = gl_FragCoord.z + 0.5 * max(30.0 * u_inCuff * (1.0 - smoothstep(40.0, 80.0, v_repaint.x)), 6.0 * (1.0 - smoothstep(10.0, 40.0, v_repaint.x))) / ${DEPTH_RANGE}.0;
}
`

/** Where the light comes from that a hand painted by its shape is shaded by: more from the side than she is lit, for fingers are thin and shaded along one side. */
const HAND_LIGHT = [-0.44, 0.44, 0.783]
/** The three lines of the palm, on the shared hand's pictures: where each begins, is drawn to, and ends. */
const PALM_LINES = [[0.297, 0.672, 0.405, 0.655, 0.478, 0.555], [0.395, 0.745, 0.500, 0.665, 0.585, 0.610], [0.572, 0.612, 0.478, 0.690, 0.505, 0.785]]

/** The same hand painted by its own shape: light, shade and flush from how it lies now, nails, the creases of its joints and the lines of its palm. */
const PAINTED_HAND_BODY = /* glsl */`
in vec3 v_drawn;   // across and down the shared hand's pictures, and how far it faces the viewer there: more than nothing in the palm
in vec2 v_light;
in vec2 v_repaint; // height on the shared arm; 1 where a hanging hand shades itself, down to -1 at a flushed tip
in float v_depth;
in vec4 v_on;      // hand.ts HandPlaces.on
in vec3 v_nail;    // and .nail
in vec3 v_normal;
uniform vec3 u_tone;      // as it was drawn hanging
uniform vec3 u_wristTone;
uniform vec3 u_lit;       // her skin in the light, in shade and flushed
uniform vec3 u_inShade;
uniform vec3 u_flushed;
uniform vec3 u_ink;       // a line on her skin, as a share of it
uniform vec3 u_bends[5];  // each finger's knuckle, middle and end joint, in degrees
uniform ivec2 u_tag;
uniform float u_hangs;    // how nearly the arm hangs as drawn
uniform float u_shaded;   // the same, going more slowly
uniform float u_line;     // half a line's width between fingers, in samples
uniform float u_inCuff;   // how nearly the arm hangs as drawn, in a sleeve: the root of the hand is inside the cuff then
const float RIM = 0.8;
// Between which knuckles its back sinks, on the shared hand's pictures.
const vec2 HOLLOWS[3] = vec2[3](vec2(0.543, 0.560), vec2(0.476, 0.566), vec2(0.414, 0.594));
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
/** A stroke so many samples wide to each side where a field is nothing. */
float stroke(float field, float fine, float wide) { return 1.0 - smoothstep(wide - 0.5, wide + 0.5, abs(field) / fine); }
/** How deep the palm's lines are here: each thin at both ends. */
float palmLines(vec2 at, float fine) {
  float deep = 0.0;
  vec2 lines[9] = vec2[9](${PALM_LINES.map(line => [0, 2, 4].map(i => `vec2(${line[i]!.toFixed(4)}, ${line[i + 1]!.toFixed(4)})`).join(', ')).join(', ')});
  for (int i = 0; i < 3; i++) {
    vec2 a = lines[i * 3], b = lines[i * 3 + 1], c = lines[i * 3 + 2], last = a;
    for (int k = 1; k <= 12; k++) {
      float t = float(k) / 12.0;
      vec2 next = mix(mix(a, b, t), mix(b, c, t), t), way = next - last;
      float along = clamp(dot(at - last, way) / dot(way, way), 0.0, 1.0);
      float whole = (float(k - 1) + along) / 12.0 * 2.0 - 1.0;
      float full = 1.0 - whole * whole * whole * whole;
      deep = max(deep, stroke(length(at - last - way * along), fine, 0.75 * u_line * full) * full);
      last = next;
    }
  }
  return deep;
}
void main() {
  vec2 from = mix(vec2(${HAND_OWN.join('.0, ')}.0), vec2(${HAND_OWN_CUFFED.join('.0, ')}.0), u_inCuff);
  float own = smoothstep(from.x, from.y, v_repaint.x);
  vec3 base = mix(u_lit, mix(u_wristTone, u_tone, own), u_hangs);
  vec3 toShade = u_inShade / u_lit, toFlush = u_flushed / u_lit;
  vec3 normal = normalize(v_normal);
  float down = v_on.y, sure = smoothstep(0.35, 0.65, v_on.w), back = v_nail.z;
  int finger = int(v_on.z + 0.5);
  vec3 bends = u_bends[clamp(finger, 0, 4)];
  float inPalm = smoothstep(0.1, 0.5, v_drawn.z), onBack = smoothstep(0.1, 0.5, -v_drawn.z);
  // How far from its sides the hand is, seen from here: toward them skin is drawn warmer.
  float side = 1.0 - max(0.0, normal.z);
  // Off the wrist: that is the forearm's skin, and as plain.
  float off = smoothstep(-5.0, 70.0, v_repaint.x), raised = 1.0 - u_hangs;
  float fist = smoothstep(60.0, 150.0, (u_bends[0].x + u_bends[1].x + u_bends[2].x + u_bends[3].x + u_bends[0].y + u_bends[1].y + u_bends[2].y + u_bends[3].y) / 4.0);

  // Flushed at the tips, on the knuckles and a little on the palm's heel, and along the sides.
  float flush = 0.85 * sure * smoothstep(1.7, 2.9, down);
  float root = (down - 0.02) / 0.15, middle = (down - 1.0) / 0.13;
  float knuckle = max(exp(-root * root), 0.8 * exp(-middle * middle)) * exp(-2.0 * v_on.x * v_on.x) * (finger == 4 ? 0.7 : 1.0) * v_on.w;
  flush = max(flush, 0.22 * knuckle * onBack * smoothstep(0.1, 0.7, back));
  flush = max(flush, 0.45 * smoothstep(0.50, 0.95, side));
  flush = max(flush, 0.35 * inPalm * smoothstep(0.17, 0.05, length((v_drawn.xy - vec2(0.60, 0.745)) * vec2(1.0, 0.8))) * (1.0 - 0.6 * sure));
  vec3 color = base * mix(vec3(1.0), toFlush, flush * off * raised);

  // What is turned from the light goes over into shade softly, as the drawing has it, a finger more than the hand itself; the palm lies in it as far as it is hollow.
  float lit = dot(normal, vec3(${HAND_LIGHT.join(', ')}));
  float ofIt = v_on.w * (finger == 4 ? smoothstep(0.5, 0.95, down) : smoothstep(0.1, 0.5, down));
  float shade = mix(0.24 * (1.0 - smoothstep(-0.15, 0.50, lit)), 0.70 * (1.0 - smoothstep(-0.32, 0.26, lit)), ofIt);
  float hollow = inPalm * (1.0 - sure) * smoothstep(0.125, 0.06, length(v_drawn.xy - vec2(0.485, 0.665)));
  shade = max(shade, 0.55 * hollow * smoothstep(0.05, 0.7, fist));
  shade = max(shade, 0.22 * hollow);
  // The back of the hand is not flat: it sinks between its knuckles, less and less toward the wrist, and only as all its fingers fold: on a hand with one stretched it would be sinews.
  float sunk = 0.0;
  for (int i = 0; i < 3; i++) {
    vec2 a = HOLLOWS[i], way = vec2(0.497, 0.800) - a;
    float t = dot(v_drawn.xy - a, way) / dot(way, way);
    float aside = length(v_drawn.xy - a - way * t);
    sunk = max(sunk, exp(-pow(aside / mix(0.011, 0.007, clamp(t, 0.0, 1.0)), 2.0)) * smoothstep(-0.16, 0.04, t) * (1.0 - smoothstep(0.10, 0.62, t)));
  }
  sunk *= smoothstep(0.1, 0.5, -v_drawn.z) * (1.0 - smoothstep(0.30, 0.60, down * v_on.w));
  shade = max(shade, sunk * mix(0.07, 0.72, smoothstep(8.0, 60.0, min(min(u_bends[0].x, u_bends[1].x), min(u_bends[2].x, u_bends[3].x)))));
  color = mix(color, min(color, base * toShade), shade * off * raised);

  // What a hanging hand has where it was drawn.
  float rim = v_drawn.z - RIM, inHollow = smoothstep(0.1, 0.4, v_repaint.y), fine = max(fwidth(v_drawn.z), 1e-4);
  float light = smoothstep(0.05, 0.5, max(-0.3, v_light.x) - max(-0.3, v_light.y));
  float shaded = max(smoothstep(0.5, 0.9, v_repaint.y) * (1.0 - light), inHollow * smoothstep(-fine, fine, rim));
  float line = inHollow * (1.0 - smoothstep(0.5, 0.8, v_repaint.y)) * (1.0 - smoothstep(0.5, 1.5, abs(rim) / fine / u_line));
  color *= mix(vec3(1.0), vec3(0.94, 0.82, 0.83), shaded * u_shaded * u_hangs * mix(1.0, 0.50 + 0.65 * (1.0 - smoothstep(-0.25, 0.55, dot(normal, vec3(-0.30, 0.45, 0.84)))) + 0.35 * hollow, inPalm));
  color *= mix(vec3(1.0), vec3(0.86, 0.60, 0.62), line * smoothstep(0.7, 1.0, u_hangs));
  color *= mix(vec3(1.0), vec3(1.0, 0.92, 0.925), smoothstep(0.0, 1.0, -v_repaint.y) * (0.4 + 0.6 * u_shaded) * u_hangs);

  // The creases of the joints on their inner side: hardly there on a straight finger, a line where it folds.
  float fineDown = max(fwidth(down), 1e-5), inner = (1.0 - smoothstep(-0.15, 0.30, back)) * sure;
  for (int j = 1; j < 3; j++) {
    float bent = smoothstep(18.0, 60.0, bends[j]);
    // Folded right up it is out of sight, and seen from the side it would be a scratch.
    float open = (1.0 - smoothstep(62.0, 82.0, bends[j])) * smoothstep(0.35, 0.65, normal.z);
    float crease = stroke(down - float(j) - 0.03, fineDown, u_line * (0.45 + 0.45 * bent)) * inner * open * (0.30 + 0.70 * bent);
    color = mix(color, color * u_ink, crease);
  }
  // The palm's lines close up with it.
  float fineAt = max(0.7 * length(fwidth(v_drawn.xy)), 1e-6);
  float ofPalm = inPalm * (1.0 - smoothstep(0.55, 0.95, v_on.w * smoothstep(0.0, 0.4, down)));
  if (ofPalm > 0.0) color = mix(color, color * u_ink, palmLines(v_drawn.xy, fineAt) * ofPalm * mix(0.45, 0.75, fist));

  // The nail lies on the end of the finger's back, with a line round it and a little light on it.
  vec2 at = max(abs(v_nail.xy), 1e-4);
  float edge = pow(pow(at.x, 2.4) + pow(at.y, v_nail.y < 0.0 ? 2.2 : 2.6), 0.41) - 1.0, fineEdge = max(fwidth(edge), 1e-5);
  float nailed = sure * smoothstep(0.05, 0.25, back) * step(1.5, down);
  if (nailed > 0.0) {
    float inside = (1.0 - smoothstep(-fineEdge, fineEdge, edge)) * nailed;
    vec3 pink = mix(base, base * toFlush, 0.75);
    color = mix(color, mix(pink, vec3(1.0), 0.10 + 0.25 * smoothstep(0.55, 0.9, v_nail.y)) * mix(vec3(1.0), toShade, 0.6 * shade), inside);
    float so = fract(float(finger) * 0.618 + 0.2);
    float gleam = (1.0 - smoothstep(0.05, 0.14, abs(v_nail.x + 0.24 + 0.20 * so + 0.10 * v_nail.y))) * smoothstep(-0.30, -0.05, v_nail.y + 0.3 * so) * (1.0 - smoothstep(0.15, 0.40, v_nail.y + 0.3 * so)) * (0.35 + 0.65 * so) * smoothstep(0.15, 0.75, lit);
    color = mix(color, vec3(1.0), 0.55 * gleam * inside * (1.0 - 0.6 * shade));
    color = mix(color, color * u_ink, (0.85 - 0.6 * smoothstep(0.35, 0.75, v_nail.y)) * stroke(edge, fineEdge, 0.62 * u_line) * nailed);
  }
  o_color = vec4(color, 1.0);
  bool inside = u_hangs > 0.5 && inHollow > 0.3 && rim > 0.0 && v_repaint.y < 0.7;
  // The thumb is a finger only from the web on: its first bone lies in the hand.
  bool ofFinger = v_on.w > 0.5 && down > (finger == 4 ? 0.70 : 0.18), behind = v_drawn.z < 0.0;
  float apart = ofFinger ? (finger == 4 ? smoothstep(0.70, 1.15, down) : smoothstep(0.30, 0.72, down)) : behind ? 0.0 : 1.0;
  o_tag = packTag(u_tag.x, inside ? ${KIND.skin} : ofFinger ? fingerKind(finger) : behind ? ${HAND_BACK} : u_tag.y, v_depth);
  if (!inside) o_tag = withApart(o_tag, apart);
  // Where the two lie on one another it is the forearm that shows, not now one and now the other.
  gl_FragDepth = gl_FragCoord.z + 0.5 * max(30.0 * u_inCuff * (1.0 - smoothstep(40.0, 80.0, v_repaint.x)), 6.0 * (1.0 - smoothstep(10.0, 40.0, v_repaint.x))) / ${DEPTH_RANGE}.0;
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
uniform vec4 u_was;      // where the pictures it gives way from lie
out vec2 v_at;
out vec2 v_was;
out float v_depth;
void main() {
  float z = mix(a_depths.x, a_depths.y, u_back);
  vec2 seen = u_place.xy + a_at * u_place.zw;
  gl_Position = vec4((seen - u_view.xy) * u_view.zw / u_size * 2.0 - 1.0, -z / ${DEPTH_RANGE}.0, 1.0);
  v_at = (seen - u_pictured.xy) / u_pictured.zw;
  v_was = (seen - u_was.xy) / u_was.zw;
  v_depth = z;
}
`

/** The head once for its colours, laid over what is there, and once for its tags, where it is more than half there. */
const HEAD_BODY = /* glsl */`
in vec2 v_at;
in vec2 v_was;
in float v_depth;
uniform sampler2D u_head;
uniform sampler2D u_last;    // the picture it gives way from
uniform float u_share;       // how much of the new one there is, 1 for all
uniform highp sampler2D u_bent[2]; // for each, how far from a point of its canvas what is seen there was drawn
uniform vec4 u_canvas[2];    // the part of its canvas that its picture covers
uniform vec4 u_grid[2];      // the part the grid covers; no wider than 0 for one that is not bent
uniform vec4 u_leant[2];     // the point of the canvas it leans about, and the cosine and sine of that
uniform bool u_tagging;
layout(location = 0) out vec4 o_color;
layout(location = 1) out uint o_tag;
vec2 bent(highp sampler2D grid, int i, vec2 at) {
  if (u_grid[i].z <= 0.0) return at;
  mat2 lean = mat2(u_leant[i].z, u_leant[i].w, -u_leant[i].w, u_leant[i].z);
  vec2 upright = (u_canvas[i].xy + at * u_canvas[i].zw - u_leant[i].xy) * lean + u_leant[i].xy;
  vec2 last = vec2(textureSize(grid, 0) - 1);
  vec2 place = clamp((upright - u_grid[i].xy) / u_grid[i].zw, 0.0, 1.0) * last;
  ivec2 cell = ivec2(min(floor(place), last - 1.0));
  vec2 share = place - vec2(cell);
  #define CORNER(x, y) texelFetch(grid, cell + ivec2(x, y), 0).xy
  vec2 by = mix(mix(CORNER(0, 0), CORNER(1, 0), share.x), mix(CORNER(0, 1), CORNER(1, 1), share.x), share.y);
  return at + lean * by / u_canvas[i].zw;
}
vec4 inside(sampler2D picture, vec2 at) {
  return all(equal(at, clamp(at, 0.0, 1.0))) ? textureLod(picture, at, 0.0) : vec4(0.0);
}
void main() {
  vec4 color = inside(u_head, bent(u_bent[0], 0, v_at));
  if (u_share < 1.0) color = mix(inside(u_last, bent(u_bent[1], 1, v_was)), color, u_share);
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

export const HEAD = /* glsl */`#version 300 es
precision highp float;
precision highp int;
precision highp usampler2D;
`

/** Tells of each mark whether all round it is of the same garment: that is so nearly everywhere, and saves asking for each. */
export const evenMarksFragment = `${HEAD}${/* glsl */`
uniform sampler2D u_marks;
layout(location = 0) out vec4 o_mark;
int markAt(ivec2 at) { return int(texelFetch(u_marks, clamp(at, ivec2(0), textureSize(u_marks, 0) - 1), 0).r * 255.0 + 0.5); }
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  int own = markAt(at);
  bool even = true;
  for (int i = 0; i < 9; i++) even = even && markAt(at + ivec2(i % 3, i / 3) - 1) == own;
  o_mark = vec4(float((own & 127) + (even ? ${EVEN_MARK} : 0)) / 255.0);
}
`}`

export const surfaceFragment = HEAD + TAG + PICTURES + surfaceBody(false, false)
/** Of a package that says how its garments are made; and of one that says how they are lit as well. */
export const evenSurfaceFragment = HEAD + TAG + PICTURES + EVEN_LINES + surfaceBody(false, true)
/** No fragment comes nearer than its triangle is: what lies behind something is then left out before it is lit, where the card can be told so. */
const ONLY_DEEPER = HEAD.replace('\n', `
#extension GL_EXT_conservative_depth : enable
#ifdef GL_EXT_conservative_depth
layout(depth_greater) out highp float gl_FragDepth;
#endif
`)
export const litSurfaceFragment = ONLY_DEEPER + TAG + PLACE + PICTURES + EVEN_LINES + surfaceBody(true, true)
export const handFragment = HEAD + TAG + HAND_BODY
export const paintedHandFragment = HEAD + FINGERS_TAG + PAINTED_HAND_BODY
export const headFragment = HEAD + TAG + HEAD_BODY
export const ornamentFragment = HEAD + TAG + PICTURES + ORNAMENT_BODY

const SEAM_OF = /* glsl */`uniform ivec2 u_seamOf[${MOST_SEAMS}]; // two garments whose line the drawing has between them, by their numbers, the lesser first
/** Which line the drawing has between two garments, or 0. */
int seamOf(int a, int b) {
  for (int i = 0; i < ${MOST_SEAMS}; i++) if (u_seamOf[i] == ivec2(min(a, b), max(a, b))) return i + 1;
  return 0;
}
`

/** What is in front has a line at its edge where it has come to lie on another garment, or on another place of it, than it was drawn on. */
const LAID_LINE = /* glsl */`${SEAM_OF}uniform bool u_seamIn[${MOST_SEAMS}]; // whether it lies on what an arm carries, a little from its edge
float laidHere = 0.0; // how much of that there is on the sample asked for
int seamHere = 0;     // which of those lines it is, from 1 on
int seamWith = 0;     // and the other of the two
bool shadeHere = false; // whether a shade is looked for there
uniform usampler2D u_edges;  // where in the drawing garments end that show how thick they are there, by the numbers of those edges (edgemarks.ts)
uniform int u_edgeOf[${MOST_EDGES}]; // which part each of them is of
uniform bool u_edgePlain[${MOST_EDGES}]; // and whether it has no line that can be told from its cloth
uniform int u_edgePen;       // how wide the line is that such a strip has, in samples
/** Which edge of a garment a sample of it is at, or 0, and by how many steps it is from it: one that has a line of its own, however little of its thickness has come out. */
ivec2 edgeAt(int part, ivec2 at) {
  vec2 drawn = placeOf(texelFetch(u_places, at, 0).r);
  uvec2 edges = texelFetch(u_edges, clamp(ivec2(floor(drawn / ${EDGE_TEXEL}.0)), ivec2(0), textureSize(u_edges, 0) - 1), 0).rg;
  for (int i = 0; i < 2; i++) {
    int edge = int(edges[i] % ${EDGE_STEP}u);
    if (edge > 0 && u_edgeOf[edge - 1] == part) return ivec2(edge, edges[i] / ${EDGE_STEP}u);
  }
  return ivec2(0);
}
/** Whether what is seen here lies over what is seen there. Of two garments it is the one painted over the other. */
bool isOver(uint here, uint there) {
  int a = partOf(here), b = partOf(there);
  if (!isGarment(there)) return depthOf(here) > depthOf(there);
  float over = biasOf(a) - biasOf(b);
  return over > 0.0 || over == 0.0 && a > b;
}
/** Whether what is seen there is no more than a slit between a garment and the strip at its own edge. */
bool inEdge(uint here, uint there, ivec2 at, ivec2 next, ivec2 last) {
  int a = partOf(here);
  if (a == partOf(there) || !laid(here, there, at, next)) return false;
  for (int i = 1; i <= 2 * u_edgePen; i++) {
    ivec2 beyond = clamp(next + (next - at) * i, ivec2(0), last);
    if (partOf(texelFetch(u_tags, beyond, 0).r) == a) return max(texelFetch(u_places, beyond, 0).r, texelFetch(u_places, at, 0).r) >= NOWHERE_DRAWN;
  }
  return false;
}
/**
 * The line of a garment's edge where less of its thickness is seen than that line is wide, or for a sample none of it: there
 * the strip has bits of its line or of its cloth, and gaps. So that it goes on evenly, all of that is one line.
 */
float edgeLine(uint here, uint there, ivec2 at, ivec2 next, ivec2 last) {
  int a = partOf(here), b = partOf(there);
  if (a == b || b == 0 || !isGarment(here) || isGarment(there) && !laid(here, there, at, next) || !isOver(here, there)) return 0.0;
  for (int i = 0; i <= u_edgePen; i++) {
    ivec2 within = clamp(at + (at - next) * i, ivec2(0), last);
    if (partOf(texelFetch(u_tags, within, 0).r) != a) return 0.0;
    if (texelFetch(u_places, within, 0).r >= NOWHERE_DRAWN) continue;
    ivec2 told = edgeAt(a, within);
    int edge = told.x;
    // One without a line that can be told from its cloth gets the one there is between the two; that is drawn anyway where nothing of the strip is seen.
    bool plain = edge > 0 && u_edgePlain[edge - 1];
    if (plain && i == 0) return 0.0;
    float much = edge > 0 ? moved(within, next, a, b) : 0.0;
    if (much > laidHere) {
      laidHere = much;
      seamHere = plain ? seamOf(a, b) : ${MOST_SEAMS} + edge + told.y * ${EDGE_STEP};
      seamWith = plain || told.y > 0 ? b : a;
    }
    return much;
  }
  return 0.0;
}
/** The line with that in it: as much as the two have moved it takes the place of what line there was, that may be on the other of them. */
float withLaid(float line, uint here, uint there, ivec2 at, ivec2 next) {
  if (!laid(here, there, at, next)) return line;
  // Two sheets out of one drawing: each has its own drawn edge and takes it along. That the one slides on the other lifts it off nothing.
  if (is(partOf(here), ${TRAIT.sheet}u) && is(partOf(there), ${TRAIT.sheet}u)) {
    shadeHere = shadeHere || u_moved.w > 0.0;
    return line;
  }
  // The two go into each other as they come past: which is the nearer changes from sample to sample there. The line keeps to
  // the one that is to be painted over the other.
  int a = partOf(here), b = partOf(there);
  float much = moved(at, next, a, b);
  int which = seamOf(a, b);
  // Until the other has gone over it that one is seen yet. By how far they have turned: how far they have slid is told too coarsely.
  float all = max(u_moved.x, max(u_moved.y, u_moved.z));
  if (which > 0 && u_seamIn[which - 1] && !edged(at, next)) much *= smoothstep(0.0, 0.4, all);
  bool mine = isOver(here, there);
  if (mine && much > laidHere) {
    laidHere = much;
    seamHere = which;
    seamWith = b;
  }
  shadeHere = shadeHere || u_moved.w > 0.0;
  return mix(line, mine ? 1.0 : 0.0, much);
}
`

const GOES_ON = /* glsl */`/** Whether cloth goes on here from above the waist to below it. */
bool goesOn(int a, int b, ivec2 atA, ivec2 atB) {
  if (!(is(a, ${TRAIT.below}u) && is(b, ${TRAIT.above}u)) && !(is(b, ${TRAIT.below}u) && is(a, ${TRAIT.above}u))) return false;
  if (is(a, ${TRAIT.trousers}u) || is(b, ${TRAIT.trousers}u)) return true;
  vec3 apart = abs(texelFetch(u_colors, atA, 0).rgb - texelFetch(u_colors, atB, 0).rgb);
  return max(apart.r, max(apart.g, apart.b)) < 45.0 / 255.0;
}
`

/** Between the fingers of a hand painted by its shape. A line there is as deep as one stands before the other: it runs out where they part or grow together, rather than breaking off. */
const HAND_LINES = /* glsl */`uniform int u_valley; // how far to both sides of where two fingers touch it is looked how deep the groove between them is, in samples
/** How deep the groove is between two samples, by what lies to both sides of it on the same hand. */
float groove(uint first, uint second, ivec2 a, ivec2 b) {
  ivec2 last = textureSize(u_tags, 0) - 1, way = (b - a) * u_valley;
  uint before = texelFetch(u_tags, clamp(a - way, ivec2(0), last), 0).r, after = texelFetch(u_tags, clamp(b + way, ivec2(0), last), 0).r;
  if (partOf(before) != partOf(first) || partOf(after) != partOf(first)) return 0.0;
  return min(depthOf(before), depthOf(after)) - min(depthOf(first), depthOf(second));
}
/** How much deeper it goes from one sample to the next than it does right before and after: a finger's own side falls away steeply too. */
float dropBetween(uint first, uint second, ivec2 a, ivec2 b) {
  ivec2 last = textureSize(u_tags, 0) - 1, way = b - a;
  uint before = texelFetch(u_tags, clamp(a - way, ivec2(0), last), 0).r, after = texelFetch(u_tags, clamp(b + way, ivec2(0), last), 0).r;
  float falls = 0.0;
  if (partOf(before) == partOf(first)) falls = max(falls, abs(depthOf(before) - depthOf(first)));
  if (partOf(after) == partOf(second)) falls = max(falls, abs(depthOf(after) - depthOf(second)));
  return abs(depthOf(first) - depthOf(second)) - falls;
}
`
const HAND_LINE = /* glsl */`  if (ka == ${KIND.hand} && kb == ${KIND.hand} && a == b) {
    float ahead = depthOf(first) - depthOf(second);
    // Of two fingers as near as one another it is always the same one that has the line: else it would jump from side to side.
    bool ofFirst = fingerOf(first) != fingerOf(second) && abs(ahead) < 2.0 ? fingerOf(first) < fingerOf(second) : ahead > 0.0;
    if (ofFirst != onFirst) return 0.0;
    float drop = dropBetween(first, second, atFirst, atSecond);
    // The back of the hand is one skin with the root of the thumb and of the fingers: where that only folds a little there is no line, but shade.
    // Of the palm that is told by its depth alone.
    int one = fingerOf(first), other = fingerOf(second);
    bool back = onHandsBack(first) || onHandsBack(second);
    // Beside the back of the hand what stands before the other says how far it is a finger there: a line ends where the finger does.
    float apart = back ? apartOf(ahead > 0.0 ? first : second) : one > 0 && other > 0 ? max(apartOf(first), apartOf(second)) : 1.0;
    // Where two fingers touch there is a line all along, thinner than where one stands before the other.
    if (one > 0 && other > 0 && one != other) return apart * mix(0.5, 1.0, smoothstep(0.8, 9.0, drop));
    float line = one == other ? smoothstep(2.0, 12.0, drop) : max(smoothstep(0.8, 9.0, drop), 0.8 * smoothstep(0.4, 4.0, groove(first, second, atFirst, atSecond)));
    return max(line * apart, smoothstep(45.0, 80.0, drop));
  }
  // On what it holds a hand has its whole outline, however close the two lie; into its own forearm it goes over without one that breaks off; and
  // where an arm goes into its sleeve its outline runs out on the cloth.
  if (a != 0 && b != 0) {
    float apart = (depthOf(first) - depthOf(second)) * (onFirst ? 1.0 : -1.0);
    int ahead = onFirst ? ka : kb, beyond = onFirst ? kb : ka;
    if (ahead == ${KIND.hand} && beyond == ${KIND.ornament}) return smoothstep(-3.0, 0.0, apart);
    if ((ka == ${KIND.skin} && kb == ${KIND.hand}) || (ka == ${KIND.hand} && kb == ${KIND.skin})) return smoothstep(13.0, 40.0, apart);
    int sides = onFirst ? a : b, others = onFirst ? b : a;
    if ((ahead == ${KIND.skin} && is(sides, ${TRAIT.onLeft | TRAIT.onRight}u) || ahead == ${KIND.hand} && (is(sides, ${TRAIT.onLeft}u) && is(others, ${TRAIT.onLeft}u) || is(sides, ${TRAIT.onRight}u) && is(others, ${TRAIT.onRight}u))) && (beyond == ${KIND.garment} || beyond == ${KIND.cloth})) return smoothstep(30.0, 70.0, apart);
  }
`

/** Marks each sample in front of a neighbour far enough behind it: where a line is to go. */
function marking(lit: boolean, hands = false): string {
  return `${HEAD}${hands ? FINGERS_TAG : TAG}${lit ? PLACE : ''}${TRAITS}${/* glsl */`
uniform usampler2D u_tags;
uniform sampler2D u_colors;
uniform float u_atSleeve; // how deep a line the coat has before a sleeve that is not far behind it, 0 to 1
uniform float u_parted;  // whether a sleeve and the coat of cloth it lies on have come apart, 0 to 1
layout(location = 0) out vec4 o_line;
${GOES_ON}${lit ? MOVED : ''}${hands ? HAND_LINES : ''}bool pairOf(int a, int b, int x, int y) { return (a == x && b == y) || (a == y && b == x); }
/** How deep a line there is between two neighbours, first the upper or left one, on the sample asked for: 0 none, 1 a whole one. */
float lineBetween(uint first, uint second, bool onFirst, ivec2 atFirst, ivec2 atSecond) {
  int a = partOf(first), b = partOf(second);
  int ka = kindOf(first), kb = kindOf(second);
${hands ? HAND_LINE : ''}  // Within a hand there are lines between its fingers and round them, but none in the hollow of its palm, which is tagged as skin.
  if (a == b && ka != ${KIND.hand} && kb != ${KIND.hand}) return 0.0;
  float gap = a != 0 && b != 0 ? depthOf(first) - depthOf(second) : a != 0 ? 1000.0 : -1000.0;
  if ((gap > 0.0) != onFirst) return 0.0;
  float least = a == b || ka == ${KIND.hand} && kb == ${KIND.hand} ? 3.0
    : ka == ${KIND.skin} && kb == ${KIND.skin} ? 26.0
    : pairOf(ka, kb, ${KIND.skin}, ${KIND.hand}) ? 16.0 : 11.0;
  gap = abs(gap);
  if (gap <= least) return 0.0;
  if (gap < 140.0 && goesOn(a, b, atFirst, atSecond)) return 0.0;
  if (gap < 90.0 && ka == kb && a != 0 && b != 0 && (is(a, ${TRAIT.pelvis}u) || is(b, ${TRAIT.pelvis}u))) return 0.0;
  int front = onFirst ? ka : kb;
  int behind = onFirst ? kb : ka;
  bool onSomething = (onFirst ? b : a) != 0;
  // Where the trunk's skin comes before what the trunk wears, as inside a collar, or before a cape over its shoulder, the drawing has its line at the
  // cloth's edge; the skin's own edge was cut out under it, and is ragged.
  if (onSomething && is(onFirst ? a : b, ${TRAIT.body}u) && is(onFirst ? b : a, ${TRAIT.worn | TRAIT.cape}u)) return 0.0;
  // The arms of glasses that lie on the ears are laid over the neck, whose skin there is as near as the face.
  if (behind == ${KIND.resting} && is(onFirst ? a : b, ${TRAIT.body}u)) return 0.0;
  // What is painted with its own outline needs none drawn; but a garment has one where it lies before what is well behind it.
  bool sleeveBehind = is(onFirst ? a : b, ${TRAIT.worn}u) && (is(onFirst ? b : a, ${TRAIT.onLeft}u) || is(onFirst ? b : a, ${TRAIT.onRight}u));
  // Before a sleeve that comes nearer, that line grows faint rather than breaking off, and with the two swinging there is one only as she turns.
  bool atSleeve = sleeveBehind && front == ${KIND.garment} && behind == ${KIND.garment};
  if (front == ${KIND.garment} && onSomething && gap < 45.0) return atSleeve ? u_atSleeve * smoothstep(12.0, 40.0, gap) : 0.0;
  float whole = atSleeve ? mix(1.0, u_atSleeve, u_parted) : 1.0;
  // A cuff has its own drawn edge, and round a wrist the gap behind it grows to the wrist's sides: no line there, rather than two ends of one.
  if ((front == ${KIND.garment} || front == ${KIND.cloth}) && is(onFirst ? b : a, ${TRAIT.hand}u) && gap < 120.0) return 0.0;
  if (front == ${KIND.band} && onSomething && gap < 45.0) return 0.0;
  if (front == ${KIND.cloth} && onSomething && behind == ${KIND.garment} && gap < 45.0) return 0.0;
  return whole;
}
uniform int u_slitTo;    // how wide a slit between two garments is still no more than the seam between them, in samples; twice that, and it is open; 0 while they hang as drawn
bool isWorn(uint tag) { return kindOf(tag) == ${KIND.garment} || kindOf(tag) == ${KIND.cloth}; }
${lit ? LAID_LINE : ''}/** How much of an outline there is before an empty sample: less where that is only such a slit, with another garment close on its other side. */
float openness(ivec2 at, ivec2 last) {
  int reach = 2 * u_slitTo + 1;
  int least = reach;
  for (int way = 0; way < 2; way++) {
    ivec2 along = way == 0 ? ivec2(1, 0) : ivec2(0, 1);
    uint tags[2] = uint[2](0u, 0u);
    int wide = -1;
    for (int end = 0; end < 2; end++) {
      for (int i = 1; i <= reach && tags[end] == 0u; i++) {
        tags[end] = texelFetch(u_tags, clamp(at + along * (end == 0 ? -i : i), ivec2(0), last), 0).r;
        wide++;
      }
    }
    if (isWorn(tags[0]) && isWorn(tags[1]) && partOf(tags[0]) != partOf(tags[1])) least = min(least, wide);
  }
  return smoothstep(float(u_slitTo), float(reach), float(least));
}
/** The line there is between a sample and the next one, that is before it or after. Before a slit enough is left of it that what is seen through that is looked for (slit()). */
float lineTo(uint here, ivec2 at, ivec2 next, bool before, ivec2 last) {
  uint there = texelFetch(u_tags, next, 0).r;
  float line = before ? lineBetween(there, here, false, next, at) : lineBetween(here, there, true, at, next);
${lit ? `  // A wrist before the far rim of its own cuff keeps its line past that: else it stops there, and goes on below.\n  float edge = edgeLine(here, there, at, next, last);\n  if (edge > 0.0) {\n    shadeHere = true;\n    return mix(line, 1.0, edge);\n  }\n  if (partOf(there) != 0 && ((partOf(there) != partOf(here) && edged(at, next) && (line <= 0.0 || !(kindOf(here) == ${KIND.hand} || kindOf(here) == ${KIND.skin} && is(partOf(here), ${TRAIT.onLeft | TRAIT.onRight}u)))) || inEdge(here, there, at, next, last))) {\n    shadeHere = true;\n    return 0.0;\n  }\n  line = withLaid(line, here, there, at, next);\n` : ''}  return line > 0.0 && u_slitTo > 0 && partOf(there) == 0 && isWorn(here) ? max(line * openness(next, last), 1.0 / 255.0) : line;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  ivec2 last = textureSize(u_tags, 0) - 1;
  uint here = texelFetch(u_tags, at, 0).r;
  float line = 0.0;
  // A line is on what is in front. What is painted with its own outline needs none drawn.
  int kind = kindOf(here);
  if (partOf(here) != 0 && kind != ${KIND.ornament} && kind != ${KIND.head} && kind < ${KIND.lock}) {
    if (at.x < last.x) line = lineTo(here, at, at + ivec2(1, 0), false, last);
    if (line < 1.0 && at.y < last.y) line = max(line, lineTo(here, at, at + ivec2(0, 1), false, last));
    if (line < 1.0 && at.x > 0) line = max(line, lineTo(here, at, at - ivec2(1, 0), true, last));
    if (line < 1.0 && at.y > 0) line = max(line, lineTo(here, at, at - ivec2(0, 1), true, last));
  }
${lit ? `  // Next to nothing of one is left where there is none, to tell that a shade is looked for; and the last number says it is that alone.
  if (line < 0.5 / 255.0 && shadeHere) o_line = vec4(1.0 / 255.0, 0.0, 1.0, 0.0);
  else o_line = vec4(line, laidHere, float(seamHere) / 255.0, float(seamWith) / 255.0);` : '  o_line = vec4(line);'}
}
`}`
}
export const linesFragment = marking(false)
export const litLinesFragment = marking(true)
/** The same two with hands painted by their shape. */
export const handLinesFragment = marking(false, true)
export const litHandLinesFragment = marking(true, true)

/** How many samples across and down go to one of the squares that tell whether there is any line in them. */
export const SQUARE = 8

/** Marks each square of samples with a line in it, so that where there is none near, none is looked for. */
function marksSquares(lit: boolean): string {
  return `${HEAD}${/* glsl */`
uniform sampler2D u_lines;
layout(location = 0) out vec4 o_any;
void main() {
  ivec2 from = ivec2(gl_FragCoord.xy) * ${SQUARE};
  ivec2 to = min(from + ${SQUARE}, textureSize(u_lines, 0));
${lit ? `  vec2 most = vec2(0.0); // of a line, and of what is looked for a shade as well
  for (int y = from.y; y < to.y; y++) {
    for (int x = from.x; x < to.x; x++) {
      vec4 line = texelFetch(u_lines, ivec2(x, y), 0);
      most = max(most, line.b == 1.0 ? vec2(0.0, line.r) : line.rr);
    }
  }
  o_any = vec4(most, 0.0, 0.0);` : `  float most = 0.0;
  for (int y = from.y; y < to.y; y++) {
    for (int x = from.x; x < to.x; x++) most = max(most, texelFetch(u_lines, ivec2(x, y), 0).r);
  }
  o_any = vec4(most);`}
}
`}`
}
export const squaresFragment = marksSquares(false)
export const litSquaresFragment = marksSquares(true)

/** How many samples across and down go to one of the larger squares, that tell whether there is a line in reach of them. */
export const BROAD_SQUARE = 64
/** Marks each of those: only there can one garment throw a shade on the next. */
export const nearFragment = `${HEAD}${/* glsl */`
uniform sampler2D u_squares;
uniform int u_reach;  // in squares
layout(location = 0) out vec4 o_any;
void main() {
  ivec2 from = max(ivec2(gl_FragCoord.xy) * ${BROAD_SQUARE / SQUARE} - u_reach, 0);
  ivec2 to = min((ivec2(gl_FragCoord.xy) + 1) * ${BROAD_SQUARE / SQUARE} + u_reach, textureSize(u_squares, 0));
  float most = 0.0;
  for (int y = from.y; y < to.y; y++) {
    for (int x = from.x; x < to.x; x++) most = max(most, texelFetch(u_squares, ivec2(x, y), 0).g);
  }
  o_any = vec4(most > 0.0);
}
`}`

/** At how many places each pixel looks for a garment that throws its shade there; and over how many pixels each way that is evened out, no two of which look at the same. */
const LOOKS = 8
const EVENED = 4
/** How far off they are at most, in drawing pixels. */
export const SHADE_REACH = 24
/** How much higher, for each step away, what throws it there has to be: what lies close throws a narrow shade. */
const RISES = 0.2
/** How much nearer than what it lies on a garment is at the least, in depth: held nearer than it is, its own depth does not tell. */
const CLOSE = '2.5'
/**
 * What was taken apart from one drawing lies right on what it hangs before: its shade there reaches as far as it has come
 * off that and a little more, at the most so many drawing pixels; and it grows fainter, to half this many of those away.
 */
const SHEET_REACH = 8
const SHEET_LEAST = '6.0'
const SHEET_FAINT = '24.0'
/** How it fades, evenly outward from its deepest right beside what throws it, whence half of all that is round it is that; and how much of its lightness cloth keeps in the deepest at the least. */
const FADES = '1.1'
const LAID_SHADE = '0.6'
/** Of so many parts it is told how each goes darker; the last of them stands for any more. */
export const MOST_TONES = 64

/** How deep the shade is a garment throws on the next where the drawing cannot have it, at each pixel, of which part that one is, and how light it is thereabouts. */
export const shadeFragment = `${HEAD}${TAG}${PLACE}${TRAITS}${/* glsl */`
uniform usampler2D u_tags;
uniform sampler2D u_colors;
${GOES_ON}${MOVED}uniform sampler2D u_near; // where there can be any
uniform int u_samples;  // to a pixel, each way
uniform bool u_sheets;  // whether any was taken apart from one drawing with others, and hangs on them thin
const vec3 LIGHTNESS = vec3(0.299, 0.587, 0.114);
layout(location = 0) out vec4 o_shade;
/** What a look so far off adds where either is such a one: only what is worn over the other throws a shade, whichever has come nearer as she turns. */
float sheetShade(uint here, bool sheet, ivec2 at, vec2 off, ivec2 last) {
  ivec2 from = clamp(at + ivec2(floor(off * u_scale + 0.5)), ivec2(0), last);
  uint tag = texelFetch(u_tags, from, 0).r;
  if (!sheet && !is(partOf(tag), ${TRAIT.sheet}u) || biasOf(partOf(tag)) <= biasOf(partOf(here)) || !laid(here, tag, at, from)) return 0.0;
  float gap = max(0.0, depthOf(tag) - depthOf(here)), reach = clamp(gap, ${SHEET_LEAST}, ${SHEET_REACH}.0);
  // As deep right beside it however far it reaches: a cone over half the round is a sixth of it, and it is whole a little further out than that.
  return 5.0 * max(0.0, 1.0 - length(off) / reach) * ${(SHEET_REACH ** 2).toFixed(1)} / (reach * reach) / (1.0 + gap / ${SHEET_FAINT}) * moved(at, from, partOf(here), partOf(tag)) * u_moved.w;
}
void main() {
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  ivec2 at = pixel * u_samples + u_samples / 2;
  uint here = texelFetch(u_tags, at, 0).r;
  o_shade = vec4(0.0);
  if (texelFetch(u_near, at / ${BROAD_SQUARE}, 0).r == 0.0 || !isGarment(here)) return;
  ivec2 last = textureSize(u_tags, 0) - 1;
  int which = (pixel.x % ${EVENED}) * ${EVENED} + pixel.y % ${EVENED};
  float all = 0.0;
  vec2 around = vec2(0.0);
  bool sheet = is(partOf(here), ${TRAIT.sheet}u);
  for (int i = 0; i < ${LOOKS}; i++) {
    float nth = float(i * ${EVENED * EVENED} + which);
    float far = sqrt((nth + 0.5) / ${LOOKS * EVENED * EVENED}.0), round = nth * 2.399963;
    vec2 off = vec2(cos(round), sin(round)) * far * ${SHADE_REACH}.0;
    ivec2 from = clamp(at + ivec2(floor(off * u_scale + 0.5)), ivec2(0), last);
    uint tag = texelFetch(u_tags, from, 0).r;
    if (partOf(tag) == partOf(here)) around += vec2(dot(texelFetch(u_colors, from, 0).rgb, LIGHTNESS), 1.0);
    if (u_sheets) all += sheetShade(here, sheet, at, off * ${(SHEET_REACH / SHADE_REACH).toFixed(4)}, last);
    if (partOf(tag) == partOf(here) || !isGarment(tag) || nearer(tag, here) <= 0.0 || !laid(here, tag, at, from) || sheet || is(partOf(tag), ${TRAIT.sheet}u)) continue;
    // What is held nearer than it is lies close.
    float gap = max(${CLOSE}, depthOf(tag) - depthOf(here));
    // The closer, the less far; and what is far off throws a faint one.
    all += min(1.0, max(0.0, 2.0 - 2.0 * ${RISES} * length(off) / (gap + 2.0))) * (1.0 - smoothstep(40.0, 160.0, gap)) * moved(at, from, partOf(here), partOf(tag)) * u_moved.w;
  }
  o_shade = vec4(all / ${LOOKS}.0, float(partOf(here)) / 255.0, around.x / max(1.0, around.y), around.y / ${LOOKS}.0);
}
`}`

/** The shade of one garment on another where the drawing cannot have it. */
const LIT_SHADE = /* glsl */`  return 0.0;
}
uniform sampler2D u_shades; // how deep it is at each pixel, on which part, and how light that is thereabouts
uniform sampler2D u_near;   // where there can be any
uniform vec4 u_tones[${MOST_TONES}]; // how what a part is of goes darker in the drawing (lit.ts), and how light its deepest fold is, by its number
const vec3 LIGHTNESS = vec3(0.299, 0.587, 0.114);
uniform vec4 u_ramps[${MOST_LIT * RAMP}]; // of each cloth its colour and how light that is, how it goes darker and how dark it is in shade, and how light it gets and how dark (rampTable)
uniform int u_rampOf[${MOST_TONES}];    // which of them a part is of, by its number, or −1
bool isGarment(uint tag) { return partOf(tag) != 0 && (kindOf(tag) == ${KIND.garment} || kindOf(tag) == ${KIND.cloth}); }
/** How much of its lightness a part keeps in the shade at a pixel: right beside what throws that it comes near its own deepest fold. */
float laidShade(ivec2 pixel, uint here) {
  ivec2 last = textureSize(u_shades, 0) - 1;
  vec2 sum = vec2(0.0), around = vec2(0.0);
  for (int y = 0; y <= ${EVENED}; y++) {
    for (int x = 0; x <= ${EVENED}; x++) {
      vec4 one = texelFetch(u_shades, clamp(pixel + ivec2(x, y) - ${EVENED / 2}, ivec2(0), last), 0);
      if (int(one.y * 255.0 + 0.5) != partOf(here)) continue;
      // The pattern comes round after so many: its first and its last are the same, half of each.
      float share = (x % ${EVENED} == 0 ? 0.5 : 1.0) * (y % ${EVENED} == 0 ? 0.5 : 1.0);
      sum += vec2(one.x, 1.0) * share;
      around += vec2(one.z, 1.0) * one.w * share;
    }
  }
  if (sum.x == 0.0) return 1.0;
  int part = min(partOf(here), ${MOST_TONES - 1}), own = u_rampOf[part];
  // On what it was drawn with it is no deeper than a broad fold: how the drawing has it there is in that already.
  float deepest = is(partOf(here), ${TRAIT.sheet}u) && own >= 0 ? u_ramps[${RAMP} * own].a * u_ramps[${RAMP} * own + 1].a : u_tones[part].w;
  float most = clamp(deepest * around.y / max(0.001, around.x), ${LAID_SHADE}, 1.0);
  return mix(1.0, most, pow(min(1.0, 2.2 * sum.x / sum.y), ${FADES}));
}
uniform vec2 u_atlasAt[${MOST_TONES}];   // how far its picture lies in the atlas from where it does in the drawing
uniform usampler2D u_places;
uniform sampler2D u_marks;             // of which garment each place of the atlas is, half as fine
/** How far a colour is from what a cloth has as light as that, as a share of its lightness; more where the drawing has none of it so light, or, but for a part's own, so dark. */
float unlike(vec3 color, float light, int i, bool its) {
  vec4 own = u_ramps[${RAMP} * i], tone = u_ramps[${RAMP} * i + 1], ends = u_ramps[${RAMP} * i + 2];
  float share = light / own.a;
  vec3 there = own.rgb * pow(vec3(share), tone.rgb);
  there *= light / max(0.001, dot(there, LIGHTNESS));
  return length(color - there) / light + 0.5 * log(max(1.0, max(its ? 0.0 : ends.y / share, share / ends.x)));
}
/** How what is there goes darker: as its own cloth does, or, where it is plainly not that but a print or a piece of another, as the cloths of the drawing it is most like. */
vec3 toneThere(vec3 color, uint here, ivec2 at) {
  int part = min(partOf(here), ${MOST_TONES - 1}), own = u_rampOf[part];
  if (own < 0) return u_tones[part].rgb;
  float light = max(0.02, dot(color, LIGHTNESS)), its = unlike(color, light, own, true), nearest = 9.0;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < ${MOST_LIT}; i++) {
    if (i == own || u_ramps[${RAMP} * i + 2].z > 0.0 || u_ramps[${RAMP} * i].a == 0.0) continue;
    float off = unlike(color, light, i, false), square = off * off;
    nearest = min(nearest, off);
    sum += vec4(u_ramps[${RAMP} * i + 1].rgb, 1.0) / (square * square + 1e-4);
  }
  // What is darker than its deepest fold is its inside, or in shade already: there colours tell little.
  float shaded = u_ramps[${RAMP} * own + 1].a, deepest = u_ramps[${RAMP} * own + 2].y;
  float tells = smoothstep(deepest, max(shaded, deepest + 0.01), light / u_ramps[${RAMP} * own].a);
  vec3 tone = u_tones[part].rgb;
  if (sum.a > 0.0) tone = mix(tone, sum.rgb / sum.a, tells * smoothstep(0.05, 0.13, its - nearest));
  // Metal and stones only where they are marked and it is about their colour: a pink print is not gold, but what is silver looks like white cloth.
  uint place = texelFetch(u_places, at, 0).r;
  int marked = place >= NOWHERE_DRAWN ? -1 : (int(texelFetch(u_marks, ivec2(placeOf(place) + u_atlasAt[part]) / 2, 0).r * 255.0 + 0.5) & 127) - 1; // the highest bit tells of what is round it
  if (marked < 0 || marked >= ${MOST_LIT} || u_ramps[${RAMP} * marked + 2].z == 0.0) return tone;
  return mix(tone, u_ramps[${RAMP} * marked + 1].rgb, tells * (1.0 - smoothstep(0.1, 0.2, unlike(color, light, marked, false))));
}
/** What is there with so much of its lightness, in its own darker colour; nowhere deeper than its deepest fold. */
vec3 shaded(vec3 color, uint here, float keeps, ivec2 at) {
  vec4 tone = u_tones[min(partOf(here), ${MOST_TONES - 1})];
  vec3 deep = color * pow(vec3(keeps), tone.rgb);
  float was = dot(color, LIGHTNESS);
  if (keeps < 1.0 && u_rampOf[min(partOf(here), ${MOST_TONES - 1})] >= 0) {
    // As dark as ever; only the colour is that of what is there.
    vec3 there = color * pow(vec3(keeps), toneThere(color, here, at));
    deep = there * (dot(deep, LIGHTNESS) / max(0.001, dot(there, LIGHTNESS)));
  }
  return deep * max(1.0, min(was, tone.w) / max(0.001, dot(deep, LIGHTNESS)));
}
`

/** What one finger throws on the next, and on the palm: the same shade, less the further off. */
const HAND_CAST = /* glsl */`uniform vec3 u_handShade[2]; // a hand's skin in shade, left and right
uniform vec2 u_handUnit;   // samples to a unit of each hand
vec3 inCast(vec3 color, ivec2 at, uint here) {
  bool left = is(partOf(here), ${TRAIT.onLeft}u);
  float raised = left ? u_carriedOff.x : u_carriedOff.y;
  if (raised <= 0.0) return color;
  float unit = left ? u_handUnit.x : u_handUnit.y, deep = 0.0;
  for (int i = 1; i <= 7; i++) {
    float far = float(i) * 1.5;
    ivec2 from = at + ivec2(round(vec2(-0.55, -0.83) * far * unit));
    if (any(lessThan(from, ivec2(0)))) break;
    uint tag = texelFetch(u_tags, from, 0).r;
    if (!is(partOf(tag), ${TRAIT.hand}u) || is(partOf(tag), ${TRAIT.onLeft}u) != left) continue;
    float over = depthOf(tag) - depthOf(here);
    // What throws it there stands over it by as much as it is off; and no more than a finger or two.
    // On skin that goes on into what throws it there is none: on the back of the hand, and beside it on the root of the thumb.
    float on = onHandsBack(here) || onHandsBack(tag) && fingerOf(here) == 0 ? 0.0 : onHandsBack(tag) ? 0.7 * apartOf(here) : 1.0;
    deep = max(deep, on * clamp((over - 3.0 - 0.8 * far) / 5.0, 0.0, 1.0) * (1.0 - smoothstep(38.0, 55.0, over)) * (1.0 - 0.6 * far / 11.0));
  }
  if (deep == 0.0) return color;
  vec3 there = u_handShade[left ? 0 : 1];
  return mix(color, min(color, there), 0.8 * deep * raised);
}
`

/** Brings the samples down to the canvas: the lines inked, a little shade beside what lies on skin, cloth or bands. */
function finishing(lit: boolean, hands = false): string {
  return `${HEAD}${hands ? FINGERS_TAG : TAG}${lit ? PLACE : ''}${TRAITS}${/* glsl */`
uniform sampler2D u_colors;
uniform sampler2D u_lines;
uniform sampler2D u_squares;  // where there are any lines
uniform usampler2D u_tags;
uniform int u_samples;   // to a pixel, each way
uniform int u_pen;       // half a line's width, in samples
uniform vec2 u_carriedOff; // how far each arm is from hanging as drawn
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
  // What lies on a leg goes with it, and its shade there is in the drawing.
  if (is(partOf(tag), ${TRAIT.onLeg}u) && kind == ${KIND.skin}) return 0.0;
  // The hand that grows out of an arm throws none on it.
  if (k == ${KIND.hand} && kind == ${KIND.skin} && (is(partOf(here), ${TRAIT.onLeft}u) && is(partOf(tag), ${TRAIT.onLeft}u) || is(partOf(here), ${TRAIT.onRight}u) && is(partOf(tag), ${TRAIT.onRight}u))) return 0.0;
  float gap = depthOf(tag) - depthOf(here);
  if (gap <= (kind == ${KIND.band} || kind == ${KIND.looseBand} ? 14.0 : 3.0) || gap >= 90.0) return 0.0;
  // Cloth on cloth has its shade in the drawing already; only what an arm has carried elsewhere throws one there.
  bool cloths = (k == ${KIND.cloth} || k == ${KIND.garment}) && (kind == ${KIND.cloth} || kind == ${KIND.garment});
  if (!cloths) return 1.0;
${lit ? LIT_SHADE : `  return is(partOf(tag), ${TRAIT.onLeft}u) ? u_carriedOff.x : is(partOf(tag), ${TRAIT.onRight}u) ? u_carriedOff.y : 0.0;
}
`}${hands ? HAND_CAST : ''}uniform int u_cuff;        // how far down a hanging hand its sleeve's shade reaches, in samples
/** A hanging hand lies in the shade of its own cuff, a band as deep as one is drawn. */
float cuffShade(ivec2 at, uint here) {
  bool left = is(partOf(here), ${TRAIT.onLeft}u);
  float hangs = 1.0 - (left ? u_carriedOff.x : is(partOf(here), ${TRAIT.onRight}u) ? u_carriedOff.y : 1.0);
  if (hangs <= 0.0) return 0.0;
  // Aslant as well as straight up, and past the hand's outline: beside it there is nothing right above, and it lies in the shade all the same.
  for (int d = 0; d < 5; d++) {
    int aside = (d + 1) / 2 * (d % 2 == 0 ? 1 : -1);
    for (int up = 1; up <= min(u_cuff, 64); up++) {
      ivec2 from = at + ivec2(int(round(float(up * aside) * 0.4)), -up);
      if (any(lessThan(from, ivec2(0))) || from.x >= textureSize(u_tags, 0).x) break;
      uint tag = texelFetch(u_tags, from, 0).r;
      // The far side of the cuff, seen behind the hand, throws none on it.
      if (partOf(tag) == partOf(here) || partOf(tag) == 0 || depthOf(tag) < depthOf(here) - 30.0) continue;
      int k = kindOf(tag);
      if ((k == ${KIND.cloth} || k == ${KIND.garment}) && is(partOf(tag), left ? ${TRAIT.onLeft}u : ${TRAIT.onRight}u)) return hangs;
      break;
    }
  }
  return 0.0;
}
uniform bool u_drawnInk;   // whether the drawing's own line is known
uniform vec3 u_clothTone;  // its colour as a share of what it goes round
uniform vec3 u_skinTone;
uniform vec4 u_pens;       // how wide it is round cloth and round skin, half as wide between fingers, and where the skin of a hand is, in samples
uniform int u_inward;      // how far from the edge the colour of what it goes round is looked for
/** What a line there goes round, near it. */
vec3 beside(ivec2 p, uint tag, ivec2 last) {
  vec4 sum = vec4(0.0);
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      ivec2 t = p + ivec2(x, y) * u_inward;
      if (any(lessThan(t, ivec2(0))) || any(greaterThan(t, last)) || partOf(texelFetch(u_tags, t, 0).r) != partOf(tag)) continue;
      sum += vec4(texelFetch(u_colors, t, 0).rgb, 1.0);
    }
  }
  return sum.rgb / max(1.0, sum.a);
}
uniform float u_onto;     // how much of its width a line round her clothes keeps on the next of them, 0 to 1: none as she was drawn, where each ends as it was cut
bool isCloth(uint tag) { return kindOf(tag) == ${KIND.garment} || kindOf(tag) == ${KIND.cloth}; }
/** Whether there is nothing at all beside a sample. */
bool outermost(ivec2 p, ivec2 last) {
  return p.x > 0 && partOf(texelFetch(u_tags, p - ivec2(1, 0), 0).r) == 0 || p.x < last.x && partOf(texelFetch(u_tags, p + ivec2(1, 0), 0).r) == 0
    || p.y > 0 && partOf(texelFetch(u_tags, p - ivec2(0, 1), 0).r) == 0 || p.y < last.y && partOf(texelFetch(u_tags, p + ivec2(0, 1), 0).r) == 0;
}
${lit ? `uniform vec4 u_seams[${MOST_SEAMS + MOST_EDGES}]; // the drawing's own lines between two garments, and those of the edges that show how thick they are: their colour, and how wide they are, in samples
${SEAM_OF}/** Of the line on a sample so much is one the drawing has there itself, and which of them, from 1 on. */
vec2 seamThere(ivec2 p) {
  vec3 line = texelFetch(u_lines, p, 0).rgb;
  float which = floor(line.b * 255.0 + 0.5);
  return vec2(which > 0.0 ? min(1.0, line.g / max(line.r, 0.004)) : 0.0, which);
}
/** That line's colour and width: one of an edge goes on by steps into the one between the two garments; and how far it has. */
vec4 seamInk(ivec2 p, float which, out float gone) {
  int seam = int(which) % ${EDGE_STEP};
  gone = seam > ${MOST_SEAMS} ? float(int(which) / ${EDGE_STEP}) / ${EDGE_STEPS}.0 : 1.0;
  int between = gone > 0.0 && gone < 1.0 ? seamOf(partOf(texelFetch(u_tags, p, 0).r), int(texelFetch(u_lines, p, 0).a * 255.0 + 0.5)) : 0;
  return between > 0 ? mix(u_seams[seam - 1], u_seams[between - 1], gone) : u_seams[seam - 1];
}
/** How wide the line on a sample is on what is at another; one the drawing has lies half on each of the two. */
float penThere(ivec2 p, bool own) {
  vec2 seam = seamThere(p);
  if (seam.x == 0.0) return own ? u_pens.x : 0.0;
  float gone;
  float pen = 0.5 * seamInk(p, seam.y, gone).w;
  return mix(own ? u_pens.x : 0.0, own ? pen : pen * gone, seam.x);
}
bool lapped(ivec2 p, uint here) { return int(texelFetch(u_lines, p, 0).a * 255.0 + 0.5) == partOf(here) && seamThere(p).x > 0.0; }
` : ''}/** As the drawing has its lines: within the outline (round all of her clothes, where only a hair of one is seen past another that touches it), so much deeper than what they go round, and nowhere lighter than what is there. */
vec4 drawnLine(ivec2 at, ivec2 last) {
  uint here = texelFetch(u_tags, at, 0).r;
  int least = 1 << 20;
  ivec2 from;
  for (int y = -u_pen; y <= u_pen; y++) {
    for (int x = -u_pen; x <= u_pen; x++) {
      ivec2 p = at + ivec2(x, y);
      int far = x * x + y * y;
      if (far >= least || any(lessThan(p, ivec2(0))) || any(greaterThan(p, last)) || texelFetch(u_lines, p, 0).r ${lit ? '< 0.006' : '== 0.0'}) continue;
      uint tag = texelFetch(u_tags, p, 0).r;
      int kind = kindOf(tag);
      float pen = kind == ${KIND.hand} ? u_pens.z${hands ? ' * mix(0.35, 1.0, texelFetch(u_lines, p, 0).r)' : ''} : kind == ${KIND.skin} ? is(partOf(tag), ${TRAIT.hand}u) ? u_pens.w : u_pens.y : ${lit ? 'penThere(p, partOf(tag) == partOf(here) || !lapped(p, here))' : 'u_pens.x'};
      if (float(far) > pen * pen + 0.3 || kind != ${KIND.hand} && partOf(tag) != partOf(here)${lit ? ' && !lapped(p, here)' : ''} && !(float(far) <= pen * pen * u_onto * u_onto && (isCloth(tag) || kind == ${KIND.band}) && isCloth(here) && abs(depthOf(tag) - depthOf(here)) < 45.0 && outermost(p, last))) continue;
      least = far;
      from = p;
    }
  }
  if (least == 1 << 20) return vec4(0.0);
  uint tag = texelFetch(u_tags, from, 0).r;
  int kind = kindOf(tag);
${hands ? `  // A finer line is a thinner one, not a paler: only at its very end it fades.
  if (kind == ${KIND.hand}) return vec4(min(beside(from, tag, last) * u_skinTone, partOf(tag) == partOf(here) ? texelFetch(u_colors, at, 0).rgb : vec3(1.0)), smoothstep(0.06, 0.3, texelFetch(u_lines, from, 0).r));
` : ''}  vec3 line = beside(from, tag, last) * (kind == ${KIND.hand} || kind == ${KIND.skin} ? u_skinTone : u_clothTone);
${lit ? '  vec2 seam = seamThere(from);\n  float gone;\n  if (seam.x > 0.0) line = mix(line, seamInk(from, seam.y, gone).rgb, seam.x);\n' : ''}  return vec4(partOf(tag) == partOf(here)${lit ? ' || lapped(from, here)' : ''} ? min(line, texelFetch(u_colors, at, 0).rgb) : line, texelFetch(u_lines, from, 0).r);
}
/** The colour of the line there is at a sample, and how deep it is; or none. */
vec4 inked(ivec2 at, ivec2 last) {
  float faint = 0.0;
  for (int y = -u_pen; y <= u_pen; y++) {
    for (int x = -u_pen; x <= u_pen; x++) {
      ivec2 p = at + ivec2(x, y);
      if (float(x * x + y * y) > float(u_pen * u_pen) + 0.3 || any(lessThan(p, ivec2(0))) || any(greaterThan(p, last))) continue;
      float line = texelFetch(u_lines, p, 0).r;
      if (line < 1.0) {
        faint = max(faint, line);
        continue;
      }
      if (u_neckInk.a == 0.0 || !is(partOf(texelFetch(u_tags, p, 0).r), ${TRAIT.body}u)) return vec4(INK, 1.0);
      return vec4(mix(u_neckInk.rgb, INK, smoothstep(0.9, 1.4, length(vec2(0.5, 1.0) * vec2(at.x - int(u_neck.x), max(0, at.y - int(u_neck.y)))) / u_neck.z)), 1.0);
    }
  }
  return vec4(INK, faint);
}
uniform int u_sliver;    // u_slitTo of the lines
/** Where next to nothing is seen between two garments that hang edge to edge: their colour in the shade between them, and how much of it, less the wider it is; or none. */
vec4 slit(ivec2 at, ivec2 last) {
  int reach = 2 * u_sliver + 1;
  vec4 seam = vec4(0.0);
  for (int way = 0; way < 2; way++) {
    ivec2 along = way == 0 ? ivec2(1, 0) : ivec2(0, 1);
    ivec2 ends[2] = ivec2[2](at, at);
    uint tags[2] = uint[2](0u, 0u);
    int wide = -1;
    for (int end = 0; end < 2; end++) {
      for (int i = 1; i <= reach && tags[end] == 0u; i++) {
        ends[end] = clamp(at + along * (end == 0 ? -i : i), ivec2(0), last);
        tags[end] = texelFetch(u_tags, ends[end], 0).r;
        wide++;
      }
    }
    float much = 1.0 - smoothstep(float(u_sliver), float(reach), float(wide));
    if (much <= seam.a || partOf(tags[0]) == partOf(tags[1])) continue;
    int a = kindOf(tags[0]), b = kindOf(tags[1]);
    if (tags[0] == 0u || tags[1] == 0u || a != ${KIND.garment} && a != ${KIND.cloth} || b != ${KIND.garment} && b != ${KIND.cloth}) continue;
    seam = vec4(0.5 * (beside(ends[0], tags[0], last) + beside(ends[1], tags[1], last)) * (u_drawnInk ? mix(vec3(1.0), u_clothTone, 0.5) : vec3(0.75)), much);
  }
  return seam;
}
uniform float u_thick[${MOST_TONES}]; // how thick each part is where it ends, in drawing pixels: 0 where that is not known; the first is the most of them
${lit ? /* glsl */`uniform float u_scale;  // samples to a drawing pixel
uniform usampler2D u_ends; // at each place of the drawing which two parts end nearest there, and how far off, in 16ths of a pixel (ends.ts)
/** How far from where its garment ends a sample is, in drawing pixels, on the cloth itself: far off for its inside and for what was not drawn. */
float endOff(ivec2 at, uint tag) {
  uint place = texelFetch(u_places, at, 0).r;
  if (place >= NOWHERE_DRAWN || towardOf(place) < 0.12) return 1e3;
  vec2 drawn = placeOf(place) - 0.5;
  ivec2 low = ivec2(floor(drawn)), most = textureSize(u_ends, 0) - 1;
  vec2 part = drawn - vec2(low);
  float sum = 0.0;
  for (int k = 0; k < 4; k++) {
    ivec2 step = ivec2(k & 1, k >> 1);
    uvec4 one = texelFetch(u_ends, clamp(low + step, ivec2(0), most), 0);
    float off = int(one.r) == partOf(tag) ? float(one.g) : int(one.b) == partOf(tag) ? float(one.a) : 255.0;
    vec2 share = mix(1.0 - part, part, vec2(step));
    sum += off / 16.0 * share.x * share.y;
  }
  return sum;
}
/** How thick a garment is where it ends, as seen from before it: its edge is turned in there and stands up round (x lighter, y in the groove behind it), and it throws a shade on what it lies on (z). */
vec3 thickness(ivec2 at, ivec2 last) {
  uint here = texelFetch(u_tags, at, 0).r;
  if (partOf(here) == 0) return vec3(0.0);
  float own = isCloth(here) ? u_thick[min(partOf(here), ${MOST_TONES - 1})] : 0.0;
  float u = own > 0.0 ? endOff(at, here) / own : 9.0;
  float shade = 0.0, most = u_thick[0] * u_scale;
  for (int w = 0; w < 16; w++) {
    float turn = float(w) * 0.3926991;
    vec2 way = vec2(cos(turn), sin(turn));
    // The light comes from above and a little from the left: under an edge and to the right of it the shade is wider.
    float leans = 2.0 * (0.72 - 0.28 * dot(way, vec2(0.45, 0.89)));
    for (int i = 1; i <= 12; i++) {
      float far = float(i) / 12.0 * 2.0 * most;
      ivec2 p = at + ivec2(round(way * far));
      if (any(lessThan(p, ivec2(0))) || any(greaterThan(p, last))) break;
      uint tag = texelFetch(u_tags, p, 0).r;
      if (partOf(tag) == partOf(here)) continue;
      float thick = isCloth(tag) ? u_thick[min(partOf(tag), ${MOST_TONES - 1})] : 0.0;
      if (thick > 0.0 && depthOf(tag) > depthOf(here)) {
        // Only what truly ends there throws it, not what another garment lies over.
        float ends = 1.0 - smoothstep(2.0, 4.0, endOff(p, tag) - 2.0 * most / 12.0 / u_scale);
        shade = max(shade, ends * (1.0 - far / (leans * thick * u_scale)));
      }
      break;
    }
  }
  return vec3(smoothstep(0.05, 0.40, u) * (1.0 - smoothstep(0.45, 0.85, u)), smoothstep(0.70, 0.95, u) * (1.0 - smoothstep(1.0, 1.35, u)), smoothstep(0.0, 1.0, shade));
}
` : 'vec3 thickness(ivec2 at, ivec2 last) { return vec3(0.0); }'}
/** Whether any of a pixel's samples can have a line on it. */
bool lined(ivec2 first, ivec2 last) {
  ivec2 from = max(first - u_pen, 0) / ${SQUARE};
  ivec2 to = min(first + u_samples - 1 + u_pen, last) / ${SQUARE};
  for (int y = from.y; y <= to.y; y++) {
    for (int x = from.x; x <= to.x; x++) {
      if (texelFetch(u_squares, ivec2(x, y), 0).r > 0.0) return true;
    }
  }
  return false;
}
void main() {
  ivec2 last = textureSize(u_tags, 0) - 1;
  ivec2 pixel = ivec2(gl_FragCoord.xy);
  pixel.y = (last.y + 1) / u_samples - 1 - pixel.y;
  bool near = lined(pixel * u_samples, last);
  ivec2 middle = min(pixel * u_samples + u_samples / 2, last);
  vec3 thick = u_thick[0] > 0.0 ? thickness(middle, last) : vec3(0.0);
  int thickPart = partOf(texelFetch(u_tags, middle, 0).r);
  vec4 sum = vec4(0.0);${lit ? `
  int shadedPart = 0;
  float keeps = 1.0;
  bool shades = texelFetch(u_near, pixel * u_samples / ${BROAD_SQUARE}, 0).r > 0.0;` : ''}
  for (int y = 0; y < u_samples; y++) {
    for (int x = 0; x < u_samples; x++) {
      ivec2 at = pixel * u_samples + ivec2(x, y);
      vec4 line = !near ? vec4(0.0) : u_drawnInk ? drawnLine(at, last) : inked(at, last);
      uint here = texelFetch(u_tags, at, 0).r;
      if (near && u_sliver > 0 && partOf(here) == 0 && line.a == 0.0) line = slit(at, last);
      if (line.a == 1.0) {
        sum += line;
        continue;
      }
      // Colours are premultiplied; one of a head's soft edges may be over nothing.
      vec4 color = texelFetch(u_colors, at, 0);
      int kind = kindOf(here);
      if (partOf(here) != 0 && (kind <= ${KIND.band} || kind == ${KIND.looseBand})) {
        color.rgb *= 1.0 - SHADE * (shadeFrom(at, u_shade.xy, here, kind) + shadeFrom(at, u_shade.zw, here, kind));
      }
${lit ? `      if (shades && isGarment(here)) {
        if (partOf(here) != shadedPart) keeps = laidShade(pixel, here);
        shadedPart = partOf(here);
        color.rgb = shaded(color.rgb, here, keeps, at);
      }
` : ''}      if (partOf(here) == thickPart && partOf(here) != 0) {
        color.rgb = mix(color.rgb, vec3(color.a), 0.38 * thick.x);
        color.rgb *= mix(vec3(1.0), vec3(0.80, 0.74, 0.86), thick.y);
        color.rgb *= mix(vec3(1.0), kind == ${KIND.skin} || kind == ${KIND.hand} ? vec3(0.93, 0.78, 0.80) : vec3(0.76, 0.72, 0.85), 0.85 * thick.z);
      }
      if (kind == ${KIND.hand}) color.rgb *= mix(vec3(1.0), vec3(0.95, 0.82, 0.83), cuffShade(at, here));
${hands ? `      if (kind == ${KIND.hand}) color.rgb = inCast(color.rgb, at, here);
` : ''}      sum += line.a > 0.0 ? mix(color, vec4(line.rgb, 1.0), line.a) : color;
    }
  }
  o_color = sum / float(u_samples * u_samples);
}
`}`
}

export const finishFragment = finishing(false)
/** The same two with hands painted by their shape. */
export const handFinishFragment = finishing(false, true)
export const litHandFinishFragment = finishing(true, true)
export const litFinishFragment = finishing(true)
