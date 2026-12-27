/* A host in C: reads packages, moves figures as a script says and writes down everything the library hands it, through
 * include/charamove_player.h alone. tests/host.rs runs it and holds what it wrote to what the core says when asked in
 * Rust. Numbers are written as their bits, so equal means the same. */
#include "charamove_player.h"

#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define FIGURES 4

static FILE *out;

static void fail(const char *what) {
    fprintf(stderr, "%s: %s\n", what, charamove_last_error());
    exit(1);
}

#define CHECK(condition) ((condition) ? (void)0 : fail("line " LINE_TEXT(__LINE__) ": " #condition))
#define LINE_TEXT(line) LINE_TEXT_OF(line)
#define LINE_TEXT_OF(line) #line

static void real(float value) {
    uint32_t bits;
    memcpy(&bits, &value, 4);
    fprintf(out, " %08x", (unsigned)bits);
}

static void reals(const float *values, size_t count) {
    for (size_t i = 0; i < count; i++) real(values[i]);
}

static void end(void) { fputc('\n', out); }

/* The bytes' FNV-1a. */
static void bytes(const uint8_t *values, size_t count) {
    uint64_t hash = 0xcbf29ce484222325u;
    for (size_t i = 0; i < count; i++) hash = (hash ^ values[i]) * 0x100000001b3u;
    fprintf(out, " %08x%08x", (unsigned)(hash >> 32), (unsigned)(hash & 0xffffffffu));
}

static uint8_t *file(const char *folder, const char *name, size_t *size) {
    char path[4096];
    CHECK(snprintf(path, sizeof path, "%s/%s", folder, name) < (int)sizeof path);
    FILE *f = fopen(path, "rb");
    if (!f) fail(path);
    CHECK(fseek(f, 0, SEEK_END) == 0);
    long end_at = ftell(f);
    CHECK(end_at > 0 && fseek(f, 0, SEEK_SET) == 0);
    uint8_t *read = malloc((size_t)end_at);
    CHECK(read && fread(read, 1, (size_t)end_at, f) == (size_t)end_at);
    fclose(f);
    *size = (size_t)end_at;
    return read;
}

static const char *side(int32_t of) {
    switch (of) {
    case CHARAMOVE_SIDE_NONE: return "none";
    case CHARAMOVE_SIDE_LEFT: return "left";
    case CHARAMOVE_SIDE_RIGHT: return "right";
    default: return "?";
    }
}

static const char *channel(uint32_t of) {
    switch (of) {
    case CHARAMOVE_MASK_LEFT_EYE: return "left-eye";
    case CHARAMOVE_MASK_RIGHT_EYE: return "right-eye";
    case CHARAMOVE_MASK_FACE_SILHOUETTE: return "silhouette";
    case CHARAMOVE_MASK_FACE_COVERAGE: return "coverage";
    default: return "?";
    }
}

static const char *kind(uint32_t of) {
    switch (of) {
    case CHARAMOVE_DRAW_OWN: return "own";
    case CHARAMOVE_DRAW_BEHIND: return "behind";
    case CHARAMOVE_DRAW_CROWN: return "crown";
    case CHARAMOVE_DRAW_BROW_OVER_HAIR: return "brow-over-hair";
    default: return "?";
    }
}

static const char *clip(uint32_t of) {
    switch (of) {
    case CHARAMOVE_CLIP_NONE: return "none";
    case CHARAMOVE_CLIP_LEFT_EYE: return "left-eye";
    case CHARAMOVE_CLIP_RIGHT_EYE: return "right-eye";
    case CHARAMOVE_CLIP_CROWN: return "crown";
    case CHARAMOVE_CLIP_FACE_COVERAGE: return "coverage";
    default: return "?";
    }
}

static const char *by_face(uint32_t of) {
    switch (of) {
    case CHARAMOVE_FACE_ANYWHERE: return "anywhere";
    case CHARAMOVE_FACE_ON: return "on";
    case CHARAMOVE_FACE_PAST: return "past";
    default: return "?";
    }
}

