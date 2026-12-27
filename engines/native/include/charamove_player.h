/*
 * Charamove Player, the native core, from C: a figure package read, moved by its parameters and computed frame by
 * frame, for a host that draws it with its own meshes and shaders. Nothing here is any engine's.
 *
 * What the numbers mean and how a frame is drawn: docs/engine-export.md, section 8, in
 * https://github.com/Myriad-You/charamove-player. In short:
 *
 *   CharamoveFigure *figure = NULL;
 *   if (charamove_abi_version() != CHARAMOVE_ABI_VERSION) ...another library than this header's...
 *   if (charamove_read(manifest, manifest_size, atlas, atlas_size, seed, &figure) != CHARAMOVE_OK)
 *       ...charamove_last_error() says why...
 *   CharamoveLayout layout;                              once, and again after charamove_replace
 *   charamove_layout(figure, &layout);                   make the atlas texture, the UVs, the triangles
 *   int32_t yaw = charamove_number_index("headYaw");
 *   charamove_set(figure, (uint32_t)yaw, 0.4f);          where she goes; she eases there
 *   CharamoveFrame frame;                                each frame
 *   charamove_step(figure, seconds_since_the_last, &frame);
 *   ...upload frame.positions and frame.patch, draw frame.masks, then frame.draws and frame.glints...
 *   charamove_free(figure);
 *
 * Errors. A function that can fail returns a CharamoveStatus; on any but CHARAMOVE_OK it has written nothing through
 * its out pointers (charamove_read sets *figure to NULL), and charamove_last_error() has the reason in words. Nothing
 * unwinds out of the library: a fault inside it comes back as CHARAMOVE_BROKEN, and the figure it happened to answers
 * nothing but CHARAMOVE_BROKEN from then on and is only to be freed. (Running out of memory or stack ends the process,
 * as it does in C.)
 *
 * Memory. Every pointer the library hands out is its own: read it, never write to it or free it.
 *   - A layout's pointers hold until charamove_replace succeeds on that figure, or charamove_free.
 *   - A frame's pointers hold until the next charamove_step, a charamove_replace that succeeds or charamove_free of
 *     that figure.
 *   - Any call on a figure that returns CHARAMOVE_BROKEN ends both.
 *   - What charamove_numbers, charamove_switches, charamove_unsupported and charamove_version give holds as long as
 *     the library is loaded.
 *   - What charamove_last_error gives holds until this library's next failed call on the same thread, or its end.
 * An array of no elements may have any pointer, NULL too: read its count first. The package's bytes given to
 * charamove_read and charamove_replace are read during the call and not kept. Text is UTF-8, ended by a zero byte.
 *
 * Threads. Figures share nothing: each may be used from a thread of its own at the same time as the others. One figure
 * is used by one thread at a time (any thread, not always the same), and its layout and frame are not read while
 * another thread is in a call that ends them. Reading a package can take seconds: a host does it off its main thread,
 * where it can.
 *
 * Versions. CHARAMOVE_ABI_VERSION goes up with any change here, an addition too: a host built with this header uses
 * a library whose charamove_abi_version() is equal to it, and no other. charamove_version() is the player's version,
 * which says how she is drawn; two of them can have the same interface.
 */
#ifndef CHARAMOVE_PLAYER_H
#define CHARAMOVE_PLAYER_H

#include <stddef.h>
#include <stdint.h>

#define CHARAMOVE_ABI_VERSION 1u

/* Define CHARAMOVE_STATIC when linking the static library on Windows. */
#if defined(_WIN32) && !defined(CHARAMOVE_STATIC)
#define CHARAMOVE_API __declspec(dllimport)
#else
#define CHARAMOVE_API
#endif

