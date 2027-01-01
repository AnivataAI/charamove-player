# The vNext figure package, version 1

A second kind of figure, in development beside the one in [format.md](format.md): the figure as thin layered surfaces
(skin, garments, sleeves, bands, hair) on one shared skeleton, with one modelled hand that every figure shares. The
two kinds have nothing in common: neither player reads the other's packages, and the packages of format.md are not
affected by anything here. A figure of this kind may be given the head of one of those, though (§6).

`src/vnext/format.ts` is the reference for the fields, `src/vnext/` the player, `scripts/vnext-pack.ts` the tool that
writes packages. Names and shapes may change until the kind is released; a change that an older player would misread
raises `version`.

## 1. Files

A figure is a folder:

| File | Holds |
|---|---|
| `figure.json` | the manifest (§3) |
| `geometry.bin` | every vertex and index (§2) |
| `atlas.png` or `.webp` | every picture, straight (not premultiplied) alpha, with the colours under clear texels kept |
| `blood.png` or `.webp` | optional: what changes with blood on, straight alpha, of the atlas's size and laid out as it is, clear where nothing changes; the colour under a clear texel does not matter |

The hand is a folder of its own, one for all figures: `hand.json` (§4), `geometry.bin`, and its two pictures. It is in
this repository as [assets/vnext-hand](../assets/vnext-hand), and is not part of the npm package. The
manifest names the other files. They lie beside it: a name is letters, digits, `_`, `-` and `.`, and does not start with
`-` or `.`; anything else, a path or an address, is refused.

`readVnextManifest` and `readVnextHandManifest` check a manifest before anything is loaded and throw a
`VnextPackageError` that names the field. No measurement may be beyond a million
either way (offsets and lengths in the geometry file may).

## 2. Geometry

`geometry.bin` is runs of unsigned 16-bit numbers, least significant byte first. An **accessor** says where a run is:

| Field | Meaning |
|---|---|
| `at` | where it starts, in bytes; even |
| `count` | how many entries |
| `size` | numbers to an entry |
| `type` | `u16`: spread evenly over a range, the value being `min + n / 65535 × (max − min)`. `index16`: a vertex's number, as it is |
| `min`, `max` | for `u16`: the range, one number for each of an entry's `size`, no `min` above its `max` |

A surface has at most 65 536 vertices, and the hand too. More is refused.

### Spaces

- **Drawing**: pixels of the drawing the figure was made from, y down.
- **Figure**: the same unit, x to the right, y **up** and 0 at the drawing's top (so a figure's y is negative), z toward
  the viewer. Something at depth z shows larger by `distance / (distance − z)` about `center`; its figure x is its
  drawing x plus `offsetX`.
- **Shared arm**: one arm for every figure, the wrist at the origin, the elbow at (5, −429, 0) and the shoulder 500
  further up; the fingertips reach to about 310. z is away from the viewer. `arms[i].scale` and `shoulder` set it on the
  figure. The arm on the picture's right is the same, mirrored.

## 3. `figure.json`

| Field | Meaning |
|---|---|
| `format` | `"charamove-vnext"` |
| `version` | `1` |
| `drawing.height` | the drawing's height, at most 16 384; on a figure with legs that of the drawing the trunk was measured in, whose lower edge may be above the feet |
| `drawing.offsetX` | added to a drawing x to give a figure x |
| `drawing.center` | the point the viewer looks at: figure x, drawing y |
| `drawing.distance` | how far away the viewer is: at least the drawing's height. Nothing on the trunk or head may be deeper than half of it. `vnext-pack` writes 2800, the pipeline's own, and so packs drawings up to that height |
| `landmarks` | drawing y of the `chin`, `collar`, `shoulder`, `armpit` and `waist`, each below the one before |
| `outline.trunk`, `outline.lower` | at least two rows `[y, left, right, depth]` each, in the drawing, every y below the one before: how wide and how deep the trunk is, and what is worn below the waist. Loose ends rest against it |
| `arms` | two (§3.1), the picture's left first |
| `legs` | what a figure drawn down to its feet has besides (§3.3); absent on one that ends below the waist |
| `geometry` | `file`, and its length in `bytes` |
| `atlas` | `file`, `width`, `height` |
| `blood` | the same, with the atlas's width and height; or absent |
| `parts` | the surfaces (§3.2), at most 254; the order does not matter |

### 3.1 An arm

The second arm's drawing coordinates are mirrored onto the first's side.

| Field | Meaning |
|---|---|
| `shoulder` | the shoulder in figure space |
| `elbow`, `wrist` | in the drawing, the elbow below the shoulder and the wrist below the elbow |
| `scale` | figure units to a unit of the shared arm, above 0 |
| `width` | the upper arm's width, above 0 |
| `opening` | at least two points `[x, y]` in the drawing, from the shoulder's top to the armpit: the line where the arm leaves the trunk. A surface on the arm stays still on it and goes wholly with the arm about an arm's width away |
| `hang` | how far round the hanging hand is turned, degrees |
| `lean` | how the hanging wrist is bent, degrees: forward, sideways |
| `hand.length`, `hand.breadth`, `hand.wrist` | the shared hand's size on this figure: along, across, and across at the wrist |
| `hand.thin` | optional: how thick its fingers are, of the shared hand's |
| `hand.reach` | optional: how long the fingers and the thumb are, of the shared hand's |
| `hand.hanging` | optional: the hand's size as it was drawn hanging, where that is another: `length`, `wrist`, `breadth`, `reach`, `thin` as above, and `out`, how far down out of the sleeve it hangs |
| `hand.paint` | optional, on both hands or neither: her skin in the `light`, in the `shade` and where it is flushed (`flush`), 0…255. The hand is then painted by its own shape and not from the shared hand's pictures |
| `curl` | optional: how the hanging hand's fingers lie, five as in a pose |
| `hand.tone`, `hand.wristTone` | the skin's colour on the hand and where it meets the forearm, 0…255 |

