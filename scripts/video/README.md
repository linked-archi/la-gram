# User-guide video

A narrated walkthrough of la-gram, generated end to end, so it can be re-made whenever the UI changes.

```
brew install ffmpeg            # once
npm run build:web
npm run video                  # narrate → record → assemble
open build/video/la-gram-guide.mp4
```

| Step | Script | Output (build/video/) |
|---|---|---|
| 1. Narration | `narrate.mjs` | `audio/<scene>.m4a`, `durations.json` |
| 2. Recording | `record.mjs [scene …]` | `clips/<scene>.webm`, `trims.json` |
| 3. Assembly | `assemble.mjs` | `la-gram-guide.mp4`, `.srt`, `.vtt` |

**Edit the story** in `scenes.mjs`: each scene has a title card, narration text and the steps shown while it is spoken.
The recording waits for each narration's length, so re-run `narrate` before `record` when you change text.
To re-shoot one scene: `node scripts/video/record.mjs 04-validation && node scripts/video/assemble.mjs`.

**Voices**
- Default: macOS `say` (`VOICE=Samantha RATE=175`) — free, good for drafts.
- `TTS=polly VOICE=Matthew` — Amazon Polly neural; needs the aws CLI and credentials.
- `TTS=elevenlabs ELEVENLABS_API_KEY=… ELEVENLABS_VOICE=<voice id>` — the most natural.
- Your own voice: record `build/video/audio/<scene>.m4a` yourself, then run `ffprobe` durations into `durations.json` (or just run narrate once and replace the files at similar length).

`BURN_SUBS=1` draws subtitles into the picture; otherwise upload the `.srt`/`.vtt` alongside.
