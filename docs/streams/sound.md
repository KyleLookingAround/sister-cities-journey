# sound

Serves: R4 (a soundscape you'd leave on)

The soundscape (`src/render/soundscape/`, `src/render/sound.ts`, `src/data/soundscape.json`, the sound tools and check), owned since 7 December 2026 by the session that was the process stream. Its branch is `stream/process` (the session can push only there); it lands like any stream branch.

## Status

7 December 2026:
- **Calm by default** (step 1): a Calm mix (`calm()` in `mix.ts`), the default, and the full mix without what grated (no PA hum; squeal, hiss, rattles and clicks cut right back); the default volume 0.5. Calm is 10 to 16 dB quieter than before across the scenes. Settings, Sound, Mix chooses Full.
- **Speaker or Headphones** (step 2): Speaker, the default on phones, turns the lows down and cuts below about 160 Hz at the end (`speaker()`); Settings, Sound, Playing through.
- **The listening page**: `node tools/listen.mjs` renders eight scenes before (main) and now, Calm and Full, into `build/listen/index.html`.

## Next

1. An annoyance budget in the sound check (loudness, sharpness, how like static, small sounds a minute, periodicity), measured through the audio tap on a phone speaker's response and on headphones, so CI holds it.
2. Ears adapt: a layer that's been on a few minutes eases down; new ones fade in slowly.
3. Recorded beds (carriage, rain, stations) from CC0 recordings, credited in `docs/DATA.md`, loaded lazily, asking the coordinator before passing 1 MB in all; synthesis kept for what follows the sim.

## Found

- The old mix's loudest complaints were continuous synthesised bands (an air hiss, the PA's 50 Hz hum with its harmonics, the flange squeal's two tones) and up to 33 rattles a minute at speed.

## Suggestions

- A simple mix in the settings (Train, Station, Weather, People, Announcements), once Calm and Full sound right.
