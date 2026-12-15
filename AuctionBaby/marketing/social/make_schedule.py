"""Builds the 4-week posting schedule from content.json.

Usage: python3 make_schedule.py <outDir> [YYYY-MM-DD start Monday]
Writes <outDir>/posting_schedule.csv and <outDir>/schedule_table.html.
"""
import csv, datetime as dt, html, json, os, sys

here = os.path.dirname(os.path.abspath(__file__))
content = json.load(open(os.path.join(here, "content.json"), encoding="utf-8"))
out = sys.argv[1]
start = dt.date.fromisoformat(sys.argv[2]) if len(sys.argv) > 2 else dt.date(2026, 12, 21)
videos = {v["id"]: v for v in content["videos"]}
carousels = {c["id"]: c for c in content["carousels"]}

# Mon–Fri: a video to Instagram Reels + TikTok. Sat/Sun: an Instagram carousel.
WEEKS = [
    ["V01", "V03", "V05", "V13", "V07", "C01", "C02"],
    ["V02", "V06", "V14", "V09", "V16", "C03", "C07"],
    ["V04", "V10", "V17", "V08", "V20", "C04", "C05"],
    ["V11", "V12", "V15", "V19", "V18", "C06", "C08"],
]

rows = []
for w, week in enumerate(WEEKS):
    for d, pid in enumerate(week):
        day = start + dt.timedelta(days=w * 7 + d)
        if pid.startswith("V"):
            v = videos[pid]
            rows.append({
                "Day": w * 7 + d + 1, "Date": day.isoformat(), "Weekday": day.strftime("%a"), "Time": "7:00 PM",
                "Platforms": "Instagram Reel + TikTok", "Post": pid, "Title": v["title"],
                "File": f"videos/{pid}-{v['slug']}.mp4", "Cover": f"videos/{pid}-{v['slug']}-cover.jpg",
                "Instagram caption": f"{v['caption']}\n\n{v['tags_ig']}",
                "TikTok caption": f"{v['caption']}\n\n{v['tags_tt']}",
            })
        else:
            c = carousels[pid]
            rows.append({
                "Day": w * 7 + d + 1, "Date": day.isoformat(), "Weekday": day.strftime("%a"), "Time": "11:00 AM",
                "Platforms": "Instagram carousel", "Post": pid, "Title": c["slug"].replace("-", " ").capitalize(),
                "File": f"carousels/{pid}-{c['slug']}/ (slides 1–{len(c['slides'])} in order)", "Cover": "",
                "Instagram caption": f"{c['caption']}\n\n{c['tags_ig']}", "TikTok caption": "",
            })

os.makedirs(out, exist_ok=True)
with open(os.path.join(out, "posting_schedule.csv"), "w", newline="", encoding="utf-8-sig") as f:
    wr = csv.DictWriter(f, fieldnames=list(rows[0].keys()))
    wr.writeheader(); wr.writerows(rows)

def cell(s):
    return html.escape(s).replace("\n", "<br>")

parts = ['<table border="1" cellpadding="6" style="border-collapse:collapse">',
         "<tr><th>Day</th><th>Date</th><th>Where</th><th>File</th><th>Caption (copy &amp; paste)</th></tr>"]
for r in rows:
    cap = cell(r["Instagram caption"])
    if r["TikTok caption"]:
        cap += "<br><br><b>TikTok hashtags instead:</b> " + cell(r["TikTok caption"].rsplit("\n\n", 1)[-1])
    parts.append(f"<tr><td>{r['Day']}</td><td>{r['Weekday']} {r['Date']}<br>{r['Time']}</td><td>{r['Platforms']}</td>"
                 f"<td>{cell(r['File'])}</td><td>{cap}</td></tr>")
parts.append("</table>")
open(os.path.join(out, "schedule_table.html"), "w", encoding="utf-8").write("\n".join(parts))
print(len(rows), "posts,", rows[0]["Date"], "to", rows[-1]["Date"])
