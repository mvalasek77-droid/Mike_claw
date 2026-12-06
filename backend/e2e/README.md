# End-to-end walkthrough: build a tip-calculator app

Runs the **real server** and drives it with the **same requests the iPhone
app sends**, step by step, for a tip-calculator app. A stand-in for the AI
provider (`tip_llm.py`) writes a real app (logic, screen, app entry, unit
and UI tests), so no Anthropic credit is needed. It does not ship: the
Dockerfile copies only `genie_swarm/`.

```bash
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -r genie_swarm/requirements.txt "uvicorn[standard]"
python -I e2e/serve.py "$PWD" 8096 &        # real server + stand-in AI
python e2e/phone.py 8096 /tmp/tipper-e2e     # the "phone"
kill %1
```

It checks (44 checks), over real HTTP and through the middleware. Run it on Linux or a Mac: checks 17a/17b expect whatever is right for the machine the server runs on (Linux, like Fly: agents told there's no Xcode and given no Mac-only tools; a Mac: the opposite).

1. server reachable · 2. start a build · 3. live agent progress ·
4. pause lands, no AI calls while paused, keepalives during silence ·
5. reconnect while paused (told it's paused, progress replayed) ·
6. continue · 7. connection drop + reconnect mid-build · 8. all 8 agents,
"succeeded", cost updates · 9. status · 10. file list (app files only) ·
11. open a file · 12. download .zip — **with an openable Xcode project**,
a shared scheme, app + unit-test + UI-test targets, icon slot, privacy manifest inside the app, no internal files ·
13. quality check · 14. release readiness · 15. project memory ·
16. eight reconnects in a row (the old stream lock-out) · 17. every agent
told there's no Xcode, no Mac-only tools, Settings' model used ·
18. out of credit (Anthropic's real error) · 19. coach out of credit / with
credit · 20. resume after topping up · 21. cancel · 22. stream for a build
the server no longer has · 23. nothing left running · 24–26. checkpoints: save, list, roll back and forward · 27. fork (builds the rest) · 28. diff decisions · 29. compare builds · 30–31. memory search, failed builds · 32. coach suggestions · 33. GitHub backup refuses clearly without a token · 34. archive and restore workspaces · 35. every AI call, incl. resume and fork, used the Settings model.

## The step only a Mac can do

The download lands in `/tmp/tipper-e2e/export`. On a Mac with Xcode 16+:

```bash
cd /tmp/tipper-e2e/export
xcodebuild -project Tipper.xcodeproj -scheme Tipper -derivedDataPath build \
  -destination 'generic/platform=iOS Simulator' build
# The built app must NOT contain a debug dylib (it stops unit tests running):
test ! -e build/Build/Products/Debug-iphonesimulator/Tipper.app/Tipper.debug.dylib && echo "no debug dylib: OK"
xcodebuild -project Tipper.xcodeproj -scheme Tipper -derivedDataPath build \
  -destination 'platform=iOS Simulator,name=iPhone 16' test
```

Expect the 3 unit tests to pass. The UI test needs the Simulator's
accessibility service; on some Macs its runner times out with "Timed out
waiting for AX loaded notification" — that's the machine, not the project.
If it happens, boot the simulator first (`xcrun simctl boot "iPhone 16"`) and
add `-parallel-testing-enabled NO` (not proven to fix it everywhere).

That proves the server-written project builds and its tests run (the shared scheme's Test action covers the unit and UI tests). Steps that
need the phone itself (tapping through the UI, the App Store guide) are in
the app, not here.
