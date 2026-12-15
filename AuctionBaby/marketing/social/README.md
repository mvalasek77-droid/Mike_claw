# Auction Baby — social content kit

Generates a month of Instagram and TikTok posts from `content.json`:

- 20 vertical videos (1080×1920 MP4, with a cover JPG each) for Instagram Reels and TikTok
- 8 Instagram carousels (1080×1350 PNG slides)
- `posting_schedule.csv`: dates, files and ready-to-paste captions for a 4-week schedule

## Regenerate

```bash
cd AuctionBaby/marketing/social
OUT=/path/to/output
node capture_screens.js "$OUT/screens"          # real app screens, demo mode, sample profiles
node render.js "$OUT/screens" "$OUT/kit"        # all videos + carousels (add an id like V03 to render one)
python3 make_schedule.py "$OUT/kit" 2026-12-21  # schedule starting on that Monday
```

Needs Node with Playwright and Chromium, and ffmpeg.

## Editing posts

Everything lives in `content.json`. Scene types:

- `text`: `kicker`, `lines` (wrap a word in `*stars*` to make it gold), `sub`
- `prices`: `items` of `[price, label]`
- `list`: `title`, `items`
- `phone`: `img` (from the captured screens), `caption`, optional `scroll: [fromPx, toPx]` and `tap: [x, y, atSeconds]`
- `sold`: the "Going once… going twice… SOLD!" sequence
- `end`: the end card (icon, tagline, "Free on Google Play", link in bio)

Videos have a `dur` (seconds) per scene; carousels use one scene per slide.

## Rules for posts

- Screens from the app are labelled "App preview · sample profiles": every profile shown is an AI-generated sample, never a real user. Turn on Instagram's "AI info" label and TikTok's "AI-generated content" label when posting those.
- Keep Sloane out of every post (her photo is a lookalike); the capture uses the Android view, which hides her.
- A bid is the budget for the date, never a payment to another person. Don't write posts that suggest otherwise.
- No made-up numbers (users, matches, success rates).
- Link in bio: https://mvalasek77-droid.github.io/Mike_claw/auctionbaby/get.html (Android goes straight to Google Play; iPhone and computers get the web app).