static void write_lists(void) {
    const CharamoveNumber *numbers;
    uint32_t count = charamove_numbers(&numbers);
    CHECK(count > 0);
    for (uint32_t i = 0; i < count; i++) {
        CHECK(charamove_number_index(numbers[i].name) == (int32_t)i);
        fprintf(out, "number %u %s", (unsigned)i, numbers[i].name);
        real(numbers[i].rest);
        real(numbers[i].min);
        real(numbers[i].max);
        fprintf(out, " %u\n", (unsigned)numbers[i].unsupported);
    }
    const CharamoveSwitch *switches;
    count = charamove_switches(&switches);
    CHECK(count > 0);
    for (uint32_t i = 0; i < count; i++) {
        CHECK(charamove_switch_index(switches[i].name) == (int32_t)i);
        fprintf(out, "switch %u %s %u\n", (unsigned)i, switches[i].name, (unsigned)switches[i].rest);
    }
    const char *const *names;
    count = charamove_unsupported(&names);
    for (uint32_t i = 0; i < count; i++) fprintf(out, "unsupported %s\n", names[i]);
}

/* Where each field lies: what a figure of the tests has none of (a glint, a painted mouth) too. */
static void write_shapes(void) {
#define SHAPE(type) fprintf(out, "shape " #type " %u\n", (unsigned)sizeof(Charamove##type))
#define FIELD(type, field) fprintf(out, "field " #field " %u\n", (unsigned)offsetof(Charamove##type, field))
    SHAPE(Number);
    FIELD(Number, name);
    FIELD(Number, rest);
    FIELD(Number, min);
    FIELD(Number, max);
    FIELD(Number, unsupported);
    SHAPE(Switch);
    FIELD(Switch, name);
    FIELD(Switch, rest);
    FIELD(Switch, reserved);
    SHAPE(Layer);
    FIELD(Layer, name);
    FIELD(Layer, role);
    FIELD(Layer, side);
    FIELD(Layer, first_vertex);
    FIELD(Layer, vertex_count);
    FIELD(Layer, first_index);
    FIELD(Layer, index_count);
    FIELD(Layer, atlas);
    FIELD(Layer, reserved);
    SHAPE(NeckFade);
    FIELD(NeckFade, layer);
    FIELD(NeckFade, fade_start);
    FIELD(NeckFade, fade_end);
    FIELD(NeckFade, left);
    FIELD(NeckFade, right);
    FIELD(NeckFade, atlas);
    FIELD(NeckFade, columns);
    SHAPE(CryingEye);
    FIELD(CryingEye, layer);
    FIELD(CryingEye, atlas);
    SHAPE(Layout);
    FIELD(Layout, atlas);
    FIELD(Layout, uvs);
    FIELD(Layout, indices);
    FIELD(Layout, layers);
    FIELD(Layout, star);
    FIELD(Layout, atlas_width);
    FIELD(Layout, atlas_height);
    FIELD(Layout, vertex_count);
    FIELD(Layout, index_count);
    FIELD(Layout, layer_count);
    FIELD(Layout, star_size);
    FIELD(Layout, canvas_width);
    FIELD(Layout, canvas_height);
    FIELD(Layout, bottom_fade);
    FIELD(Layout, neck);
    FIELD(Layout, crying);
    SHAPE(MaskDraw);
    FIELD(MaskDraw, layer);
    FIELD(MaskDraw, channel);
    FIELD(MaskDraw, first_index);
    FIELD(MaskDraw, index_count);
    FIELD(MaskDraw, weight);
    SHAPE(Draw);
    FIELD(Draw, layer);
    FIELD(Draw, kind);
    FIELD(Draw, first_index);
    FIELD(Draw, index_count);
    FIELD(Draw, opacity);
    FIELD(Draw, tint);
    FIELD(Draw, clip);
    FIELD(Draw, crown_start);
    FIELD(Draw, crown_end);
    FIELD(Draw, crown_atlas_y);
    FIELD(Draw, crown_atlas_height);
    FIELD(Draw, by_face);
    FIELD(Draw, painted);
    FIELD(Draw, neck_fade);
    SHAPE(Glint);
    FIELD(Glint, layer);
    FIELD(Glint, after);
    FIELD(Glint, corners);
    FIELD(Glint, tint);
    FIELD(Glint, opacity);
    SHAPE(Patch);
    FIELD(Patch, pixels);
    FIELD(Patch, x);
    FIELD(Patch, y);
    FIELD(Patch, width);
    FIELD(Patch, height);
    SHAPE(Frame);
    FIELD(Frame, positions);
    FIELD(Frame, masks);
    FIELD(Frame, draws);
    FIELD(Frame, glints);
    FIELD(Frame, patch);
    FIELD(Frame, vertex_count);
    FIELD(Frame, mask_count);
    FIELD(Frame, draw_count);
    FIELD(Frame, glint_count);
    FIELD(Frame, missing);
    FIELD(Frame, cry_time);
    FIELD(Frame, cry);
    FIELD(Frame, reserved);
    FIELD(Frame, time);
#undef SHAPE
#undef FIELD
}

