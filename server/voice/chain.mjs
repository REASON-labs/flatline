// The sound of a preset: settings in, an ffmpeg audio filter out. Pure, so it is tested on its
// own. Every number is checked and clamped here, so neither a preset file nor a "tune" in a
// request can put anything but numbers into the ffmpeg command.

/** A number within [min, max], or the fallback when it isn't a finite number. */
function num(v, min, max, fallback) {
  const n = typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return Math.min(max, Math.max(min, n));
}
const r = (n, d = 3) => Number(n.toFixed(d));

/**
 * The effects a preset can use, and their ranges. 0 (or off) switches an effect off.
 *   pitch     0.7..1.3   lower is deeper (1 = unchanged); the pace is kept
 *   highpass  0..400 Hz  cut the rumble below (a phone speaker can't play it anyway)
 *   lowpass   0..12000 Hz cut the air above: lower sounds more like a line or a radio
 *   presence  { freq 300..6000, gain -12..12 dB }  a bump where words are clearest
 *   compress  { threshold -60..0 dB, ratio 1..20 } even it out, so quiet words carry
 *   drive     0..24 dB   push into a soft clipper: grit
 *   echo      { delay 0..200 ms, decay 0..0.9 }    a short slap: "in the machine"
 *   loudness  -30..-8 LUFS  the final level (phones: about -16)
 *   leadIn    0..1000 ms  silence before the first word: a phone's speaker (or a Bluetooth
 *                         headset) wakes up late and would otherwise eat the first syllable
 *   fade      0..200 ms   a short fade at the end of the last word, so it doesn't stop on a click
 *   tail      0..1000 ms  silence after the last word, so the player doesn't cut the end off
 * The service applies PADDING when a preset sets none of the three; buildFilter itself adds
 * nothing you haven't asked for. Any of them set to 0 switches that one off.
 */
export const EFFECT_KEYS = ["pitch", "highpass", "lowpass", "presence", "compress", "drive", "echo", "loudness", "leadIn", "fade", "tail"];
export const PADDING = { leadIn: 250, fade: 40, tail: 150 };
/** The sample rate every voice is delivered at (loudnorm works at 192 kHz; this brings it back). */
export const OUT_RATE = 44100;

/** Merge a "tune" (from a request) over a preset's effects: only known keys, only numbers. */
export function mergeEffects(base = {}, tune = {}) {
  const out = { ...base };
  for (const k of EFFECT_KEYS) {
    if (!(k in tune)) continue;
    const v = tune[k];
    if (v && typeof v === "object") out[k] = { ...(typeof base[k] === "object" ? base[k] : {}), ...v };
    else out[k] = v;
  }
  return out;
}

/** What loudnorm's first pass reports (print_format=json), as numbers. */
const MEASURED = ["input_i", "input_tp", "input_lra", "input_thresh", "target_offset"];

/**
 * loudnorm's first-pass report, out of ffmpeg's stderr: the five numbers the second pass needs,
 * or null if they aren't all there and finite (silence reads "-inf").
 */
export function readMeasured(stderr) {
  const m = String(stderr).match(/\{[^{}]*"input_i"[^{}]*\}/g);
  if (!m) return null;
  let j;
  try { j = JSON.parse(m[m.length - 1]); } catch { return null; }
  const out = {};
  for (const k of MEASURED) {
    const n = Number(j[k]);
    if (!Number.isFinite(n)) return null;
    out[k] = n;
  }
  return out;
}

/**
 * The ffmpeg -af value for these effects, for audio at `rate` Hz.
 * `loudness` sets how loudnorm runs:
 *   undefined  one pass: loudnorm rides the gain as it goes (it pumps on short clips)
 *   "measure"  the first of two passes: everything up to loudnorm, which only reports (no edges)
 *   { input_i, input_tp, input_lra, input_thresh, target_offset }  the second pass: one fixed
 *              gain from what the first pass measured (linear), so the voice is never pumped
 */
