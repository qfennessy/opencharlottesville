#!/usr/bin/env python3
"""Cut the Walk sound effect clips from the generated source WAVs.

Usage: python3 audio/sfx/cut.py SOURCE_DIR [OUT_DIR]

SOURCE_DIR holds one folder per sound (bus, car, crows, geese,
songbirds, splash, traffic, train), each with the Stable Audio 3 Small SFX WAVs named
"..._seed<NNNN>_...wav". See SOURCES.md for the prompts and settings.

Every output is mono MP3 at 64 kbps, 44.1 kHz. Loops are written as a
periodic signal of LOOP seconds plus PAD seconds of continuation at each
end, so decoders that keep or trim MP3 encoder delay both loop cleanly
between PAD and PAD + LOOP. Every clip is low-passed at 9 kHz to remove
the generator's high tones. One-shots get a short fade in and out and are
peak-normalized. Needs only ffmpeg and the Python standard library.
"""

import array
import glob
import math
import os
import subprocess
import sys

RATE = 44100
# The generator leaves steady tones near 13.8, 14.8, 16.0, 16.9 and 17.7 kHz
# in every output, heard as a high whine. Street sounds lose nothing real
# above 9 kHz, so a steep low-pass removes them.
DEWHINE = ",".join(["lowpass=f=9000"] * 4)


def extra_lowpass(folder):
    f = SOURCE_LOWPASS.get(folder)
    return "".join(f",lowpass=f={f}" for _ in range(4)) if f else ""


def notches(freqs):
    return "".join(f",equalizer=f={f}:t=q:w=12:g=-30" for f in freqs)


# Narrower tones below the cut-off, found in about half the generated WAVs.
COMMON_TONES = [7063, 8269, 8614]
# Tones in one source only. The car take's "engine" is a steady 384 Hz tone
# with harmonics, far higher than a real engine, plus tones near 2.56 and
# 2.69 kHz. Each passing car turned them into a whine. Removing them leaves
# tyre roar and a low rumble.
SOURCE_TONES = {"car": [384, 479, 576, 675, 769, 960, 1154, 1539, 1911, 2560, 2690, 3789, 4134]}
# Fainter tones near 1.71 and 3.06 kHz still read as a soft horn bending with
# Doppler as each car passed. The car loop keeps only its rumble below 700 Hz.
SOURCE_LOWPASS = {"car": 700}
PAD = 0.1
XFADE = 0.35
PEAK = 10 ** (-3 / 20)

# name, folder, seed, start s, length s, kind
CUTS = [
    ("bus-loop", "bus", 4106, 2.0, 1.6, "loop"),
    ("train-loop", "train", 4204, 0.2, 2.8, "loop"),
    ("car-loop", "car", 4108, 0.3, 4.5, "loop"),
    ("traffic-loop", "traffic", 4209, 1.0, 9.0, "loop"),
    ("crow-1", "crows", 4101, 0.8, 1.2, "shot"),
    ("crow-2", "crows", 4101, 6.1, 1.2, "shot"),
    ("crow-3", "crows", 4201, 5.75, 1.2, "shot"),
    ("crow-4", "crows", 4201, 1.8, 1.2, "shot"),
    ("goose-1", "geese", 4102, 0.85, 1.2, "shot"),
    ("goose-2", "geese", 4102, 2.4, 1.2, "shot"),
    ("goose-3", "geese", 4202, 2.8, 1.2, "shot"),
    ("goose-4", "geese", 4202, 4.3, 1.2, "shot"),
    ("songbird-1", "songbirds", 4100, 2.65, 1.5, "shot"),
    ("songbird-2", "songbirds", 4100, 8.35, 1.5, "shot"),
    ("songbird-3", "songbirds", 4200, 0.15, 1.5, "shot"),
    ("songbird-4", "songbirds", 4200, 5.25, 1.5, "shot"),
    ("splash-1", "splash", 4105, 0.2, 2.4, "shot"),
    ("splash-2", "splash", 4205, 0.2, 2.4, "shot"),
]


def source(root, folder, seed):
    found = glob.glob(os.path.join(root, folder, f"*seed{seed}_*.wav"))
    if len(found) != 1:
        sys.exit(f"expected one WAV for {folder} seed {seed}, found {len(found)}")
    return found[0]


def decode(path, folder=""):
    raw = subprocess.run(
        ["ffmpeg", "-v", "error", "-i", path, "-af", DEWHINE + notches(COMMON_TONES + SOURCE_TONES.get(folder, [])) + extra_lowpass(folder), "-ac", "1", "-ar", str(RATE), "-f", "f32le", "-"],
        check=True, capture_output=True,
    ).stdout
    samples = array.array("f")
    samples.frombytes(raw)
    return samples


def encode(samples, path):
    subprocess.run(
        ["ffmpeg", "-v", "error", "-y", "-f", "f32le", "-ar", str(RATE), "-ac", "1", "-i", "-",
         "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", "64k", path],
        check=True, input=samples.tobytes(),
    )


def normalize(samples, gain_db=0.0):
    peak = max((abs(v) for v in samples), default=0.0) or 1.0
    gain = PEAK / peak * 10 ** (gain_db / 20)
    return array.array("f", (v * gain for v in samples))


def loop(x, start, length):
    """Equal-power crossfade the segment's tail into its head; pad both ends."""
    n, f = int(length * RATE), int(XFADE * RATE)
    s = int(start * RATE)
    if s + n + f > len(x):
        sys.exit("loop segment runs past the end of the source")
    body = array.array("f", x[s:s + n])
    for i in range(f):
        t = i / f
        body[i] = x[s + i] * math.sin(t * math.pi / 2) + x[s + n + i] * math.cos(t * math.pi / 2)
    p = int(PAD * RATE)
    return body[n - p:] + body + body[:p]


def shot(x, start, length):
    s, n = int(start * RATE), int(length * RATE)
    seg = array.array("f", x[s:s + n])
    fin, fout = int(0.01 * RATE), int(0.25 * RATE)
    for i in range(min(fin, len(seg))):
        seg[i] *= i / fin
    for i in range(min(fout, len(seg))):
        seg[-1 - i] *= i / fout
    return seg


def main():
    if len(sys.argv) < 2:
        sys.exit(__doc__)
    root = sys.argv[1]
    out = sys.argv[2] if len(sys.argv) > 2 else os.path.dirname(os.path.abspath(__file__))
    cache = {}
    for name, folder, seed, start, length, kind in CUTS:
        key = (folder, seed)
        if key not in cache:
            cache[key] = decode(source(root, folder, seed), folder)
        x = cache[key]
        clip = loop(x, start, length) if kind == "loop" else shot(x, start, length)
        encode(normalize(clip), os.path.join(out, f"{name}.mp3"))
        print(f"{name}.mp3  {folder} seed {seed}  {start:.2f}s + {length:.2f}s  {kind}")


if __name__ == "__main__":
    main()
