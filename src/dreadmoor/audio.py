"""Procedural YM2149-flavoured sound: square waves, pitched noise and a tiny
three-voice tracker for the music. Nothing is loaded from disk except a cache
of previously rendered music."""

import array
import hashlib
import math
import os
import random
import threading

import pygame

RATE = 22050
_NOTE = {"C": -9, "D": -7, "E": -5, "F": -4, "G": -2, "A": 0, "B": 2}


def midi_of(name):
    """'C#4' / 'Bb3' -> semitones relative to A4."""
    base = _NOTE[name[0]]
    rest = name[1:]
    acc = 0
    while rest and rest[0] in "#b":
        acc += 1 if rest[0] == "#" else -1
        rest = rest[1:]
    return base + acc + (int(rest) - 4) * 12


def freq_of(semi):
    return 440.0 * 2 ** (semi / 12)


# ---------------------------------------------------------------- synthesis


def synth(dur, f0, f1=None, wave="square", vol=0.4, duty=0.5, decay=1.0,
          vib=(0.0, 0.0), attack=0.003, rng=random.Random(7)):
    n = max(1, int(RATE * dur))
    f1 = f0 if f1 is None else f1
    out = [0.0] * n
    phase = 0.0
    att = max(1, int(attack * RATE))
    nval = rng.uniform(-1, 1)
    vr, vd = vib
    ratio = f1 / f0 if f0 > 0 else 1
    for i in range(n):
        t = i / n
        f = f0 * ratio ** t
        if vd:
            f *= 1 + vd * math.sin(2 * math.pi * vr * i / RATE)
        phase += f / RATE
        if phase >= 1.0:
            phase -= int(phase)
            if wave == "noise":
                nval = rng.uniform(-1, 1)
        if wave == "square":
            s = 1.0 if phase < duty else -1.0
        elif wave == "tri":
            s = 4 * abs(phase - 0.5) - 1
        else:
            s = nval
        env = (1 - t) ** decay
        if i < att:
            env *= i / att
        out[i] = s * env * vol
    return out


def concat(*parts):
    out = []
    for p in parts:
        out.extend(p)
    return out


def mix(*parts):
    n = max(len(p) for p in parts)
    out = [0.0] * n
    for p in parts:
        for i, v in enumerate(p):
            out[i] += v
    return out


def to_bytes(samples):
    a = array.array("h", (int(max(-1.0, min(1.0, s)) * 30000) for s in samples))
    return a.tobytes()


def make_sound(raw_mono16):
    init = pygame.mixer.get_init()
    if not init:
        return None
    freq, size, channels = init
    data = raw_mono16
    if freq != RATE:
        src = array.array("h")
        src.frombytes(data)
        ratio = RATE / freq
        n = int(len(src) / ratio)
        dst = array.array("h", (src[min(len(src) - 1, int(i * ratio))] for i in range(n)))
        data = dst.tobytes()
    if channels == 2:
        src = array.array("h")
        src.frombytes(data)
        st = array.array("h", [0]) * (len(src) * 2)
        st[0::2] = src
        st[1::2] = src
        data = st.tobytes()
    return pygame.mixer.Sound(buffer=data)


# ---------------------------------------------------------------- SFX


def _notes(freqs, d, duty=0.25, vol=0.3, wave="square"):
    return concat(*[synth(d, f, f, wave, vol, duty, decay=0.3) for f in freqs])