### 3.2 A part

| Field | On | Meaning |
|---|---|---|
| `name` | all | for people and messages only: the player never decides by it |
| `role` | all | what it goes with, below |
| `material` | all | `skin`, `cloth`, `band`, `garment`, `ornament`, `head`, `hand` or `lock`: which edges get a line, which cast a little shade on what is behind, how strongly light tells |
| `side` | on an arm, a leg or a foot, and a strand held by an arm | 0 the picture's left, 1 its right; refused on any other part |
| `bias` | all | how far in front of where it lies it is drawn, so that layers that touch keep their order; an `ornament` is held before the head by itself, and its bias is not read |
| `positions` | all but `hand`, `palm` | accessor, 3 to a vertex: figure space on the trunk and head, the shared arm's space on an arm, between y −2048 and 1024; on a strand, across from its middle, 0, and depth |
| `handVertices` | `palm` | accessor, 1 to a vertex: which of the shared hand's vertices it is |
| `drawn` | all but `hand` | accessor, 3 to a vertex: drawing x and y, and 0 on the front to 1 on the back; on an `ornament` §3.4 |
| `triangles` | all but `hand` | accessor, 3 to a triangle |
| `picture` | all but `hand` | what is painted on it: `x`, `y`, `w`, `h`, where it lies in the drawing, and `u`, `v`, where its corner is in the atlas; one texel is one drawing pixel, but on an `ornament` that says otherwise (`fine`) |
| `plain` | optional | the same without the lines that belong to a hanging arm; shown as the arm lifts |
| `back` | optional | what is seen from behind; on a `skirt` its lining |
| `aroundBack` | `trunk`, optional, with a `back` | accessor, 2 to a vertex: how its back goes on round to the front as she turns: the drawing x of `back` the vertex is painted at then, and how much, 0 for what keeps to its front |
| `behind` | `skirt`, `leg`, `foot`, optional | its far side from without. Missing, the front is carried round |
| `flanks` | `skirt` with `behind`, optional | where in `behind` its sides are laid out flat: at the drawing x `left` and `right` lies what is `until` radians (above π/2, at most π) round from the middle of the front, and what is nearer to that lies further out, `radian` pixels to a radian |
| `once` | on any of the legs with a `plain`, optional | true: `plain` is what goes round its sides and back laid out flat, about the middle of the back, half its ring's width to a radian |
| `ring` | `arm`, `sleeve`; optional on others | vertices to a ring, at least 3, for a surface built of rings round an arm, at most 1024 of them, one after another from the shoulder down. A ring's vertices all have one y and are evenly spaced round the arm, the first at its +x side, a quarter on the one nearest the viewer (−z), then −x, then the far side. As the arm lifts, a worn ring's far side is painted from its near side; the arm's own skin has its `back` for that. Everything of the legs has it, §3.3 |
| `raised` | `sleeve`, optional | for one that is cloth all the way round, what it shows once its arm is raised, below; it must have a `back` too, which is then read past where `picture` shows |
| `covered` | `arm`, optional | accessor, 2 to a column of the drawing from x 0 on, at most 4096: from which drawing y to which a sleeve covers it. Raised, it is kept behind the cloth there |
| `open`, `gaps`, `hem`, `hemEven` | `skirt`, and `gaps` on any of the legs | §3.3 |
| `frontOnly` | optional | only its front is drawn |
| `split` | optional | drawing x that parts the picture between the arms: each half shows `plain` as its own arm lifts |
| `neck` | optional, on the `body` | at least two rows `[y, left, right]` in the drawing, every y below the one before: where the neck's own colour is. What the drawing has beside it is outline and hair, so as the body or the head turns its sides are painted from within, down to the last row; as a painted head nods, only down to a little below the first |
| `marked` | optional | places in its picture with an alpha of 225 lie on top of what an arm carries |
| `from` | `charm`, optional | `foot` or `leg`: it hangs from that of its `side`, and not from the trunk |
| `pin` | `charm` | the point it swings from, figure space |
| `ornament` | `ornament` | what is worn on the head, §3.4 |
| `strand` | `strand` | `rows`, `columns`: how its vertices lie, row after row; `line`: its middle as drawn, `[x, y, depth]` a row, at least 4; `from`: what holds it, `trunk`, `head` or `arm` |

A hanging sleeve hides its own back and inside. For a raised arm `raised` has:

| Field | Meaning |
|---|---|
| `picture` | the cloth of the front, down to its own edge; `back` is that of the back, down to the back's. Clear past the edge, and none outside of the picture |
| `lining` | the colour of the inside, 0…255; absent, the inside is drawn like the outside |
| `around` | optional: all of it as one cloth, unrolled: across, once round from the ring's first vertex on, with 2 texels more on either side; down, evenly from its first ring to its last |
| `edges` | accessor, 2 to a column of the drawing from x 0 on, at most 4096: the drawing y of the front's lower edge and of the back's |

Blood shows on the raised cloth where the hanging sleeve is stained. Without `raised` a sleeve is drawn from `picture` and `plain` however the arm is held.

Roles: `body` (skin of trunk and neck), `trunk` (worn on it), `head`, `backHair`, `arm` (its skin; every figure has
one a side), `band` (close round an arm), `sleeve`, `cape` (over the shoulder, following the arm later), `hand` (the
shared one), `palm` (wound round the hand), `held` (stiff, held in the hand, in the hand's own space), `strand` (a loose end or a lock of hair, simulated), `charm` (a stiff
ornament that swings), `ornament` (worn on the head, §3.4); and of the legs `leg`, `foot`, `onLeg`, `onFoot`, `pelvis`, `skirt` (§3.3).

**A package shows the figure dressed.** The format has no switch that takes a garment or a band off, and the player
offers none: what lies under a garment is only as finished as the layer over it needs. A maker keeps the pictures of
covered skin plain, or keeps the garment on them.