static void write_layout(CharamoveFigure *figure) {
    CharamoveLayout l;
    CHECK(charamove_layout(figure, &l) == CHARAMOVE_OK);
    fprintf(out, "atlas %u %u", (unsigned)l.atlas_width, (unsigned)l.atlas_height);
    bytes(l.atlas, (size_t)l.atlas_width * l.atlas_height * 4);
    end();
    fprintf(out, "star %u", (unsigned)l.star_size);
    bytes(l.star, (size_t)l.star_size * l.star_size * 4);
    end();
    fprintf(out, "canvas");
    real(l.canvas_width);
    real(l.canvas_height);
    real(l.bottom_fade);
    end();
    for (uint32_t i = 0; i < l.vertex_count; i++) {
        fprintf(out, "uv %u", (unsigned)i);
        reals(l.uvs + 2 * i, 2);
        end();
    }
    for (uint32_t i = 0; i < l.index_count; i++) fprintf(out, "index %u %u\n", (unsigned)i, (unsigned)l.indices[i]);
    for (uint32_t i = 0; i < l.layer_count; i++) {
        const CharamoveLayer *layer = &l.layers[i];
        fprintf(out, "layer %u %s %s %s %u %u %u %u", (unsigned)i, layer->name, layer->role, side(layer->side), (unsigned)layer->first_vertex,
                (unsigned)layer->vertex_count, (unsigned)layer->first_index, (unsigned)layer->index_count);
        reals(layer->atlas, 4);
        end();
    }
    if (l.neck.layer >= 0) {
        fprintf(out, "neck %d", (int)l.neck.layer);
        real(l.neck.fade_start);
        real(l.neck.fade_end);
        real(l.neck.left);
        real(l.neck.right);
        reals(l.neck.atlas, 4);
        for (int i = 0; i < 16; i++) reals(l.neck.columns[i], 2);
        end();
    }
    for (int eye = 0; eye < 2; eye++) {
        if (l.crying[eye].layer >= 0) {
            fprintf(out, "crying %d %d", eye, (int)l.crying[eye].layer);
            reals(l.crying[eye].atlas, 4);
            end();
        }
    }
}

