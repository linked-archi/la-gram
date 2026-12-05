/**
 * Step 1: narration audio, one file per scene, and its duration.
 *
 *   node scripts/video/narrate.mjs                 macOS `say` (VOICE=Samantha by default)
 *   TTS=polly node scripts/video/narrate.mjs       Amazon Polly neural (needs the aws CLI + credentials)
 *   TTS=elevenlabs ELEVENLABS_API_KEY=… ELEVENLABS_VOICE=… node scripts/video/narrate.mjs
 *
 * Writes build/video/audio/<id>.m4a and build/video/durations.json.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { SCENES } from './scenes.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'build/video/audio');
mkdirSync(OUT, { recursive: true });
const TTS = process.env.TTS ?? 'say';
const run = (cmd, args) => execFileSync(cmd, args, { stdio: ['ignore', 'pipe', 'inherit'] }).toString();

async function synth(text, raw) {
  if (TTS === 'say') {
    run('say', ['-v', process.env.VOICE ?? 'Samantha', '-r', process.env.RATE ?? '175', '-o', raw + '.aiff', text]);
    return raw + '.aiff';
  }
  if (TTS === 'polly') {
    run('aws', ['polly', 'synthesize-speech', '--engine', 'neural', '--output-format', 'mp3',
      '--voice-id', process.env.VOICE ?? 'Matthew', '--text', text, raw + '.mp3']);
    return raw + '.mp3';
  }
  if (TTS === 'elevenlabs') {
    const res = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${process.env.ELEVENLABS_VOICE}`, {
      method: 'POST',
      headers: { 'xi-api-key': process.env.ELEVENLABS_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2' }),
    });
    if (!res.ok) throw new Error(`ElevenLabs: ${res.status} ${await res.text()}`);
    writeFileSync(raw + '.mp3', Buffer.from(await res.arrayBuffer()));
    return raw + '.mp3';
  }
  throw new Error(`Unknown TTS=${TTS}`);
}

const durations = {};
for (const scene of SCENES) {
  const raw = path.join(OUT, scene.id + '.raw');
  const src = await synth(scene.narration, raw);
  const m4a = path.join(OUT, scene.id + '.m4a');
  run('ffmpeg', ['-y', '-loglevel', 'error', '-i', src, '-ar', '48000', '-ac', '2', '-c:a', 'aac', '-b:a', '192k', m4a]);
  durations[scene.id] = Number(run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', m4a]).trim());
  console.log(`${scene.id}: ${durations[scene.id].toFixed(1)} s`);
}
writeFileSync(path.join(ROOT, 'build/video/durations.json'), JSON.stringify(durations, null, 2));
