#!/usr/bin/env python3
"""Turn raw phone or AI clips into a finished vertical Auction Baby video, free (ffmpeg only).

Usage:
  python3 edit_clips.py <clips_dir> <out.mp4> [plan.json]

clips_dir: .mp4/.mov files, used in name order (name them 1.mp4, 2.mp4, ...).
plan.json (optional; defaults to the A01 "try something new" plan):
  {"clip_seconds": 2.6,                       # max seconds kept per clip
   "lines": [[0, 2, "Seattle, try something new."], ...],  # [start, end, text] on the whole timeline
   "end_card": ["Auction Baby", "Free on Google Play", "link in bio · 18+"],
   "end_seconds": 2.2}

Each clip is scaled and cropped to 1080x1920 at 30 fps. Audio is kept where a clip has it
(her voice line), otherwise filled with silence. Text gets a dark rounded box so it reads
on any background. A plain end card is added. No watermark.
"""
import json, os, subprocess, sys, tempfile

FONT = "/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf"
FONT2 = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
DEFAULT_PLAN = {
    "clip_seconds": 2.6,
    "lines": [
        [0.0, 2.2, "Seattle, try something new."],
        [2.2, 6.0, "Let him plan the date."],
        [6.0, 9.5, "Read every offer."],
        [9.5, 13.0, "You pick the one you want."],
    ],
    "end_card": ["Auction Baby", "Free on Google Play", "link in bio · 18+"],
    "end_seconds": 2.2,
}


def run(cmd):
    r = subprocess.run(cmd, capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("ffmpeg failed:\n" + r.stderr[-2000:])


def has_audio(path):
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries",
                        "stream=index", "-of", "csv=p=0", path], capture_output=True, text=True)
    return bool(r.stdout.strip())


def esc(t):
    return t.replace("\\", "\\\\").replace(":", "\\:").replace("'", "\u2019").replace("%", "\\%")


def main():
    if len(sys.argv) < 3:
        sys.exit(__doc__)
    src, out = sys.argv[1], sys.argv[2]
    plan = dict(DEFAULT_PLAN)
    if len(sys.argv) > 3:
        plan.update(json.load(open(sys.argv[3])))
    clips = sorted(f for f in os.listdir(src) if f.lower().endswith((".mp4", ".mov", ".m4v", ".webm")))
    if not clips:
        sys.exit("no clips found in " + src)
    tmp = tempfile.mkdtemp()
    parts = []
    vf = ("scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,"
          "fps=30,format=yuv420p,setsar=1")
    for i, c in enumerate(clips):
        p = os.path.join(src, c)
        o = os.path.join(tmp, f"p{i:02d}.mp4")
        cmd = ["ffmpeg", "-y", "-i", p]
        if not has_audio(p):
            cmd += ["-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-map", "0:v", "-map", "1:a", "-shortest"]
        cmd += ["-t", str(plan["clip_seconds"]), "-vf", vf, "-c:v", "libx264", "-preset", "fast",
                "-crf", "20", "-c:a", "aac", "-ar", "44100", "-ac", "2", o]
        run(cmd)
        parts.append(o)
    # end card
    ec = os.path.join(tmp, "end.mp4")
    t1, t2, t3 = (esc(x) for x in plan["end_card"])
    draw = (f"drawtext=fontfile={FONT}:text='{t1}':fontcolor=white:fontsize=110:x=(w-tw)/2:y=760,"
            f"drawtext=fontfile={FONT2}:text='{t2}':fontcolor=0xF5C26B:fontsize=64:x=(w-tw)/2:y=920,"
            f"drawtext=fontfile={FONT2}:text='{t3}':fontcolor=white:fontsize=54:x=(w-tw)/2:y=1010")
    run(["ffmpeg", "-y", "-f", "lavfi", "-i", f"color=c=0x1a0f14:s=1080x1920:r=30:d={plan['end_seconds']}",
         "-f", "lavfi", "-i", "anullsrc=r=44100:cl=stereo", "-shortest", "-vf", draw + ",format=yuv420p",
         "-c:v", "libx264", "-c:a", "aac", "-ar", "44100", "-ac", "2", ec])
    parts.append(ec)
    lst = os.path.join(tmp, "list.txt")
    with open(lst, "w") as f:
        f.writelines(f"file '{p}'\n" for p in parts)
    joined = os.path.join(tmp, "joined.mp4")
    run(["ffmpeg", "-y", "-f", "concat", "-safe", "0", "-i", lst, "-c", "copy", joined])
    # captions over the clip part
    boxes = ",".join(
        f"drawtext=fontfile={FONT}:text='{esc(t)}':fontcolor=white:fontsize=64:"
        f"box=1:boxcolor=black@0.55:boxborderw=28:x=(w-tw)/2:y=h*0.16:enable='between(t,{a},{b})'"
        for a, b, t in plan["lines"])
    run(["ffmpeg", "-y", "-i", joined, "-vf", boxes, "-c:v", "libx264", "-preset", "medium", "-crf", "20",
         "-c:a", "aac", "-movflags", "+faststart", out])
    print(out)


if __name__ == "__main__":
    main()
