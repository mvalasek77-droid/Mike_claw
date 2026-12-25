# A01 "Seattle, try something new" (AI model video)

A short, aspirational video: a stylish woman enjoying a Seattle date night, with a "try something new" line.
She is a **labeled AI model, not a user**. She never says she's on the app or describes an experience.

## Rules for this video
- If AI-generated: turn on the platform AI label on both channels and end the caption with "AI-generated model". No on-screen chip. If she's a real woman filmed on a phone (with her written OK to use the footage), no label is needed.
- She is clearly an adult (late 20s to early 30s), fully and stylishly dressed, and tasteful: think lifestyle ad, not thirst trap. Explicit or suggestive content gets held back by both platforms anyway.
- She must not resemble any real person or celebrity.
- She never says "I'm on Auction Baby" or "I met my date here". She only invites.
- Vertical 9:16, 1080×1920, about 15 seconds.

## Shot list (paste each prompt into the video tool, one clip per shot)
1. **0–2 s, hook, eye contact.** "Vertical 9:16, cinematic, golden hour on the Seattle waterfront, an elegant woman around 30 with a warm natural smile turns to the camera and raises an eyebrow playfully, soft wind in her hair, wearing a camel coat, shallow depth of field, realistic, 4K."
2. **2–5 s.** "Vertical 9:16, the same woman walks through Pike Place Market holding a bouquet of flowers, smiling and looking around, handheld feel, warm light, realistic."
3. **5–8 s.** "Vertical 9:16, the same woman laughs at a candlelit restaurant table, the person across from her out of focus, wine glasses, cozy Seattle restaurant, realistic, warm tones."
4. **8–11 s.** "Vertical 9:16, the same woman on a Seattle ferry deck at dusk, city skyline behind her, wind in her hair, she looks back at the camera and smiles, realistic."
5. **11–13 s, call to action.** "Vertical 9:16, close-up of the same woman looking straight into the camera, confident friendly smile, she says a short line, soft evening light, realistic."
6. **13–15 s.** End card, which I add (Auction Baby · Free on Google Play · link in bio · 18+).

Keeping the same woman across clips: most tools let you start from an image. Generate one portrait first, then use it as the starting image for every shot.

## Voice and on-screen text
| Time | On-screen text | Voice (her, or a voice-over) |
|---|---|---|
| 0–2 s | **Seattle, try something new.** | "Seattle… try something new." |
| 2–8 s | Let him plan the date. | "Let him plan the date…" |
| 8–11 s | Read every offer. | "…read every offer…" |
| 11–13 s | *You* pick the one you want. | "…and pick the one you actually want." |
| 13–15 s | Auction Baby · Free on Google Play · link in bio · 18+ | |

## Caption (both channels)
Seattle, when did dating stop being fun? 🌲 Try something new: on Auction Baby, guys bid what they'd spend on the date (the bid is the date budget, never money to you) and you choose the plan you want. Which shot is your ideal first date: 1 the market, 2 dinner, or 3 the ferry? 👇

📲 Free on Google Play, link in bio (search "Auction Baby"). 18+ · AI-generated model, not a real user.

IG tags: #seattle #seattlesingles #seattledating #datenight #trysomethingnew #auctionbaby
TikTok tags: #seattle #seattlesingles #datenight #trysomethingnew #auctionbaby

## Free workflow (no paid tools)
1. Make the 5 clips for free: Gemini app (Veo, has a free tier), Kling app (free daily credits), or a friend on a phone. Vertical, 2 to 3 seconds each. If her voice line is in clip 5, keep the sound.
2. Name them 1.mp4 to 5.mp4 and drop them in a subfolder of Google Drive "Auction Baby clips (drop here)" (https://drive.google.com/drive/folders/1MhHZwWWsuwLyxFlae0xp2G-dsysTfQCS), e.g. "A01 ai" or "A01 real". "ai" or "real" in the folder name sets the label.
3. The daily review picks it up and runs `python3 edit_clips.py <clips> <out.mp4>`, which crops to vertical, adds the lines and the end card. It checks the frames and schedules the post on both channels at the next free 7 PM slot.