def build_sfx():
    s = {}
    s["jump"] = synth(0.12, 220, 520, "square", 0.25, 0.25)
    s["throw"] = mix(synth(0.07, 2500, 600, "noise", 0.25), synth(0.05, 700, 300, "square", 0.12, 0.125))
    s["hit"] = synth(0.07, 3000, 800, "noise", 0.35)
    s["tink"] = synth(0.06, 1900, 1800, "square", 0.22, 0.125, decay=2)
    s["kill"] = mix(synth(0.25, 600, 80, "square", 0.25), synth(0.25, 3000, 300, "noise", 0.25))
    s["armor"] = mix(synth(0.45, 5000, 300, "noise", 0.45, decay=1.5),
                     synth(0.45, 900, 90, "square", 0.25, 0.125))
    s["die"] = concat(_notes([440, 415, 392, 370, 349, 330, 311, 294], 0.07, 0.5, 0.3),
                      synth(0.6, 150, 40, "square", 0.3, 0.5))
    s["pickup"] = _notes([523, 659, 784, 1046], 0.05)
    s["weapon"] = concat(_notes([392, 523, 659], 0.06, 0.125), synth(0.15, 784, 784, "square", 0.3, 0.125))
    s["treasure"] = concat(synth(0.06, 1318, 1318, "square", 0.25, 0.25), synth(0.2, 1760, 1760, "square", 0.25, 0.25))
    s["rise"] = synth(0.6, 90, 50, "noise", 0.35, decay=0.6)
    s["spit"] = synth(0.12, 250, 900, "square", 0.25, 0.5)
    s["caw"] = mix(synth(0.28, 760, 480, "square", 0.2, 0.3, vib=(35, 0.2)),
                   synth(0.28, 3000, 2000, "noise", 0.12))
    s["bat"] = synth(0.08, 1500, 1900, "square", 0.15, 0.125)
    s["bosshit"] = mix(synth(0.1, 2000, 400, "noise", 0.3), synth(0.1, 200, 90, "square", 0.25))
    s["roar"] = mix(synth(1.1, 140, 50, "noise", 0.45, decay=0.7),
                    synth(1.1, 80, 40, "square", 0.2, 0.3, vib=(12, 0.3)))
    s["explode"] = synth(0.7, 1400, 40, "noise", 0.55, decay=1.2)
    s["checkpoint"] = concat(_notes([523, 784, 1046], 0.08), synth(0.3, 1568, 1568, "square", 0.3, 0.25, decay=0.6))
    s["select"] = synth(0.1, 880, 880, "square", 0.25, 0.25)
    s["move"] = synth(0.03, 660, 660, "square", 0.2, 0.5)
    s["coin"] = concat(synth(0.06, 988, 988, "square", 0.25, 0.5, decay=0.1),
                       synth(0.35, 1318, 1318, "square", 0.25, 0.5))
    s["beep"] = synth(0.08, 1000, 1000, "square", 0.2, 0.5, decay=0.2)
    s["thunder"] = synth(1.8, 160, 25, "noise", 0.5, decay=2.2, attack=0.05)
    s["burn"] = synth(0.35, 800, 150, "noise", 0.3)
    s["chest"] = mix(synth(0.15, 300, 700, "noise", 0.3), synth(0.15, 200, 400, "square", 0.15))
    s["teleport"] = synth(0.4, 200, 2000, "square", 0.2, 0.125, vib=(40, 0.3))
    s["vine"] = synth(0.3, 120, 600, "noise", 0.35)
    s["slam"] = mix(synth(0.4, 400, 30, "noise", 0.5), synth(0.3, 70, 30, "square", 0.35))
    return s


# ---------------------------------------------------------------- music

ROOTS = {"C": -9, "Db": -8, "D": -7, "Eb": -6, "E": -5, "F": -4, "G": -2, "Ab": -1, "A": 0,
         "Bb": 1, "B": 2}


def _chord_root(ch):
    """Chord name -> bass root in octave 2 (semitones relative to A4)."""
    return ROOTS[ch.rstrip("m")] - 24