### 3.3 Legs

`legs` says how the legs were drawn, in drawing pixels, standing at depth 0:

| Field | Meaning |
|---|---|
| `height` | the height of the whole drawing, feet and all, at most 16 384 |
| `waist`, `crotch` | drawing y, the one above the other |
| `trousers` | whether the pelvis and both legs are one pair of trousers: one cloth, with no line and no jump in its light where they meet or at the waist |
| `bones` | two legs, the picture's left first: `hip`, `knee`, `ankle` as `[x, y]`, each below the one before; `widths`, half the leg's width at those three; `thigh`, 3 to 64 of those, evenly spaced from the hip to the knee |

Parts with these roles belong to them, and only a figure with `legs` has any:

| Role | What it is |
|---|---|
| `leg` | a leg, bare or in its trousers; exactly one a side. It is bent on a curve at the knee |
| `foot` | a foot or shoe; goes wherever the pose puts the foot |
| `onLeg`, `onFoot` | lies on one of those and goes along: a bow, a belt's end, the lining of a trouser leg |
| `pelvis` | what is seen between the legs and under the skirt; goes with the hips |
| `skirt` | hangs from the waist and lies on the legs, simulated; at most one, of at most 24 576 vertices. What is worn over it with the material `garment` goes where it goes, below the waist; the vertices of all such times the skirt's are at most 2³⁰ |

All of them are built of rings, `ring` vertices each, an even number, from the top down. The first vertex is at the ring's +x
side, a quarter on the one nearest the viewer (+z), then −x, then the far side. Their positions are in figure space, but
seen through a lens that gives up its perspective in height from the waist to a quarter of the way from waist to crotch
below the crotch; so are the positions of the parts above that reach down there. `src/vnext/lens.ts` has both ways of it.
Without it a sole, seen from the height of the chest, would lie lower than it was drawn.

As a leg turns, its sides are painted from its front, out of `plain` if it has one. Their pictures therefore hold more
than the drawing shows, and are not to be cut down to it. On a `skirt`, which must have a `plain`:

| Field | Meaning |
|---|---|
| `hem` | accessor, a `u16` for each column of `plain`: the drawing y of the lower edge there. Its sides keep to it, and are not made longer than the cloth is |
| `hemEven` | how far the hem's heights may differ and still be one line that the folds run down to; absent where it hangs in points |
| `open` | it is open: its far side shows only where `plain` has cloth |
| `gaps` | the drawing shows gaps between its folds, which close as it turns |

### 3.4 What is worn on the head

A pin, glasses, a ring round the hair, a drop from an ear: a part with the role `ornament`, a closed surface in figure
space as it was drawn. It is taken along by the head as one stiff piece, by where its seat goes.

> **A scene of glasses packed again may look different.** `vnext-pack figure` writes `armRests` for every scene whose
> glasses have an `ear` in `arms`, also for one made before there was such a field. With the head turned, raised or
> bowed, those glasses are then drawn otherwise than from the package made before: their arms run to the ears and
> their rims do not lean. Straight on nothing changes. A package that was made before, and is not packed again, is drawn as it was;
> to keep that for one packed anew, leave `ear` out of both its `arms`. Pack its head again as well: `rests` (§6) is
> made there, and without it only the rims change.

`ornament` has:

| Field | Meaning |
|---|---|
| `key` | what a painted head calls it (§6). Parts with one key are one ornament, on one seat |
| `seat` | `at`: the point of the head's surface it is fixed at; `out` and `up`: the way out of the head there and the way up along it, unit vectors square to each other. All in figure space |
| `from` | optional: the key of the ornament it hangs from. It has the same seat, and goes where that one is taken if the head holds that one too |
| `onBackHair` | optional: it goes with the hair behind the head |
| `onEar` | optional, `true` for one worn on an ear. `vnext-pack head` has a painted head hold it by that ear then (§6); the player reads it there alone |
| `goesRound` | optional, `true` for one that goes all the way round the head, as a circlet does; not with `swing`. `up` is the way along the middle it goes round, whose place is halfway between its ends to every side. However the head is turned, the half on the viewer's side of that lies before the head, and the other half behind the whole figure, seen only where it stands out past that. So does all else with its key, and what hangs `from` it, that as a whole by the side its pin is on. Without it all of an ornament lies where its own depth has it, as does one that a painted head holds `behind` the figure (§6) |
| `box` | where it is in the drawing: left, top, right, bottom |
| `fine` | texels of its picture to a drawing pixel. The picture's `x` and `y` are drawing pixels all the same, its `w` and `h` texels |
| `ownPicture` | optional, `true` for one whose picture is not cut from the drawing but made for its surface: `drawn` and `sides` tell places in the picture then, and only `box` tells where it is in the drawing |
| `armFronts` | optional, of glasses: two numbers from 0 to 1, for the arm on the picture's left and the one on its right. So much of the arm, from its hinge on and by how far back it goes, lies before the hair on a painted head. 0 for none; without the field it is none of either |
| `armsUnder` | optional, of glasses: two, for the arm on the picture's left and the one on its right, each the names of those layers of a painted head's hair that this arm goes under, before all the rest of it, once the head is turned to show it; an empty list for one before all of the hair, `null` for one that goes as without the field. `vnext-pack head` takes it into the head's package (§6); the player reads it there alone |
| `armTips` | optional, of glasses whose arm was painted once more where it comes out of the hair, on the ear: two, for the arm on the picture's left and the one on its right, each `null` or a picture of the ear without that, as `picture` is told and with `fine` texels to a drawing pixel, as opaque as it is to go over what was painted. `vnext-pack head` lays it on the head's ears (§6); the player reads it there alone |
| `nods` | optional, of glasses: two angles from 0 to 1 radian, how far they are nodded with a painted head all the way up, and all the way down; between those as much of it as the head is nodded then, and what hangs from them with them. It counts where that head holds them by both eyes (`by`, §6); else, and without the field, they are nodded as far as the head |
| `armRests` | optional, of glasses: two, for the arm on the picture's left and the one on its right, each `null` or `[x, y, z]`, where the middle of that arm lies on the ear: `x` and `y` in pixels of the drawing, where it is seen there, as `box` is told, and `z` its depth in the figure's own space, as `seat.at` is. It is where the arm meets the ear and before its bend goes down behind that, so further back than its hinge. `null` for an arm that is not there or has no ear to lie on: that one goes on back as the lenses do. On a painted head that holds them by both eyes (`by`, §6) each arm runs straight from its hinge to where the head has taken that place of the ear, and the rims stand as upright as the head does; without the field neither is so, `[null, null]` has the rims so alone. Of glasses in several parts each that has an arm tells it: one that does not goes as one stiff piece |
| `turned` | optional, with `ownPicture`, for a painted head: a number above 0, less than that picture is high. So many pixels further down that picture has it once more, as it looks with the head turned aside, and nothing of that is above; it goes over into that from 0 to 10.3° of the head's turn to either side |
| `window` | optional, a picture cut from the drawing, as fine as `picture` or with `windowFine` texels to a drawing pixel: opaque where hair leaves it to be seen, for one half hidden in hair that is in no layer of its own. It stays on the head while the ornament swings |
| `swing` | for one that hangs, below |
| `sides` | with `swing`, accessor, 2 to a vertex: the drawing x its colour is taken from once it is turned, further in than the edge it was drawn with, and how far it goes over to that, 0 to 1 |