static void write_frame(const CharamoveFrame *f) {
    uint64_t time;
    memcpy(&time, &f->time, 8);
    fprintf(out, "frame %08x%08x", (unsigned)(time >> 32), (unsigned)(time & 0xffffffffu));
    real(f->cry_time);
    real(f->cry);
    end();
    for (uint32_t i = 0; i < f->vertex_count; i++) {
        fprintf(out, "at %u", (unsigned)i);
        reals(f->positions + 2 * i, 2);
        end();
    }
    for (uint32_t i = 0; i < f->mask_count; i++) {
        const CharamoveMaskDraw *m = &f->masks[i];
        fprintf(out, "mask %u %s %u %u", (unsigned)m->layer, channel(m->channel), (unsigned)m->first_index, (unsigned)m->index_count);
        real(m->weight);
        end();
    }
    for (uint32_t i = 0; i < f->draw_count; i++) {
        const CharamoveDraw *d = &f->draws[i];
        fprintf(out, "draw %u %s %u %u", (unsigned)d->layer, kind(d->kind), (unsigned)d->first_index, (unsigned)d->index_count);
        real(d->opacity);
        reals(d->tint, 3);
        fprintf(out, " %s", clip(d->clip));
        real(d->crown_start);
        real(d->crown_end);
        real(d->crown_atlas_y);
        real(d->crown_atlas_height);
        fprintf(out, " %s", by_face(d->by_face));
        real(d->painted);
        fprintf(out, " %u\n", (unsigned)d->neck_fade);
    }
    for (uint32_t i = 0; i < f->glint_count; i++) {
        const CharamoveGlint *g = &f->glints[i];
        fprintf(out, "glint %u %u", (unsigned)g->layer, (unsigned)g->after);
        for (int c = 0; c < 4; c++) reals(g->corners[c], 2);
        reals(g->tint, 3);
        real(g->opacity);
        end();
    }
    if (f->patch.pixels) {
        fprintf(out, "patch %u %u %u %u", (unsigned)f->patch.x, (unsigned)f->patch.y, (unsigned)f->patch.width, (unsigned)f->patch.height);
        bytes(f->patch.pixels, (size_t)f->patch.width * f->patch.height * 4);
        end();
    }
    const char *const *names;
    uint32_t count = charamove_unsupported(&names);
    for (uint32_t i = 0; i < count; i++) {
        if (f->missing >> i & 1) fprintf(out, "missing %s\n", names[i]);
    }
}

