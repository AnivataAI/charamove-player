// Of a sleeve that is raised, some of the cloth is drawn out one way and not the other. What the fragments of surfaces
// (shaders.ts) read its colour with then, so that a line along it has no teeth.

export const EVEN_LINES = /* glsl */`
/** How far the cloth here is drawn out one way and not the other, 0 to 1: 0 as it was drawn, however near one looks. */
float drawnOut(vec2 across, vec2 down) {
  float all = dot(across, across) + dot(down, down);
  float area = abs(across.x * down.y - across.y * down.x);
  float apart = sqrt(max(0.0, all * all - 4.0 * area * area));
  float most = sqrt(0.5 * (all + apart)), least = sqrt(max(0.0, 0.5 * (all - apart)));
  return smoothstep(1.2, 1.7, most / max(least, 1e-4)) * (1.0 - smoothstep(0.5, 0.9, least));
}
float g_out = 0.0;   // that, on a sleeve that is raised
/** The colour there, where the cloth is drawn out one way. A line one point broad goes from row to row in steps, and drawn out these are teeth: it is evened along itself, not across, so that it stays as sharp as it is. */
vec4 along(Picture p, vec2 drawn, float out_) {
  vec4 plain = texel(p, drawn);
  if (out_ <= 0.0) return plain;
  float g[16];
  for (int i = 0; i < 16; i++) { vec4 c = texel(p, drawn + vec2(float(i % 4), float(i / 4)) - 1.5); g[i] = dot(c.rgb, vec3(0.299, 0.587, 0.114)); }
  vec3 t = vec3(0.0);
  for (int y = 0; y < 3; y++) for (int x = 0; x < 3; x++) {
    int i = y * 4 + x;
    vec2 d = 0.5 * vec2(g[i + 1] + g[i + 5] - g[i] - g[i + 4], g[i + 4] + g[i + 5] - g[i] - g[i + 1]);
    t += vec3(d.x * d.x, d.y * d.y, d.x * d.y);
  }
  float apart = sqrt((t.x - t.y) * (t.x - t.y) + 4.0 * t.z * t.z), all = t.x + t.y;
  float line = smoothstep(0.3, 0.7, apart / (all + 1e-5)) * smoothstep(0.0002, 0.002, all);
  if (line <= 0.0) return plain;
  float turn = 0.5 * atan(2.0 * t.z, t.x - t.y);
  vec2 way = vec2(-sin(turn), cos(turn));
  vec4 sum = plain; float n = 1.0;
  for (int i = 1; i <= 4; i++) {
    float w = exp(-0.5 * float(i * i) / 4.0);
    vec4 a = texel(p, drawn + way * float(i) * 0.75), b = texel(p, drawn - way * float(i) * 0.75);
    sum += w * (a + b); n += 2.0 * w;
  }
  return vec4(mix(plain.rgb, sum.rgb / n, line * out_), plain.a);
}
`
