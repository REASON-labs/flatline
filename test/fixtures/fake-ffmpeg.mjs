#!/usr/bin/env node
// Stands in for ffmpeg in tests: copies -i INPUT to the last argument and logs the arguments.
import { copyFileSync, appendFileSync } from "node:fs";
const a = process.argv.slice(2);
if (process.env.FAKE_LOG) appendFileSync(process.env.FAKE_LOG, JSON.stringify({ ffmpeg: a }) + "\n");
if (process.env.FAKE_FFMPEG_FAIL) { console.error("boom"); process.exit(1); }
// loudnorm's first pass (-f null -): report made-up measurements the way ffmpeg does, on stderr.
if (a.at(-1) === "-" && a.includes("null")) {
  if (!process.env.FAKE_NO_MEASURE) console.error('[Parsed_loudnorm_0 @ 0x0]\n{\n\t"input_i" : "-24.10",\n\t"input_tp" : "-3.20",\n\t"input_lra" : "4.00",\n\t"input_thresh" : "-34.50",\n\t"output_i" : "-16.00",\n\t"target_offset" : "0.30"\n}');
  process.exit(0);
}
copyFileSync(a[a.indexOf("-i") + 1], a[a.length - 1]);
