# CodeGenie pre-flight checklist

> The short version. For every screen, control, endpoint and guide step, see **[FULL_CHECKLIST.md](FULL_CHECKLIST.md)**.

Work through this **before spending another dollar**. Parts A–C cost nothing.
Only Part D spends AI credit, and it's designed to spend as little as possible.

Legend: ✅ verified · 🖥️ needs the Mac · 📱 needs the phone · 💳 costs credit

---

## Why the last $5 bought nothing (fixed in this commit)

| Cause | What happened | Fix |
|---|---|---|
| Cost counted only when an agent **finished** | The $5 cap could not stop an agent mid-run; one agent can make 32 model calls. A test shows a $2.50 cap letting an agent make all 32 calls (~$32). | Spend is now recorded after **every** model call; the cap stops a build on the call that crosses it. |
| The phone showed $0 during a long agent | Cost updates were sent once per agent. | A cost update goes out after every call. |
| No prompt caching | Every call re-paid the system prompt and the whole conversation so far, at full price. | Automatic caching is on; repeated input is billed at a fraction. Cached tokens are counted in the meter (conservatively), so the cap still holds. |
| Every call at effort "high" | Many more thinking tokens, billed as output. | Effort "medium" — Anthropic's recommended start for agentic coding. |
| Progress stream lock-out | After 5 reconnects the phone got a permanent 429 and showed "failed" while the build kept spending. | Fixed (`673f20a6`); 8 reconnects in a row now succeed. |

---

## A. Server — free

| # | Check | How | Pass when | Status |
|---|---|---|---|---|
| A1 | Deployed commit | `fly releases`, then compare with `git log -1` | The latest release is from this commit | 🖥️ |
| A2 | Server up | `curl https://codegenie-swarm.fly.dev/api/coding/swarm/health` | `{"ok":true,"active_jobs":0}` | 🖥️ |
| A3 | Backend tests | `cd backend && pytest` | 0 failures (the 2 `test_archive_export` "no Mac" tests fail only on a Mac) | ✅ |
| A4 | Full walkthrough, no credit | `backend/e2e/README.md`: `serve.py` + `phone.py` | **44/44** | ✅ |
| A5 | Generated Xcode project builds | `xcodebuild` commands in `backend/e2e/README.md`, run on the walkthrough's download | BUILD SUCCEEDED, tests run | 🖥️ **do this first** |
| A6 | Stream not locked out | Walkthrough step 16 | 8 × HTTP 200 | ✅ |
| A7 | Cost cap stops mid-agent | `pytest genie_swarm/tests/test_cost_per_call.py` | 3 passed | ✅ |

## B. App build — free

| # | Check | How | Pass when | Status |
|---|---|---|---|---|
| B1 | Logic tests | `cd ios/CodeGenieLogic && swift test` | 209 passed | ✅ |
| B2 | App compiles | Xcode / `xcodebuild` on the Mac | BUILD SUCCEEDED, 0 concurrency warnings | 🖥️ |
| B3 | Installed build is this commit | `strings CodeGenie.app/CodeGenie \| grep "Check your app icon"` | 1 match | 🖥️ |

## C. On the phone, without building — free

| # | Check | Pass when | Status |
|---|---|---|---|
| C1 | Settings → your Anthropic key saved; model **Claude Sonnet 5.5** | Key shows as saved | 📱 |
| C2 | Settings → Power user → Build server | `https://codegenie-swarm.fly.dev` | 📱 |
| C3 | Settings → Build cost cap | **On, $3** for the first run (not $5) | 📱 |
| C4 | Settings → "What builds cost" | Shows real prices; no invented dollar figure | 📱 |
| C5 | Apps tab: tap an old build | Opens (it used to do nothing from this tab) | 📱 |
| C6 | Apps tab: **⋯** on a build → Remove | Confirms, then it's gone; also from Home → Recent builds | 📱 |
| C7 | An old build from before a redeploy → open it | "This build no longer exists on the server…", and **Try again** starts fresh | 📱 |
| C8 | Home → Xcode instructions | 6 steps; says Xcode 16+ and to add the icon before uploading | 📱 |

## D. First paid run — 💳 keep it tiny