#ifdef __cplusplus
extern "C" {
#endif

/* ---- Status ---- */

typedef int32_t CharamoveStatus;
enum {
    CHARAMOVE_OK = 0,
    /* A null pointer, an index out of range or a number that is not finite. Nothing was changed. */
    CHARAMOVE_INVALID_ARGUMENT = 1,
    /* The bytes are not a figure package this player reads. A figure asked to take it is as it was. */
    CHARAMOVE_BAD_PACKAGE = 2,
    /* A fault inside the library, now or in an earlier call on this figure. */
    CHARAMOVE_BROKEN = 3
};

/* The version of this interface the library was built with. */
CHARAMOVE_API uint32_t charamove_abi_version(void);
/* The player's own version, as "0.5.3". */
CHARAMOVE_API const char *charamove_version(void);
/* Why this thread's last failed call failed, in English; empty when none has. A call that succeeds leaves it. A list or
 * index asked for in vain (0, -1) is a failed call too: read the reason of a status before asking for more. */
CHARAMOVE_API const char *charamove_last_error(void);

/* ---- What moves a figure: parameters.json (docs/driver.json), in its order ---- */

/* A number, taken by its index in charamove_numbers. */
typedef struct CharamoveNumber {
    const char *name;
    /* What she shows with nothing setting it, and its range: what is set is clamped to it. */
    float rest;
    float min;
    float max;
    /* 1 for a number that raises a modelled gesture arm, which no frame carries (docs/engine-support.json); a drawn
     * one it raises all the same. */
    uint32_t unsupported;
} CharamoveNumber;

/* A switch, taken by its index in charamove_switches. */
typedef struct CharamoveSwitch {
    const char *name;
    /* Its rest in parameters.json. A figure read here starts at it but for her own blinks and sway (autoBlink,
     * idleSway), which start off for the host to turn on or play its own: charamove_get_switch says how it stands. */
    uint32_t rest;
    uint32_t reserved;
} CharamoveSwitch;

/* Each writes the list's first element through its pointer and returns how many there are. The same for every figure,
 * and in the same order as long as the library is the same: look a name up once, keep its index. */
CHARAMOVE_API uint32_t charamove_numbers(const CharamoveNumber **numbers);
CHARAMOVE_API uint32_t charamove_switches(const CharamoveSwitch **switches);
/* A name's index, or -1 for a name there is none of. */
CHARAMOVE_API int32_t charamove_number_index(const char *name);
CHARAMOVE_API int32_t charamove_switch_index(const char *name);
/* The names of what no frame carries yet (docs/engine-support.json), at most 32: bit i of CharamoveFrame.missing is
 * the i-th. */
CHARAMOVE_API uint32_t charamove_unsupported(const char *const **names);

/* ---- A figure ---- */

typedef struct CharamoveFigure CharamoveFigure;

/* Reads a package, the bytes of its manifest.json and atlas.png, into a new figure at rest. `seed` decides what her
 * own blinks (autoBlink) leave to chance: give each figure in a scene its own, or they blink together. (The first comes
 * at the same time for all of them.) */
CHARAMOVE_API CharamoveStatus charamove_read(const uint8_t *manifest, size_t manifest_size, const uint8_t *atlas_png, size_t atlas_png_size,
                                             uint64_t seed, CharamoveFigure **figure);
/* Reads another package into a figure in place of hers, as a change of clothes: what was set, her blinks, her sway and
 * her clock go on. Her layout is another from here on, and her next frame may bring a patch of the new atlas. */
CHARAMOVE_API CharamoveStatus charamove_replace(CharamoveFigure *figure, const uint8_t *manifest, size_t manifest_size, const uint8_t *atlas_png,
                                                size_t atlas_png_size);
/* Frees a figure and all it handed out. NULL is let pass. */
CHARAMOVE_API void charamove_free(CharamoveFigure *figure);

/* Sets a number: where she goes, clamped to its range. She eases there; a host does not ease it itself. */
CHARAMOVE_API CharamoveStatus charamove_set(CharamoveFigure *figure, uint32_t number, float value);
/* A number as last set (her target), and as she has followed it so far. */
CHARAMOVE_API CharamoveStatus charamove_get(CharamoveFigure *figure, uint32_t number, float *value);
CHARAMOVE_API CharamoveStatus charamove_get_current(CharamoveFigure *figure, uint32_t number, float *value);
/* Every number back to its rest; the switches stay. */
CHARAMOVE_API CharamoveStatus charamove_rest(CharamoveFigure *figure);
/* Turns a switch on (any number but 0) or off (0). */
CHARAMOVE_API CharamoveStatus charamove_set_switch(CharamoveFigure *figure, uint32_t which, uint32_t on);
/* A switch as last set: 1 on, 0 off. */
CHARAMOVE_API CharamoveStatus charamove_get_switch(CharamoveFigure *figure, uint32_t which, uint32_t *on);
/* The pointer over her canvas, -1 to 1 across it and down it, and whether it is over it (any number but 0): her head and
 * eyes follow it while the switch followPointer is on, and ease back once it leaves. */
CHARAMOVE_API CharamoveStatus charamove_set_pointer(CharamoveFigure *figure, double x, double y, uint32_t inside);
/* She blinks now. */
CHARAMOVE_API CharamoveStatus charamove_blink(CharamoveFigure *figure);
/* A blink the host plays itself: how far each eye is let open from now on, 0 shut to 1 (no blink). */
CHARAMOVE_API CharamoveStatus charamove_set_blink(CharamoveFigure *figure, float left, float right);
/* Held in a pose, she comes round whole in this many seconds, for a recording that is to loop; 0 or less: she does not.
 * Take a whole number of breaths, 3.4 seconds each, and set it a few seconds before what is recorded. */
CHARAMOVE_API CharamoveStatus charamove_set_loop(CharamoveFigure *figure, double seconds);
/* The most the number bodyLift moves this figure, either way. */
CHARAMOVE_API CharamoveStatus charamove_body_lift_limit(CharamoveFigure *figure, float *limit);

/* ---- What does not change while the package is the same ---- */

/* A layer's side. */
enum { CHARAMOVE_SIDE_NONE = 0, CHARAMOVE_SIDE_LEFT = 1, CHARAMOVE_SIDE_RIGHT = 2 };

typedef struct CharamoveLayer {
    const char *name;
    const char *role;
    int32_t side;
    /* Its vertices; none for a layer not drawn. */
    uint32_t first_vertex;
    uint32_t vertex_count;
    /* Its triangles, in `indices`. Their vertices are mostly its own, but not always: take the vertices a range of
     * triangles uses from the indices themselves. */
    uint32_t first_index;
    uint32_t index_count;
    /* Its place in the atlas: x, y, width, height, 0 to 1. */
    float atlas[4];
    uint32_t reserved;
} CharamoveLayer;

/* Her neck fading into her open top, for the draws marked `neck_fade`: at a point whose place in `atlas` is (u, v), 0 to 1
 * across and down it, everything is multiplied by 1 - smoothstep(start, end, v). Where right > left, (start, end) is
 * interpolated between `columns`, 16 of them evenly from u = left to u = right and held past them; else it is
 * (fade_start, fade_end). */
typedef struct CharamoveNeckFade {
    /* The neck's layer; -1 when she has no such fade (the rest is 0). */
    int32_t layer;
    float fade_start;
    float fade_end;
    float left;
    float right;
    float atlas[4];
    float columns[16][2];
} CharamoveNeckFade;

/* A crying eye's layer and place in the atlas, for a host that runs its tears; layer -1 when she has none. */
typedef struct CharamoveCryingEye {
    int32_t layer;
    float atlas[4];
} CharamoveCryingEye;

typedef struct CharamoveLayout {
    /* The atlas: atlas_width * atlas_height * 4 bytes, RGBA premultiplied, in gamma space, top row first. Upload it as
     * it is, with no sRGB decode, and blend in gamma space. Its regions are 8 pixels apart: sample its mipmaps no
     * coarser than level 1.5, or a region drawn small takes in its neighbours. It is the atlas as read, without the
     * patches frames bring: a host that makes its texture again puts the last patch into it again. */
    const uint8_t *atlas;
    /* Two for each vertex: its place in the atlas, 0 to 1, y down. */
    const float *uvs;
    /* Three for each triangle. */
    const uint32_t *indices;
    const CharamoveLayer *layers;
    /* The star a glint draws: star_size * star_size * 4 bytes, as the atlas is. Sampled bilinearly, with no mipmaps. */
    const uint8_t *star;
    uint32_t atlas_width;
    uint32_t atlas_height;
    uint32_t vertex_count;
    uint32_t index_count;
    uint32_t layer_count;
    uint32_t star_size;
    /* The canvas every position is in, in pixels, y down. */
    float canvas_width;
    float canvas_height;
    /* A bust may fade out over this share of the canvas's height at its bottom, if the host wants it (the player draws
     * the cut): everything multiplied by smoothstep(0, 1, (1 - y / canvas_height) / bottom_fade). 0 for a figure that
     * stands. */
    float bottom_fade;
    CharamoveNeckFade neck;
    /* Left, right. */
    CharamoveCryingEye crying[2];
} CharamoveLayout;

CHARAMOVE_API CharamoveStatus charamove_layout(CharamoveFigure *figure, CharamoveLayout *layout);

/* ---- One frame ---- */

/* The mask's four channels, cleared to 0 each frame, each blended src + dst * (1 - src). */
enum {
    CHARAMOVE_MASK_LEFT_EYE = 0,
    CHARAMOVE_MASK_RIGHT_EYE = 1,
    /* 1 where the atlas's alpha times the weight is at least 0.25, else 0. */
    CHARAMOVE_MASK_FACE_SILHOUETTE = 2,
    CHARAMOVE_MASK_FACE_COVERAGE = 3
};

/* A draw into the mask, before any other: the atlas's alpha times `weight`, into one channel. */
typedef struct CharamoveMaskDraw {
    uint32_t layer;
    uint32_t channel;
    uint32_t first_index;
    uint32_t index_count;
    float weight;
} CharamoveMaskDraw;

/* Why a layer is drawn where it is. */
enum {
    /* In its place in the order. */
    CHARAMOVE_DRAW_OWN = 0,
    /* Again just before her face, which hides it. */
    CHARAMOVE_DRAW_BEHIND = 1,
    /* Her back hair again just after her face, as her scalp over it. */
    CHARAMOVE_DRAW_CROWN = 2,
    /* A brow again after her front hair, shown through it. */
    CHARAMOVE_DRAW_BROW_OVER_HAIR = 3
};

/* What clips a draw: multiply everything by the mask's channel at the pixel. */
enum {
    CHARAMOVE_CLIP_NONE = 0,
    CHARAMOVE_CLIP_LEFT_EYE = 1,
    CHARAMOVE_CLIP_RIGHT_EYE = 2,
    /* The face's silhouette, and a band down the atlas: also by 1 - smoothstep(crown_start, crown_end, h) at atlas v,
     * h = (v - crown_atlas_y) / crown_atlas_height (by 1 when crown_end <= crown_start). */
    CHARAMOVE_CLIP_CROWN = 3,
    CHARAMOVE_CLIP_FACE_COVERAGE = 4
};

/* Besides its clip, where a draw of what is seen from behind her face is made: all of it there and nothing elsewhere. A
 * host that does not read it leaves out the draws of kind CHARAMOVE_DRAW_BEHIND. */
enum {
    CHARAMOVE_FACE_ANYWHERE = 0,
    /* Only where the face's coverage is at least `painted`. */
    CHARAMOVE_FACE_ON = 1,
    /* Only where it is less. */
    CHARAMOVE_FACE_PAST = 2
};

/* A layer's triangles over all before them, blended premultiplied (one, one minus source alpha). */
typedef struct CharamoveDraw {
    uint32_t layer;
    uint32_t kind;
    uint32_t first_index;
    uint32_t index_count;
    /* Multiplies the premultiplied colour, alpha too. */
    float opacity;
    /* Multiplies red, green and blue. */
    float tint[3];
    uint32_t clip;
    /* For CHARAMOVE_CLIP_CROWN; else 0. */
    float crown_start;
    float crown_end;
    float crown_atlas_y;
    float crown_atlas_height;
    uint32_t by_face;
    /* For CHARAMOVE_FACE_ON and CHARAMOVE_FACE_PAST; else 0. */
    float painted;
    /* 1 when it fades as CharamoveLayout.neck says. */
    uint32_t neck_fade;
} CharamoveDraw;

/* A glint on her jewellery: the star on a square, right after the draw `after`, not clipped, but past the face only where
 * that draw is CHARAMOVE_FACE_PAST. */
typedef struct CharamoveGlint {
    uint32_t layer;
    /* In `draws`. */
    uint32_t after;
    /* x, y of the star's top left, top right, bottom left and bottom right. Triangles 0, 1, 2 and 2, 1, 3. */
    float corners[4][2];
    float tint[3];
    float opacity;
} CharamoveGlint;

/* A block of the atlas painted anew, in pixels: width * height * 4 bytes, as the atlas is. `pixels` is NULL, and the rest
 * 0, when there is none. */
typedef struct CharamovePatch {
    const uint8_t *pixels;
    uint32_t x;
    uint32_t y;
    uint32_t width;
    uint32_t height;
} CharamovePatch;

typedef struct CharamoveFrame {
    /* Two for each vertex of the layout: where it is drawn, canvas pixels, y down. */
    const float *positions;
    const CharamoveMaskDraw *masks;
    const CharamoveDraw *draws;
    const CharamoveGlint *glints;
    /* Her painted mouth, told once each time it is painted anew: a host that steps her more often than it draws puts
     * every step's into its atlas, not only the last's. Always the same block while the package is the same. */
    CharamovePatch patch;
    uint32_t vertex_count;
    uint32_t mask_count;
    uint32_t draw_count;
    uint32_t glint_count;
    /* What this frame shows and does not carry: bit i is the i-th of charamove_unsupported. */
    uint32_t missing;
    /* Her tears, for a host that runs them: their clock in seconds and how far she cries, 0 to 1. */
    float cry_time;
    float cry;
    uint32_t reserved;
    /* Her clock, in seconds. */
    double time;
} CharamoveFrame;

/* Moves her on by `seconds` (at least a millisecond) and computes the frame. At most a quarter second of them is moved
 * through; her clock takes the rest too, so what goes by it (her breath) is further on. */
CHARAMOVE_API CharamoveStatus charamove_step(CharamoveFigure *figure, double seconds, CharamoveFrame *frame);

#ifdef __cplusplus
}
#endif

#endif
