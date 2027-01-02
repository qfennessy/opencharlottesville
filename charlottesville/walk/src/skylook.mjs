// The colours and strengths of the real sun's light (sun.mjs), by how high it stands. Pure. The colours are drawn:
// only the sun's place is computed, and no weather is known.
export const smooth = (a, b, x) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// By the sun's height in degrees. The top one matches the walk's opening light (light.mjs TUNE).
const AT = [
  {alt: -12, sun: 0x9db4ff, strength: 0.4, sky: 0x7388bd, ground: 0x4c465a, fill: 1.4, haze: 0x222b47, high: 0x060a1c, low: 0x202a49, halo: 0x20263a,
    foliage: 0xffffff, leaf: 1, cool: [0.9, 0.95, 1.1], warm: [1.04, 1, 0.94]},
  {alt: -5, sun: 0x93a6e4, strength: 0.55, sky: 0x6d84b6, ground: 0x494754, fill: 1.35, haze: 0x505f85, high: 0x18295a, low: 0x6c6890, halo: 0xb06e62,
    foliage: 0xe6e9f2, leaf: 1.05, cool: [0.86, 0.92, 1.1], warm: [1.08, 1, 0.9]},
  {alt: 0, sun: 0xff9455, strength: 1.3, sky: 0xaab4e2, ground: 0x9a8078, fill: 1.3, haze: 0xbd9a95, high: 0x35528f, low: 0xee9c74, halo: 0xff8a45,
    foliage: 0xf0d6c4, leaf: 1.2, cool: [0.74, 0.82, 1.08], warm: [1.14, 0.98, 0.82]},
  {alt: 7, sun: 0xffbc77, strength: 3.1, sky: 0xc1d6ff, ground: 0xedc6b3, fill: 1.2, haze: 0xebd2c2, high: 0x4a6cab, low: 0xffcaa4, halo: 0xffad53,
    foliage: 0xf2d2b4, leaf: 1.35, cool: [0.68, 0.79, 1.02], warm: [1.13, 1.01, 0.83]},
  {alt: 18, sun: 0xffe3b8, strength: 3.2, sky: 0xd6e6fb, ground: 0xdccfc0, fill: 1.4, haze: 0xe2e2dc, high: 0x3f84cc, low: 0xf2e8d8, halo: 0xffdc9e,
    foliage: 0xfff6ea, leaf: 1.45, cool: [0.76, 0.86, 1.04], warm: [1.12, 1.04, 0.89]},
  {alt: 40, sun: 0xfff3e4, strength: 3.2, sky: 0xe6f0fa, ground: 0xc8ccbd, fill: 1.45, haze: 0xdce6ec, high: 0x3c86d4, low: 0xe4ecf0, halo: 0xfff2da,
    foliage: 0xeef6e0, leaf: 1.5, cool: [0.8, 0.88, 1.02], warm: [1.13, 1.05, 0.92]},
];
const mix = (a, b, t) => a + (b - a) * t;
const hex = (a, b, t) => [16, 8, 0].reduce((out, s) => out | Math.round(mix((a >> s) & 255, (b >> s) & 255, t)) << s, 0);

/** The light at a height of the sun. */
export function lightAt(altitude) {
  const above = AT.findIndex(k => k.alt >= altitude), i = above < 0 ? AT.length - 1 : Math.max(1, above);
  const a = AT[i - 1], b = AT[i], t = Math.min(1, Math.max(0, (altitude - a.alt) / (b.alt - a.alt))), out = {};
  for (const key of ["sun", "sky", "ground", "haze", "high", "low", "halo", "foliage"]) out[key] = hex(a[key], b[key], t);
  for (const key of ["strength", "fill", "leaf"]) out[key] = mix(a[key], b[key], t);
  for (const key of ["cool", "warm"]) out[key] = a[key].map((v, k) => mix(v, b[key][k], t));
  out.night = 1 - smooth(-10, -2, altitude);        // stars and moon
  out.glow = 0.15 + 0.85 * (1 - smooth(-5, 14, altitude)); // lamps in rooms
  out.day = 0.05 + 0.95 * smooth(-6, 14, altitude);  // daylight in rooms
  out.depth = 1.25 - 0.7 * (1 - smooth(-6, 4, altitude));
  out.lamps = altitude < 0.5;                        // street lamps, headlights, lit signs
  out.shadows = altitude > 1.5;
  return out;
}

/** How far into the night the clock is, 0 in the evening to 1 in the small hours: fewer windows are lit. Drawn. */
export function lateness(minutes) {
  const h = ((minutes / 60 + 12) % 24) - 12; // hours from midnight, -12 to 12
  return smooth(-3, 1, h) * (1 - 0.8 * smooth(5, 7.5, h));
}