TRACKS = {
    "stage1": dict(step=0.13, bar=8, chords="Am Am F G Am Am F E F G Em Am F G E E",
                   bass="bounce", drums="khshkhsh", lead="""
        E5:2 A4:1 B4:1 C5:2 B4:1 A4:1   E5:3 F5:1 E5:2 D5:2
        C5:2 A4:1 C5:1 F5:2 E5:1 D5:1   D5:3 B4:1 G4:4
        E5:2 A4:1 B4:1 C5:2 D5:1 E5:1   A5:3 G5:1 E5:2 C5:2
        D5:2 C5:1 B4:1 A4:2 C5:2        B4:2 G#4:2 E4:4
        A4:2 C5:2 F5:3 E5:1             D5:2 B4:2 G4:2 B4:2
        E5:2 G5:2 B5:3 A5:1             A5:4 E5:4
        F5:2 E5:1 D5:1 C5:2 A4:2        B4:2 C5:1 D5:1 G5:4
        G#5:2 F5:2 E5:2 D5:2            B4:4 E5:2 -:2"""),
    "stage2": dict(step=0.17, bar=6, chords="Dm Dm Bb A Dm Gm A Dm",
                   bass="waltz", drums="k.hs.h", lead="""
        D5:2 F5:2 A5:2   G5:3 F5:1 E5:2   F5:2 D5:2 Bb4:2  C#5:4 A4:2
        D5:2 F5:2 A5:2   Bb5:3 A5:1 G5:2  E5:2 C#5:2 A4:2  D5:6"""),
    "stage3": dict(step=0.12, bar=8, chords="Em C Am B Em C D B",
                   bass="bounce", drums="k.h.s.h.", lead="""
        E5:1 G5:1 B5:1 E6:1 B5:1 G5:1 E5:1 B4:1
        C5:1 E5:1 G5:1 C6:1 G5:1 E5:1 C5:1 G4:1
        A4:1 C5:1 E5:1 A5:1 E5:1 C5:1 A4:1 E4:1
        B4:1 D#5:1 F#5:1 B5:1 A5:2 F#5:2
        E5:4 G5:2 F#5:2   E5:2 C5:2 G5:4
        F#5:2 D5:2 A5:2 F#5:2   D#5:4 B4:4"""),
    "boss": dict(step=0.11, bar=8, chords="Cm Cm Ab G Cm Db G G",
                 bass="drive", drums="kkshkksh", lead="""
        C5:1 C5:1 Eb5:1 C5:1 F#5:2 G5:2   C5:1 C5:1 Eb5:1 C5:1 G5:2 F#5:2
        Ab5:2 G5:1 F5:1 Eb5:2 C5:2        B4:2 D5:2 G5:4
        C5:1 C5:1 Eb5:1 C5:1 F#5:2 G5:2   Db5:1 Db5:1 F5:1 Db5:1 Ab5:2 G5:2
        G5:1 F5:1 Eb5:1 D5:1 B4:2 G4:2    B4:2 D5:2 F5:2 G5:2"""),
    "title": dict(step=0.11, organ=True, drone="D2", lead="""
        A5:1 G5:1 A5:10 -:4 G5:1 F5:1 E5:1 D5:1 C#5:6 D5:10 -:8
        A4:1 G4:1 A4:10 -:4 E4:2 F4:2 C#4:2 D4:10 -:8
        A3:1 G3:1 A3:10 -:4 G3:1 F3:1 E3:1 D3:1 C#3:6 D3:12 -:4
        C#4:1 E4:1 G4:1 Bb4:1 C#5:1 E5:1 G5:1 Bb5:1 C#6:8 D6:16 -:8"""),
    "hiscore": dict(step=0.12, bar=8, chords="C G Am F", bass="bounce", drums="k.h.s.h.", lead="""
        C5:1 E5:1 G5:1 C6:1 G5:1 E5:1 C5:2
        B4:1 D5:1 G5:1 B5:1 G5:1 D5:1 B4:2
        A4:1 C5:1 E5:1 A5:1 E5:1 C5:1 A4:2
        F4:1 A4:1 C5:1 F5:1 E5:2 D5:2"""),
    "start": dict(step=0.1, jingle=True, lead="D5:1 F5:1 A5:1 D6:6 -:3", bass_line="D3:3 A2:3 D2:6",
                  drums="ssss..k.k..."),
    "clear": dict(step=0.1, jingle=True, lead="C5:1 E5:1 G5:1 C6:2 G5:1 C6:8 -:2",
                  bass_line="C3:3 G2:3 C3:10", drums="k.s.k.s.k.....k."),
    "gameover": dict(step=0.16, jingle=True, lead="A4:3 G#4:3 G4:3 F#4:9 -:2",
                     bass_line="A2:3 G#2:3 G2:3 D2:9 -:2"),
    "victory": dict(step=0.12, jingle=True,
                    lead="D5:1 F5:1 A5:1 D6:3 C6:1 Bb5:1 A5:2 F5:2 G5:2 A5:6 -:2 D6:8 -:4",
                    bass_line="D3:6 Bb2:4 F2:4 A2:8 D3:12", drums="k...s...k...s...k...s...k...s...ssss"),
    "extralife": dict(step=0.06, jingle=True, lead="E6:1 G6:1 E7:1 C7:1 D7:1 G7:4 -:2"),
}


