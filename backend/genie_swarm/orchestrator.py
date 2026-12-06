"""SwarmOrchestrator — runs the 8 agents across the build + test layers.

Layered model:

    [build]    Architect → (Coder ∥ Designer) → Integrator
    [test]     (Unit Tester ∥ UI Tester ∥ Reviewer ∥ Security)

The build layer produces a working Xcode project. The test layer fans
out in parallel against the same workspace and feeds back findings; the
orchestrator decides whether to ship, fix-and-rerun, or escalate.

Inspirations:
  • Claude Code → ConversationRuntime tool-loop (per agent)
  • Cursor       → parallel agent coordination + diff preview
  • Codex        → sandboxed shell, test-gated promotion
"""
from __future__ import annotations

import asyncio
import shutil
import time
from dataclasses import dataclass, field
from pathlib import Path

from .agents import (
    ALL_AGENTS, BUILD_LAYER, TEST_LAYER, AgentBlueprint, AgentRole,
)
from typing import Callable

from .agents.base import ARCHITECT, CODER, DESIGNER, INTEGRATOR, UNIT_TESTER
from .cost import BudgetExceeded
from .llm import LLMClient
from .memory import Memory
from .models import BuildJob, JobState
from .provider_errors import ProviderError
from .xcode_project import LAYOUT_NOTE
from .runtime import ConversationRuntime, RuntimeConfig
from .session import LIVE_SESSIONS, Session, is_internal
from .streaming import EventBus
from .tools import ToolRegistry
from .tools.base import default_registry


# Wire up the default tool registry once. Idempotent.
def _bootstrap_registry() -> ToolRegistry:
    if default_registry.all():
        return default_registry
    from .tools.filesystem import ReadFile, WriteFile, EditFile, ListDir
    from .tools.shell import RunShell, Grep
    from .tools.xcode import XcodeBuild, SwiftLint, XcrunSimctl
    from .tools.apple_docs import AppleDocs
    from .tools.memory import RememberFact, RecallMemory, NoteDecision
    from .tools.testflight import TestFlightUpload
    from .tools.recall import FindArtifact, RecallArtifact
    for t in (
        ReadFile(), WriteFile(), EditFile(), ListDir(),
        RunShell(), Grep(),
        XcodeBuild(), SwiftLint(), XcrunSimctl(),
        AppleDocs(),
        RememberFact(), RecallMemory(), NoteDecision(),
        TestFlightUpload(),
        FindArtifact(), RecallArtifact(),
    ):
        default_registry.register(t)
    return default_registry


# Tools that only work on a Mac with Xcode. On a host without it they
# would only ever return "executable not found", so agents don't get them.
MAC_ONLY_TOOLS = frozenset({"xcodebuild", "swiftlint", "simctl", "testflight_upload"})

NO_TOOLCHAIN_NOTE = (
    "IMPORTANT — about this build server: it runs Linux. There is no Xcode, "
    "Swift compiler, iOS Simulator, simctl or swiftlint here, so nothing can "
    "be compiled, run, tested or linted on it. If anything above tells you to "
    "run xcodebuild, swift build, simctl or swiftlint, don't — it will fail. "
    "Instead, check work by reading the code carefully. Write tests the person "
    "will run in Xcode on their Mac. Never claim that code compiled, that tests "
    "passed, or that you saw the app run: say what you wrote and what you "
    "checked by reading."
)


def _failure_payload(exc: BaseException) -> dict:
    """What a failed job.state event says about why it failed.

    A provider problem includes its stable code, provider and whether a
    retry could help, so the app can show "out of credits" with a link
    instead of a raw SDK error string."""
    if isinstance(exc, ProviderError):
        return exc.to_payload()
    return {"error": str(exc)}


@dataclass
class SwarmConfig:
    workspace_root: Path = Path("/tmp/genie-swarm")
    parallel_build: bool = True   # run Coder ∥ Designer
    parallel_test: bool = True    # run all four test agents in parallel
    skip_tests: bool = False
    runtime: RuntimeConfig = field(default_factory=RuntimeConfig)
    # Per-agent model overrides. Keys are AgentRole values
    # ("architect", "coder", ...). Falls back to blueprint.model when a
    # role isn't present. Lets the iOS app route Opus to Reviewer and
    # Haiku to UI-Tester, for example, without code changes here.
    model_overrides: dict[str, str] = field(default_factory=dict)
    # Applies to every agent that has no override. None keeps each
    # blueprint's own default.
    default_model: str | None = None
    # Max times we re-run Coder + Integrator + Unit Tester after the
    # Unit Tester reports failures. 0 disables retries (the test layer
    # still runs, but failing tests don't loop).
    max_retries: int = 3
    # Whether this host can compile and run iOS code (Xcode on PATH).
    # None = detect. The hosted server is Linux: no Xcode, Swift
    # compiler, simulator or swiftlint, so nothing can be built or run
    # here — agents are told so instead of looping on missing tools.
    apple_toolchain: bool | None = None
    # Crash recovery: if an agent throws unexpectedly, restore from
    # the latest checkpoint and retry up to this many times before
    # giving up. Distinct from `max_retries` (which loops on red
    # tests). 0 disables recovery — failures bubble immediately.
    max_crash_recoveries: int = 2
    # Halt the build if rolling USD spend crosses this cap. None
    # disables enforcement; the iOS UI sets this from Settings.
    cost_cap_usd: float | None = None
    # Optional callable returning an asyncio.Event the orchestrator
    # awaits between agents. /pause clears it, /continue sets it.
    # When None the orchestrator never blocks.
    pause_gate: "Callable[[str], asyncio.Event] | None" = None
    # User-defined agents that run after the standard test layer.
    # Each entry is a dict with keys: name, system_prompt, tool_allowlist.
    custom_agents: list[dict] = field(default_factory=list)
    # Hard ceiling on snapshot storage per job. When `.codegenie/
    # snapshots/` exceeds this many bytes, new checkpoint persists
    # are skipped (in-memory checkpoint still happens) and a
    # `workspace.full` event is emitted. Default 256 MiB which is
    # generous for app-sized workspaces.
    max_snapshot_bytes: int = 256 * 1024 * 1024
    # Optional ship stage: after the test layer succeeds, upload the
    # built .ipa to TestFlight and watch processing state until Apple
    # marks it VALID/FAILED/INVALID/EXPIRED. None = don't ship.
    ship: ShipConfig | None = None


