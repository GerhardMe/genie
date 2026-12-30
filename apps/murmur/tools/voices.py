#!/usr/bin/env python3
"""Makes web/voices.ogg and web/voices.json from Norwegian recordings (run by hand, not by the build).

  python voices.py <folder of an unpacked FLEURS nb_no archive>
  (https://storage.googleapis.com/xtreme_translations/FLEURS102/nb_no.tar.gz; the first 1.1 GB has enough different people)

Takes clean readings by voices as different as possible, finds the dips between syllables and lists the pieces between them. The
app plays the pieces in shuffled order, so for each it also gets the sound's colour (8 bands) at both
ends: pieces that meet smoothly make it sound like one person talking. Needs numpy, scipy, ffmpeg.
"""
import json, subprocess, sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
import numpy as np
from scipy.signal import butter, sosfiltfilt

SR, HOP, PER_HALF, SECONDS = 16000, 160, 24, 18
src, web = Path(sys.argv[1]), Path(__file__).resolve().parent.parent / "web"
def frames(x, n=400):
    x = np.pad(x, (n // 2, n))
    i = np.arange(0, len(x) - n - n // 2, HOP)[:, None] + np.arange(n)
    return x[i] * np.hanning(n)

hp = butter(2, 80, "hp", fs=SR, output="sos")
edges = np.geomspace(150, 6000, 9)
fbin = np.fft.rfftfreq(400, 1 / SR)

def listen(f):
    """How clean a reading is, and what its voice is like: pitch (semitones) and colour."""
    raw = subprocess.run(["ffmpeg", "-v", "error", "-i", f, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
    x = sosfiltfilt(hp, np.frombuffer(raw, np.float32).astype(float))
    if len(x) < 7 * SR or np.abs(x).max() < .02: return None
    e = frames(x); db = 10 * np.log10((e ** 2).mean(1) + 1e-10)
    loud = frames(x, 800)[:len(db)]; loud = loud[db[:len(loud)] > np.percentile(db, 70)]
    ac = np.fft.irfft(np.abs(np.fft.rfft(loud, 2048)) ** 2)[:, :230]
    lag = ac[:, 45:].argmax(1) + 45; voiced = ac[np.arange(len(ac)), lag] > .5 * ac[:, 0]
    if voiced.sum() < 40: return None
    pitch = 12 * np.log2(SR / np.median(lag[voiced]) / 100)
    P = (np.abs(np.fft.rfft(e[db > np.percentile(db, 50)])) ** 2).mean(0)
    col = np.array([10 * np.log10(P[(fbin >= a) & (fbin < b)].mean()) for a, b in zip(edges, edges[1:])])
    return np.percentile(db, 90) - np.percentile(db, 4), np.r_[pitch, (col - col.mean()) / 2.5], x

with ThreadPoolExecutor() as pool:
    found = [r for r in pool.map(listen, sorted(src.rglob("*.wav"))) if r]
found = [r for r in found if r[0] > 32]
low = np.array([r[1][0] < 9 for r in found])               # below or above about 168 Hz: half of each
chosen = []
for half in (low, ~low):                                   # each next voice is the one least like those already in
    pool = [r for r, h in zip(found, half) if h]
    kind = np.array([r[1] for r in pool]); mid = np.median(kind, 0)
    pool = [r for r, k in zip(pool, kind) if np.linalg.norm(k - mid) < 14]   # but nobody too odd
    kind = np.array([r[1] for r in pool]); picked = [int(np.linalg.norm(kind - mid, axis=1).argmin())]
    while len(picked) < min(PER_HALF, len(pool)):
        picked.append(int(np.min([np.linalg.norm(kind - kind[i], axis=1) for i in picked], 0).argmax()))
    chosen += [pool[i] for i in picked]
print(len(found), "clean readings; pitches", [round(100 * 2 ** (r[1][0] / 12)) for r in chosen])

out, speakers, at = [], [], 0
for _, _, x in chosen:
    e = frames(x); db = 10 * np.log10((e ** 2).mean(1) + 1e-10)
    start = np.argmax(db > np.percentile(db, 90) - 25) * HOP
    x = x[start:start + SECONDS * SR]
    e = frames(x); db = 10 * np.log10((e ** 2).mean(1) + 1e-10)
    top = np.percentile(db, 90)
    x = x * 10 ** ((-23 - top) / 20)                       # everyone equally loud
    P = np.abs(np.fft.rfft(e)) ** 2
    band = np.stack([10 * np.log10(P[:, (fbin >= a) & (fbin < b)].mean(1) + 1e-9) for a, b in zip(edges, edges[1:])], 1)
    s = np.convolve(db, np.hanning(7) / np.hanning(7).sum(), "same")
    cuts = [0]
    for i in range(3, len(s) - 3):                         # dips, at least 110 ms apart
        if s[i] == s[i - 3:i + 4].min():
            if i - cuts[-1] >= 11: cuts.append(i)
            elif len(cuts) > 1 and s[i] < s[cuts[-1]]: cuts[-1] = i
    pieces = []
    for a, b in zip(cuts, cuts[1:]):
        if not 9 <= b - a <= 42 or db[a:b].max() < top - 14: continue   # pauses, breaths, drawls
        c = lambda k: [int(v) for v in np.clip(np.round(band[k] - band[k].mean() + (s[k] - top) / 2), -40, 40)]
        pieces.append([at + a * HOP, (b - a) * HOP] + c(min(a + 1, len(band) - 1)) + c(max(b - 1, 0)))
    speakers.append({"p": pieces})
    x = np.pad(x, (0, 1600)); out.append(x); at += len(x)
pcm = np.concatenate(out)
print(f"{len(speakers)} voices, {sum(len(s['p']) for s in speakers)} pieces, {len(pcm) / SR:.0f} s, peak {np.abs(pcm).max():.2f}")
pcm = (np.clip(pcm, -.98, .98) * 32767).astype("<i2").tobytes()
subprocess.run(["ffmpeg", "-v", "error", "-y", "-f", "s16le", "-ar", str(SR), "-ac", "1", "-i", "-", "-c:a", "libopus", "-b:a", "26k", str(web / "voices.ogg")], input=pcm, check=True)
(web / "voices.json").write_text(json.dumps({"rate": SR, "speakers": speakers}, separators=(",", ":")))
