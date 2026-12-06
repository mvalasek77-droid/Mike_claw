# CodeGenie — full fine-tooth-comb checklist

Everything that has to be true, how to check it, and whether it's already
verified automatically. Work top to bottom. **Stop at the first failure**,
write down exactly what you saw, and fix it before going on.

**Legend** · ✅ verified automatically (test or walkthrough step) ·
🖥️ needs the Mac · 📱 needs the phone · 🌐 Apple's website · 💳 costs AI credit

**Tools you'll use**
- Server walkthrough (free): `backend/e2e/README.md` → `serve.py` + `phone.py` — **44 checks**
- Backend tests: `cd backend && pytest`
- App logic tests: `cd ios/CodeGenieLogic && swift test` (209)
- Server logs: `flyctl logs -a codegenie-swarm`
- Health: `curl https://codegenie-swarm.fly.dev/api/coding/swarm/health`

---

## 1. Money safety — must all pass before any paid run

| # | Must be true | How it's checked | Status |
|---|---|---|---|
| 1.1 | The cost cap stops a build **during** an agent, on the call that crosses it | `test_cost_per_call.py::test_cap_stops_a_runaway_agent_mid_run` (old code: 32 calls ≈ $32 on a $2.50 cap; now 3) | ✅ |
| 1.2 | Spend updates after **every** AI call, so the phone's spend pill moves during an agent | same test (2 cost updates before the cap) · walkthrough 8c | ✅ |
| 1.3 | Prompt caching is on, and cached input is counted in spend | `test_anthropic_requests_ask_for_caching…`, `test_cached_input_is_priced_and_counted` | ✅ |
| 1.4 | Effort is "medium", not "high" | `test_runtime_reports_a_refusal…` asserts it | ✅ |
| 1.5 | **Resume keeps the build's model and cap** (it used to switch to Opus with no cap) | `test_resume_settings.py` · walkthrough 35 | ✅ |
| 1.6 | Resume carries the spend so far, so the cap covers the whole build | `api.resume_job` sets the meter from `job_spend` | ✅ by code; 📱 D8 below |
| 1.7 | "Lift the cap and resume" really raises the cap on the server | `test_lifting_the_cap_on_resume_really_lifts_it` | ✅ |
| 1.8 | Fork builds within the same cap and model | walkthrough 27 + 35 | ✅ |
| 1.9 | Out of credit stops the build at once (no re-runs) and says so | `test_out_of_credits_fails_the_build_at_once…` · walkthrough 18 | ✅ |
| 1.10 | A paused build makes no AI calls | walkthrough 4b | ✅ |
| 1.11 | No build left running when you think it's stopped | walkthrough 23 · `/health` → `active_jobs` | ✅ / 🖥️ before each paid run |
| 1.12 | Settings → Build cost cap is **on, $3** for the first run | 📱 | ☐ |

## 2. Server

### 2a. Deploy
- [ ] 🖥️ `fly releases` — the newest release is from the latest commit on `claude/codegenie-app-builder-Uhkqk`
- [ ] 🖥️ `/health` → `{"ok":true,"active_jobs":0}`
- [ ] 🖥️ `fly scale show` → exactly **1** machine (builds live in memory; two machines would split them)
- [ ] 🖥️ `fly ssh console -C "git --version"` → prints a version (GitHub backup needs it)

