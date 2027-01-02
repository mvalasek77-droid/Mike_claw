"""Original synthesized soundtrack for each diverse.js video (no samples, no licensed music).
Usage: python3 diverse_audio.py <id> <seconds> <out.wav>"""
import sys, wave
import numpy as np
ID, DUR, OUT = sys.argv[1], float(sys.argv[2]), sys.argv[3]
SR = 44100; N = int(SR * DUR); mix = np.zeros(N + SR * 2); rng = np.random.default_rng(int(ID[1:]))
def add(at, s, g=1.0):
    i = int(at * SR)
    if 0 <= i < N: mix[i:i + len(s)] += g * s[:len(mix) - i]
def T(d): return np.arange(int(SR * d)) / SR
def tone(m, d, kind="sine", dec=6):
    t = T(d); f = 440 * 2 ** ((m - 69) / 12); p = 2 * np.pi * f * t
    w = {"sine": np.sin(p), "tri": 2 / np.pi * np.arcsin(np.sin(p)), "sq": np.tanh(4 * np.sin(p)) * .5,
         "bell": np.sin(p + 2 * np.sin(3.5 * p) * np.exp(-8 * t)), "saw": sum(np.sin(p * k) / k for k in range(1, 7)) * .6}[kind]
    return w * np.exp(-dec * t) * np.minimum(1, t / .005)