export function buildFilter(effects = {}, rate = 22050, loudness) {
  const sr = Math.round(num(rate, 8000, 96000, 22050));
  const f = [];

  const pitch = num(effects.pitch, 0.7, 1.3, 1);
  if (Math.abs(pitch - 1) > 0.001) {
    // Play it slower (deeper), then speed it back up without changing the pitch.
    f.push(`asetrate=${Math.round(sr * pitch)}`, `aresample=${sr}`, `atempo=${r(1 / pitch, 4)}`);
  }
  const hp = num(effects.highpass, 0, 400, 0);
  if (hp > 0) f.push(`highpass=f=${Math.round(hp)}`);
  const lp = num(effects.lowpass, 0, 12000, 0);
  if (lp > 0) f.push(`lowpass=f=${Math.round(lp)}`);

  const pr = effects.presence;
  if (pr && typeof pr === "object") {
    const g = num(pr.gain, -12, 12, 0);
    if (g !== 0) f.push(`equalizer=f=${Math.round(num(pr.freq, 300, 6000, 1800))}:t=q:w=1:g=${r(g, 1)}`);
  }
  const c = effects.compress;
  if (c && typeof c === "object") {
    const ratio = num(c.ratio, 1, 20, 1);
    if (ratio > 1) f.push(`acompressor=threshold=${r(num(c.threshold, -60, 0, -20), 1)}dB:ratio=${r(ratio, 1)}:attack=5:release=80:makeup=2`);
  }
  const drive = num(effects.drive, 0, 24, 0);
  if (drive > 0) f.push(`volume=${r(drive, 1)}dB`, "asoftclip=type=tanh");

  const e = effects.echo;
  if (e && typeof e === "object") {
    const delay = num(e.delay, 0, 200, 0), decay = num(e.decay, 0, 0.9, 0);
    if (delay > 0 && decay > 0) f.push(`aecho=0.9:0.9:${Math.round(delay)}:${r(decay, 2)}`);
  }
  // Always last: a steady level, whatever came before (and headroom so nothing clips).
  const norm = `loudnorm=I=${r(num(effects.loudness, -30, -8, -16), 1)}:TP=-1.5:LRA=7`;
  if (loudness === "measure") { f.push(`${norm}:print_format=json`); return f.join(","); }
  if (loudness && typeof loudness === "object") {
    const v = (k, min, max) => r(num(loudness[k], min, max, 0), 2);
    f.push(`${norm}:measured_I=${v("input_i", -99, 0)}:measured_TP=${v("input_tp", -99, 20)}:measured_LRA=${v("input_lra", 0, 99)}` +
      `:measured_thresh=${v("input_thresh", -99, 0)}:offset=${v("target_offset", -99, 99)}:linear=true`);
  } else f.push(norm);

  // Then the edges, which must not change the level: a fade on the last word, silence in front
  // and behind. (Reversing twice fades the end without needing to know how long it is.)
  const lead = num(effects.leadIn, 0, 1000, 0), fade = num(effects.fade, 0, 200, 0), tail = num(effects.tail, 0, 1000, 0);
  if (lead > 0 || fade > 0 || tail > 0) f.push(`aresample=${OUT_RATE}`);
  if (fade > 0) f.push("areverse", `afade=t=in:d=${r(fade / 1000, 3)}`, "areverse");
  if (lead > 0) f.push(`adelay=${Math.round(lead)}:all=1`);
  if (tail > 0) f.push(`apad=pad_dur=${r(tail / 1000, 3)}`);
  return f.join(",");
}

/** What each output format needs from ffmpeg, and the content type to answer with. */
export const FORMATS = {
  m4a: { type: "audio/mp4", ext: "m4a", args: ["-c:a", "aac", "-b:a", "64k", "-movflags", "+faststart", "-f", "ipod"] },
  // mp3 at -q:a 3 (about 80-100 kbps for one voice): -q:a 5 smeared the top end into a "swirl".
  mp3: { type: "audio/mpeg", ext: "mp3", args: ["-c:a", "libmp3lame", "-q:a", "3", "-f", "mp3"] },
  ogg: { type: "audio/ogg", ext: "ogg", args: ["-c:a", "libopus", "-b:a", "32k", "-f", "ogg"] },
  wav: { type: "audio/wav", ext: "wav", args: ["-c:a", "pcm_s16le", "-f", "wav"] },
};