### 2b. Automated (free)
- [x] ✅ `pytest` → 0 failures (on a Mac, the 2 `test_archive_export` "no Mac here" tests fail by design)
- [x] ✅ Walkthrough **44/44** (on a Mac, 17a/17b check the Mac behaviour instead)
- [ ] 🖥️ Generated project builds: `xcodebuild` commands in `backend/e2e/README.md` → **BUILD SUCCEEDED**, the built app has **no** `Tipper.debug.dylib`, and `xcodebuild test` passes the 3 unit tests (the UI test needs the Simulator's accessibility service and can time out on some Macs — the machine, not the project). *Do this first — every guide step after "Open it in Xcode" depends on it.*

### 2c. Every server endpoint
| Endpoint | Used by | Walkthrough step |
|---|---|---|
| `GET /health` | server check | 1, 23 |
| `POST /build` | Build | 2 |
| `GET /{job}/stream` | live progress | 3–8, 16 |
| `POST /{job}/pause` · `/continue` | pause button | 4, 6 |
| `GET /{job}/status` | | 9 |
| `GET /{job}/files` · `/file` | See what was built | 10, 11 |
| `GET /{job}/export` | download / guide step 1 | 12, 12b |
| `POST /{job}/perfection` | quality check | 13 |
| `POST /{job}/release-readiness` | | 14 |
| `GET /memory/projects` | crash log, Apps | 15, 31 |
| `POST /asc/coach` | coach chat | 19a, 19b |
| `POST /{job}/resume` | Resume, lift cap | 20, 35 |
| `POST /{job}/cancel` | close build | 21 |
| `POST /{job}/snapshot` · `GET /snapshots` · `POST /restore` | checkpoints | 24, 25, 26 |
| `POST /{job}/fork` | Fork | 27 |
| `POST/GET /{job}/decisions` | diff review | 28 |
| `GET /compare/…` · `/compare/…/file` | Compare | 29 |
| `GET /memory/decisions/search` | Decision search | 30 |
| `GET /asc/coach/suggestions` | coach chips | 32 |
| `POST /{job}/github/sync` | Back up to GitHub | 33 (no token → clear 4xx) · 💳-free real test: 📱 7.4 |
| `POST /admin/archive` · `GET /admin/archives` · `POST …/extract` | Admin | 34 |
| `GET /memory/decisions/{job}` | | not separately tested |
| `POST /{job}/ship` | **not used by the app** (needs Xcode on the server) | — |

## 3. App build and install
- [x] ✅ Logic tests 209/209
- [ ] 🖥️ `xcodebuild` Release → **BUILD SUCCEEDED**, 0 errors, 0 concurrency warnings
- [ ] 🖥️ Project still opens with `IconForgeView`, `PaywallView`, `AppleDevSetupView` removed
- [ ] 🖥️ Installed on the phone; confirm it's this build: `strings CodeGenie.app/CodeGenie | grep -c "Check your app icon"` → 1

## 4. First launch (delete the app and reinstall to see these)
- [ ] 📱 Splash appears briefly, then onboarding
- [ ] 📱 Tour: 6 stops; the Xcode stop says Xcode 16+, the $99 programme, and a 1024×1024 icon image
- [ ] 📱 Terms & privacy: you must scroll to the bottom before the switch enables; wording says keys are **sent with each build, not stored**; no "paid plan"; no "under a dollar"
- [ ] 📱 Both "Read the full…" links open a real page *(codegenie.app — unverified, see §12)*
- [ ] 📱 After accepting, it never shows again on relaunch

## 5. Home
- [ ] 📱 Every tile opens the right thing: How it works, Idea to App Store, Costs & keys, What a build costs, Pocket guide, Xcode steps, Xcode, Apple Developer, GitHub (optional), A game for the wait / BitDrop
- [ ] 📱 Xcode steps → 6 steps, no YouTube timestamps, says add the icon before uploading
- [ ] 📱 Recent builds: tapping a row **opens it**; **⋯** shows Open / Start over / Resume / Remove; a failed build is red and never shows "100%"
- [ ] 📱 Remove → confirm → gone from Home **and** Apps; its "resume your build" prompt disappears too
- [ ] 📱 Pull to refresh works

## 6. Settings
- [ ] 📱 **< Home** goes back to Home
- [ ] 📱 Keyboard: **Done** above the keyboard hides it; scrolling hides it too
- [ ] 📱 Anthropic key: Save → "Saved to Keychain"; eye icon reveals/hides; Clear empties it; "Get key" opens Anthropic's keys page
- [ ] 📱 Models & pricing: every model listed with real prices; Fable 5.2 / Astra show their credit note
- [ ] 📱 What builds cost: "Billed by usage" until you have real builds; afterwards "About $X" with the real range; never a made-up figure
- [ ] 📱 Power user mode toggles: Build server, Build cost cap, Route per agent, Custom agents, Admin
- [ ] 📱 Build server: shows `https://codegenie-swarm.fly.dev`; invalid address can't be saved; Reset works
- [ ] 📱 Build cost cap: toggle + slider; set **$3**
- [ ] 📱 Route per agent: shows "Same price" / "1.5×" etc., never a dollar projection
- [ ] 📱 Custom agents: New → Save → appears; Edit; Delete
- [ ] 📱 Apple Developer walkthrough: says the key lets CodeGenie **check status**, not upload; .p8 import fills Key ID
- [ ] 📱 GitHub setup: username + token saved; "Connected as @you"
- [ ] 📱 Xcode screen: "This part is done on your Mac"; Share link / Copy link work
- [ ] 📱 Watch the tour, Changelog (one honest 0.1.0 entry), Crash log, Telemetry toggle + Reset stats
- [ ] 📱 Admin → Archive old workspaces runs and lists results

## 7. Describe → Confirm (free up to the final tap)
- [ ] 📱 With no key: the button says **Add my Anthropic key** and opens key setup
- [ ] 📱 With a key: "Cost · Billed by usage" (or "About $X"), the model's real prices, and the cap line
- [ ] 📱 Confirm sheet: "What this costs", real basis text, "Your safety cap $3.00"
- [ ] 📱 **Cancel** here spends nothing (`/health` stays `active_jobs: 0`)

## 8. Build screen (💳 — see §11 for the paid-run protocol)
- [ ] Top: title, pause badge ("running" / "pausing…" / "paused"), pause button, checkpoints, save checkpoint, game toggle
- [ ] Progress orb: leaves 5% only as agents finish; subtitle "Agent N of 8 · <agent> is working for m:ss", ticking each second
- [ ] Stat pills: **Elapsed** (real time), Score, cost, retries — no ETA, no Boost
- [ ] Pipeline: 8 agent rows; tick when finished, spinner on the one working
- [ ] Live transcript: agent started/finished, tool calls, thoughts
- [ ] Build log: real lines only ("▶ … started", "✓ … finished in m:ss · N steps", "status: …") — never "swiftlint: 2 warnings"
- [ ] Pause → "pausing…" → "paused"; transcript and spend stop; Continue → resumes
- [ ] Save checkpoint during a build → afterwards the checkpoint list still shows the build's own `after-…` checkpoints (✅ test)
- [ ] Lock / unlock the phone mid-build → reconnects, no "Build failed"
- [ ] Spend pill rises during an agent, not only between agents

## 9. End-of-build screens
**Success**
- [ ] "Built — but not yet tested"; quality-check summary; log line "✓ project saved on this iPhone"
- [ ] Put it on my iPhone → submission guide; See what was built → file list (only app files); Done for now → Home
- [ ] More options: Where is my app?, Run the quality check again, Back up to GitHub

**Failure — each variant must show the right title and button**
| Cause | Title / message | Buttons |
|---|---|---|
| Out of credit (💳 or simulate) | "Your Anthropic account is out of credits" | **Add credits on Anthropic**, note that nothing more was spent, Resume |
| Spend limit | "You've hit your Anthropic spending limit" | Raise the limit on Anthropic |
| Bad key | "Anthropic didn't accept your API key" | Check my key in Settings (opens Settings sheet) |
| Model not on account | "That model isn't on your Anthropic account" | Choose another model |
| Server unreachable | "Can't reach the build server at …" | Try again |
| Old build after redeploy | "This build no longer exists on the server…" | Try again (starts fresh); Resume hidden |
| Crash mid-build | "The build stopped on the server: …" | Try again, Resume |

- [ ] 📱 Free check of the bad-key variant: in Settings, change the last few characters of your real key, save, Build → expect the bad-key screen *(costs nothing: Anthropic rejects the key before doing any work)*. Put the real key back afterwards.
- [ ] 📱 Try again always starts a **fresh** build; Close returns home

## 10. Apps tab
- [ ] 📱 Card badge colours: green done, blue in progress, red failed
- [ ] 📱 Tapping a card **opens** the build (this used to do nothing on this tab)
- [ ] 📱 Failed/stalled card shows **Start over** (and **Resume** if the server still has it); both open the build screen
- [ ] 📱 **⋯** menu: Open, Start over, Resume, Remove (confirm); long-press menu adds Compare with…
- [ ] 📱 Compare with… → pick another build → file-by-file differences
- [ ] 📱 Where is my app? → honest statuses (here / project files / GitHub / not on iPhone until TestFlight)
- [ ] 📱 Search filters the list; + starts a new build **from this tab** and the build screen appears

### Checkpoints & forks (from the build screen's checkpoint button)
- [ ] 📱 List shows `after-architect`, `after-build-layer`, `after-integrator`, `after-tests` plus yours (✅ walkthrough 25)
- [ ] 📱 Restore an earlier one → files roll back; restore yours → back again (✅ 26). While a build runs, restore is refused with a clear message (✅ test)
- [ ] 📱 Fork → banner says it builds the rest **using your credit, within your cap**; the copy appears in Apps and finishes (✅ 27) 💳

## 11. First paid run protocol 💳
Spec: **Tipper** — *"A tip calculator: enter the bill, pick a tip percentage, split it between people. One screen."* Model **Sonnet 5.5**, cap **$3**. Keep `flyctl logs` running the whole time.

| # | Watch | Pass | Abort (cancel the build) if |
|---|---|---|---|
| D1 | first minute | Architect starts; elapsed ticks | nothing in the transcript after 3 min |
| D2 | spend pill | rises after each AI call | still $0 after several transcript steps |
| D3 | Pause | "pausing…" → "paused"; spend stops | spend rises 2 min after "paused" |
| D4 | Continue | resumes | — |
| D5 | lock/unlock | reconnects, no failure | "Build failed" while `/health` still shows the job |
| D6 | Pipeline | each agent ticks | rows never change |
| D7 | finish | success screen; "project saved on this iPhone" | — |
| D8 | total spend | under $3 | cap hit → note spend, send logs, don't resume yet |

Record: total spend, time per agent, number of AI calls (from logs).

## 12. The path to the App Store (guide steps)
Open: Apps → Tipper → Put it on my iPhone. Each step has a walkthrough and an AI coach.

| Step | Where | Check |
|---|---|---|
| 1 Send the project to your Mac | 📱→🖥️ | "Get the project ready to send" works **even after a server restart** (uses the phone's copy); AirDrop delivers `Tipper-Xcode-project.zip` |
| 2 Open it in Xcode | 🖥️ | unzip → `Tipper.xcodeproj` opens in **Xcode 16+**; folders Tipper, TipperTests, TipperUITests visible |
| 3 Tell Xcode who you are | 🖥️ | Signing & Capabilities → Automatically manage signing → your team (not Personal Team); bundle ID matches the one shown in the step; red text clears |
| 4 Run it on your Mac first | 🖥️ | ⌘R → app opens in the Simulator; if errors, "It showed an error" → coach explains (💳 small) |
| 5 Create the app's record | 🌐 | bundle ID appears in the dropdown; name accepted; Create |
| 6 Archive and upload | 🖥️ | **icon first** (Assets → AppIcon, Keynote recipe in the step); Any iOS Device → Product → Archive → Distribute → App Store Connect → "Upload successful" |
| 7 Wait for processing | 🌐 | build appears; answer Missing Compliance "No" unless you wrote encryption; status tracker on the phone if the ASC key is set |
| 8 Install with TestFlight | 📱 | Open TestFlight → install |
| 9 Test it yourself | 📱 | every required test in the plan passes; failures → "Rebuild with these fixed" |
| 10 Someone else tests | 🌐/📱 | invite works; "Someone else has used it" |
| 11 Decide if it's ready | 📱 | verdict recorded |
| 12 Check your app icon | 🌐 | store page shows the icon from the build |
| 13 Screenshots | 🖥️ | Simulator (largest iPhone) → ⌘S → Desktop |
| 14 Fill in the listing | 🌐 | drafts pass length checks; **support URL and privacy-policy URL are live pages** |
| 15 Privacy questions | 🌐 | answers match what the app actually does (Tipper: collects nothing) |
| 16 Age rating | 🌐 | questionnaire done |
| 17 Pricing & availability | 🌐 | price and countries set |
| 18 Notes for the reviewer | 🌐 | "Draft my review notes" → copy → paste |
| 19 Pick build & release timing | 🌐 | the TestFlight build selected |
| 20 Submit for review | 🌐 | "I submitted for review" |
| 21 Wait in Apple's queue | Apple | status updates |
| 22 Read Apple's decision | 📱 | approved → release; rejected → review panel explains the reason, drafts a reply, links to upload a new build |
| 23 Release it | 🌐 | live on the App Store |

## 13. Edge cases (do each once)
- [ ] 📱 Airplane mode → Build → clear "can't reach" message, nothing charged
- [ ] 📱 Kill the app mid-build → reopen → Home offers to resume; build still running on the server
- [ ] 🖥️ `fly deploy` mid-build → phone shows the build no longer exists; Try again starts fresh; **project from an earlier finished build still sends from the phone copy**
- [ ] 📱 Two builds at once → both stream; Apps shows both
- [ ] 📱 Very long description; title with emoji/accents → bundle ID stays valid
- [ ] 📱 Remove a build while it's open → no crash
- [ ] 📱 Dark and light mode; largest Dynamic Type; rotate (iPad); VoiceOver reads the pause button, ⋯ menu and agent rows sensibly
- [ ] 📱 Background the app 5 min mid-build → returns and catches up

## 14. Still open (not fixable from code)
1. **CodeGenie's own privacy-policy and terms URLs** (`codegenie.app/…`) — unverified; Apple requires a working privacy-policy URL for CodeGenie itself.
2. **Your app's support and privacy URLs** for step 14 — a free GitHub Pages or Notion page is enough.
3. **Builds live only until the server restarts.** The phone keeps the finished project, but an unfinished build can't be resumed after a restart. A Fly volume would fix it.
4. **Real AI quality and cost** — only §11 shows them.
