# Training the Sound finder's listener

The Sound finder sorts each sound it hears into music, voice, ambiance or event, and says whether a voice is heard
(spoken or sung). It does so with two logistic regressions whose weights sit in `docs/sound-finder/index.html`
(`LM_KIND`, `LM_VOICE`). These scripts rebuild them. The study, with the results, is the project doc
`claude/261130_sound_classifier_study.md`.

1. Datasets, cloned under `/tmp/ds` (all from GitHub):
   ESC-50 (`karolpiczak/ESC-50`), GTZAN genres (`shreekanthsenthil/Genre-Classification`, folder `genres`),
   GTZAN music-speech (`audiocontentanalysis/dataset-gtzan-musicspeech`), LibriSpeech excerpts
   (`aravindnatarajan/SpeakerRecognition`, 18 files per speaker), Freesound speech (`voxserv/audio_quality_testing_samples`),
   Free Spoken Digit (`Jakobovski/free-spoken-digit-dataset`), MIR-1K (`ryanwhite04/MIR-1K`, folder `UndividedWavfile`).
2. `python3 list.py` writes the labelled list.
3. `node extract.js 0 2 /tmp/ml/feat0.jsonl` and `node extract.js 1 2 /tmp/ml/feat1.jsonl` (ffmpeg needed) run the page's
   own listening code on every file, its 5 s and 12 s crops; `node extract_mir.js 0 1 /tmp/ml/mir.jsonl` mixes MIR-1K
   voices over their accompaniment.
4. `python3 train2.py` (kind) and `python3 voice2.py` (voice) validate by groups and export the weights
   (`/tmp/ml/model.json`, `/tmp/ml/voice2.json`); paste them into `LM_KIND` and `LM_VOICE`.
5. `node verify.js kind` and `node verify.js word` check the page's code on real files.

Set `ML` to use another folder than `/tmp/ml`.

## The second stage: ambiance or event, from the troubadour's own marks

`python3 stage2.py marks/*.json` retrains it from the answers of Rate by ear ('Download my answers'), validates it
one sound at a time and prints the weights to paste into `S2`. Marks made from version 8 also carry the first
stage's own probabilities (`pc`), the title's words (`kw`) and the whole file's shape (`whole`: loudness and
brightness spread between thirds, quiet at the start and at the end, how well the end joins the start). Once a few
hundred marks carry them, try them as features of the second stage.

## Blends (2 Dec.)

The listener now answers with a blend: how much music, ambiance and event a sound is (`blend`). `train3.py`
retrains the kind model with the ESC-50 classes that sit between an ambiance and an event (footsteps, clapping,
pouring water, typing, snoring, saw, siren…) as half one, half the other, and exports `model3.json` for `LM_KIND`.
Rate by ear's ring gives the troubadour's own blends; `stage2.py` weighs ambiance and event by them.

## Everyone's answers (4 Dec.)

Rate by ear sends each answer anonymously to GoatCounter (open source), with the sound's address, length, title and
tags. Every week the workflow `sound-index.yml` reads them back (`tools/sound-index/counts.mjs`) into
`marks/community/`, one mark per sound (blends averaged, the middle mark), then hears each sound with the page's own
code so the marks carry `F` and `pc`. `python3 stage2.py marks/*.json marks/community/*.json` learns from all of them;
where Arthur marked the same sound, his answer wins.