def _parse(tokens):
    out = []
    for tok in tokens.split():
        if ":" in tok:
            n, l = tok.split(":")
            l = int(l)
        else:
            n, l = tok, 1
        out.append((None if n == "-" else midi_of(n), l))
    return out


def _voice(notes, step, wave="square", duty=0.5, vol=0.25, shift=0, release=0.85):
    out = []
    phase = 0.0
    for semi, length in notes:
        n = int(length * step * RATE)
        if semi is None:
            out.extend([0.0] * n)
            continue
        f = freq_of(semi + shift)
        inc = f / RATE
        rel = int(n * release)
        att = 60
        buf = [0.0] * n
        for i in range(n):
            phase += inc
            if phase >= 1.0:
                phase -= 1.0
            if wave == "square":
                s = 1.0 if phase < duty else -1.0
            else:
                s = 4 * abs(phase - 0.5) - 1
            if i < att:
                e = i / att
            elif i < rel:
                e = 1.0 - 0.35 * (i - att) / max(1, rel - att)
            else:
                e = 0.65 * (1 - (i - rel) / max(1, n - rel))
            buf[i] = s * e * vol
        out.extend(buf)
    return out


def _drums(pattern, steps, step):
    rng = random.Random(3)
    out = []
    n = int(step * RATE)
    kits = {}
    kits["k"] = mix(synth(0.09, 160, 40, "square", 0.35, 0.5, decay=1.5), synth(0.05, 600, 200, "noise", 0.15))
    kits["s"] = synth(0.10, 4000, 2500, "noise", 0.28, decay=1.5, rng=rng)
    kits["h"] = synth(0.025, 9000, 9000, "noise", 0.10, decay=2, rng=rng)
    for i in range(steps):
        c = pattern[i % len(pattern)]
        buf = [0.0] * n
        hit = kits.get(c)
        if hit:
            for j in range(min(n, len(hit))):
                buf[j] = hit[j]
        out.extend(buf)
    return out


def _bass(spec, step):
    chords = spec["chords"].split()
    bar = spec["bar"]
    style = spec["bass"]
    notes = []
    for ch in chords:
        r = _chord_root(ch)
        if style == "bounce":
            for i in range(bar):
                notes.append((r + (12 if i % 2 else 0), 1))
        elif style == "waltz":
            notes += [(r, 2), (r + 7, 1), (r + 12, 1), (r + 7, 2)]
        else:  # drive
            for i in range(bar):
                notes.append((r + (12 if i in (3, 7) else 0), 1))
    return _voice(notes, step, "square", 0.5, 0.2, release=0.7)