One that hangs is a chain of stiff pieces. The third number of `drawn` is a vertex's piece, counted from the top, and
between two pieces how far it is on the way to the next. `swing` has:

| Field | Meaning |
|---|---|
| `joints` | the pin, and the end of each piece: figure space, 2 to 32 |
| `masses`, `radii` | of each piece: only how the masses are to one another tells; how far a piece keeps off what it must not go into |
| `metre` | units to a metre, which is how fast it swings |
| `solids` | at most 16 bodies it stays out of, and over a figure's ornaments joints times one more than solids no more than 1024 in all, below |
| `lies` | optional, for one that lies on hair: for each joint a point `at` of the hair under it and the way `out` there. It goes no further into the hair than it was drawn |
| `round` | optional, a truth value to a piece: whether it is alike all round. The drawing shows one side of it, and it turns with the head by no more than 24° |

A solid is a rounded body, `on` the `head` or the `trunk`, `at` its middle, `radii` its half widths; or it is the outline
of the neck, shoulders and chest with what is worn on them, along which what touches it slides off:

| Field | Meaning |
|---|---|
| `on`, `at` | `"trunk"`, and the point the rest is told from |
| `top`, `step` | how far above `at` the first row is, and how much lower each further one |
| `rows` | at least 2 of four numbers: the middle, half the width, how far it goes to the front and to the back. Across a row it is \|x\|^2.3 + z² = 1 |
| `gaps` | for each piece how far its middle and its lower end stay off: as far as it is thick, or as near as it was drawn |

It hangs down whatever the head does, is turned with the head round its own length, and swings no further than 43° from
plumb. Its picture's edges are soft; no line is drawn round it.

### 3.5 What her clothes are made of (on trial)

All of this may still change. Some of it counts in any package, and some only in one with `garmentsOnTrial: true`; the
last column says which. Lengths are drawing pixels where nothing else is said.

| Field | Meaning | Counts |
|---|---|---|
| `garments` | `id`, `fabric` and `make` of each garment. A `fabric` is one of those in `src/vnext/fabric.ts`, by its measured weight, thickness and stiffness; `make` is `single`, `double` or `pleated` | on trial |
| `edges` | where garments end, below | with `drawing.pixelsPerMm` |
| `hems` | how far down each garment on the trunk that opens in front is painted, by its part's name: `ring`, the vertices to a ring of its mesh; `hem`, for each column of those the figure y (up) its picture ends at; `open`, a list of `[column, from, to]` where there is none of it between. Its panels hang as cloth only with this | with the player's `cloth` |
| `drawing.pixelsPerMm` | how large she is drawn | always |
| `drawing.ink` | the line the drawing has round `cloth` and `skin`: `tone`, its colour as a share of what it goes round, and `width` | always |
| `light` | how the drawing is lit, below | on trial |

An entry of `edges` has the `part` it is an edge of and its `kind` (`hem`, `front` or `cuff`); the `line` along it in the
drawing, 2 to 512 places; `far`, for each place 1 if it is on the part's back, else 0; `closed`, whether the last place
goes on into the first; `inward`, on which side of the way along it the cloth is: 1 on the right as the drawing lies, −1
on the left, and on the back the other way about; the `color` of the cloth there, one `#rrggbb` or one for each place, and
optionally `lineColor`; its `fabric`; and its `make`, which is how it is finished: `single`, `folded`, `rib_folded`,
`rolled`, `faced` or `placket`. A garment is seen to be as thick there as that cloth is, and casts a shade on what is
under it.

`light` has `from`, the direction the light comes from, a unit long in figure space. `garments`, `marks` and `of` are told together or not at all:

| Field | Meaning |
|---|---|
| `garments` | at most 16, each with an `id`; a `kind`, one of those in `src/vnext/lit.ts`; `base`, how light its middle tone is, 0…1; `dark` and `light`, how far it goes in shade and in light, of that; `least` and `most`, how far at the most; `tone`, how red, green and blue go down with it; and optionally `deepest` and `color`. These are not the `garments` above |
| `marks` | a picture half as fine as the atlas, `file`, `width`, `height`: of which of them each place is, 0 for none, else its number from 1 on, and 255 on skin |
| `of` | by the parts' names, the ids of the garments each is of, the one that most of it is first |
| `shape` | optional, a picture a quarter as fine as the atlas: which way each small piece leans, across in red and up in green |
| `seams` | optional, at most 16: a line the drawing has `between` two parts, by their names; its `color`, 0…1, and `width`; which of the two it is `on`, and how far `inside` its edge |

