# Auction Baby: Instagram comment replier

Every 15 minutes this Cloudflare Worker reads new comments on the last 7 days of Instagram posts. Claude drafts a short reply in the brand voice, and the worker posts it. Comments that need you, such as complaints, safety or age concerns, harassment and press enquiries, are **flagged and never auto-answered**.

It starts in **dry run**: replies are drafted and logged but not posted, until you switch it on.

## What Claude follows
- It replies to what the person said, for example their 1/2/3 pick, in at most 25 words.
- It sometimes invites friends in ("Tag your bestie…").
- It corrects the "paying women" idea: the bid is the date budget, never money to a person.
- It never invents numbers, never promises matches, never posts links, and never claims to be human.
- It skips spam and emoji-only comments, and never replies twice.
- Cost is about 1 cent per comment (Claude Opus 5.5 at low effort). If Claude refuses a request, the fallback model is enabled automatically.

## Setup (about 30 minutes, once)

**1. Instagram token** (needs a Business or Creator account)
1. Go to developers.facebook.com, choose **Create app**, and pick the use case **"Manage messaging & content on Instagram"** (Instagram API with Instagram Login).
2. Under **API setup with Instagram login**, add your Instagram account and click **Generate token**. Allow `instagram_business_basic` and `instagram_business_manage_comments`.
3. Copy the token. The app can stay in development mode because it only manages your own account. The worker refreshes the token every week, so it doesn't expire.

**2. Claude API key.** Get one at platform.claude.com under API keys.

**3. Deploy** (from this folder):
```
npm install
npx wrangler kv namespace create replier-state   # paste the printed id into wrangler.toml
npx wrangler secret put ANTHROPIC_API_KEY
npx wrangler secret put IG_ACCESS_TOKEN
npx wrangler secret put ADMIN_KEY                 # any long random string
npx wrangler deploy
```

**4. Check the drafts.** Open `https://auctionbaby-replier.<your-subdomain>.workers.dev/log?key=<ADMIN_KEY>`. Use `/run?key=…` to trigger a check right away. Red rows are flagged for you.

**5. Go live.** When the drafts look right, set `DRY_RUN = "false"` in `wrangler.toml` and run `npx wrangler deploy` again. Drafts from the dry run get answered on the next run.

## TikTok
TikTok doesn't offer comment replies through an API an account like this can use without business approval, so this worker covers Instagram only. For TikTok, use **Buffer → Community**, which is free on every plan: TikTok and Instagram comments land in one inbox and you reply from there.