def render_track(name):
    spec = TRACKS[name]
    step = spec["step"]
    lead_notes = _parse(spec["lead"])
    lead = _voice(lead_notes, step, "square", 0.25, 0.22)
    parts = [lead]
    total_steps = sum(l for _, l in lead_notes)
    if spec.get("organ"):
        parts.append(_voice(lead_notes, step, "square", 0.5, 0.13, shift=-12))
        parts.append(_voice([(midi_of(spec["drone"]), total_steps)], step, "tri", 0.5, 0.25, release=0.95))
    if "chords" in spec:
        parts.append(_bass(spec, step))
    if "bass_line" in spec:
        parts.append(_voice(_parse(spec["bass_line"]), step, "square", 0.5, 0.2))
    if "drums" in spec:
        parts.append(_drums(spec["drums"], total_steps, step))
    return mix(*parts)


def _cache_dir():
    base = os.environ.get("XDG_CACHE_HOME") or os.path.expanduser("~/.cache")
    d = os.path.join(base, "dreadmoor")
    try:
        os.makedirs(d, exist_ok=True)
    except OSError:
        return None
    return d


def _track_bytes(name):
    spec = TRACKS[name]
    key = hashlib.sha1((repr(sorted(spec.items())) + str(RATE) + "v2").encode()).hexdigest()[:12]
    d = _cache_dir()
    path = os.path.join(d, f"{name}-{key}.raw") if d else None
    if path and os.path.exists(path):
        with open(path, "rb") as f:
            return f.read()
    data = to_bytes(render_track(name))
    if path:
        try:
            with open(path, "wb") as f:
                f.write(data)
        except OSError:
            pass
    return data


class Audio:
    SFX_VOL = 0.55
    MUSIC_VOL = 0.4

    def __init__(self):
        self.ok = pygame.mixer.get_init() is not None
        self.sfx = {}
        self.tracks = {}
        self.current = None
        self.wanted = None
        self.music_on = True
        self.sfx_on = True
        if not self.ok:
            return
        pygame.mixer.set_num_channels(16)
        pygame.mixer.set_reserved(1)
        self.channel = pygame.mixer.Channel(0)
        for k, v in build_sfx().items():
            snd = make_sound(to_bytes(v))
            if snd:
                snd.set_volume(self.SFX_VOL)
                self.sfx[k] = snd
        self._raw = {}
        self._lock = threading.Lock()
        order = ["title", "start", "stage1", "boss", "hiscore", "gameover", "clear",
                 "extralife", "stage2", "stage3", "victory"]
        t = threading.Thread(target=self._render_all, args=(order,), daemon=True)
        t.start()

    def _render_all(self, order):
        for name in order:
            try:
                data = _track_bytes(name)
            except Exception:  # never let music kill the game
                continue
            with self._lock:
                self._raw[name] = data

    def play(self, name):
        if self.ok and self.sfx_on:
            s = self.sfx.get(name)
            if s:
                s.play()

    def music(self, name, loop=True):
        if not self.ok:
            return
        if self.wanted == (name, loop) and self.current == name:
            return
        self.wanted = (name, loop)
        self.current = None
        self.channel.stop()
        self.update()

    def stop_music(self):
        self.wanted = None
        self.current = None
        if self.ok:
            self.channel.stop()

    def toggle_music(self):
        self.music_on = not self.music_on
        if self.ok:
            self.channel.set_volume(self.MUSIC_VOL if self.music_on else 0)

    def update(self):
        if not self.ok or not self.wanted or self.current:
            return
        name, loop = self.wanted
        snd = self.tracks.get(name)
        if snd is None:
            with self._lock:
                raw = self._raw.get(name)
            if raw is None:
                return
            snd = make_sound(raw)
            self.tracks[name] = snd
        self.channel.set_volume(self.MUSIC_VOL if self.music_on else 0)
        self.channel.play(snd, loops=-1 if loop else 0)
        self.current = name

    def music_busy(self):
        return self.ok and self.channel.get_busy()