@dataclass
class ShipConfig:
    """Settings for the orchestrator's optional shipping stage."""
    ipa_path: str                            # workspace-relative .ipa
    bundle_id: str
    apple_id: str | None = None              # for altool BYO-creds path
    app_specific_password: str | None = None
    asc_api_key_id: str | None = None        # preferred: ASC API key
    asc_api_issuer_id: str | None = None
    asc_api_key_path: str | None = None      # workspace-relative .p8
    poll_after_upload: bool = True
    poll_timeout_s: float = 60 * 60
    poll_interval_s: float = 30.0
    # Packaging. When the .ipa is absent we archive and export one
    # first — on this host when it has Xcode, otherwise on the paired
    # Mac — rather than failing with "ipa not found" and leaving the
    # user nothing to act on.
    auto_archive: bool = True
    team_id: str = ""
    scheme: str = ""                      # blank = detect it
    workspace_or_project: str = ""        # blank = detect it
    configuration: str = "Release"
    export_method: str = "app-store-connect"


class SwarmOrchestrator:
    def __init__(self, *, llm: LLMClient, bus: EventBus, config: SwarmConfig | None = None) -> None:
        from .cost import CostMeter
        self.llm = llm
        self.bus = bus
        self.config = config or SwarmConfig()
        self.has_apple_toolchain = (
            self.config.apple_toolchain
            if self.config.apple_toolchain is not None
            else shutil.which("xcodebuild") is not None
        )
        self.tools = _bootstrap_registry()
        self.memory = Memory(self.config.workspace_root)
        # One meter per orchestrator instance. The /build route makes a
        # new orchestrator per job so the meter is naturally job-scoped.
        self.cost = CostMeter(cap_usd=self.config.cost_cap_usd)

    # ------------------------------------------------------------------
    # Public entrypoint
    # ------------------------------------------------------------------

    async def execute(self, job: BuildJob) -> Session:
        events = await self.bus.stream_for(job.id)
        await events.emit("job.created", **job.model_dump())

        session = Session.open(job, self.config.workspace_root)
        LIVE_SESSIONS[job.id] = session
        session.update_state(JobState.planning)
        await events.emit("job.state", state=session.job.state.value)

        try:
            # ---- BUILD LAYER ----
            await self._run_agent(ARCHITECT, session, events,
                                   prompt=self._architect_prompt(job))
            await self._checkpoint(session, events, "after-architect")

            session.update_state(JobState.building)
            await events.emit("job.state", state=session.job.state.value)

            if self.config.parallel_build:
                await asyncio.gather(
                    self._run_agent(CODER,    session, events, prompt=self._coder_prompt(job)),
                    self._run_agent(DESIGNER, session, events, prompt=self._designer_prompt(job)),
                )
            else:
                await self._run_agent(CODER,    session, events, prompt=self._coder_prompt(job))
                await self._run_agent(DESIGNER, session, events, prompt=self._designer_prompt(job))
            await self._checkpoint(session, events, "after-build-layer")

            await self._run_agent(INTEGRATOR, session, events,
                                   prompt=self._integrator_prompt(job))
            await self._ensure_xcode_project(session, events)
            await self._pin_bundle_id(session, events)
            await self._ensure_privacy_manifest(session, events)
            await self._checkpoint(session, events, "after-integrator")

            # ---- TEST LAYER ----
            if not self.config.skip_tests:
                session.update_state(JobState.testing)
                await events.emit("job.state", state=session.job.state.value)
                await self._run_test_layer(session, events)
                await self._checkpoint(session, events, "after-tests")

            # ---- CUSTOM AGENTS (optional) ----
            if self.config.custom_agents:
                await self._run_custom_agents(session, events)
                await self._checkpoint(session, events, "after-custom-agents")

            # ---- SHIP (optional) ----
            if self.config.ship:
                await self._run_ship_stage(session, events)

            # ---- DONE ----
            # The test agents wrote their folders after the project was first
            # written; bring it up to date so it has test targets.
            await self._ensure_xcode_project(session, events, announce=False)
            session.update_state(JobState.succeeded)
            elapsed = int(time.time() - (job.started_at or job.created_at))
            workspace_rel = str(session.workspace)
            file_count = sum(
                1 for p in session.workspace.rglob("*")
                if p.is_file() and not is_internal(p.relative_to(session.workspace))
            )
            session.job.workspace = workspace_rel
            session.job.summary = (
                f"{job.spec.title} built successfully — "
                f"{elapsed}s end-to-end, {file_count} files."
            )
            self.memory.record_project(
                job.id, job.spec.title, job.spec.model_dump(),
                succeeded=True, summary=session.job.summary,
            )
            await events.emit("artifact",
                              title=job.spec.title,
                              job_id=job.id,
                              file_count=file_count,
                              workspace=workspace_rel)
            await events.emit("job.state", state=session.job.state.value,
                              summary=session.job.summary,
                              file_count=file_count)
            await events.emit("done", success=True,
                              file_count=file_count,
                              title=job.spec.title)
        except asyncio.CancelledError:
            session.update_state(JobState.cancelled)
            await events.emit("job.state", state=session.job.state.value)
            await events.emit("done", success=False, reason="cancelled")
            raise
        except BudgetExceeded as exc:
            # Budget cap is intentional — surface it cleanly, log the
            # partial spend, and end the job without treating it as a
            # crash. The user can lift the cap and retry.
            session.update_state(JobState.cancelled, error=str(exc))
            self.memory.record_project(
                job.id, job.spec.title, job.spec.model_dump(),
                succeeded=False, summary=f"halted by cost cap: ${exc.spent:.4f}",
            )
            await events.emit("job.state", state="cancelled", reason="cost_cap")
            await events.emit("done", success=False, reason="cost_cap")
        except Exception as exc:  # noqa: BLE001
            session.update_state(JobState.failed, error=f"{type(exc).__name__}: {exc}")
            self.memory.record_project(
                job.id, job.spec.title, job.spec.model_dump(),
                succeeded=False, summary=f"failed: {exc}",
            )
            # The client drives its progress UI from job.state alone. Without
            # this, a mid-build crash sent only error/done and the app sat on
            # its last stage ("Designing the screens…") instead of failing.
            # A provider problem carries a code the app turns into a
            # specific screen ("out of credits" with a link to add them).
            await events.emit("job.state", state=session.job.state.value, **_failure_payload(exc))
            await events.emit("error", message=str(exc))
            await events.emit("done", success=False, reason="error")
            raise
        finally:
            session.save()
            LIVE_SESSIONS.pop(session.job.id, None)

        return session

    # ------------------------------------------------------------------
    # Agent runner
    # ------------------------------------------------------------------

    async def _run_agent(
        self,
        blueprint: AgentBlueprint,
        session: Session,
        events,
        *,
        prompt: str,
    ):
        """Run one agent. Wraps the inner call in crash-recovery — if
        the agent throws an unexpected exception we restore from the
        most recent checkpoint and try again, up to `max_crash_recoveries`.
        Test-failure retries are handled separately in `_run_test_layer`."""
        await self._await_unpaused(session.job.id, events, blueprint.title)
        attempts_left = max(0, self.config.max_crash_recoveries)
        last_exc: BaseException | None = None
        while True:
            try:
                return await self._run_agent_once(blueprint, session, events, prompt=prompt)
            except (asyncio.CancelledError, BudgetExceeded, ProviderError):
                # A provider refusal (no credits, bad key, spend cap…) won't
                # change on a re-run, and the SDK already retried the
                # transient ones. Fail now instead of re-running the agent.
                raise
            except Exception as exc:  # noqa: BLE001
                last_exc = exc
                if attempts_left <= 0:
                    raise
                attempts_left -= 1
                await events.emit(
                    "retry.attempt", agent=blueprint.title,
                    attempt=self.config.max_crash_recoveries - attempts_left,
                    max_retries=self.config.max_crash_recoveries,
                    reason=f"crash: {type(exc).__name__}",
                )
                # Roll back to the latest checkpoint so we don't carry
                # partial state from the crashed turn into the retry.
                if session.checkpoints:
                    session.restore(session.checkpoints[-1])

    async def _run_agent_once(
        self,
        blueprint: AgentBlueprint,
        session: Session,
        events,
        *,
        prompt: str,
    ):
        # Paste a memory briefing on top of the agent's system prompt so
        # past preferences carry across builds. Also surface it to the
        # iOS transcript so the user can *see* what the swarm remembers.
        briefing = self.memory.briefing()
        # If this is a resumed run, append the job's prior reasoning
        # decisions so the agent picks up where the last attempt left
        # off rather than re-deriving from scratch.
        decisions_block = self._decisions_briefing(session.job.id)
        if decisions_block:
            briefing = (briefing + "\n\n" + decisions_block) if briefing else decisions_block
        if briefing:
            await events.emit(
                "memory.briefing",
                agent=blueprint.title,
                text=briefing,
            )
        full_system = (briefing + "\n\n" + blueprint.system_prompt) if briefing else blueprint.system_prompt
        # Every agent follows one folder layout, so the server can write
        # the Xcode project from it (xcode_project.py).
        full_system += "\n\n" + LAYOUT_NOTE
        if not self.has_apple_toolchain:
            # Last, so it overrides any "run xcodebuild until green" in the
            # role prompt above.
            full_system += "\n\n" + NO_TOOLCHAIN_NOTE
        # Per-agent model override beats blueprint default.
        model = self.config.model_overrides.get(
            blueprint.role.value, self.config.default_model or blueprint.model
        )
        runtime = ConversationRuntime(
            agent_name=blueprint.title,
            system_prompt=full_system,
            llm=self.llm,
            tools=self._tools_for(blueprint),
            sandbox=session.sandbox,
            events=events,
            # A pause lands before the agent's next model call, not only
            # once the whole agent has finished.
            before_step=lambda: self._await_unpaused(session.job.id, events, blueprint.title),
            on_usage=lambda usage: self._record_usage(model, blueprint.title, usage, events),
            config=RuntimeConfig(
                model=model,
                max_steps=self.config.runtime.max_steps,
                max_parallel_tool_calls=self.config.runtime.max_parallel_tool_calls,
                temperature=blueprint.temperature,
                max_tokens=self.config.runtime.max_tokens,
            ),
        )
        run = await runtime.run(user=prompt, transcript=session.transcript)
        session.transcript = run.transcript
        return run

    async def _record_usage(self, model: str, agent_title: str, usage: dict, events) -> None:
        """Count one model call's spend, then tell the phone.

        Per call, not per agent: one agent can make dozens of calls, and
        counting only when it finished meant the cost cap couldn't stop a
        runaway agent and the app showed $0 spent until it was done."""
        in_tok = int(usage.get("input_tokens", 0) or 0)
        out_tok = int(usage.get("output_tokens", 0) or 0)
        write_tok = int(usage.get("cache_creation_input_tokens", 0) or 0)
        read_tok = int(usage.get("cache_read_input_tokens", 0) or 0)
        if not (in_tok or out_tok or write_tok or read_tok):
            return
        try:
            self.cost.record(model=model, input_tokens=in_tok, output_tokens=out_tok,
                             cache_write_tokens=write_tok, cache_read_tokens=read_tok)
        except BudgetExceeded as exc:
            await events.emit(
                "cost.cap_hit", agent=agent_title,
                spent_usd=round(exc.spent, 5),
                cap_usd=round(exc.cap, 5),
            )
            raise
        await events.emit("cost.update", agent=agent_title, **self.cost.snapshot())

    async def _checkpoint(self, session: Session, events, label: str) -> None:
        """Wrap `session.checkpoint(label)` with the workspace-size
        ceiling. If snapshot storage would exceed the cap we still
        record the checkpoint in memory (so `resume()` knows which
        stage finished), but we don't persist the file bytes — the
        in-memory `files_snapshot` stays empty for that entry. We emit
        a `workspace.full` event so the iOS UI can warn the user.
        """
        # `session.checkpoint` calls `save()` internally; we can't
        # easily intercept that, so we let the checkpoint happen and
        # then check the cap after the fact. If we're over, prune the
        # new entry's on-disk files (the in-memory bytes are still
        # there for an immediate in-process restore).
        cap = self.config.max_snapshot_bytes
        before_size = session.snapshots_size_bytes()
        cp = session.checkpoint(label)
        after_size = session.snapshots_size_bytes()
        if cap and after_size > cap:
            # Snapshot too big — remove the on-disk slice we just wrote
            # *and* clear the in-memory file map so the next save()
            # (triggered by the next checkpoint) doesn't re-persist it.
            # The label survives in memory + on disk so resume() still
            # treats the stage as done.
            slug = session._safe_label(label)
            session._rmtree_silent(session._snapshots_dir / slug)
            cp.files_snapshot.clear()
            session.save()
            await events.emit(
                "workspace.full",
                label=label,
                size_bytes=after_size,
                cap_bytes=cap,
                kept_in_memory=False,
            )

    def _decisions_briefing(self, job_id: str, *, limit: int = 6) -> str:
        """Render this job's prior reasoning decisions as a Markdown
        block to prepend to the agent's system prompt. Empty string
        when there are none — first runs skip cleanly.

        We cap at `limit` so prompts stay bounded; older decisions
        already informed the on-disk transcript so the LLM still has
        the full context if it needs to grep for it."""
        decisions = self.memory.decisions_for(job_id)
        if not decisions:
            return ""
        keep = decisions[-limit:]
        out: list[str] = ["## Decisions already made on this job", ""]
        for d in keep:
            out.append(f"- **{d.context}** → {d.decision}")
        return "\n".join(out)

    async def _await_unpaused(self, job_id: str, events, agent_title: str) -> None:
        """Block until the pause gate is set. The gate lookup is
        injected via `SwarmConfig.pause_gate`; in tests we leave it
        None and never block."""
        if self.config.pause_gate is None:
            return
        gate = self.config.pause_gate(job_id)
        if gate is None or gate.is_set():
            return
        await events.emit("job.state", state="paused", agent=agent_title)
        await gate.wait()
        await events.emit("job.state", state="resumed", agent=agent_title)

    async def _run_custom_agents(self, session: Session, events) -> None:
        """Run any user-defined agents at the tail of the build, after
        the standard test layer. Each entry is a {name, system_prompt,
        tool_allowlist} dict — we wrap it in an `AgentBlueprint` at
        run-time so the rest of the runner code stays the same."""
        for entry in self.config.custom_agents:
            name = entry.get("name") or "Custom Agent"
            blueprint = AgentBlueprint(
                role=AgentRole.reviewer,    # reuses an existing enum slot
                title=f"🧩 {name}",
                prompt_file="",             # never resolved on disk
                fallback_prompt=entry.get("system_prompt") or "",
                tool_names=tuple(entry.get("tool_allowlist") or ()),
                layer="test",
            )
            await self._run_agent(
                blueprint, session, events,
                prompt=f"Run your custom check on the workspace. App: {session.job.spec.title}.",
            )

    async def _run_test_layer(self, session: Session, events) -> None:
        # Loop: Unit Tester first; if it reports failures, re-run Coder
        # + Integrator + Unit Tester until green or `max_retries` is
        # exceeded. Then run the remaining test agents in parallel.
        unit_run = await self._run_agent(
            UNIT_TESTER, session, events,
            prompt=self._test_prompt(UNIT_TESTER, session.job),
        )
        attempts = 0
        # Without Xcode the tests were written, not run, so there is no
        # red/green result to loop on. Re-running Coder + Integrator on a
        # guess would spend the person's credits for nothing.
        while (self.has_apple_toolchain
               and attempts < self.config.max_retries
               and self._unit_tests_failed(unit_run)):
            attempts += 1
            await events.emit(
                "retry.attempt", agent=UNIT_TESTER.title,
                attempt=attempts, max_retries=self.config.max_retries,
            )
            await self._run_agent(
                CODER, session, events,
                prompt=self._fix_prompt(session.job, unit_run.final_message.content),
            )
            await self._run_agent(
                INTEGRATOR, session, events,
                prompt="Tests just failed. Re-glue anything the Coder changed, "
                       "then run `swift build` / `xcodebuild` until it's green.",
            )
            unit_run = await self._run_agent(
                UNIT_TESTER, session, events,
                prompt=self._test_prompt(UNIT_TESTER, session.job),
            )

        # The other test agents (UI Tester, Reviewer, Security) — same
        # parallel-or-serial knob.
        remaining = tuple(bp for bp in TEST_LAYER if bp is not UNIT_TESTER)
        if self.config.parallel_test:
            await asyncio.gather(*[
                self._run_agent(bp, session, events, prompt=self._test_prompt(bp, session.job))
                for bp in remaining
            ])
        else:
            for bp in remaining:
                await self._run_agent(bp, session, events, prompt=self._test_prompt(bp, session.job))

    def _tools_for(self, blueprint: AgentBlueprint) -> ToolRegistry:
        """The agent's tools, minus Mac-only ones on a host without Xcode."""
        tools = blueprint.tools(self.tools)
        if self.has_apple_toolchain:
            return tools
        usable = ToolRegistry()
        for tool in tools.all():
            if tool.name not in MAC_ONLY_TOOLS:
                usable.register(tool)
        return usable

    @staticmethod
    def _unit_tests_failed(run) -> bool:
        """Heuristic: does the Unit Tester's final message indicate
        red tests? We look for explicit failure markers — xcodebuild's
        `Failing tests:` line, `TEST FAILED`, or an explicit count of
        > 0 failures. The agent is told to say so in plain English."""
        text = (run.final_message.content or "").lower()
        if not text:
            return False
        if "all tests pass" in text or "all green" in text or "0 failures" in text:
            return False
        markers = [
            "failing tests:",
            "test failed",
            "tests failed",
            "** test failed **",
            "build failed",
        ]
        if any(m in text for m in markers):
            return True
        # Numeric "N failure" / "N failures" where N > 0.
        import re as _re
        match = _re.search(r"(\d+)\s+failures?\b", text)
        if match and int(match.group(1)) > 0:
            return True
        return False

    async def resume(self, job: BuildJob) -> Session:
        """Pick up an interrupted build from its latest checkpoint.

        We map the checkpoint label produced by `execute()` to the next
        stage to run. Anything earlier than the checkpoint is skipped
        — the workspace already has those agents' outputs on disk and
        re-running them would waste tokens and risk overwriting later
        edits the user has accepted via the diff review flow.
        """
        events = await self.bus.stream_for(job.id)
        try:
            session = Session.load(self.config.workspace_root, job.id)
        except FileNotFoundError:
            raise RuntimeError("no saved session for this job — start a fresh build instead")
        LIVE_SESSIONS[job.id] = session

        last_label = session.checkpoints[-1].label if session.checkpoints else None
        await events.emit("job.state", state="resuming", from_checkpoint=last_label or "(none)")

        try:
            if last_label is None:
                # Nothing has been checkpointed — fall through to a
                # full execute. This is rare; checkpoints land after
                # the Architect so an interrupt before that is
                # effectively a cold start.
                return await self.execute(job)

            # Stage map: each checkpoint label marks the END of a stage.
            # We skip every stage whose label is present in the saved
            # checkpoints and run everything after it.
            done = {cp.label for cp in session.checkpoints}

            session.update_state(JobState.building)
            await events.emit("job.state", state=session.job.state.value)

            if "after-architect" not in done:
                await self._run_agent(ARCHITECT, session, events, prompt=self._architect_prompt(job))
                await self._checkpoint(session, events, "after-architect")

            if "after-build-layer" not in done:
                if self.config.parallel_build:
                    await asyncio.gather(
                        self._run_agent(CODER,    session, events, prompt=self._coder_prompt(job)),
                        self._run_agent(DESIGNER, session, events, prompt=self._designer_prompt(job)),
                    )
                else:
                    await self._run_agent(CODER,    session, events, prompt=self._coder_prompt(job))
                    await self._run_agent(DESIGNER, session, events, prompt=self._designer_prompt(job))
                await self._checkpoint(session, events, "after-build-layer")

            if "after-integrator" not in done:
                await self._run_agent(INTEGRATOR, session, events,
                                       prompt=self._integrator_prompt(job))
                await self._ensure_xcode_project(session, events)
                await self._pin_bundle_id(session, events)
                await self._ensure_privacy_manifest(session, events)
                await self._checkpoint(session, events, "after-integrator")

            if "after-tests" not in done and not self.config.skip_tests:
                session.update_state(JobState.testing)
                await events.emit("job.state", state=session.job.state.value)
                await self._run_test_layer(session, events)
                await self._checkpoint(session, events, "after-tests")

            if "after-custom-agents" not in done and self.config.custom_agents:
                await self._run_custom_agents(session, events)
                await self._checkpoint(session, events, "after-custom-agents")

            if self.config.ship:
                await self._run_ship_stage(session, events)

            # The test agents wrote their folders after the project was first
            # written; bring it up to date so it has test targets.
            await self._ensure_xcode_project(session, events, announce=False)
            session.update_state(JobState.succeeded)
            workspace_rel = str(session.workspace)
            file_count = sum(
                1 for p in session.workspace.rglob("*")
                if p.is_file() and not is_internal(p.relative_to(session.workspace))
            )
            session.job.workspace = workspace_rel
            session.job.summary = (
                f"{job.spec.title} built successfully (resumed) — "
                f"{file_count} files."
            )
            await events.emit("artifact",
                              title=job.spec.title,
                              job_id=job.id,
                              file_count=file_count,
                              workspace=workspace_rel)
            await events.emit("job.state", state=session.job.state.value,
                              summary=session.job.summary,
                              file_count=file_count,
                              resumed=True)
            await events.emit("done", success=True, resumed=True,
                              file_count=file_count,
                              title=job.spec.title)
        except asyncio.CancelledError:
            session.update_state(JobState.cancelled)
            await events.emit("job.state", state=session.job.state.value)
            await events.emit("done", success=False, reason="cancelled")
            raise
        except BudgetExceeded as exc:
            session.update_state(JobState.cancelled, error=str(exc))
            await events.emit("job.state", state="cancelled", reason="cost_cap")
            await events.emit("done", success=False, reason="cost_cap")
        except Exception as exc:  # noqa: BLE001
            session.update_state(JobState.failed, error=str(exc))
            await events.emit("job.state", state=session.job.state.value, **_failure_payload(exc))
            await events.emit("error", message=f"resume failed: {exc}")
            await events.emit("done", success=False, reason="error", resumed=True)
            raise
        finally:
            session.save()
            LIVE_SESSIONS.pop(session.job.id, None)
        return session

    async def ship_only(self, job: BuildJob, ship_config: "ShipConfig") -> Session:
        """Run **only** the ship stage on a previously built job's workspace.

        Used by the `POST /{job}/ship` endpoint so the user can promote
        a green build to TestFlight from the iOS success screen without
        rebuilding. We re-open the session from disk (no transcript
        replay needed — the workspace is the source of truth) and call
        the same `_run_ship_stage` that `execute()` uses, so the wire
        shape is identical."""
        previous_ship = self.config.ship
        self.config.ship = ship_config
        try:
            session = Session.open(job, self.config.workspace_root)
            events = await self.bus.stream_for(job.id)
            await events.emit("job.state", state="shipping", detail="manual ship-only run")
            try:
                await self._run_ship_stage(session, events)
                await events.emit("done", success=True, ship_only=True)
            except Exception as exc:  # noqa: BLE001
                await events.emit("error", message=f"ship failed: {exc}")
                await events.emit("done", success=False, ship_only=True)
                raise
            return session
        finally:
            self.config.ship = previous_ship

    async def _run_ship_stage(self, session: Session, events) -> None:
        """Promote the build to TestFlight, then watch ASC processing.

        Bypasses the TestFlightUpload Tool so we can stream altool's
        stdout line-by-line as `testflight.upload.progress` events.
        The Tool stays available for agents who want to invoke it
        themselves; the orchestrator just doesn't need it here."""
        from .testflight_status import PollerConfig, watch

        ship = self.config.ship
        assert ship is not None

        await events.emit(
            "job.state", state="shipping",
            detail=f"uploading {ship.ipa_path} to TestFlight",
        )

        ipa_full = session.sandbox.safe_path(ship.ipa_path)
        if not ipa_full.exists() and ship.auto_archive:
            packaged = await self._package_ipa(ship, session, events)
            if packaged is None:
                return
            ship.ipa_path = packaged
            ipa_full = session.sandbox.safe_path(packaged)

        if not ipa_full.exists():
            await events.emit(
                "testflight.upload", ok=False,
                preview=f"ipa not found at {ship.ipa_path}",
            )
            self.memory.note_decision(
                session.job.id, "shipping",
                f"TestFlight upload failed: ipa missing at {ship.ipa_path}",
            )
            return

        creds_argv = self._ship_creds_argv(ship, session)
        if creds_argv is None:
            await events.emit(
                "testflight.upload", ok=False,
                preview="no upload credentials configured",
            )
            self.memory.note_decision(
                session.job.id, "shipping",
                "TestFlight upload failed: no credentials",
            )
            return

        # Validate first, then upload. Both stream output.
        ok_validate, validate_tail = await self._stream_altool(
            ["xcrun", "altool", "--validate-app", "-f", str(ipa_full), "-t", "ios", *creds_argv],
            phase="validate", events=events,
        )
        if not ok_validate:
            await events.emit(
                "testflight.upload", ok=False,
                preview=f"validate failed:\n{validate_tail}",
            )
            self.memory.note_decision(
                session.job.id, "shipping",
                f"TestFlight validate failed: {validate_tail[:300]}",
            )
            return

        ok_upload, upload_tail = await self._stream_altool(
            ["xcrun", "altool", "--upload-app", "-f", str(ipa_full), "-t", "ios", *creds_argv],
            phase="upload", events=events,
        )
        await events.emit(
            "testflight.upload",
            ok=ok_upload,
            preview=upload_tail[-1500:],
        )
        if not ok_upload:
            self.memory.note_decision(
                session.job.id, "shipping",
                f"TestFlight upload failed: {upload_tail[:300]}",
            )
            return

        if not ship.poll_after_upload:
            return

        # Poll Apple's processing pipeline. ASC API requires the
        # ES256-signed JWT path — only available when the user pre-
        # configured ASC API key creds.
        if not (ship.asc_api_key_id and ship.asc_api_issuer_id and ship.asc_api_key_path):
            await events.emit(
                "testflight.status", state="POLL_SKIPPED",
                detail="No ASC API key configured — upload finished but status polling needs the JWT path.",
            )
            return

        poller_cfg = PollerConfig(
            api_key_id=ship.asc_api_key_id,
            issuer_id=ship.asc_api_issuer_id,
            p8_path=str(session.sandbox.safe_path(ship.asc_api_key_path)),
            bundle_id=ship.bundle_id,
            poll_interval_s=ship.poll_interval_s,
            timeout_s=ship.poll_timeout_s,
        )
        try:
            await watch(poller_cfg, events)
        except Exception as exc:  # noqa: BLE001
            await events.emit("testflight.status", state="POLL_ERROR", detail=str(exc))

    async def _ensure_xcode_project(self, session: Session, events, *, announce: bool = True) -> None:
        """Write the Xcode project the person opens on their Mac.

        Agents write source only; without this a finished build had no
        project file at all, so step 2 of the guide ("Open it in Xcode")
        was impossible. See xcode_project.py.
        """
        import re

        from .xcode_project import ensure_xcode_project

        workspace = session.sandbox.policy.workspace
        # The app always sends one; this mirrors its own fallback
        # (AppBundleID.make) for builds started some other way.
        slug = re.sub(r"[^a-z0-9]", "", session.job.spec.title.lower()) or "app"
        bundle_id = (session.job.spec.bundle_id or "").strip() or f"com.codegenie.{slug}"
        project = ensure_xcode_project(workspace, bundle_id)
        if project is None or not announce:
            return
        await events.emit("log", agent="Integrator",
                          line=f"Wrote {project.name} — open it on your Mac to build and run the app.")
        self.memory.note_decision(session.job.id, "integration",
                                  f"Generated {project.name} from the app folders (Xcode 16 format).")

    async def _pin_bundle_id(self, session: Session, events) -> None:
        """Force the assembled project onto the bundle ID the phone will
        actually use.

        The agents write the project, so its identifier is whatever the
        model chose. Everything downstream — the App Store Connect
        record, signing, the upload, TestFlight polling — keys off the
        one the phone sends. Left unpinned those disagree, and Apple
        rejects a build signed as one app and submitted as another.
        """
        from .bundle_id import enforce_bundle_id

        wanted = (session.job.spec.bundle_id or "").strip()
        if not wanted:
            return
        changed = enforce_bundle_id(session.sandbox.policy.workspace, wanted)
        if not changed:
            return
        await events.emit(
            "bundle.pinned", bundle_id=wanted, files=changed,
        )
        self.memory.note_decision(
            session.job.id, "integration",
            f"Pinned bundle ID to {wanted} in {', '.join(changed)}.",
        )

    async def _ensure_privacy_manifest(self, session: Session, events) -> None:
        """Give the app the privacy manifest Apple requires.

        No agent prompt mentions `PrivacyInfo.xcprivacy`, so nothing ever
        wrote one, and the readiness audit's privacy check failed for
        every generated app — closing the App Store submit gate
        permanently. The default written here is truthful for a
        self-contained app; the submission checklist still asks the user
        to confirm it matches what their app actually does.
        """
        from .privacy_manifest import ensure_privacy_manifest

        workspace = session.sandbox.policy.workspace
        written = ensure_privacy_manifest(workspace)
        if written is None:
            return
        relative = written.relative_to(workspace)
        await events.emit("privacy.manifest", path=str(relative))
        self.memory.note_decision(
            session.job.id, "integration",
            f"Wrote a default privacy manifest at {relative}; the user "
            f"confirms its accuracy before submitting.",
        )

    async def _package_ipa(
        self, ship: "ShipConfig", session: Session, events,
    ) -> str | None:
        """Archive and export a signed .ipa, returning its workspace-
        relative path — or None when packaging failed, having already
        told the user why.

        This is the step that was missing entirely: everything
        downstream assumed a signed binary already existed, but nothing
        produced one, so TestFlight upload could never succeed."""
        from .runner import CompanionRunner

        await events.emit(
            "job.state", state="shipping",
            detail="packaging your app for the App Store",
        )
        await events.emit("testflight.package", phase="archive", ok=None)

        async def forward(line: str) -> None:
            await events.emit("testflight.package.progress", line=line)

        result = await CompanionRunner().archive_export(
            workspace_root=str(session.sandbox.policy.workspace),
            team_id=ship.team_id,
            scheme=ship.scheme,
            workspace_or_project=ship.workspace_or_project,
            configuration=ship.configuration,
            export_method=ship.export_method,
            asc_api_key_id=ship.asc_api_key_id or "",
            asc_api_issuer_id=ship.asc_api_issuer_id or "",
            asc_api_key_path=ship.asc_api_key_path or "",
            sandbox=session.sandbox,
            on_line=forward,
        )

        if not result.ok:
            reason = result.detail or result.log_tail[-1500:] or "packaging failed"
            await events.emit(
                "testflight.package", phase=result.phase or "archive",
                ok=False, preview=reason,
            )
            await events.emit("testflight.upload", ok=False, preview=reason)
            self.memory.note_decision(
                session.job.id, "shipping",
                f"Packaging failed during {result.phase or 'archive'}: {reason[:300]}",
            )
            return None

        await events.emit(
            "testflight.package", phase="export", ok=True,
            preview=f"signed {result.ipa_path}",
        )
        self.memory.note_decision(
            session.job.id, "shipping",
            f"Packaged signed IPA at {result.ipa_path} (scheme {result.scheme or 'auto'}).",
        )
        return result.ipa_path

    def _ship_creds_argv(self, ship: "ShipConfig", session: Session) -> list[str] | None:
        """Prefer ASC API key (no 2FA prompts) over Apple-ID + app-
        specific-password. Returns None when neither is configured."""
        if ship.asc_api_key_id and ship.asc_api_issuer_id and ship.asc_api_key_path:
            resolved = session.sandbox.safe_path(ship.asc_api_key_path)
            return [
                "--apiKey", ship.asc_api_key_id,
                "--apiIssuer", ship.asc_api_issuer_id,
                "--apiKeyPath", str(resolved),
            ]
        if ship.apple_id and ship.app_specific_password:
            return ["-u", ship.apple_id, "-p", ship.app_specific_password]
        return None

    async def _stream_altool(
        self, argv: list[str], *, phase: str, events,
    ) -> tuple[bool, str]:
        """Run altool and stream each stdout line as a
        `testflight.upload.progress` event. Returns (ok, tail) where
        `tail` is the last 4 KB of combined output for the surrounding
        `testflight.upload` summary."""
        import asyncio as _asyncio
        try:
            proc = await _asyncio.create_subprocess_exec(
                *argv,
                stdout=_asyncio.subprocess.PIPE,
                stderr=_asyncio.subprocess.STDOUT,
            )
        except (FileNotFoundError, NotADirectoryError, PermissionError) as exc:
            # `xcrun` only exists on macOS with the Xcode command line
            # tools. Letting this propagate aborted the whole run with a
            # bare OSError; the user needs to know it is the server that
            # is missing a toolchain, not their app that is broken.
            return False, (
                "Uploading to TestFlight needs Apple's command line tools "
                f"(xcrun), which are not installed on this build server: {exc}"
            )
        assert proc.stdout is not None

        captured: list[str] = []
        try:
            async for raw in proc.stdout:
                line = raw.decode(errors="replace").rstrip("\n")
                if not line:
                    continue
                captured.append(line)
                await events.emit(
                    "testflight.upload.progress",
                    phase=phase,
                    line=line,
                )
                if len("\n".join(captured)) > 64 * 1024:
                    # Keep memory bounded — drop the oldest half.
                    captured = captured[len(captured) // 2 :]
        finally:
            await proc.wait()

        tail = "\n".join(captured)[-4096:]
        return proc.returncode == 0, tail

    def _fix_prompt(self, job: BuildJob, unit_tester_output: str) -> str:
        return (
            "The Unit Tester reported failures:\n\n"
            f"{unit_tester_output[:4000]}\n\n"
            "Fix the underlying Swift code. Do not modify the tests to make "
            "them pass — change the implementation until the existing "
            "tests are green. Run `swift build` (or `xcodebuild`) until it "
            "succeeds before declaring done."
        )

    # ------------------------------------------------------------------
    # Prompt templating
    # ------------------------------------------------------------------

    def _spec_block(self, job: BuildJob) -> str:
        s = job.spec
        feats = "\n".join(f"  - {f}" for f in s.features) or "  (none specified)"
        return (
            f"App: {s.title}\n"
            f"Category: {s.category}\n"
            f"Style: {s.style}\n"
            f"Target iOS: {s.target_ios}\n"
            f"Bundle ID: {s.bundle_id or 'auto'}\n"
            f"Prompt: {s.prompt}\n"
            f"Features:\n{feats}\n"
        )

    def _architect_prompt(self, job: BuildJob) -> str:
        return (
            f"{self._spec_block(job)}\n"
            "Plan the Xcode project. Write `docs/PLAN.md` and `docs/plan.json` "
            "to the workspace, then stop."
        )

    def _coder_prompt(self, job: BuildJob) -> str:
        return (
            "Implement every Swift file the Architect's plan calls for. "
            "Use the plan at `docs/plan.json`. Production quality only."
        )

    def _designer_prompt(self, job: BuildJob) -> str:
        return (
            "Implement every SwiftUI View the plan calls for. Lean on the "
            "Liquid Glass system. Verify accessibility labels, dark mode, "
            "and Dynamic Type on every screen."
        )

    def _integrator_prompt(self, job: BuildJob) -> str:
        return (
            "Glue the project together. Wire navigation, dependency "
            "injection, asset catalog, and bundle config. Run `swift build` "
            "(or xcodebuild) until it passes."
        )

    def _test_prompt(self, bp: AgentBlueprint, job: BuildJob) -> str:
        s = self._spec_block(job)
        if bp.role == AgentRole.unit_tester:
            if not self.has_apple_toolchain:
                return (f"{s}\nWrite XCTest coverage. You cannot run it on this server, "
                        "so check each test by reading it against the code. End by saying "
                        "plainly that the tests were written but not run, and that they run "
                        "in Xcode on the person's Mac (Product > Test).")
            return f"{s}\nWrite XCTest coverage. Run xcodebuild test until green."
        if bp.role == AgentRole.ui_tester:
            return f"{s}\nDrive simctl, capture screenshots, write XCUITests for the golden paths."
        if bp.role == AgentRole.reviewer:
            return f"{s}\nReview the diff, run swiftlint, output JSON findings."
        if bp.role == AgentRole.security:
            return f"{s}\nAudit for keys, ATS, input validation. Block on critical."
        return s
