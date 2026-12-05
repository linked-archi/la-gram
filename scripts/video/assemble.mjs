/**
 * Step 3: the finished video.
 *
 *   node scripts/video/assemble.mjs            → build/video/la-gram-guide.mp4 (+ .srt, .vtt)
 *   BURN_SUBS=1 node scripts/video/assemble.mjs   subtitles drawn into the picture
 *
 * Per scene: a 2.5 s title card, then the clip (load time cut) with its narration.
 * The clip is extended on its last frame if the narration is longer.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENES } from './scenes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'build/video');
const CARD_S = 2.5;
const ff = (args) => execFileSync('ffmpeg', ['-y', '-loglevel', 'error', ...args], { stdio: 'inherit' });
const durations = JSON.parse(readFileSync(path.join(OUT, 'durations.json'), 'utf8'));
const trims = JSON.parse(readFileSync(path.join(OUT, 'trims.json'), 'utf8'));
const esc = (s) => s.replace(/\\/g, '\\\\').replace(/:/g, '\\:').replace(/'/g, '\u2019');
const VOPT = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-r', '30', '-c:a', 'aac', '-ar', '48000', '-ac', '2'];

const parts = [];
const cues = [];
let t = 0;
for (const [i, s] of SCENES.entries()) {
  const card = path.join(OUT, `part-${s.id}-card.mp4`);
  ff(['-f', 'lavfi', '-i', `color=c=0x1f2a44:s=1920x1080:d=${CARD_S}`, '-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=stereo',
    '-vf', `drawtext=text='${esc(s.title)}':fontcolor=white:fontsize=72:x=(w-tw)/2:y=(h-th)/2,` +
      `drawtext=text='${i + 1} / ${SCENES.length}':fontcolor=0xaab4cc:fontsize=32:x=(w-tw)/2:y=h/2+80,fade=in:0:15,fade=out:st=${CARD_S - 0.4}:d=0.4`,
    '-t', String(CARD_S), ...VOPT, card]);
  const dur = durations[s.id] + 0.8;
  const scene = path.join(OUT, `part-${s.id}.mp4`);
  ff(['-ss', String(trims[s.id] ?? 0), '-i', path.join(OUT, 'clips', s.id + '.webm'), '-i', path.join(OUT, 'audio', s.id + '.m4a'),
    '-filter_complex', `[0:v]tpad=stop_mode=clone:stop_duration=30,trim=duration=${dur},setpts=PTS-STARTPTS[v];[1:a]apad,atrim=duration=${dur}[a]`,
    '-map', '[v]', '-map', '[a]', ...VOPT, scene]);
  parts.push(card, scene);
  t += CARD_S;
  cues.push({ start: t, end: t + durations[s.id], text: s.narration });
  t += dur;
}

const list = path.join(OUT, 'parts.txt');
writeFileSync(list, parts.map((p) => `file '${p}'`).join('\n'));
const ts = (x, sep) => new Date(x * 1000).toISOString().slice(11, 23).replace('.', sep);
const srt = path.join(OUT, 'la-gram-guide.srt');
writeFileSync(srt, cues.map((c, i) => `${i + 1}\n${ts(c.start, ',')} --> ${ts(c.end, ',')}\n${c.text}\n`).join('\n'));
writeFileSync(path.join(OUT, 'la-gram-guide.vtt'), 'WEBVTT\n\n' + cues.map((c) => `${ts(c.start, '.')} --> ${ts(c.end, '.')}\n${c.text}\n`).join('\n'));

const final = path.join(OUT, 'la-gram-guide.mp4');
if (process.env.BURN_SUBS) {
  ff(['-f', 'concat', '-safe', '0', '-i', list, '-vf', `subtitles=${srt}:force_style='FontSize=20,MarginV=40'`, ...VOPT, final]);
} else {
  ff(['-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', '-movflags', '+faststart', final]);
}
console.log(`${path.relative(ROOT, final)}: ${t.toFixed(1)} s`);
