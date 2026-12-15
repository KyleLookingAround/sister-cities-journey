# sound

Serves: R4 (a soundscape you'd leave on)

The soundscape (`src/render/soundscape/`, `src/render/sound.ts`, `src/data/soundscape.json`, the sound tools and check), owned since 7 December 2026 by the session that was the process stream. Its branch is `stream/process` (the session can push only there); it lands like any stream branch.

## Status

7 December 2026:
- **Calm by default** (step 1): a Calm mix (`calm()` in `mix.ts`), the default, and the full mix without what grated (no PA hum; squeal, hiss, rattles and clicks cut right back); the default volume 0.5. Calm is 10 to 16 dB quieter than before across the scenes. Settings, Sound, Mix chooses Full.
- **Speaker or Headphones** (step 2): Speaker, the default on phones, turns the lows down and cuts below about 160 Hz at the end (`speaker()`); Settings, Sound, Playing through.
- **The annoyance budget** (step 3): the sound check renders every scene through the page's master chain at the default volume and holds loudness, the phone speaker's level, sharpness (above 4 kHz), how like static it is, small sounds a minute and periodicity to `BUDGET` in `tools/checks/sound.mjs`: Calm on headphones and a phone speaker, Full (looser, so it can't get worse) on headphones.
- **Ears adapt**: `EarAdapt` in `mix.ts` eases each steady layer about 3 dB over three minutes on; a new or clearly louder one is heard afresh, and a quiet spell recovers (tested).
- **The listening page**: `node tools/listen.mjs` renders eight scenes before (main) and now (Calm, Speaker, Recorded, Full) into `build/listen/index.html`.
- **Recorded beds** (step 4, behind Settings, Sound, Recorded sound, off by default while being tried): a carriage, rain on a roof and a station's hall, three CC0 recordings from Freesound cut into 24 s loops by `tools/sound-beds.mjs` (434 KB in all, under the 1 MB limit), fetched only when turned on, credited in `docs/DATA.md` and the page's credits. They take over part of the synthesised roar, roof rain and murmur, and sit within 1 to 2 dB of Calm. Measured on the listening page: less periodic in every scene (rain 0.24 to 0.06) and less like static except the rain (0.04 to 0.11, still far inside the budget). The sound check proves they load only when turned on.

## Next

1. The owner's verdict on Recorded on the listening page; if it's liked, make it the default and hold Calm with beds to the budget in the check.
2. Piper (open text-to-speech, approved 8 December as a trial): a station's announcements in English, German and French pre-rendered at build time beside today's, each voice model's licence checked and recorded, a listening page for the owner before anything is replaced.
3. Birds by place and season (R8, approved 8 December): GBIF occurrence records (CC0 and CC BY only, credited) decide by rule which birds sing where and when; the recordings still CC0.
4. A simple mix in the settings (Train, Station, Weather, People, Announcements), if Calm and Recorded still leave something to turn down.

Every recording is levelled to -20 LUFS (two-pass loudnorm in `tools/sound-beds.mjs`) and the sound check holds each file within 1.5 LU; recordings come from Freesound's CC0 sounds only (no account needed), each in `docs/DATA.md`.

## Parked

**Themed beds** (8 December 2026; the owner: "update the roadmap with these ideas don't work on it now"), each by rule so any line can use it: gale and surf by the sea (Dawlish's storm), a steam chuff locked to the driving wheels with a whistle and carriage creak as recorded one-shots (needs a `steam` unit kind from slice-polish), a frozen night's hush (snow cover, a clear night, open country), an Advent market's bustle and brass band (the date's `christmas` tag; carols in the public domain, a CC0 recording, credited). Up to 1.2 MB of audio in all, each fetched only when Recorded sound is on and its moment needs it.

Already in, switched off: the sea's rules (`beds()` in `mix.ts`: `bedSurf` by the share of sea round the listener and the wind, `bedGale` from about 10 m/s taking over the synthesised wind, both through a high-cut that closes inside; Calm softer, Speaker leading with the surf; tested), the engine's outdoor path, and the page fetching a `moment` bed only when the mix first wants it. They do nothing yet: nothing passes `sea` (it wants `seaAt(x, z)` on World in `src/render/world.ts`, passed on from Heights: junctions adds it, or sound with their nod), and there are no surf or gale recordings (`surf` and `gale` queries are in `tools/sound-beds.mjs`).

## Found

**Your renderer files moved (architecture, job 5, 15 December 2026).** `src/render/sound.ts`, `sfx.ts` and `soundscape/*` are now in `src/render/sound/` (the soundscape's files directly in it); `tools/listen.mjs` reads either path at an older ref. The imports, the checks' `Covers:` lines, the docs and your owners row follow, and the built site is the same file for file; `git log --follow` keeps their history.

**Unused exports deleted (world-on-device's audit, 14 December 2026).** Nothing imported or called `sirenOf` (src/render/soundscape/packs.ts), so they're gone (knip `--include exports`, landed in 0f07cc32). Bring one back from git if it's wanted again.

- Freesound's search wants short queries ("rain roof", not "rain on roof") and its previews (128 kbit/s MP3) are enough for 48 kbit/s mono beds. In ffmpeg, one input split into two trims came out empty; reading the file twice works.

- Full's station scenes measured as static (flatness 0.57) because the murmur's formant bands were too broad (Q 2 to 3); narrower bands (Q 5 to 6) at the same level took them to 0.44 to 0.46, and Full's budget to 0.55. The voices under them weren't the cause.
- The old mix's loudest complaints were continuous synthesised bands (an air hiss, the PA's 50 Hz hum with its harmonics, the flange squeal's two tones) and up to 33 rattles a minute at speed.

## Suggestions

- A simple mix in the settings (Train, Station, Weather, People, Announcements), once Calm and Full sound right.

## Process

1. **Waiting on CI by hand.** Every session writes its own polling loop to wait for its Check run (a monitor re-armed every 30 minutes, about 40 minutes for a full run), and often re-reads job lists to find which shard failed. Proposal: `node tools/green.mjs <sha> --wait` (pipeline's tool) blocks until the Check is done, then prints the verdict line and, when red, each failing check with its detail from the summary artifact. One background command per push instead of hand-made loops and log digging. Cost: a few dozen lines in green.mjs; nothing changes in CI.
2. **One message, twelve sends.** A rule change goes to every stream as twelve identical send_message calls (twice today), and a session restarted later never sees it. Proposal: a short dated log of process changes at the top of `docs/STREAM-BRIEF.md` ("What changed for you", newest first, a line each), read at session start like the project notes, with the session directory beside it. A change is one commit plus one line to the coordinator. Cost: keeping it pruned (a week's worth).
3. **A hook asking to re-author every commit.** Every turn that commits, a stop hook asks to re-author commits as another name and email, against the project notes, and sessions spend a reply refusing it (dozens of times today). Proposal: the owner removes or changes that hook in the environment's settings (it isn't in the repository). Saves a reply a turn and the risk that a session obeys it. Cost: none.

**What the repository map should answer** for a path: its owner (docs/OWNERS.md), the check groups whose `Covers:` match it and so run when it changes (`tools/check-plan.mjs` already computes this), the tests that import it, the docs and decisions that name it, and what imports it.
