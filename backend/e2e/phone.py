"""Drive the real server the way the iPhone app does, step by step, for a
tip-calculator app. Prints PASS/FAIL per step with what it saw."""
from __future__ import annotations

import asyncio
import io
import json
import sys
import time
import zipfile
from pathlib import Path

import httpx2 as httpx

PORT = int(sys.argv[1])
ROOT = f"http://127.0.0.1:{PORT}"
API = f"{ROOT}/api/coding/swarm"
OUT = Path(sys.argv[2])
results: list[tuple[str, bool, str]] = []


def check(step: str, ok: bool, detail: str = "") -> bool:
    results.append((step, ok, detail))
    print(f"{'PASS' if ok else 'FAIL'}  {step}" + (f"  — {detail}" if detail else ""), flush=True)
    return ok


class Stream:
    """One SSE connection, like SwarmClient.consumeStreamOnce."""

    def __init__(self, client: httpx.AsyncClient, job_id: str, name: str):
        self.client, self.job_id, self.name = client, job_id, name
        self.events: list[dict] = []
        self.keepalives = 0
        self.status: int | None = None
        self.done = asyncio.Event()
        self.task: asyncio.Task | None = None

    async def _run(self):
        async with self.client.stream("GET", f"{API}/{self.job_id}/stream",
                                      headers={"Accept": "text/event-stream"}, timeout=None) as r:
            self.status = r.status_code
            if r.status_code != 200:
                self.done.set()
                return
            async for line in r.aiter_lines():
                if line.startswith(": keepalive"):
                    self.keepalives += 1
                elif line.startswith("data: "):
                    ev = json.loads(line[6:])
                    ev["_t"] = time.monotonic()
                    self.events.append(ev)
                    if ev["type"] == "done":
                        break
        self.done.set()

    def start(self):
        self.task = asyncio.create_task(self._run())
        return self

    async def close(self):
        if self.task and not self.task.done():
            self.task.cancel()
            try:
                await self.task
            except BaseException:
                pass

    def of(self, typ: str) -> list[dict]:
        return [e for e in self.events if e["type"] == typ]

    def states(self) -> list[str]:
        return [e["payload"].get("state") for e in self.of("job.state")]

    async def wait_for(self, pred, timeout: float) -> bool:
        end = time.monotonic() + timeout
        while time.monotonic() < end:
            if any(pred(e) for e in self.events):
                return True
            if self.done.is_set():
                return any(pred(e) for e in self.events)
            await asyncio.sleep(0.05)
        return False


def build_body(title: str, prompt: str) -> dict:
    # Same shape as SwarmClient.startBuild.
    return {
        "spec": {"title": title, "prompt": prompt, "raw_prompt": prompt, "category": "Finance",
                 "style": "Liquid Glass", "target_ios": "17.0", "bundle_id": "com.e2e.tipper",
                 "features": ["Bill entry", "Tip presets", "Split between people"]},
        "parallel": True, "skip_tests": False,
        "default_model": "claude-sonnet-5-5", "cost_cap_usd": 5.0,
    }