On a card that can be told too little, a figure is lit by `from` alone.

And on a part:

| Field | On | Meaning | Counts |
|---|---|---|---|
| `garment` | what is worn | the `id` of the garment it is a piece of; a coat and its sleeves are one | on trial |
| `coat` | `trunk` | the one the sleeves come out of; needed once more than one part on the trunk is a garment | always |
| `hang` | `trunk`, `charm` | one or a list: the part (or `body`) it is sewn `to`, the line it is sewn `at`, the line it is `free` at, what it lies `over`, which way is `down`, and its `layer`: what has less lies under it. A place is `[x, y]` as drawn, and with a third number 1 on the back | `charm` always, `trunk` on trial |
| `sewn` | what is worn | what else it is sewn `to`; with `one`, it is one cloth with that | always |
| `lining` | `trunk` | the colour of the inside of a garment that opens in front | always |
| `lively` | `charm` | how many times further than a real one so small it swings, 1 to 20 | always |

**Cloth is the page's to ask for**: `new VnextPlayer(canvas, figure, hand, { cloth: true })`. Without, clothes go with the
body as they always did, whatever the package tells.

A garment, a `fabric` or a `make` this player does not know leaves that part to go as before; `unreadGarments()` tells
which those are, and loading such a figure says so once. A part that is not there, named in `hang`, `edges`, `hems` or
`light`, has the whole package refused. How much of what the body does her clothes feel (`LIVELY` in
`src/vnext/fabric.ts`) is one number for every figure and a matter of taste.

## 4. `hand.json`

| Field | Meaning |
|---|---|
| `format`, `version` | `"charamove-vnext-hand"`, `1` |
| `joints` | five fingers, index to little and then the thumb: four points each, knuckle to tip, shared arm's space |
| `geometry` | `file`, and its length in `bytes` |
| `tone` | the middle colour of the painted skin; a figure's own tone takes its place |
| `positions` | accessor, 3 to a vertex, shared arm's space, y as on an arm |
| `weights` | accessor, 20 to a vertex: how far it goes with each finger, then with each finger's three joints |
| `painted` | accessor, 3 to a vertex: across and down the pictures (0…1), and how far it faces the viewer (−1…1) |
| `triangles` | accessor, 3 to a triangle |
| `front`, `back` | the two pictures' files |

A `palm` numbers the vertices of the hand it was made on, so a figure and a hand are packed from the same source.
A new hand in `assets/vnext-hand` means packing the figures again.

## 5. Playing one

How a page or a film uses the player, in Chinese: [vnext-guide.md](vnext-guide.md).

```ts
import { loadVnextFigure, loadVnextHand, VnextPlayer } from './src/vnext/index'

const [figure, hand] = await Promise.all([loadVnextFigure('/f/figure.json'), loadVnextHand('/hand/hand.json')])
const player = new VnextPlayer(canvas, figure, hand)
player.resize(cssWidth, cssHeight, devicePixelRatio)
player.set({ yaw: 10, left: { elbow: [0.55, 0.75, -0.35], forearm: [28, 0, -3], twist: 0 } })
// each animation frame
player.tick(deltaSeconds)
```

`set` eases to what it is given. For a film, where the host writes every frame, `drawPose(pose, deltaSeconds, { cut })`
draws exactly that pose. What hangs loose goes on in even parts of a frame's own time, held where the body is in each
frame; on a moving body it therefore comes out a little different at another rate, by a few pixels at most.
`getPose()` gives a frame as data, which JSON keeps, and `renderPose()` draws it again. The canvas is clear where the figure
is not, colours premultiplied. `src/vnext/pose.ts` describes every value of a pose.

On a figure with legs a pose also has `hip`, where the hips are from where they were drawn and how they are turned, and
`leftFoot` and `rightFoot`, where the feet are. The feet stay where they are put and the knees bend by what is left:
`{ hip: { y: -200 } }` is a squat. A foot out of reach comes only as far as the leg is long. `turn` turns the whole figure,
feet and all, on any figure. A foot nearer to its hip than thigh and shin differ in length would need a longer thigh, and
is given one. Past some 45° there is nothing painted that would be seen, and nothing keeps a leg out of the other or a foot
out of the ground.

There is no package entry for this player yet: it is reached by its source path.

## 6. A painted head

A package of [format.md](format.md) made from the same picture has a head with a face that moves. It can stand in for the
figure's own: a folder with `head.json`, and beside it that package's playback document and its atlas. `vnext-pack head`
leaves the layers that are not the head's or the neck's out of both, and lays the rest of the atlas closer together, each
layer's pixels as they were; but for that and the ornaments they are as they came. Where something else in the document
goes by a layer left out, a clip or a switch, both are kept whole, and that is printed. A folder with both whole plays the same.

It refuses a head that by its keys does not turn to both sides, as one does whose picture for one side was drawn turned to
the other: glasses would lie across its eyes. From where it is drawn, the tip of its nose is to move against the middle between
its ears by at least 0.04 of how far those are apart, to the right with the head turned all the way there, and to the left
with it turned left. A head without a nose, two ears or keys for them is packed unchecked, and so is one with both ears in a
layer far wider than its face; that is printed.