**Spec to use:** title `Tipper`, description *"A tip calculator: enter the bill, pick a
tip percentage, split it between people. One screen."* No sign-in, no internet, no
extra features. A one-screen app reaches all 8 agents by the shortest path.

Watch these, in order. **Stop the build (⋯ → or close and cancel) if an abort condition hits.**

| # | Watch | Pass | Abort if |
|---|---|---|---|
| D1 | Within ~1 min | Bar leaves 5% only when the Architect finishes; under it: "Agent 1 of 8 · 🏗️ Architect is working for m:ss", ticking | Nothing in Live transcript after 3 min |
| D2 | Spend pill | Goes up after **each** AI call, not only between agents | Still $0 after several transcript steps |
| D3 | Tap Pause | Badge shows "pausing…" then "paused"; transcript stops; spend stops rising | Spend keeps rising 2 min after "paused" |
| D4 | Tap Continue | "Build continuing", agents resume | — |
| D5 | Lock and unlock the phone mid-build | Reconnects; no "Build failed"; bar catches up | "Build failed" while `/health` still shows the job |
| D6 | Pipeline card | Each agent ticks as it finishes | Rows never change |
| D7 | Finish | "Built — but not yet tested"; log shows "✓ project saved on this iPhone" | — |
| D8 | Total spend | Well under the $3 cap | Cap hit → "cancelled" with a resume option: note the spend, don't resume yet, send the logs |
| D9 | If credit runs out | Title "Your Anthropic account is out of credits" + **Add credits on Anthropic** | Generic "Something tripped" |

Capture for every paid run: `flyctl logs -a codegenie-swarm` from start to finish.

## E. After the build — the path to the App Store

Every step below has a full walkthrough in the app's guide (Apps → your app → the
submission guide), with an AI coach. "Mac" means the guide explains exactly what to
click — nothing here is automated that isn't.

| Step | Where | What has to be true | Status |
|---|---|---|---|
| See what was built | 📱 | Only app files (no internal ones) | ✅ walkthrough step 10 |
| 1 Send the project to your Mac | 📱→🖥️ | Uses the copy saved on the phone, so it works even after a server restart; AirDrop a `.zip` | ✅ server side; 📱 share sheet |
| 2 Open it in Xcode | 🖥️ | The `.zip` contains `Tipper.xcodeproj`; needs **Xcode 16+** | ✅ project present; 🖥️ A5 |
| 3 Tell Xcode who you are | 🖥️ | Automatic signing, your team (not Personal Team); bundle ID already set | 🖥️ |
| 4 Run it on your Mac first | 🖥️ | First compile ever — some errors are normal; "It showed an error" opens the coach | 🖥️ 💳 coach |
| 5 Create the app's record | 🌐 | Bundle ID in the dropdown (Xcode registered it in step 3) | 🖥️ |
| 6 Archive and upload | 🖥️ | **Icon added first** (Assets → AppIcon; Keynote recipe in the step) — Apple rejects an upload without one | 🖥️ — fixed: icon used to come at step 12, after the upload |
| 7 Wait for processing | Apple | "Missing Compliance" → answer No unless you wrote your own encryption | — |
| 8–11 TestFlight, test it yourself, someone else, verdict | 📱 | The test plan must pass before the App Store steps | 📱 |
| 12 Check your app icon | 🌐 | Store page shows the icon from the build | — |
| 13 Screenshots | 🖥️ | Simulator, ⌘S, largest iPhone | 🖥️ |
| 14–19 Listing, privacy, age rating, price, review notes, pick build | 🌐 | Drafts from CodeGenie; **support and privacy-policy URLs must be live pages** | ⚠️ see below |
| 20 Submit | 🌐 | — | — |
| 21–23 Queue, decision, release | Apple | Rejection reasons explained in the app | — |

---

## Still open — decide before submitting

1. **CodeGenie's own terms/privacy links** point at `codegenie.app`, which couldn't be verified. Apple requires a working privacy-policy URL for CodeGenie itself.
2. **Your app's support and privacy URLs** (step 14) must be real pages. A free GitHub Pages or Notion page is enough.
3. **Builds live only until the server restarts.** The phone now keeps the project, but resuming a build after a restart isn't possible. A Fly volume would fix that.
4. **Real AI quality and timing** — only Part D shows how long the Architect takes and what a build really costs with caching on.