async def main():
    async with httpx.AsyncClient(timeout=30) as c:
        # 1. The app's server check.
        r = await c.get(f"{API}/health")
        check("1  Server reachable (/health)", r.status_code == 200 and r.json().get("ok"), r.text)

        # 2. Build tab → describe → Build.
        r = await c.post(f"{API}/build", json=build_body(
            "Tipper", "A tip calculator: enter the bill, pick a tip, split it between friends."))
        job = r.json().get("job_id")
        check("2  Start a build (POST /build)", r.status_code == 200 and bool(job), f"job {job}")

        # 3. Live progress.
        a = Stream(c, job, "A").start()
        got = await a.wait_for(lambda e: e["type"] == "agent.finished", 30)
        names = [e["agent"] for e in a.of("agent.started")]
        check("3  Live progress: agents start and finish", got,
              f"first agents: {names[:3]}; states so far {a.states()}")

        # 4. Pause mid-build.
        r = await c.post(f"{API}/{job}/pause")
        paused = await a.wait_for(lambda e: e["type"] == "job.state" and e["payload"].get("state") == "paused", 10)
        calls_at_pause = len((await c.get(f"{ROOT}/_e2e/calls")).json())
        ka_before = a.keepalives
        await asyncio.sleep(5)
        calls_after = len((await c.get(f"{ROOT}/_e2e/calls")).json())
        check("4a Pause lands (job.state paused)", r.status_code == 200 and paused)
        check("4b No AI calls while paused", calls_after == calls_at_pause,
              f"{calls_at_pause} calls at pause, {calls_after} five seconds later")
        check("4c Keepalives keep the connection alive while quiet", a.keepalives > ka_before,
              f"{a.keepalives - ka_before} keepalives in 5s of silence")

        # 5. Phone reconnects while paused.
        b = Stream(c, job, "B").start()
        await b.wait_for(lambda e: e["type"] == "job.state", 5)
        first_state = (b.states() or [None])[0]
        replayed = len(b.of("agent.started"))
        await b.close()
        check("5  Reconnect while paused: told it's paused, progress replayed",
              first_state == "paused" and replayed >= 1,
              f"first status {first_state!r}, {replayed} agent start(s) replayed")

        # 6. Continue.
        r = await c.post(f"{API}/{job}/continue")
        resumed = await a.wait_for(lambda e: e["type"] == "job.state" and e["payload"].get("state") == "resumed", 10)
        check("6  Continue resumes the build", r.status_code == 200 and resumed)

        # 7. Connection drops mid-build, phone reconnects.
        await a.wait_for(lambda e: e["type"] == "agent.finished" and "Designer" in (e.get("agent") or ""), 30)
        finished_before_drop = {e["agent"] for e in a.of("agent.finished")}
        await a.close()
        await asyncio.sleep(1.5)
        cstream = Stream(c, job, "C").start()
        await cstream.wait_for(lambda e: e["type"] == "job.state", 5)
        replayed_finished = {e["agent"] for e in cstream.of("agent.finished")}
        check("7  Drop + reconnect mid-build: finished agents replayed",
              finished_before_drop <= replayed_finished,
              f"{len(finished_before_drop)} finished before drop, {len(replayed_finished)} replayed")

        # 8. Build completes.
        await asyncio.wait_for(cstream.done.wait(), 120)
        all_done = {e["agent"] for e in cstream.of("agent.finished")}
        states = cstream.states()
        check("8a All 8 agents finished", len(all_done) == 8, ", ".join(sorted(all_done)))
        check("8b Final status 'succeeded' then 'done'", "succeeded" in states and bool(cstream.of("done")),
              f"statuses seen: {states}")
        check("8c Cost updates reported", bool(cstream.of("cost.update")),
              f"last: {cstream.of('cost.update')[-1]['payload'] if cstream.of('cost.update') else None}")

        # 9-11. What was built.
        r = await c.get(f"{API}/{job}/status")
        st = r.json()
        check("9  Status endpoint: succeeded with a summary",
              st.get("state") == "succeeded" and bool(st.get("summary")), st.get("summary", ""))
        r = await c.get(f"{API}/{job}/files")
        files = r.json().get("files", [])
        want = {"docs/plan.json", "Tipper/Models/TipCalculator.swift", "Tipper/Views/ContentView.swift",
                "Tipper/TipperApp.swift", "TipperTests/TipCalculatorTests.swift", "TipperUITests/TipperUITests.swift"}
        check("10 'See what was built': every file listed", want <= set(files),
              f"{len(files)} files: {[f for f in files if f.endswith('.swift')]}")
        r = await c.get(f"{API}/{job}/file", params={"path": "Tipper/Models/TipCalculator.swift"})
        check("11 Open a file", r.status_code == 200 and "struct TipCalculator" in r.text, f"{len(r.text)} chars")

        # 12. Download the project.
        r = await c.get(f"{API}/{job}/export", timeout=60)
        ok_zip = r.status_code == 200
        names_in_zip = []
        if ok_zip:
            zf = zipfile.ZipFile(io.BytesIO(r.content))
            names_in_zip = zf.namelist()
            (OUT / "export").mkdir(parents=True, exist_ok=True)
            zf.extractall(OUT / "export")
        check("12 Download the project (.zip)", ok_zip and any(n.endswith("TipCalculator.swift") for n in names_in_zip),
              f"{len(r.content)} bytes, {len(names_in_zip)} entries")
        need = {"Tipper.xcodeproj/project.pbxproj", "Tipper/PrivacyInfo.xcprivacy",
                "Tipper/Assets.xcassets/AppIcon.appiconset/Contents.json",
                "Tipper.xcodeproj/xcshareddata/xcschemes/Tipper.xcscheme"}
        internal = [n for n in names_in_zip if n.startswith((".codegenie", ".genie-session"))]
        check("12b Download opens in Xcode: project, shared scheme, icon slot, privacy manifest inside the app; no internal files",
              need <= set(names_in_zip) and not internal,
              f"missing {sorted(need - set(names_in_zip))}; internal {internal[:3]}")
        pbx = (OUT / "export" / "Tipper.xcodeproj" / "project.pbxproj")
        text = pbx.read_text() if pbx.exists() else ""
        kinds = {k: k in text for k in ("product-type.application", "product-type.bundle.unit-test",
                                         "product-type.bundle.ui-testing", "ENABLE_DEBUG_DYLIB = NO")}
        check("12c Project has app, unit-test and UI-test targets, debug dylib off (so ⌘U / xcodebuild test work)",
              all(kinds.values()), f"{kinds}")

        # 13-14. Quality check and release readiness.
        r = await c.post(f"{API}/{job}/perfection", json={"probes": 10000}, timeout=60)
        pj = r.json() if r.status_code == 200 else {}
        check("13 Quality check runs", r.status_code == 200,
              f"keys {sorted(pj)[:8]}; score {pj.get('score')}; {len(pj.get('findings', []))} findings")
        r = await c.post(f"{API}/{job}/release-readiness", json={}, timeout=60)
        check("14 Release readiness runs", r.status_code == 200, r.text[:160])

        # 15. Memory.
        r = await c.get(f"{API}/memory/projects", params={"limit": 5})
        mem = r.json()
        items = mem.get("projects", mem) if isinstance(mem, dict) else mem
        hit = [p for p in items if p.get("job_id") == job]
        check("15 Build recorded in project memory as succeeded", bool(hit) and hit[0].get("succeeded"),
              json.dumps(hit[0])[:160] if hit else r.text[:160])

        # 16. The stream lock-out bug: many reconnects through the real middleware.
        codes = []
        for i in range(8):
            s = Stream(c, job, f"R{i}").start()
            await asyncio.wait_for(s.done.wait(), 10)
            codes.append(s.status)
        check("16 Eight reconnects in a row all accepted (no lock-out)", all(x == 200 for x in codes), f"{codes}")

        # 17. What each agent was told and given.
        calls = (await c.get(f"{ROOT}/_e2e/calls")).json()
        agent_calls = [x for x in calls if x["role"] not in ("Coach", "?")]
        told = all(x["no_toolchain_note"] for x in agent_calls)
        mac_tools = {"xcodebuild", "swiftlint", "simctl", "testflight_upload"}
        leaked = sorted({t for x in agent_calls for t in x["tools"]} & mac_tools)
        models = sorted({x["model"] for x in agent_calls})
        # The server runs here, so this machine decides what's correct:
        # on Linux (like Fly) agents must be told there's no Xcode and get
        # no Mac-only tools; on a Mac they get the tools and no such note.
        import shutil as _sh
        on_mac = _sh.which("xcodebuild") is not None
        missing = sorted({x["role"] for x in agent_calls if not x["no_toolchain_note"]})
        if on_mac:
            told = not any(x["no_toolchain_note"] for x in agent_calls)
            check("17a (Mac host) Agents are NOT told there's no Xcode", told, f"{len(agent_calls)} agent calls")
        else:
            check("17a Every agent told the server has no Xcode", told,
                  f"{len(agent_calls)} agent calls; missing for: {missing}")
        if on_mac:
            check("17b (Mac host) Mac tools offered where Xcode exists", bool(leaked), f"offered: {leaked}")
        else:
            check("17b No Mac-only tools handed to agents", not leaked, f"leaked: {leaked}")
        check("17c Settings' model used for every agent", models == ["claude-sonnet-5-5"], f"{models}")

        # 18. Out of credit.
        await c.post(f"{ROOT}/_e2e/credit/empty")
        r = await c.post(f"{API}/build", json=build_body("Tipper Broke", "Same tip app"))
        broke = r.json()["job_id"]
        d = Stream(c, broke, "D").start()
        await asyncio.wait_for(d.done.wait(), 30)
        failed = [e["payload"] for e in d.of("job.state") if e["payload"].get("state") == "failed"]
        fp = failed[-1] if failed else {}
        check("18 Out of credit: failure says so, with code and provider",
              fp.get("error_code") == "out_of_credits" and fp.get("provider") == "anthropic",
              f"{fp}")

        # 19. Coach while out of credit, then with credit.
        coach = {"question": "How do I create my app's record?", "step_number": 5,
                 "step_title": "Create the app's record at Apple", "app_name": "Tipper"}
        r = await c.post(f"{API}/asc/coach", json=coach)
        check("19a Coach while out of credit: 402 with out_of_credits",
              r.status_code == 402 and r.json().get("error_code") == "out_of_credits", f"{r.status_code} {r.text[:120]}")
        await c.post(f"{ROOT}/_e2e/credit/ok")
        r = await c.post(f"{API}/asc/coach", json=coach)
        check("19b Coach answers once there's credit", r.status_code == 200 and bool(r.json().get("answer")),
              (r.json().get("answer") or r.text)[:100])

        # 20. Resume the failed build after topping up (failure screen → Resume).
        r = await c.post(f"{API}/{broke}/resume")
        e = Stream(c, broke, "E").start()
        try:
            await asyncio.wait_for(e.done.wait(), 120)
        except asyncio.TimeoutError:
            pass
        check("20 Resume after topping up finishes the build",
              r.status_code == 200 and "succeeded" in e.states(),
              f"resume HTTP {r.status_code} {r.text[:80]}; statuses {e.states()}")

        # 21. Start over (new build) and cancel it.
        r = await c.post(f"{API}/build", json=build_body("Tipper Cancel", "Same tip app"))
        cj = r.json()["job_id"]
        f = Stream(c, cj, "F").start()
        await f.wait_for(lambda ev: ev["type"] == "agent.started", 15)
        r = await c.post(f"{API}/{cj}/cancel")
        await asyncio.wait_for(f.done.wait(), 15)
        check("21 Cancel a running build", r.status_code == 200 and "cancelled" in f.states(), f"statuses {f.states()}")

        # 22. A build the server doesn't have (old saved build after a restart).
        r = await c.get(f"{API}/job_doesnotexist/stream")
        check("22 Stream for a build the server doesn't have → 404 (app: 'no longer exists')",
              r.status_code == 404, str(r.status_code))

        # ---- Endpoints the app uses beyond the main path -------------
        # 24-26. Checkpoints: save, list, roll back, roll forward.
        r = await c.post(f"{API}/{job}/snapshot", json={"label": "before-tweak"})
        check("24 Save a checkpoint", r.status_code == 200, r.text[:100])
        r = await c.get(f"{API}/{job}/snapshots")
        labels = [x.get("label") for x in r.json().get("snapshots", [])] if r.status_code == 200 else []
        check("25 List checkpoints", "before-tweak" in labels and "after-architect" in labels, f"{labels}")
        r1 = await c.post(f"{API}/{job}/restore", json={"label": "after-architect"})
        files_then = (await c.get(f"{API}/{job}/files")).json().get("files", [])
        r2 = await c.post(f"{API}/{job}/restore", json={"label": "before-tweak"})
        files_back = (await c.get(f"{API}/{job}/files")).json().get("files", [])
        check("26 Roll back to an earlier checkpoint and forward again",
              r1.status_code == 200 and r2.status_code == 200
              and "Tipper/Models/TipCalculator.swift" not in files_then
              and "Tipper/Models/TipCalculator.swift" in files_back,
              f"after-architect: {len(files_then)} files; before-tweak: {len(files_back)} files; {r1.status_code}/{r2.status_code}")

        # 27. Fork from a checkpoint.
        r = await c.post(f"{API}/{job}/fork", json={"label": "after-integrator", "title": "Tipper fork"})
        fork = r.json().get("job_id") if r.status_code == 200 else None
        fstates = []
        if fork:
            fs = Stream(c, fork, "fork").start()
            try:
                await asyncio.wait_for(fs.done.wait(), 120)
            except asyncio.TimeoutError:
                pass
            fstates = fs.states()
        check("27 Fork a build from a checkpoint", bool(fork) and "succeeded" in fstates,
              f"HTTP {r.status_code} {r.text[:80]}; statuses {fstates}")

        # 28. Accept/reject proposed file changes.
        r = await c.post(f"{API}/{job}/decisions",
                         json={"decisions": [{"path": "Tipper/TipperApp.swift", "status": "accept"}]})
        g = await c.get(f"{API}/{job}/decisions")
        check("28 Record a diff decision and read it back",
              r.status_code == 200 and g.json().get("decisions", {}).get("Tipper/TipperApp.swift") == "accept",
              f"{r.status_code} {g.text[:100]}")

        # 29. Compare two builds.
        r = await c.get(f"{API}/compare/{job}/{broke}", params={"include_unchanged": "true"})
        cf = await c.get(f"{API}/compare/{job}/{broke}/file", params={"path": "Tipper/Models/TipCalculator.swift"})
        check("29 Compare two builds, and one file", r.status_code == 200 and cf.status_code == 200,
              f"{r.status_code} counts={r.json().get('counts') if r.status_code == 200 else r.text[:80]}; file {cf.status_code}")

        # 30-31. Memory.
        r = await c.get(f"{API}/memory/decisions/search", params={"q": "xcodeproj", "limit": 5})
        hits = r.json().get("decisions", []) if r.status_code == 200 else []
        check("30 Search past decisions", r.status_code == 200 and len(hits) > 0, f"{len(hits)} hits")
        await c.post(f"{ROOT}/_e2e/credit/empty")            # a build that stays failed
        r = await c.post(f"{API}/build", json=build_body("Tipper Fails", "Same tip app"))
        stays = Stream(c, r.json()["job_id"], "stays").start()
        await asyncio.wait_for(stays.done.wait(), 30)
        await c.post(f"{ROOT}/_e2e/credit/ok")
        r = await c.get(f"{API}/memory/projects", params={"limit": 20, "only_failed": "true"})
        rows = r.json().get("projects", []) if r.status_code == 200 else []
        check("31 Failed builds listed on their own", r.status_code == 200 and rows and all(not p["succeeded"] for p in rows),
              f"{len(rows)} failed record(s)")

        # 32. Coach suggestion chips.
        r = await c.get(f"{API}/asc/coach/suggestions", params={"step": 5})
        check("32 Coach suggestions for a step", r.status_code == 200 and bool(r.json()), r.text[:100])

        # 33. GitHub backup without a token: a clear refusal, not a crash.
        r = await c.post(f"{API}/{job}/github/sync", json={
            "repo_url": "https://github.com/someone/tipper", "branch": "codegenie-build",
            "base_branch": "main", "commit_message": "Sync CodeGenie workspace", "open_pr": False})
        check("33 GitHub backup without a token fails clearly (4xx, readable)",
              400 <= r.status_code < 500, f"{r.status_code} {r.text[:120]}")

        # 34. Archive old workspaces, list them, bring one back (last: it moves files).
        r = await c.post(f"{API}/admin/archive", json={"older_than_days": 0})
        archived = r.json().get("archived", []) if r.status_code == 200 else []
        la = await c.get(f"{API}/admin/archives")
        archives = la.json().get("archives", []) if la.status_code == 200 else []
        ex_ok = False
        if archives:
            ex = await c.post(f"{API}/admin/archives/{archives[0]['filename']}/extract")
            ex_ok = ex.status_code == 200 and bool(ex.json().get("job_id"))
        check("34 Archive workspaces, list them, restore one",
              r.status_code == 200 and bool(archived) and bool(archives) and ex_ok,
              f"archive {r.status_code} ({len(archived)}), list {la.status_code} ({len(archives)}), extract ok={ex_ok}")

        allcalls = (await c.get(f"{ROOT}/_e2e/calls")).json()
        used = sorted({x["model"] for x in allcalls if x["role"] not in ("Coach", "?")})
        check("35 Every AI call — including Resume and Fork — used the Settings model",
              used == ["claude-sonnet-5-5"], f"models used across the run: {used}")

        r = await c.get(f"{API}/health")
        check("23 Nothing left running", r.json().get("active_jobs") == 0, r.text)

    passed = sum(ok for _, ok, _ in results)
    print(f"\n{passed}/{len(results)} steps passed")
    (OUT / "results.json").write_text(json.dumps(results, indent=2))


asyncio.run(main())