| Field | Meaning |
|---|---|
| `format` | `"charamove-vnext-head"` |
| `version` | `1` |
| `playback`, `atlas` | the two files' names, as in §1 |
| `place` | where it lies in the drawing: a point of the package's canvas is `scale` times itself, and `x` and `y` on |
| `back` | the names of the layers that hang behind the figure; the head's others are drawn before what they cover |
| `ornaments` | optional: the figure's ornaments (§3.4) this head holds, below |
| `ink` | optional: the colour the face is outlined with along the jaw, `[r, g, b]`, 0 to 255 each; the line drawn round the neck has it too |
| `jawAsDrawn` | optional, `true` where the package's keys for a raised and a turned face are clean fits: the jaw is then drawn nearly as it is there, below |
| `plainTurn` | optional, `true` where the package has no keys for a turned head: it turns no further than 11° to either side then, worked out from the front drawing, and glasses go with their own layer. `vnext-pack head` writes it, and prints it, for who looks into the package; the player goes by the playback document alone |
| `hidden` | optional: the names of layers that are not shown, since all they had is among the `ornaments`; their picture stays in the atlas, since what they are held by and how they hang is told by it |
| `sides` | optional: the same head drawn from other sides, at most 4, below |

```ts
import { loadVnextHead } from './src/vnext/head'

await player.setHead(await loadVnextHead('/figures/one/head/head.json'))
player.setFace({ lidL: 0, lidR: 0, jaw: 0.6 })
```

`setHead(null)` takes it off again, and `replaceFigure()` takes it off too, since a head belongs to one figure. While it
is on, the parts with the role `head` or `backHair` and the strands from `head` are not drawn. A figure without one is
drawn as ever, and a page that does not import `src/vnext/head.ts` does not carry the other player.

- **Turning.** The pose alone turns the head: `head`, and on top of it the trunk's yaw and lean. The head's own reach is
  that of its package, about 30° either way with turn keys and 11° without, 11° up and down, and 24° to the side; past
  that it stays there while the body goes on. The point it turns about is held on the neck.
- **Sides.** A package turns by itself about as far as its one drawing allows. For a head that goes on to a profile, `sides`
  lists others drawn from there, each `{ from, to, head, bend }`: the turns it is seen at, in degrees to the picture's right,
  and two files, which may lie in a folder beside `head.json`. To either hand one begins where another ends, and none goes across 0. `head` is a manifest as this one, on the same canvas and in
  the same `place`, turning about the same point of the neck, without `sides`, `ornaments` or a layer in `back`; its package has no keys for a turn. The package from the front is
  seen up to where the nearest of them begins. `bend` takes the drawing the rest of the way to the turn asked for: a grid
  of `columns` by `rows` points over `x`, `y`, `w`, `h` of the canvas, and for each of `yaws`, in rising order, how far right and
  down of each point what is seen there was drawn, in sixteenths of a unit of the canvas; `by` has them as little-endian
  int16 in base64, a turn after the other, row by row. Between two turns it goes evenly.
  `held` tells where the head has each of its ornaments then, by key: for each of `yaws`, how far each point of its `at` is
  from there, or `null` where it is out of sight behind the head; one not told of is not drawn from that side. `behind` has the
  keys of those that hang behind the head. There is one face for all, so a blink or a word goes on
  from one to the next. Besides the side that is seen, one whose turns are within 12° plays too, unseen, so that its hair hangs as it
  should by then; the change takes 0.06 seconds, which `getPose()` does not tell of. From the side a
  nod leans the head in the picture. Each side is a canvas and an atlas more: a page that shows many figures gives them none.
- **A collar** in the other package does not hold the head back: that player gives part of a deep nod to its own body
  there, and here the pose alone moves the body.
- **The face.** `setFace()` takes the values of [driver.json](driver.json) but for those that move the head and the body.
  They ease as in the other player, which also blinks (`autoBlink`) and swings the hair (`physics`, `hairWind`).
  `drawPose(pose, seconds, { face })` writes them for one frame; the jaw and the hair still have that player's own give.
  `cut` ends a blink and lets the head hang still, so that the frame is the same whatever was drawn before it; it is
  dearer than another frame. Two things run on by the clock all the same: tears (`eyeCry`) and glints on jewellery. So
  does the breeze (`hairWind`) from the frame after it.
- **What covers what.** The head has the depth of the figure's own head, neck and chest where it lies over them, place by
  place, so a hand goes before the face or behind the head, and hair that falls forward lies on the clothes. All of its
  front counts as one surface: a hand cannot go between two locks of the front hair. In every pose that front is held
  before the neck, and before the clothes below the chin, and the hair behind the figure is held behind both.
- **The neck** goes on up behind the jaw under a painted head, so that it does not end in sight when the chin lifts, as wide
  as it is at the chin and then a little wider toward the jaw. It bends no further than the head turns. `scripts/vnext-pack.ts`
  paints it there with the shadow the drawing has right under the chin, so a figure packed before that is packed again.
  The line round it is in `ink`, and goes over into that round the rest of the body on the shoulders.
- **The chin** of a raised or turned head is evened as in the other player, which takes the corners out of a rough fit, but
  makes a raised chin that is wide and round more pointed, and a turned one go less far than it was drawn. With `jawAsDrawn`
  it is evened less while raised straight, and as there where it is turned too. The turn itself is then drawn nearly as
  fitted, raised or not, if its keys have at least 33 points a side both ways; coarser ones are evened as without. Whoever
  makes the package tells: on a rough fit the corners show, and in a turn's key any bump of four points or wider.
- **The wind.** The pose's `wind` blows its hair to the same side as what hangs on the figure, while `physics` is on, and
  on top of the breeze. It blows it less far than the loose ends, and no further past 1.2, since the hair would come off
  what is painted under it: a head with nothing behind the ear shows a slit there in the breeze already, and a wider one
  in the wind. What is worn on the head does not feel it, painted or modelled. After a `cut` all of it starts from hanging still.
