# Walk sound effect sources

Every file in this folder is AI-generated audio. None is a field recording, and none comes from Epidemic Sound, Freesound, Sonniss, Pixabay, BBC RemArc, the MBTA or any other library. Walk synthesizes car engines, tires, horns, the traffic din and the fire truck siren in the browser, so they have no files.

## License check

Model: **Stable Audio 3 Small SFX** (`stabilityai/stable-audio-3-small-sfx`), run locally in WanGP on the project's own GPU box. WanGP downloads the weights as `stable_audio3_small_sfx_bf16.safetensors` from the `DeepBeepMeep/TTS` Hugging Face repository, a re-host of the Stability AI release.

The model card gives `license_name: stable-audio-community` and links its [LICENSE.md](https://huggingface.co/stabilityai/stable-audio-3-small-sfx/blob/main/LICENSE.md), the Stability AI Community License Agreement, "Last Updated: July 5, 2024". Read in full on 2026-12-27. The clauses that matter for shipping outputs:

- Outputs belong to the user. IV.c(iii): "As between You and Stability AI, You own any outputs generated from the Models or Derivative Works to the extent permitted by applicable law."
- Outputs are not Derivative Works. V: "Derivative Work(s)" ... "do not include the output of any Model." The distribution and attribution duties in IV.a ("provide a copy of this Agreement", the "Notice" file, "Powered by Stability AI") apply when distributing "the Stability AI Materials or a Derivative Work". These clips are neither, and Walk does not run the model.
- Outputs must follow the Acceptable Use Policy. IV.b: "Your use of the Stability AI Materials and Derivative Works, including any output or results of the Stability AI Materials or Derivative Works, must comply with applicable laws and regulations ... and adhere to the Documentation and Stability AI's AUP". The same clause bars using outputs "to create or improve any foundational generative AI model".
- Commercial use needs registration. III: "If You are using or distributing the Stability AI Materials for a Commercial Purpose, You must register with Stability AI". The licence ends for anyone above USD 1,000,000 annual revenue.

The [Acceptable Use Policy](https://stability.ai/use-policy) ("Effective: September 30, 2026", read 2026-12-27) prohibits, among other things, "misleading end users about the nature of outputs from Stability AI Technology (such as pretending it was made by a human)". This file, the [audio README](../README.md) and the listening page say the clips are AI-generated.

The model card also says the model "includes components redistributed under the [Gemma Terms of Use](https://ai.google.dev/gemma/terms)". Those terms ("Last modified: April 1, 2026", read 2026-12-27) say in 3.3: "Google claims no rights in Outputs you generate using Gemma. You and your users are solely responsible for Outputs and their subsequent uses." Their 3.2 use restrictions refer to the Gemma Prohibited Use Policy. Nothing here falls under it.

**Go, with two conditions.** (1) Keep the AI-generated disclosure with the files. (2) The owner confirms that Open Cambridge is a Research or Non-Commercial use, or registers at <https://stability.ai/community-license> before any commercial use. If either condition fails, remove this folder and Walk falls back to synthesized sound.

Not checked: whether a court would treat these outputs as copyrightable at all. The licence grants ownership only "to the extent permitted by applicable law".

## Generation

All sources were generated on 2026-12-27 with WanGP model type `stable_audio3_small_sfx`, 8 inference steps, guidance 1.0, solver `pingpong` (the model default). The job files did not set a negative prompt. Output: stereo WAV, 44.1 kHz. The owner listened to the 16 source clips before they were cut.

| Sound | Prompt | Length | Seeds |
| --- | --- | ---: | --- |
| bus | City diesel bus accelerating and passing by close on a street, engine roar with doppler pass by, outdoor recording | 6 s | 4106 |
| train | Subway train arriving and passing through a station, steel wheels on rails, rumble, brake squeal, no announcement, no voices | 10 s | 4204 |
| car | A single passenger car driving steadily at city speed, smooth engine hum and tire noise on asphalt, constant, recorded from the sidewalk, no pass by, no horn, no music | 8 s | 4108 |
| traffic | Steady city street traffic ambience on a busy avenue, many cars and tire hiss on asphalt, distant engines, no horns, no sirens, no voices, constant outdoor field recording | 12 s | 4209 |
| crows | Several American crows cawing overhead in a city neighborhood, outdoor field recording, no music | 8 s | 4101, 4201 |
| geese | A flock of Canada geese honking as they fly low overhead along a river, outdoor field recording | 8 s | 4102, 4202 |
| songbirds | Morning songbirds chirping and singing in city park trees, sparrows and robins, light distant traffic, natural outdoor field recording | 10 s | 4100, 4200 |
| splash | A person stepping into a shallow pond with a big water splash, then water sloshing around their legs | 4 s | 4105, 4205 |

The siren prompt (seeds 4107 and 4207) was generated and not used: its pass-by is baked in, so it cannot follow a moving truck. The unused seeds 4103, 4104 and 4206 are not shipped either.

The source WAVs stay on the GPU box under `~/wangp/outputs/walk-sound-test/<sound>/`, named `<date>-<time>_seed<NNNN>_<prompt>.wav`. They are not in the repository.

## Files

[cut.py](cut.py) rebuilds every file from those WAVs: `python3 audio/sfx/cut.py <folder with the source WAVs>`. It downmixes to mono, cuts, peak-normalizes to −3 dBFS and encodes MP3 mono 64 kbps at 44.1 kHz with `ffmpeg -c:a libmp3lame -b:a 64k`. Loops use a 0.35 s equal-power crossfade and carry 0.1 s of periodic padding at each end; Walk loops them between 0.1 s and the end minus 0.1 s. One-shots get a 10 ms fade in and 250 ms fade out.

| File | Source | Cut | Use |
| --- | --- | --- | --- |
| bus-loop.mp3 | bus, seed 4106 | 2.00 s + 1.60 s, loop | Engine loop on a live or simulated bus |
| train-loop.mp3 | train, seed 4204 | 0.20 s + 2.80 s, loop | Wheels and rumble on a live surface train |
| car-loop.mp3 | car, seed 4108 | 0.30 s + 4.50 s, loop | Engine and tyres of each nearby car, replacing the synthesized engine |
| traffic-loop.mp3 | traffic, seed 4209 | 1.00 s + 9.00 s, loop | Street traffic bed, replacing the brown-noise din |
| crow-1.mp3 | crows, seed 4101 | 0.80 s + 1.20 s | Call from a flock member |
| crow-2.mp3 | crows, seed 4101 | 6.10 s + 1.20 s | Call from a flock member |
| crow-3.mp3 | crows, seed 4201 | 5.75 s + 1.20 s | Call from a flock member |
| crow-4.mp3 | crows, seed 4201 | 1.80 s + 1.20 s | Call from a flock member |
| goose-1.mp3 | geese, seed 4102 | 0.85 s + 1.20 s | Call from a flock member |
| goose-2.mp3 | geese, seed 4102 | 2.40 s + 1.20 s | Call from a flock member |
| goose-3.mp3 | geese, seed 4202 | 2.80 s + 1.20 s | Call from a flock member |
| goose-4.mp3 | geese, seed 4202 | 4.30 s + 1.20 s | Call from a flock member |
| songbird-1.mp3 | songbirds, seed 4100 | 2.65 s + 1.50 s | Call from a flock member |
| songbird-2.mp3 | songbirds, seed 4100 | 8.35 s + 1.50 s | Call from a flock member |
| songbird-3.mp3 | songbirds, seed 4200 | 0.15 s + 1.50 s | Call from a flock member |
| songbird-4.mp3 | songbirds, seed 4200 | 5.25 s + 1.50 s | Call from a flock member |
| splash-1.mp3 | splash, seed 4105 | 0.20 s + 2.40 s | Stepping into mapped water |
| splash-2.mp3 | splash, seed 4205 | 0.20 s + 2.40 s | Stepping into mapped water |

Every generated WAV carries steady tones near 13.8, 14.8, 16.0, 16.9 and 17.7 kHz, heard as a high whine. `cut.py` low-passes every clip at 9 kHz, which leaves those tones at least 67 dB below each clip's peak (measured 2026-12-27). It also notches tones at 7.06, 8.27 and 8.61 kHz that recur in about half the WAVs, and the car take's steady tones: a 384 Hz "engine" with its harmonics, 479, 576, 675 and 960 Hz, and tones near 1.9, 2.56, 2.69, 3.79 and 4.13 kHz. Those made every passing car whine. Fainter tones near 1.71 and 3.06 kHz still sounded like a soft horn bending with Doppler, so the car loop is also low-passed at 700 Hz. What is left is a low rumble near 94 and 191 Hz with no tones above it. Laptop and phone speakers reproduce little of that range, so cars are quieter there.

Total 321,988 bytes. Some bird cuts may hold more than one overlapping call. The crowd murmur was dropped on 2026-12-27: its 7 s loop repeated too obviously. Listen on [the clip page](../../sound/sfx.html) before release.

## Adding a sound

Record the model, its licence and the clauses you relied on, the prompt, seed and settings, the date and the exact cut. Do not add a clip whose licence forbids redistributing it as a standalone file.