/* Every misuse the header names comes back as a status and a reason, and leaves the figure as she was. */
static void misuse(const uint8_t *manifest, size_t manifest_size, const uint8_t *atlas, size_t atlas_size) {
    CharamoveFigure *figure = (CharamoveFigure *)&out;
    CHECK(charamove_last_error()[0] == '\0');
    CHECK(charamove_read(manifest, manifest_size, atlas, 100, 1, &figure) == CHARAMOVE_BAD_PACKAGE && figure == NULL);
    CHECK(strstr(charamove_last_error(), "not a figure package"));
    CHECK(charamove_read((const uint8_t *)"{}", 2, atlas, atlas_size, 1, &figure) == CHARAMOVE_BAD_PACKAGE && figure == NULL);
    CHECK(charamove_read(NULL, 0, atlas, atlas_size, 1, &figure) == CHARAMOVE_INVALID_ARGUMENT && figure == NULL);
    CHECK(charamove_read(manifest, manifest_size, NULL, 0, 1, &figure) == CHARAMOVE_INVALID_ARGUMENT && figure == NULL);
    CHECK(charamove_read(manifest, SIZE_MAX, atlas, atlas_size, 1, &figure) == CHARAMOVE_INVALID_ARGUMENT && figure == NULL);
    CHECK(charamove_read(manifest, manifest_size, atlas, atlas_size, 1, NULL) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_numbers(NULL) == 0 && charamove_switches(NULL) == 0 && charamove_unsupported(NULL) == 0);
    CHECK(charamove_number_index("noSuchNumber") == -1 && strstr(charamove_last_error(), "noSuchNumber"));
    CHECK(charamove_number_index(NULL) == -1 && charamove_switch_index("headYaw") == -1 && charamove_switch_index(NULL) == -1);

    CHECK(charamove_read(manifest, manifest_size, atlas, atlas_size, 1, &figure) == CHARAMOVE_OK && figure);
    CharamoveLayout layout;
    CharamoveFrame frame;
    float value = 7;
    uint32_t on = 7;
    uint32_t yaw = (uint32_t)charamove_number_index("headYaw"), breathing = (uint32_t)charamove_switch_index("breathing");
    const float nan_value = strtof("nan", NULL), infinite = strtof("inf", NULL);
    CHECK(charamove_set(figure, 10000, 0) == CHARAMOVE_INVALID_ARGUMENT && charamove_set(figure, yaw, nan_value) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_set(figure, yaw, infinite) == CHARAMOVE_INVALID_ARGUMENT && charamove_set(NULL, yaw, 0) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_get(figure, 10000, &value) == CHARAMOVE_INVALID_ARGUMENT && charamove_get(figure, yaw, NULL) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_get_current(figure, 10000, &value) == CHARAMOVE_INVALID_ARGUMENT && value == 7);
    CHECK(charamove_set_switch(figure, 10000, 1) == CHARAMOVE_INVALID_ARGUMENT && charamove_get_switch(figure, 10000, &on) == CHARAMOVE_INVALID_ARGUMENT && on == 7);
    CHECK(charamove_get_switch(figure, breathing, NULL) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_set_pointer(figure, nan_value, 0, 1) == CHARAMOVE_INVALID_ARGUMENT && charamove_set_blink(figure, 1, nan_value) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_set_loop(figure, infinite) == CHARAMOVE_INVALID_ARGUMENT && charamove_body_lift_limit(figure, NULL) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_layout(figure, NULL) == CHARAMOVE_INVALID_ARGUMENT && charamove_layout(NULL, &layout) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_step(figure, 0.01, NULL) == CHARAMOVE_INVALID_ARGUMENT && charamove_step(figure, nan_value, &frame) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(charamove_rest(NULL) == CHARAMOVE_INVALID_ARGUMENT && charamove_blink(NULL) == CHARAMOVE_INVALID_ARGUMENT);
    /* None of it moved her clock; what is out of range is clamped, not refused. */
    CHECK(charamove_step(figure, 0.015625, &frame) == CHARAMOVE_OK && frame.time == 0.015625);
    CHECK(charamove_set(figure, yaw, 9) == CHARAMOVE_OK && charamove_get(figure, yaw, &value) == CHARAMOVE_OK && value == 1);
    CHECK(charamove_get_current(figure, yaw, &value) == CHARAMOVE_OK && value == 0);
    CHECK(charamove_get_switch(figure, breathing, &on) == CHARAMOVE_OK && on == 1);
    CHECK(charamove_set_switch(figure, breathing, 0) == CHARAMOVE_OK && charamove_get_switch(figure, breathing, &on) == CHARAMOVE_OK && on == 0);
    /* A package that cannot be read leaves her, and what she handed out. */
    CHECK(charamove_layout(figure, &layout) == CHARAMOVE_OK && charamove_step(figure, 0.015625, &frame) == CHARAMOVE_OK);
    float first = frame.positions[0];
    CHECK(charamove_replace(figure, manifest, manifest_size, atlas, 100) == CHARAMOVE_BAD_PACKAGE);
    CHECK(charamove_replace(figure, NULL, 0, atlas, atlas_size) == CHARAMOVE_INVALID_ARGUMENT);
    CHECK(frame.positions[0] == first && frame.vertex_count == layout.vertex_count && layout.layers[0].name[0] != '\0');
    CHECK(charamove_step(figure, 0.015625, &frame) == CHARAMOVE_OK && frame.time == 0.046875);
    charamove_free(figure);
    charamove_free(NULL);
}

int main(int argc, char **argv) {
    if (argc < 4) {
        fprintf(stderr, "host <script> <out> <package folder>...\n");
        return 2;
    }
    CHECK(charamove_abi_version() == CHARAMOVE_ABI_VERSION);
    FILE *script = fopen(argv[1], "rb");
    out = fopen(argv[2], "wb");
    CHECK(script && out);
    fprintf(out, "version %s\n", charamove_version());
    write_shapes();
    write_lists();

    size_t manifest_size, atlas_size;
    uint8_t *manifest = file(argv[3], "manifest.json", &manifest_size), *atlas = file(argv[3], "atlas.png", &atlas_size);
    misuse(manifest, manifest_size, atlas, atlas_size);
    free(manifest);
    free(atlas);

    CharamoveFigure *figures[FIGURES] = {0};
    char word[16], name[64];
    unsigned at, a, b;
    double x, y;
    while (fscanf(script, "%15s %u", word, &at) == 2) {
        CHECK(at < FIGURES);
        CharamoveFigure *figure = figures[at];
        fprintf(out, "%s %u\n", word, at);
        if (!strcmp(word, "read") || !strcmp(word, "replace")) {
            CHECK(fscanf(script, "%u %u", &a, &b) == 2 && a + 3 < (unsigned)argc);
            manifest = file(argv[3 + a], "manifest.json", &manifest_size);
            atlas = file(argv[3 + a], "atlas.png", &atlas_size);
            if (!strcmp(word, "read")) {
                CHECK(charamove_read(manifest, manifest_size, atlas, atlas_size, b, &figures[at]) == CHARAMOVE_OK);
            } else {
                CHECK(charamove_replace(figure, manifest, manifest_size, atlas, atlas_size) == CHARAMOVE_OK);
            }
            /* Not kept by the library: gone before she is asked anything. */
            memset(manifest, 0, manifest_size);
            memset(atlas, 0, atlas_size);
            free(manifest);
            free(atlas);
            write_layout(figures[at]);
        } else if (!strcmp(word, "set")) {
            CHECK(fscanf(script, "%63s %lf", name, &x) == 2);
            CHECK(charamove_set(figure, (uint32_t)charamove_number_index(name), (float)x) == CHARAMOVE_OK);
        } else if (!strcmp(word, "switch")) {
            CHECK(fscanf(script, "%63s %u", name, &a) == 2);
            CHECK(charamove_set_switch(figure, (uint32_t)charamove_switch_index(name), a) == CHARAMOVE_OK);
        } else if (!strcmp(word, "rest")) {
            CHECK(charamove_rest(figure) == CHARAMOVE_OK);
        } else if (!strcmp(word, "pointer")) {
            CHECK(fscanf(script, "%lf %lf %u", &x, &y, &a) == 3);
            CHECK(charamove_set_pointer(figure, x, y, a) == CHARAMOVE_OK);
        } else if (!strcmp(word, "blink")) {
            CHECK(charamove_blink(figure) == CHARAMOVE_OK);
        } else if (!strcmp(word, "lids")) {
            CHECK(fscanf(script, "%lf %lf", &x, &y) == 2);
            CHECK(charamove_set_blink(figure, (float)x, (float)y) == CHARAMOVE_OK);
        } else if (!strcmp(word, "loop")) {
            CHECK(fscanf(script, "%lf", &x) == 1);
            CHECK(charamove_set_loop(figure, x) == CHARAMOVE_OK);
        } else if (!strcmp(word, "step")) {
            CharamoveFrame frame;
            CHECK(fscanf(script, "%lf", &x) == 1);
            CHECK(charamove_step(figure, x, &frame) == CHARAMOVE_OK);
            write_frame(&frame);
        } else if (!strcmp(word, "values")) {
            const CharamoveNumber *numbers;
            const CharamoveSwitch *switches;
            uint32_t count = charamove_numbers(&numbers), on;
            float value;
            for (uint32_t i = 0; i < count; i++) {
                fprintf(out, "value %s", numbers[i].name);
                CHECK(charamove_get(figure, i, &value) == CHARAMOVE_OK);
                real(value);
                CHECK(charamove_get_current(figure, i, &value) == CHARAMOVE_OK);
                real(value);
                end();
            }
            count = charamove_switches(&switches);
            for (uint32_t i = 0; i < count; i++) {
                CHECK(charamove_get_switch(figure, i, &on) == CHARAMOVE_OK);
                fprintf(out, "stands %s %u\n", switches[i].name, (unsigned)on);
            }
            CHECK(charamove_body_lift_limit(figure, &value) == CHARAMOVE_OK);
            fprintf(out, "lift");
            real(value);
            end();
        } else if (!strcmp(word, "free")) {
            charamove_free(figure);
            figures[at] = NULL;
        } else {
            fail(word);
        }
    }
    CHECK(feof(script));
    fclose(script);
    CHECK(fclose(out) == 0);
    return 0;
}