def noise(d, dec): t = T(d); return rng.standard_normal(len(t)) * np.exp(-dec * t)
def kick(): t = T(.3); return np.sin(2 * np.pi * (45 * t + 9 * (1 - np.exp(-t * 28)))) * np.exp(-11 * t)
def groove(bpm, chords, kind, drums, dec=4, g=.16, start=0.0, end=DUR):
    b = 60 / bpm; i = 0; t = start
    while t < end:
        c = chords[(i // 8) % len(chords)]
        if drums != "none":
            if (i % 8 in (0, 4)) if drums == "four" else (i % 8 in (0, 3)): add(t, kick(), .55)
            if i % 8 == 4 and drums != "four": add(t, noise(.16, 26), .16)
            if i % 2: add(t, noise(.05, 90), .07)
        add(t, tone(c[(i * 2) % len(c)] , b * 1.4, kind, dec), g)
        if i % 4 == 0: add(t, tone(c[0] - 24, b * 1.6, "tri", 3), .28)
        i += 1; t += b / 2
if ID == "D01":
    groove(84, [[57, 60, 64, 67]], "sine", "boom", end=5.1, g=.1); groove(104, [[60, 64, 67, 71], [65, 69, 72, 76]], "tri", "boom", start=5.2)
    for a in (.7, 1.6, 2.5, 3.4, 6.2, 7.2, 8.6): add(a, tone(84, .2, "sine", 22), .4); add(a + .07, tone(91, .2, "sine", 22), .3)
elif ID == "D02":
    groove(96, [[62, 65, 69, 72], [58, 62, 65, 69]], "tri", "none", dec=7, g=.12)
    for a, z, c in ((0, 1, 34), (1.5, 1.9, 26), (2.6, 3.3, 26), (3.9, 4.5, 26), (5.2, 6, 26), (6, 6.4, 26)):
        for x in np.arange(a, z, 1 / c * 2): add(x, noise(.03, 160), .35)
    add(7.65, kick(), 1.0); add(7.65, noise(.2, 20), .3)
elif ID == "D03":
    groove(128, [[45, 57, 60, 64], [41, 53, 57, 60]], "saw", "four", dec=9, g=.15)
    for a in (0, .55, 1.1, 1.5, 1.9, 2.3, 3.8, 5.4, 6.1, 6.8, 7.6, 9.2): add(a, noise(.12, 30), .3)
elif ID == "D04":
    for i, c in enumerate([[50, 57, 62, 66], [47, 54, 59, 62], [43, 50, 55, 59], [45, 52, 57, 61]] * 2):
        for j, m in enumerate(c): add(i * 2 + j * .35, tone(m + 12, 2.6, "bell", 1.6), .12)
    for a in (.2, 1.3, 2.6, 4.0, 5.2, 6.4, 7.6, 8.6): add(a, kick(), .6); add(a + .05, noise(1.1, 5), .1)
elif ID == "D05":
    groove(112, [[53, 57, 60, 63], [58, 62, 65, 68]], "saw", "boom", dec=11, g=.09)
    for a in np.arange(0, 7.4, .58): add(a, np.sign(np.sin(2 * np.pi * 180 * T(.16))) * noise(.16, 4), .1)
    add(9.2, tone(88, .9, "bell", 4), .35); add(9.3, tone(93, .9, "bell", 4), .35)
elif ID == "D06":
    groove(140, [[60, 64, 67, 72], [57, 60, 64, 69]], "sq", "boom", dec=9, g=.13)
    for r in range(3):
        for j in range(3): add(r * 3 + j * .93, noise(.02, 200), .5)
        add(r * 3 + 2.75, tone(81, .3, "sq", 9), .3)
elif ID == "D07":
    groove(100, [[55, 59, 62, 66], [52, 55, 59, 62], [48, 52, 55, 59]], "bell", "boom", dec=5, g=.13)
    for a in (1.3, 3.0, 4.6): add(a, tone(79, .3, "tri", 12), .35)
elif ID == "D08":
    t = T(8.8); f = 70 + 34 * t ** 1.5; add(0, np.sin(2 * np.pi * np.cumsum(f) / SR) * .5 * (t / 8.8) * (.6 + .4 * np.sin(2 * np.pi * (2 + t) * t)), .35)
    for i in range(5): add(i * 1.7, tone(60 + i * 3, .5, "sq", 7), .3); add(i * 1.7, kick(), .6)
    add(8.8, kick(), 1.0); groove(92, [[60, 63, 67, 70]], "tri", "boom", start=9.2, g=.14)
elif ID == "E01":
    for i in range(8):
        for m in ([45, 52, 57], [43, 50, 55])[i % 2]: add(i * 1.8, tone(m, 2.4, "saw", 1.2), .1)
    for i in range(int(DUR / .3)):
        if i % 8 in (0, 3, 6): add(i * .3, tone([57, 60, 64, 62][i % 4] + 12, .4, "tri", 9), .22)
        if i % 4 == 0: add(i * .3, kick(), .35)
    add(6.6, tone(50, 1, "sq", 3), .3); add(10.4, tone(81, 1.2, "bell", 3), .35)
elif ID == "E02":
    groove(118, [[64, 68, 71, 76], [61, 64, 68, 73]], "tri", "four", dec=8, g=.14)
    for r in range(5):
        for j in range(4): add(r * 2 + j * .45, tone(76 + j * 2, .12, "sq", 20), .16)
        add(r * 2, noise(.18, 18), .25)
elif ID == "E03":
    groove(150, [[48, 60, 63, 67], [46, 58, 62, 65]], "sq", "boom", dec=14, g=.12)
    for n in range(6): add(.3 + n * 1.55, tone(72, .15, "sq", 18), .2); add(1.45 + n * 1.55, kick(), .9)
    for j, m in enumerate((72, 76, 79, 84)): add(9.2 + j * .1, tone(m, .5, "sq", 6), .22)
elif ID == "E04":
    for i, m in enumerate([48, 52, 55, 57, 58, 57, 55, 52] * 5):
        add(i * .42, tone(m, .5, "tri", 5), .4); add(i * .42 + (.28 if i % 2 else 0), noise(.06, 60), .1)
        if i % 4 == 2: add(i * .42, tone(m + 24, .35, "bell", 8), .14)
    add(2.4, tone(44, .8, "sq", 4), .3); add(5.1, tone(70, .5, "sq", 6), .2)
elif ID == "F01":
    beats = [0, 2.3, 4.3, 6.3, 8.8, 10.7, 12.8, 15.2, 17.8, 20.2, 22]
    for i in range(int(DUR / .5)): add(i * .5, noise(.03, 90), .16)
    for i in range(int(DUR / 2)):
        for m in ([45, 52, 60], [44, 51, 59])[i % 2]: add(i * 2, tone(m, 2.4, "saw", 1.1), .08)
        for j, m in enumerate([57, 60, 64, 63]): add(i * 2 + j * .5, tone(m, .4, "tri", 8), .22)
    for b in beats: add(b, kick(), .8); add(b, noise(.12, 30), .3); add(b, tone(69, .5, "bell", 6), .16)
    for j, m in enumerate((69, 72, 75, 78)): add(20.2 + j * .12, tone(m, .8, "bell", 4), .2)
elif ID == "F02":
    beats = [2.6, 4.7, 7.1, 9.2, 11.5, 13.4, 16.6, 18.8, 21.6]
    st = 60 / 132
    for i in range(int(DUR / st)):
        add(i * st, kick() if i % 2 == 0 else noise(.14, 26), .6 if i % 2 == 0 else .3)
        add(i * st, tone([40, 40, 43, 45, 47, 45, 43, 38][i % 8], st, "saw", 6), .3)
        if i % 4 in (1, 3): [add(i * st + st / 2, tone(m, .12, "sq", 22), .09) for m in (64, 67, 71)]
    for b in beats:
        add(b, noise(.35, 9), .4)
        for m in (52, 59, 64, 68): add(b, tone(m, .5, "saw", 6), .12)
elif ID == "G01":
    def boom(at, g=1.0): add(at, noise(1.8, 2.2) * np.sin(2 * np.pi * 38 * T(1.8)), .9 * g); add(at, noise(.12, 25), .5 * g); add(at, kick(), 1.0 * g)
    groove(108, [[60, 64, 67, 71], [57, 60, 64, 67]], "tri", "boom", dec=6, g=.15, end=3.0)
    for i in range(8): add(3.0 + i * .2, noise(.03, 120), .5)
    add(3.7, tone(79, .9, "bell", 4), .35)
    for a in (4.9, 5.35): add(a, tone(76 if a < 5 else 72, 1.0, "bell", 3), .5)
    for i in range(5): add(5.3 + i * .26, kick(), .35)
    t = T(1.0); add(6.75, np.sin(2 * np.pi * np.cumsum(180 + 160 * t + 25 * np.sin(2 * np.pi * 13 * t)) / SR) * .3 * np.exp(-1.2 * t), .5)
    boom(7.3)
    for m in (33, 45, 52): add(7.3, tone(m, 2.4, "saw", .8), .16)
    boom(9.75, 1.15)
    for at, ch in ((9.75, (38, 50, 57, 62, 65)), (10.35, (38, 50, 57, 62, 65)), (10.6, (36, 48, 55, 60, 63)), (11.5, (33, 45, 52, 57, 61))):
        for m in ch: add(at, tone(m, 1.5, "saw", 1.6), .12)
    add(12.4, tone(86, .4, "bell", 6), .3)
    groove(118, [[57, 60, 64, 67], [62, 65, 69, 72]], "sq", "four", dec=9, g=.13, start=13.5)
    add(15.1, kick(), 1.0); add(15.1, noise(.5, 7), .3)
    for j, m in enumerate((69, 72, 76, 81)): add(15.9 + j * .08, tone(m, .8, "bell", 4), .22)
elif ID == "H01":
    def slide(at, f0, f1, d=.85): t = T(d); add(at, np.sin(2 * np.pi * np.cumsum(np.linspace(f0, f1, len(t))) / SR) * np.minimum(1, (d - t) * 12), .32)
    for i in range(6): add(i * .45, noise(.09, 40), .45)                       # bored swipes
    organ = [(60, 64, 67), (60, 64, 67), (65, 69, 72), (67, 71, 74)]
    for i in range(4): [add(2.7 + i * .3, tone(m, .28, "sq", 5), .13) for m in organ[i]]; add(2.7 + i * .3, kick(), .6)
    groove(132, [[60, 64, 67, 72], [65, 69, 72, 77]], "tri", "four", dec=9, g=.13, start=4.5)
    slide(5.75, 380, 1250); [add(6.7 + j * .07, tone(m, .6, "bell", 5), .25) for j, m in enumerate((72, 76, 79, 84))]
    slide(9.15, 1100, 190); [add(10.1 + j * .2, tone(m, .22, "saw", 4), .2) for j, m in enumerate((55, 54, 53, 52))]
    add(11.1, kick(), 1.0); add(11.1, noise(1.2, 3.5), .3); [add(11.1, tone(m, 1.4, "saw", 2), .11) for m in (48, 60, 64, 67, 72)]
    for j, m in enumerate((67, 72, 76, 79, 76, 79)): add(13 + j * .16, tone(m, .4, "sq", 6), .16)
elif ID == "H02":
    # Narrator: SVOX Pico, a free synthetic voice (apt install libttspico-utils). Not modelled on a real person.
    import os, subprocess, tempfile
    def say(at, text, lang="en-GB", rate=1.0, g=1.0):
        f = tempfile.mktemp(".wav"); subprocess.run(["pico2wave", "-l", lang, "-w", f, text], check=True)
        with wave.open(f) as w: x = np.frombuffer(w.readframes(w.getnframes()), "<i2") / 32768; sr = w.getframerate()
        os.unlink(f); on = np.flatnonzero(np.abs(x) > .01); x = x[max(0, on[0] - 200):on[-1] + 800]
        x = np.interp(np.arange(0, len(x), sr * rate / SR), np.arange(len(x)), x); x = np.tanh(1.8 * x / np.abs(x).max()); add(at, x, .95 * g); print(f"voice {at:.1f}-{at + len(x) / SR:.1f}s  {text}")
    groove(112, [[60, 64, 67, 72], [57, 60, 64, 69], [65, 69, 72, 77], [67, 71, 74, 79]], "tri", "boom", dec=8, g=.07, end=9.2)
    for a in (6.8, 8.05): add(a, tone(76, .5, "bell", 6), .14)
    add(4.45, tone(88, .7, "bell", 5), .2)
    for j, m in enumerate((48, 55, 60, 64, 67, 72, 76, 79)): t = T(2.9); add(9.3, sum(np.sin(2 * np.pi * 440 * 2 ** ((m - 69 + d) / 12) * t) for d in (-.08, 0, .08)) * np.minimum(1, t / .25) * np.minimum(1, (2.9 - t) / .6), .035)
    add(9.3, kick(), 1.0); add(9.3, noise(.9, 4), .2)
    add(12, kick(), .8); groove(120, [[57, 60, 64, 67], [53, 57, 60, 65]], "tri", "four", dec=9, g=.07, start=14)
    say(.25, "One woman. One hot dog stand. Three sizes."); say(4.7, "What size would you like?", "en-US", .84)
    say(6.85, "Small?"); say(8.1, "Regular?"); say(9.9, "Oh. Oh my."); say(12.2, "Does size matter?")
    say(14.1, "Well, at Auction Baby, size is the name of the game."); say(18.6, "Download it free, on Google Play.")
s = np.tanh(mix[:N] * 1.4); fade = int(.35 * SR); s[-fade:] *= np.linspace(1, 0, fade); s *= .8 / max(1e-6, np.abs(s).max())
with wave.open(OUT, "wb") as w: w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((s * 32767).astype("<i2").tobytes())