- **Ornaments.** Where the figure has something worn on the head modelled, the package's atlas has it taken out and `head.json`
  says where it was: `key`, the `layer` it goes with, which showed it or is the ear it is worn on (`onEar`), `at`, one or more points of the canvas it was painted at, `behind`
  if that layer is one of `back`, and `over`, the names of the layers of hair painted later that lie over it, of which a head
  may have four different lists, each the head drawn once more in every frame. The figure's surface is then drawn where
  the layer has taken those points (or, if it hangs from another the head holds, where that one's were), turned as far as the head is painted turned, before the head and under that hair. One the
  head does not hold is not drawn: the head shows it painted. `over` says nothing of one that is `behind`.
  Glasses have two points in `at`, one at each eye, and `by`, the names of the two layers that show those eyes. The eyes of a
  turned head are painted by keys of their own, not as the skin about them goes, so glasses go by these: they turn as far as
  the head, nod as far as their `nods` say, are then narrowed across until they are as far across as the eyes are painted, by no more than 1.4 times either
  way, and lean as the line between the eyes does; those with `armRests` stand as the head does instead, and are sheared to that line. Their height stays as it is, and what swings from them is not narrowed. A blink or a glance does not move them.
  Without such keys they go with `layer`.
  What of glasses goes on back along the head, their arms, goes behind the ears where those are layers under the face: the
  ears and the bare face are each drawn once more in every frame for that. `arms`, optional with `by`, is two booleans, for
  the arm on the picture's left and the one on its right: true for one that comes before the hair as the head turns to show it.
  `vnext-pack head` says so of an arm to an ear that at least half of can be seen past the hair, which is tucked behind it then.
  `armsUnder`, optional with `by`, is two again, each `null` or a list of layers of hair: with the head turned
  to show it, that arm goes under those and before all the other hair, whatever `over` and `arms` say. So it may go under one lock
  and come out again beyond it. Straight on, and turned the other way, no more of it comes before the hair than its front that
  `armFronts` tells of: the drawing has it so. From there on back it comes out ever further the more the head is turned, all of it by 10.3°,
  and where it ends till then it goes over into the hair.
  Its list counts toward the four, and its bent end still goes under all that `over` names.
  `rests`, optional with `by`, is two more, each `null` or where that arm lies on an ear: `layer`, the ear's name, and `at`, a
  point of the canvas. `vnext-pack head` makes it of the figure's `armRests`. Each vertex of that arm goes on from where the lenses
  have it, right and up in the figure's space, as far as its share of the way back from the arm's front to the depth of
  `armRests` says, 1 there and beyond, of what it takes the arm to be seen at that point where the ear's layer has taken it.
  So the arm stays straight, and grows a little longer or shorter. An ear told to lie right at the hinge counts as a quarter of the arm further back. Where a turned ear lies nearer the face than the arm is long, the arm goes on
  behind it, by up to 0.035 of the glasses' width. What is `from` the glasses goes as what of them is nearest to where it is fixed, its first joint, or the middle of one that does not swing: on an arm as far with that as it is
  back along it, as one piece. All this needs the keys of the head's turn that hold glasses by the eyes; without them they go as if nothing were told. With both arms on ears, their ends are not gone from sight as the head is raised, only the bend at each is, and the neck's skin has no line round them.
  `armTips`, optional with `by`, is two more, each `null` or a list of what an ear looks like without the end of that arm that
  was painted on it: `layer`, the ear's name, `u`, `v`, `w`, `h`, whole texels of the atlas from the left and the top of
  that layer's own part of it (whose corner and size are rounded to whole texels), at most 512 a side and no two on the
  same texels, and `rgba`, base64 of a byte a channel, straight colours, a row after another from the top. Straight on, and
  turned the other way, the layer is as the atlas has it, to the bit. As the head turns to show the arm, the ear goes over
  to this just as far as the arm itself has come out of the hair: with θ the yaw the head is painted at, in radians, for
  the left arm and less that for the right one, `smoothstep(0, 0.18, θ)` for an arm in `armsUnder`, `smoothstep(0.05,
  0.25, θ)` for one of `arms` alone, and not at all for one of neither. That times a texel's alpha here is how much of the
  colour here it has, mixed in straight byte colours. The layer's own alpha stays. The player writes that, in steps of
  1/255, into its copy of the atlas and makes the smaller levels from it anew, before the head is drawn so turned: the
  ear bends, turns and is shaded as ever.
  The front of an arm that `armFronts` tells of (§3.4) comes before the hair always, that in `armsUnder` too, with the hinge
  where that is of one piece with the arm, and what is behind that goes by all of this. A `window` leaves of it what it leaves of the rest.
  On the side that turns away an arm goes past its hinge, since that is behind the face and would show through the lens
  alone: within 3°, the front that `armFronts` tells of by 7°. The hinge stays, as far forward as the rims are.
  With the head raised the arms' bent ends go into the hair, since painted ears stay a little behind what the glasses do.
  One whose `layer` is an ear, or shows ear-rings, goes behind the face while the head is turned more than 2° to its side, and until it is back within 0.5°; on which side it is its own place tells. All of it that is over the face is hidden then, at once, also of one that hung partly over the cheek at rest. The head is drawn once more while one is there.
- A head may have painted itself what is seen of its brows through the hair (docs/format.md §5.2).
- `blood` does not show on a painted head.
- `getPose()` keeps the head as it stood, so `renderPose()` draws the frame again, but for a glint on jewellery, which is
  only drawn live. The frame after it takes the face and the hair on from where they were before, not from the stored one.
- While the head cannot be drawn, its own graphics context lost, the figure shows its own head, and the painted one is
  back by itself. If its atlas cannot be read again the figure keeps its own, with a warning in the console.

`vnext-pack head` finds `place` by itself, from the two heads as painted, looking at places all over them, and prints how
many of those look otherwise in the two and by how much the others are apart, in drawing pixels. It refuses two that are
not of one picture: more than half of the places look otherwise, or they are more than 2 apart. If the figure has
ornaments it looks for each of them among the head's layers, by colour, and takes it out: hair painted beneath comes to
light, and where there is none the hair about it is drawn on; the face behind glasses
or an ear-ring is left to show. Out of what is worn goes also what hung together with it there and is small beside it: the
shadow painted about it, or the edge of a painted one that the modelled one does not cover. What is in a layer of the role `eyewear`, with the middles of both whites of the eyes within its `box`, is held by those (`by`). What is worn on an ear (`onEar`) is held by the ear painted nearest to its seat, whichever layer showed it: one layer may have the rings of both ears, or a ring may be painted into the hair. With no ear within 0.15 of the face's width it goes with that layer, and so does one painted behind the figure; that is printed. With more than four different lists of hair over them the least of it is left out, but never what `armsUnder` names. It refuses names there of what is no layer of hair before the face, more than four such lists, and parts of one ornament that say different things of one arm. It prints which layers had each, and which it did not find. The figure's `armTips` it lays on every ear that has something there, and says on which.
The shadow a lock of hair casts on the face goes with the lock, not with the face, and shows nowhere but on the face. A
rig has it as a layer of its own, `facedetail-N`, over the face and under the eyes and the hair, with a turn key of its
own, `facedetail:N`: most often the lock's, nods and all, as what a key leaves out goes with the computed head. Such a
layer is written as a piece that follows its own key, cut to the face (docs/format.md §5.14.5, §5.15), and the package so
as one of version 10; its name is printed. It is best painted on under the hair, where a turned head shows more of the
face; nowhere else, as the layers at rest are to come to the picture they were taken from. A layer of that name without a
key is of the face; one the rig itself calls a piece or cuts to another is left so; and a rig without such layers is
packed as it is.

What is painted on a face, brows, eyes, nose, mouth or what an expression adds to them, but lies under it in the package is put just over it, and an expression's eye that lies over the front hair while the eye itself lies under it goes to just over the eye; both are printed too; a package
with none such, and no such shadow, has its playback document written as it came, but for the layers left out.

## 7. Tools

```bash
tsx scripts/vnext-pack.ts figure <scene dir> <out dir> [--webp QUALITY]
tsx scripts/vnext-pack.ts hand <hand dir> <out dir> [--webp QUALITY]
tsx scripts/vnext-pack.ts head <rig dir> <figure package> <out dir> [--jaw-as-drawn] [--webp QUALITY]
tsx scripts/vnext-compare.ts <package dir> <hand dir> <job.json> <frames.rgb> [--out DIR] [--samples N] [--bench]
tsx scripts/vnext-preview.ts <packages dir> [--port N]
tsx scripts/vnext-check-gl.ts [--software] [--engine chromium|firefox|webkit]
```

`vnext-pack` converts what the offline pipeline makes, legs and what is worn on the head included if the scene has them; `vnext-compare` draws that pipeline's own test frames and tells
how far apart the pictures are. The player follows that pipeline as frozen on 2026-12-28 (1228r). `vnext-preview` is a page with sliders; `vnext-check-gl` draws a made-up figure on a
real WebGL2.

## 8. Size and speed

Measured on 2026-12-27 on an Apple M4 with other work on it, a load of 9 to 14, and up to 39 for the last column; the
ranges are two runs. 800 × 960 pixels, two samples a pixel each way, every value of the pose changing in every frame. A
whole frame here is the processor's part and then the wait for the card's; in playback the two overlap, and the screen
shows no more than 60.

| Figure | PNG | WebP, quality 90 | Processor, middle | Whole frame, middle | One in twenty over | Played, frames a second |
|---|---|---|---|---|---|---|
| short jacket | 4.8 MB | 2.8 MB | 9–10 ms | 15–16 ms | 18–19 ms | 60 with a painted head |
| jacket and skirt | 4.1 MB | 2.8 MB | 9–10 ms | 16–17 ms | 19 ms | 58–59 with a painted head |
| bandages, long loose ends | 10.5 MB | 6.3 MB | 14 ms | 22 ms | 27 ms | 60 without one |

With legs, on 2026-12-28 on the same machine, before what is told below made a painted head cheaper, at a load of 12 to 16, every part moving, the legs and hips too: a short
jacket with trousers 6.1 MB as PNG and an open skirt of many points under a coat 8.0 MB; 7 to 8 ms more of the processor's
for the latter than without its legs, and 49 frames a second played instead of 60. With its painted head it played 32,
and 35 without legs; the jacket with its head 49. Legs that hold still are not worked out again, but a skirt is, and a coat
that lies on one is carried by the processor.

A painted head adds its own package's playback and atlas to what is loaded. In time, on 2026-12-29, at a load of 20 to 40, four figures with one at
1080 × 1920 pixels took 20 to 27 ms for a whole frame, 7 to 9 of them the processor's; the head was 4 to 11 of it, 4 to 5
the processor's, and most where the hair behind is large. All four played 60 frames a second.

What is loaded for four figures with a painted head, in MB, on 2026-12-29. The geometry and the playback are counted as
brotli at its highest setting leaves them, 1.0 to 1.3 and 0.2 to 0.3 of each sum:

| | figure's atlas | head's atlas, whole | head's atlas, as packed | all, as packed |
|---|---|---|---|---|
| PNG | 2.5–4.9 | 3.6–8.0 | 1.0–3.0 | 4.8–9.4 |
| WebP, lossless | 1.9–3.9 | 2.4–5.5 | 0.7–2.1 | 3.8–7.4 |
| WebP, quality 90 | 0.4–1.0 | 0.7–1.4 | 0.3–0.7 | 2.0–3.1 |

The head's atlas as packed takes a fifth to a third of the graphics card's memory of the whole one. At quality 90 a head
is not told from the lossless one but enlarged several times, where flat skin shows faint blocks.

The hand adds 1.1 MB once. Most of a frame is the vertices. The card carries what is worn on the trunk; the
processor works out the rest, and an arm that holds still not again. Most of a WebP package is geometry, which
brotli at its highest setting takes to under a third, and gzip to some two thirds.
