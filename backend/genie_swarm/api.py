"""FastAPI routes for the Genie Swarm.

Mounted at `/api/coding/swarm` by the parent app.

  POST /build              → start a job, returns {job_id}
  GET  /{job_id}/status    → JSON snapshot of current job
  GET  /{job_id}/stream    → text/event-stream of SwarmEvents
  POST /{job_id}/cancel    → cancel a running job
  GET  /{job_id}/files     → list workspace files
  GET  /{job_id}/file?path=…  → fetch a single file (text)
"""
from __future__ import annotations

import asyncio
import dataclasses
import json
import logging
import os
from pathlib import Path
from typing import Any

from fastapi import APIRouter, BackgroundTasks, Body, FastAPI, HTTPException, Query, Request
from fastapi.responses import JSONResponse, StreamingResponse

from .middleware import register_middleware, client_ip, rate_limiter

from .llm import AnthropicClient, LLMClient, OpenAIClient, RoutingLLMClient
from . import provider_errors
from .asc_coach import CoachContext, answer as asc_answer, suggested_questions
from .github_sync import GitHubSyncError, sync_workspace_to_github
from .models import (
    ASCCoachRequest,
    AppSpec,
    BuildJob,
    BuildRequest,
    GitHubSyncRequest,
    JobState,
    Message,
    ReleaseReadinessRequest,
    ShipRequest,
    SwarmEvent,
)
from .orchestrator import ShipConfig, SwarmConfig, SwarmOrchestrator
from .perfection import run_perfection_matrix
from .release_readiness import run_release_readiness
from .session import LIVE_SESSIONS, Session, is_internal
from .streaming import EventBus


# ---------------------------------------------------------------------------
# Process-wide singletons. The parent app can swap these by importing
# `state` and re-assigning before mounting the router.
# ---------------------------------------------------------------------------

class SwarmState:
    def __init__(self) -> None:
        self.bus = EventBus()
        self.llm: LLMClient = RoutingLLMClient()
        self.config = SwarmConfig()
        self.jobs: dict[str, BuildJob] = {}
        self.tasks: dict[str, asyncio.Task[Any]] = {}
        # Per-job map of path -> "accept"|"reject" filed by the iOS UI.
        # The orchestrator drains this between runs to decide which
        # proposed file changes to actually apply.
        self.decisions: dict[str, dict[str, str]] = {}
        # Per-job pause gate. The orchestrator awaits the event between
        # agent runs; /pause clears it, /continue sets it. The default
        # is "set" (running) — we lazy-construct on first /pause.
        self.pause_events: dict[str, asyncio.Event] = {}
        # Each build's own settings (model, cost cap, overrides, pause
        # gate) and what it has spent, so Resume and Fork continue the
        # SAME build — not one on server defaults (Opus, no cost cap, no
        # pause) with the meter back at $0.
        self.job_configs: dict[str, SwarmConfig] = {}
        self.job_spend: dict[str, float] = {}


state = SwarmState()

# Seconds of silence on a job stream before we send an SSE keepalive. Well
# under the 60s idle timeout iOS applies to a request by default.
STREAM_HEARTBEAT_S = 15.0
TERMINAL_JOB_STATES = frozenset({"succeeded", "failed", "cancelled"})
router = APIRouter(prefix="/api/coding/swarm", tags=["genie-swarm"])

# Production-ready app with auth, rate-limiting, request tracing, and logging.
app = FastAPI(title="CodeGenie Swarm API", version="0.1.0")
register_middleware(app)
app.include_router(router)


def _pause_gate_for_state(job_id: str) -> asyncio.Event:
    """Per-job pause event. New jobs start *running* (event set).
    `/pause` clears it; `/continue` sets it again."""
    event = state.pause_events.get(job_id)
    if event is None:
        event = asyncio.Event()
        event.set()
        state.pause_events[job_id] = event
    return event


def _llm_for(request: Request) -> LLMClient:
    """The model client for one request.

    A user who brings their own key sends it in a header with each
    request that spends tokens. It is handed to a client that lives
    only as long as the job, and is never written to the session,
    memory, logs, or events. Without a header the server's own
    configured client is used.
    """
    anthropic_key = request.headers.get("x-anthropic-key", "").strip()
    openai_key = request.headers.get("x-openai-key", "").strip()
    if not anthropic_key and not openai_key:
        # Spending the operator's own provider key on behalf of anyone
        # who can reach the API has to be a decision, not a default.
        if isinstance(state.llm, RoutingLLMClient) and os.environ.get("CODEGENIE_ALLOW_SERVER_KEY") != "1":
            raise HTTPException(401, "Add your Anthropic or OpenAI API key in Settings to use this.")
        return state.llm
    return RoutingLLMClient(
        anthropic=AnthropicClient(api_key=anthropic_key) if anthropic_key else None,
        openai=OpenAIClient(api_key=openai_key) if openai_key else None,
    )


# ---------------------------------------------------------------------------
# Routes
# ---------------------------------------------------------------------------

@router.post("/build")
async def start_build(req: BuildRequest, bg: BackgroundTasks, request: Request):
    job = BuildJob(spec=req.spec)
    state.jobs[job.id] = job

    cfg = state.config
    ship_cfg = _to_ship_config(req.ship) if req.ship else None

    if (req.workspace_root or req.model_overrides or req.default_model or req.skip_tests
            or not req.parallel or ship_cfg or req.cost_cap_usd is not None
            or req.custom_agents or req.max_snapshot_bytes is not None):
        cfg = SwarmConfig(
            workspace_root=Path(req.workspace_root) if req.workspace_root else cfg.workspace_root,
            parallel_build=req.parallel,
            skip_tests=req.skip_tests,
            runtime=cfg.runtime,
            model_overrides=req.model_overrides,
            default_model=req.default_model,
            ship=ship_cfg,
            cost_cap_usd=req.cost_cap_usd,
            custom_agents=req.custom_agents,
            pause_gate=_pause_gate_for_state,
            max_snapshot_bytes=req.max_snapshot_bytes or cfg.max_snapshot_bytes,
        )
    else:
        # Default config also gets the pause gate wired in.
        cfg = dataclasses.replace(cfg, pause_gate=_pause_gate_for_state)

    state.job_configs[job.id] = cfg
    orch = SwarmOrchestrator(llm=_llm_for(request), bus=state.bus, config=cfg)
    state.tasks[job.id] = asyncio.create_task(_drive(orch, job))
    return {"job_id": job.id, "state": job.state.value}


async def _drive(orch: SwarmOrchestrator, job: BuildJob, *, resume: bool = False) -> None:
    try:
        await (orch.resume(job) if resume else orch.execute(job))
    except Exception:
        # The orchestrator already emitted error events. Swallow here so
        # the background task doesn't crash the event loop.
        pass
    finally:
        # Total spent on this build so far, carried into a later Resume.
        state.job_spend[job.id] = orch.cost.spend_usd


def _config_for_continuation(job_id: str, body: dict | None) -> SwarmConfig:
    """Settings for continuing a build: its own, with the person's
    current cost cap and model from the request when sent (so "lift the
    cap and resume" really lifts it). Falls back to server defaults plus
    the pause gate for builds started before the server restarted."""
    cfg = state.job_configs.get(job_id) or dataclasses.replace(state.config, pause_gate=_pause_gate_for_state)
    body = body or {}
    updates: dict = {}
    if "cost_cap_usd" in body:
        cap = body.get("cost_cap_usd")
        updates["cost_cap_usd"] = float(cap) if cap else None
    if body.get("default_model"):
        updates["default_model"] = str(body["default_model"])
    return dataclasses.replace(cfg, **updates) if updates else cfg


@router.get("/{job_id}/status")
async def job_status(job_id: str):
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    return JSONResponse(job.model_dump())


@router.post("/{job_id}/cancel")
async def cancel_job(job_id: str):
    task = state.tasks.get(job_id)
    if not task:
        raise HTTPException(404, "unknown job")
    task.cancel()
    return {"ok": True}


class _SlotReleasingStream(StreamingResponse):
    """A stream that hands its SSE slot back however the connection ends.

    The body generator's own ``finally`` covers a normal stream. This
    covers what that cannot: a client that drops before the first frame,
    where the generator never starts and its ``finally`` never runs.
    """

    def __init__(self, content, release, **kwargs):
        super().__init__(content, **kwargs)
        self._release = release

    async def __call__(self, scope, receive, send):
        try:
            await super().__call__(scope, receive, send)
        finally:
            self._release()


@router.get("/{job_id}/stream")
async def stream(job_id: str, request: Request):
    if job_id not in state.jobs:
        raise HTTPException(404, "unknown job")

    # SSE concurrency is counted here rather than in the middleware: the
    # count must come back down when this stream ends, and the generator
    # below is the only place that reliably knows when that happens. It
    # used to increment in middleware and never decrement, so a phone that
    # reconnected five times was locked out of its own build for good.
    ip = client_ip(request)
    if not rate_limiter.sse_allowed(ip):
        raise HTTPException(
            status_code=429,
            detail="Too many concurrent progress streams — try again in a moment.",
            headers={"Retry-After": "15"},
        )

    # One-shot release: whichever end arrives first (generator finally, or
    # the response being torn down before the generator ever started) hands
    # the slot back, and only once.
    held = {"slot": True}

    def _release_slot() -> None:
        if held["slot"]:
            held["slot"] = False
            rate_limiter.sse_disconnect(ip)

    def _current_state_event() -> SwarmEvent | None:
        # Replayed as the first SSE frame so a client that subscribes
        # after the job already moved past "planning" immediately syncs
        # to the real stage instead of sitting at the initial 5%.
        job = state.jobs.get(job_id)
        if job is None:
            return None
        gate = state.pause_events.get(job_id)
        if gate is not None and not gate.is_set() and job.state.value not in TERMINAL_JOB_STATES:
            # Paused (or a pause is waiting for the next step). Say so, or
            # a phone that reconnects shows a paused build as running.
            return SwarmEvent(type="job.state", job_id=job_id, payload={"state": "paused"})
        return SwarmEvent(type="job.state", job_id=job_id, payload={"state": job.state.value})

    def _frame(event: SwarmEvent) -> bytes:
        return ("event: " + event.type + "\n"
                + "data: " + json.dumps(event.model_dump()) + "\n\n").encode()

    def _job_over() -> bool:
        task = state.tasks.get(job_id)
        return task is None or task.done()

    async def gen():
        stream = await state.bus.stream_for(job_id)
        events = stream.subscribe(replay_factory=_current_state_event).__aiter__()
        pending: asyncio.Future | None = None
        try:
            while True:
                if pending is None:
                    pending = asyncio.ensure_future(events.__anext__())
                # Wait without cancelling the read: cancelling an async
                # generator's __anext__ would close the subscription.
                done, _ = await asyncio.wait({pending}, timeout=STREAM_HEARTBEAT_S)
                if not done:
                    # An agent can wait a minute or more on one model call
                    # with nothing to report. Without traffic, phones and
                    # proxies drop the idle connection mid-build. An SSE
                    # comment keeps it alive and clients ignore it.
                    yield b": keepalive\n\n"
                    continue
                finished, pending = pending, None
                try:
                    event = finished.result()
                except StopAsyncIteration:
                    break
                yield _frame(event)
                if event.type == "done":
                    break
                if (event.type == "job.state"
                        and event.payload.get("state") in TERMINAL_JOB_STATES
                        and _job_over()):
                    # Reconnected after the build ended: the live "done"
                    # went out long ago, so send one and close instead of
                    # holding the connection open forever.
                    yield _frame(SwarmEvent(
                        type="done", job_id=job_id,
                        payload={"success": event.payload.get("state") == "succeeded",
                                 "replayed": True},
                    ))
                    break
        finally:
            if pending is not None:
                pending.cancel()
                try:
                    await pending
                except BaseException:  # noqa: BLE001 - cancelled read, or end of stream
                    pass
            try:
                await events.aclose()
            except Exception:  # noqa: BLE001
                pass
            # Give the concurrency slot back. Without this the count only
            # ever grows and a client is eventually locked out of its own
            # build — the bug that made five reconnects permanent.
            _release_slot()

    headers = {"Cache-Control": "no-cache", "X-Accel-Buffering": "no"}
    return _SlotReleasingStream(
        gen(), _release_slot, media_type="text/event-stream", headers=headers
    )


@router.get("/{job_id}/files")
async def list_files(job_id: str):
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    ws = state.config.workspace_root / job_id
    if not ws.exists():
        return {"files": []}
    files = sorted(
        str(p.relative_to(ws))
        for p in ws.rglob("*")
        if p.is_file() and not is_internal(p.relative_to(ws))
    )
    return {"files": files}


@router.get("/{job_id}/file")
async def get_file(job_id: str, path: str = Query(...)):
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    target = (state.config.workspace_root / job_id / path).resolve()
    base = (state.config.workspace_root / job_id).resolve()
    if base not in target.parents and target != base:
        raise HTTPException(403, "path escapes workspace")
    if not target.exists() or not target.is_file():
        raise HTTPException(404, "file not found")
    return {"path": path, "body": target.read_text(encoding="utf-8", errors="replace")}


@router.post("/{job_id}/decisions")
async def post_decisions(job_id: str, body: dict):
    """The user's accept/reject calls from DiffPreviewView land here.

    Wire shape:
        { "decisions": [ {"path": "...", "status": "accept|reject"} ] }

    Paths not present in the list are treated as rejected. The
    orchestrator polls `state.decisions[job_id]` between agent runs.
    """
    if job_id not in state.jobs:
        raise HTTPException(404, "unknown job")
    incoming = body.get("decisions") or []
    state.decisions.setdefault(job_id, {})
    for entry in incoming:
        path = entry.get("path")
        status = entry.get("status", "reject")
        if path:
            state.decisions[job_id][path] = status
    return {"ok": True, "applied": len(incoming)}


@router.get("/{job_id}/decisions")
async def get_decisions(job_id: str):
    return {"decisions": state.decisions.get(job_id, {})}


@router.post("/{job_id}/ship")
async def ship_now(job_id: str, req: ShipRequest):
    """Promote an already-built job to TestFlight without rebuilding.

    The iOS app calls this when the user taps "Submit to App Store" on
    a green build's success screen. We run only the ship stage against
    the existing workspace and stream the same testflight.upload +
    testflight.status events the build flow uses."""
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    if job.state not in {JobState.succeeded, JobState.testing, JobState.reviewing}:
        raise HTTPException(409, f"job is in state {job.state.value}; not shippable")

    orch = SwarmOrchestrator(llm=state.llm, bus=state.bus, config=state.config)
    state.tasks[job_id] = asyncio.create_task(orch.ship_only(job, _to_ship_config(req)))
    return {"ok": True, "job_id": job_id}


@router.post("/{job_id}/release-readiness")
async def release_readiness(job_id: str, req: ReleaseReadinessRequest | None = None):
    """Audit launch automation before TestFlight/App Store handoff.

    This gives iOS one deterministic answer for Xcode archive state,
    Apple credentials, privacy/terms artifacts, screenshots, metadata,
    GitHub readiness, and the Apple-required final confirmation.
    """
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    result = run_release_readiness(
        spec=job.spec,
        workspace=state.config.workspace_root / job_id,
        ship=req.ship if req else None,
        github=req.github if req else None,
    )

    from .memory import Memory
    Memory(state.config.workspace_root).note_decision(
        job_id,
        "release readiness",
        f"{result['release_gate']} at {result['score']}/100: {result['summary']}",
    )
    return result


@router.post("/{job_id}/github/sync")
async def github_sync(job_id: str, req: GitHubSyncRequest):
    """Push the generated workspace to the user's GitHub repository."""
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    workspace = state.config.workspace_root / job_id
    try:
        result = await sync_workspace_to_github(workspace, req)
    except GitHubSyncError as exc:
        raise HTTPException(400, str(exc))

    events = await state.bus.stream_for(job_id)
    await events.emit(
        "log",
        message=f"Synced workspace to GitHub branch {result['branch']}",
        remote=result["remote"],
    )
    return result


@router.post("/{job_id}/restore")
async def restore_snapshot(job_id: str, body: dict):
    """Roll the workspace back to a named snapshot.

    Body: { "label": "before accepting the icon redesign" }

    The user picks a snapshot from the iOS picker; we re-write every
    file the snapshot captured and truncate the in-memory transcript
    to where that snapshot was taken. The orchestrator is not running
    when this is called — `cancel` first if it is."""
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    label = (body or {}).get("label")
    if not label:
        raise HTTPException(400, "label required")
    if job_id in LIVE_SESSIONS:
        # Rolling files back under a running build would be overwritten
        # by its next step, or break it. The docstring always said so;
        # now it's enforced.
        raise HTTPException(409, "This build is still running. Cancel it or let it finish, then roll back.")

    try:
        session = Session.load(state.config.workspace_root, job_id)
    except FileNotFoundError:
        raise HTTPException(404, "no saved session")

    match = next((c for c in session.checkpoints if c.label == label), None)
    if match is None:
        raise HTTPException(404, f"no snapshot labeled {label!r}")

    # Real rollback: re-hydrate the snapshot's files onto disk and
    # remove anything newer. `Session.load` already loaded the file
    # contents from `.codegenie/snapshots/<slug>/`.
    session.restore(match)
    session.save()
    return {
        "ok": True,
        "label": label,
        "transcript_truncated": True,
        "files_restored": len(match.files_snapshot),
    }


@router.post("/{job_id}/pause")
async def pause_job(job_id: str):
    """Soft-pause the orchestrator between agents. The current LLM
    call finishes; the next agent waits for /continue. Idempotent."""
    if job_id not in state.jobs:
        raise HTTPException(404, "unknown job")
    state.pause_events.setdefault(job_id, asyncio.Event()).clear()
    return {"ok": True, "paused": True}


@router.post("/{job_id}/continue")
async def continue_job(job_id: str):
    """Resume a paused orchestrator. Idempotent."""
    if job_id not in state.jobs:
        raise HTTPException(404, "unknown job")
    event = state.pause_events.setdefault(job_id, asyncio.Event())
    event.set()
    return {"ok": True, "paused": False}


@router.post("/{job_id}/resume")
async def resume_job(job_id: str, request: Request, body: dict | None = Body(default=None)):
    """Pick up an interrupted build from the latest checkpoint.

    Use cases:
      * The user cancelled mid-build and now wants to continue.
      * A cost cap was hit; the user lifted it and wants to resume.
      * The process restarted between agent runs.

    The orchestrator decides which stages to skip based on what was
    checkpointed; the body is empty by design — the workspace and
    saved session are the only inputs needed."""
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    if job.state in {JobState.queued, JobState.planning, JobState.building, JobState.testing}:
        raise HTTPException(409, f"job is already running (state={job.state.value})")

    cfg = _config_for_continuation(job_id, body)
    state.job_configs[job_id] = cfg
    orch = SwarmOrchestrator(llm=_llm_for(request), bus=state.bus, config=cfg)
    # The cap covers the whole build, not each resume separately.
    orch.cost.spend_usd = state.job_spend.get(job_id, 0.0)
    state.tasks[job_id] = asyncio.create_task(_drive(orch, job, resume=True))
    return {"ok": True, "job_id": job_id}


@router.post("/{job_id}/fork")
async def fork_snapshot(job_id: str, request: Request, body: dict | None = Body(default=None)):
    """Branch a snapshot into a brand-new job. The live build stays
    untouched; the fork gets its own workspace seeded from the
    snapshot's files + transcript.

    Body: { "label": "after-architect", "title": "Optional new name" }

    Returns the new job_id so the iOS UI can open it as a fresh run.
    """
    original = state.jobs.get(job_id)
    if not original:
        raise HTTPException(404, "unknown job")
    label = (body or {}).get("label")
    if not label:
        raise HTTPException(400, "label required")
    new_title = (body or {}).get("title")

    from .session import Session
    try:
        source = Session.load(state.config.workspace_root, job_id)
    except FileNotFoundError:
        raise HTTPException(404, "no saved session")

    match = next((c for c in source.checkpoints if c.label == label), None)
    if match is None:
        raise HTTPException(404, f"no snapshot labeled {label!r}")

    # Build a new job with a fresh ID and (optionally) a new title.
    forked_spec = original.spec.model_copy(update={"title": new_title} if new_title else {})
    forked_job = BuildJob(spec=forked_spec)
    state.jobs[forked_job.id] = forked_job

    # Open a session at the new workspace and seed it from the snapshot.
    forked = Session.open(forked_job, state.config.workspace_root)
    for rel, content in match.files_snapshot.items():
        target = forked.workspace / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        try:
            target.write_text(content, encoding="utf-8")
        except OSError:
            pass
    forked.transcript = list(match.transcript)
    # Carry the "after-X" checkpoint label forward so the fork knows
    # which stage it's been seeded past — `resume()` can then run only
    # what's downstream of that point.
    forked.checkpoint(label)
    forked.save()
    # Build the rest of the copy straight away, with the original build's
    # settings (and the person's current cap/model if sent). Without this
    # the fork sat in "queued" forever and the app showed it stuck at 5%.
    cfg = _config_for_continuation(job_id, body)
    state.job_configs[forked_job.id] = cfg
    orch = SwarmOrchestrator(llm=_llm_for(request), bus=state.bus, config=cfg)
    state.tasks[forked_job.id] = asyncio.create_task(_drive(orch, forked_job, resume=True))

    return {
        "ok": True,
        "job_id": forked_job.id,
        "from": {"job_id": job_id, "label": label},
        "files_seeded": len(match.files_snapshot),
    }


def _session_for(job_id: str, job: BuildJob) -> Session:
    """The session to add a checkpoint to.

    A running build's own session, if there is one — otherwise its next
    save would overwrite what we add. Else the saved session on disk.
    Never a fresh one: saving a blank session over the real one deleted
    every earlier checkpoint and the conversation, so Resume, Fork and
    Roll back had nothing left to work from.
    """
    live = LIVE_SESSIONS.get(job_id)
    if live is not None:
        return live
    try:
        return Session.load(state.config.workspace_root, job_id)
    except FileNotFoundError:
        return Session.open(job, state.config.workspace_root)


@router.post("/{job_id}/snapshot")
async def take_snapshot(job_id: str, body: dict | None = None):
    """User-initiated checkpoint. Useful before a risky diff batch — if
    the next agent goes sideways the iOS UI can ask the orchestrator
    to restore from this label.

    Body: { "label": "before accepting the icon redesign" } — optional.
    Reuses `Session.checkpoint` so snapshots and orchestrator-internal
    checkpoints share storage and replay paths.
    """
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    workspace = state.config.workspace_root / job_id
    if not workspace.exists():
        raise HTTPException(404, "workspace not found")

    session = _session_for(job_id, job)
    label = (body or {}).get("label") or f"manual {len(session.checkpoints) + 1}"
    cp = session.checkpoint(label)
    session.save()
    return {
        "ok": True,
        "label": cp.label,
        "at": cp.at,
        "files": len(cp.files_snapshot),
    }


@router.get("/{job_id}/snapshots")
async def list_snapshots(job_id: str):
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    workspace = state.config.workspace_root / job_id
    if not workspace.exists():
        return {"snapshots": []}
    session = LIVE_SESSIONS.get(job_id)
    if session is None:
        try:
            session = Session.load(state.config.workspace_root, job_id)
        except FileNotFoundError:
            return {"snapshots": []}
    return {
        "snapshots": [
            {"label": c.label, "at": c.at, "files": len(c.files_snapshot)}
            for c in session.checkpoints
        ]
    }


@router.post("/{job_id}/perfection")
async def run_perfection(job_id: str, body: dict | None = None):
    """Run the deterministic 10,000-probe release matrix.

    This is the "always automated" gate the iOS app can trigger before
    TestFlight: no token spend, no real simulator required, just a fast
    senior-review pass over the generated workspace. Critical/error
    findings block release; warnings ask for polish and a rerun.
    """
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")

    raw_probes = (body or {}).get("probes", 10_000)
    try:
        requested = int(raw_probes)
    except (TypeError, ValueError):
        requested = 10_000
    workspace = state.config.workspace_root / job_id
    result = run_perfection_matrix(
        spec=job.spec,
        workspace=workspace,
        requested_probes=requested,
    )

    from .memory import Memory
    Memory(state.config.workspace_root).note_decision(
        job_id,
        "perfection matrix",
        f"{result['release_gate']} at {result['score']}/100: {result['summary']}",
    )

    # Surface the highest-severity findings into any live transcript so
    # the build screen does not need to poll a second channel.
    events = await state.bus.stream_for(job_id)
    for finding in result["findings"][:8]:
        await events.emit("review.finding", **finding)
    return result


@router.get("/{job_id}/export")
async def export_workspace(job_id: str):
    """Stream the job's workspace as a zip so the iOS Apps tab can let
    the user keep a copy after the cloud workspace is reaped."""
    job = state.jobs.get(job_id)
    if not job:
        raise HTTPException(404, "unknown job")
    workspace = state.config.workspace_root / job_id
    if not workspace.exists():
        raise HTTPException(404, "workspace not found")

    def _stream():
        import io
        import zipfile
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w", zipfile.ZIP_DEFLATED) as zf:
            for path in workspace.rglob("*"):
                if not path.is_file():
                    continue
                # Skip our own metadata + anything inside .codegenie
                # so secrets in Memory don't leak with the export.
                rel = path.relative_to(workspace)
                if is_internal(rel):
                    continue
                zf.write(path, arcname=str(rel))
        buf.seek(0)
        while chunk := buf.read(64 * 1024):
            yield chunk

    filename = f"{job.spec.title.replace(' ', '_')}.zip"
    return StreamingResponse(
        _stream(),
        media_type="application/zip",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/memory/projects")
async def list_memory_projects(limit: int = Query(20, ge=1, le=200), only_failed: bool = False):
    """Recent project records from CodeGenie's persistent memory.

    Powers the iOS "Recent build failures" view. By default returns
    the last `limit` projects (success + failure). Pass
    `only_failed=true` to filter — useful for the crash log."""
    from .memory import Memory
    mem = Memory(state.config.workspace_root)
    rows = mem.recent_projects(limit=limit)
    if only_failed:
        rows = [r for r in rows if not r.succeeded]
    return {
        "projects": [
            {
                "job_id": r.job_id,
                "title": r.title,
                "succeeded": r.succeeded,
                "summary": r.summary,
                "ts": r.ts,
            }
            for r in rows
        ]
    }


@router.get("/memory/decisions/search")
async def search_memory_decisions(
    q: str = Query(..., min_length=1),
    job_id: str | None = None,
    limit: int = Query(30, ge=1, le=100),
):
    """Search reasoning decisions across every job.

    This powers the iOS searchable decisions panel: a user can ask
    "why did we choose RevenueCat?" or "where did offline fail?" and
    jump back to the runs that made those calls.
    """
    from .memory import Memory
    mem = Memory(state.config.workspace_root)
    rows = mem.search_decisions(q, job_id=job_id, limit=limit)
    return {
        "decisions": [
            {
                "job_id": d.job_id,
                "context": d.context,
                "decision": d.decision,
                "ts": d.ts,
            }
            for d in rows
        ]
    }


@router.get("/memory/decisions/{job_id}")
async def list_memory_decisions(job_id: str):
    """Reasoning decisions the swarm logged for a specific job."""
    from .memory import Memory
    mem = Memory(state.config.workspace_root)
    rows = mem.decisions_for(job_id)
    return {
        "decisions": [
            {"context": d.context, "decision": d.decision, "ts": d.ts}
            for d in rows
        ]
    }


@router.get("/admin/archives")
async def list_archives():
    """List `.archives/*.zip` files with size + mtime + parsed
    `(job_id, archived_at)` from the filename pattern
    `<job_id>-<unix_ts>.zip`."""
    archives_dir = state.config.workspace_root / ".archives"
    if not archives_dir.is_dir():
        return {"archives": []}
    out: list[dict[str, Any]] = []
    for p in archives_dir.iterdir():
        if not p.is_file() or p.suffix != ".zip":
            continue
        try:
            stat = p.stat()
        except OSError:
            continue
        stem = p.stem
        job_id, archived_at = stem, None
        if "-" in stem:
            job_id, _, ts = stem.rpartition("-")
            if ts.isdigit():
                archived_at = int(ts)
        out.append({
            "filename": p.name,
            "job_id": job_id,
            "archived_at": archived_at,
            "size_bytes": stat.st_size,
            "mtime": stat.st_mtime,
        })
    out.sort(key=lambda x: x.get("mtime", 0), reverse=True)
    return {"archives": out}


@router.post("/admin/archives/{filename}/extract")
async def extract_archive(filename: str):
    """Restore an archived workspace back into `workspace_root`. The
    extracted job id is parsed from the filename's stem. We refuse to
    overwrite an existing live job dir — the user has to cancel +
    archive that one first."""
    archives_dir = state.config.workspace_root / ".archives"
    archive = (archives_dir / filename).resolve()
    try:
        archive.relative_to(archives_dir.resolve())
    except ValueError:
        raise HTTPException(400, "path escapes archive dir")
    if not archive.is_file() or archive.suffix != ".zip":
        raise HTTPException(404, "not an archive")
    stem = archive.stem
    job_id = stem.rpartition("-")[0] if "-" in stem else stem
    target = state.config.workspace_root / job_id
    if target.exists():
        raise HTTPException(409, f"live workspace already exists at {target.name}")

    import zipfile
    target.mkdir(parents=True, exist_ok=True)
    files_extracted = 0
    with zipfile.ZipFile(archive) as zf:
        for member in zf.namelist():
            # Defensive: zip member paths that resolve outside `target`
            # are skipped (zip-slip protection).
            dest = (target / member).resolve()
            try:
                dest.relative_to(target.resolve())
            except ValueError:
                continue
            zf.extract(member, target)
            files_extracted += 1
    return {"ok": True, "job_id": job_id, "files_extracted": files_extracted}


@router.get("/compare/{job_a}/{job_b}")
async def compare_overview(
    job_a: str,
    job_b: str,
    include_unchanged: bool = False,
):
    """File-tree diff between two job workspaces.

    Returns one entry per path that exists in either side (or both
    when `include_unchanged=true`). The iOS comparison view renders
    this as a sectioned list grouped by status. Either side may be
    missing from the live `workspace_root` — the diff will mark its
    files as `removed` / `added` accordingly."""
    from .compare import compare_workspaces

    if job_a == job_b:
        raise HTTPException(400, "job_a and job_b must differ")
    root = state.config.workspace_root
    try:
        diff = compare_workspaces(
            root / job_a, root / job_b,
            job_a=job_a, job_b=job_b,
            include_unchanged=include_unchanged,
        )
    except ValueError as exc:
        raise HTTPException(400, str(exc))

    return {
        "job_a": diff.job_a,
        "job_b": diff.job_b,
        "counts": diff.counts,
        "files": [
            {
                "path": f.path,
                "status": f.status,
                "a_size": f.a_size,
                "b_size": f.b_size,
                "a_sha": f.a_sha,
                "b_sha": f.b_sha,
                "is_text_like": f.is_text_like,
            }
            for f in diff.files
        ],
    }


@router.get("/compare/{job_a}/{job_b}/file")
async def compare_file(
    job_a: str,
    job_b: str,
    path: str = Query(..., description="Workspace-relative file path"),
    max_bytes: int = Query(200_000, ge=0, le=2_000_000),
):
    """Return both versions of a single file so the iOS hunk renderer
    can show inline diff. Either side may be null when the file is
    missing from one workspace (added / removed). Refuses non-text
    files and any path attempting to escape the workspace."""
    from .compare import read_file_pair, _walk_files  # type: ignore[attr-defined]

    if job_a == job_b:
        raise HTTPException(400, "job_a and job_b must differ")
    root = state.config.workspace_root
    a_text, b_text = read_file_pair(
        root / job_a, root / job_b, path, max_bytes=max_bytes,
    )
    if a_text is None and b_text is None:
        raise HTTPException(404, f"no readable text at {path!r} on either side")

    return {
        "job_a": job_a,
        "job_b": job_b,
        "path": path,
        "a_body": a_text,
        "b_body": b_text,
    }


@router.post("/admin/archive")
async def archive_old_jobs(body: dict | None = None):
    """Zip + remove job workspaces older than `older_than_days`
    (default 30). Active jobs are skipped. Returns one summary per
    archive."""
    from .archive import archive_old_workspaces
    days = float((body or {}).get("older_than_days", 30))
    active = {job_id for job_id, task in state.tasks.items() if not task.done()}
    summaries = archive_old_workspaces(
        state.config.workspace_root,
        older_than_seconds=days * 24 * 60 * 60,
        active_job_ids=active,
    )
    return {
        "archived": [
            {
                "job_id": s.job_id,
                "archive_path": s.archive_path,
                "bytes_written": s.bytes_written,
                "files_archived": s.files_archived,
            }
            for s in summaries
        ]
    }


@router.post("/asc/coach")
async def asc_coach(req: ASCCoachRequest, request: Request):
    """Answer one App Store Connect question, grounded in where the
    user actually is in their submission.

    Not nested under /{job_id} on purpose: someone can be stuck on
    Apple's console long before a build exists and long after the job
    has been archived, and refusing to help them in those windows is
    exactly when they most need it."""
    context = CoachContext(
        app_name=req.app_name,
        bundle_id=req.bundle_id,
        step_number=req.step_number,
        step_title=req.step_title,
        completed_steps=req.completed_steps,
        mac_paired=req.mac_paired,
        blocking_issues=req.blocking_issues,
        outstanding_items=req.outstanding_items,
    )
    history = [
        Message(role=m.role, content=m.content)
        for m in req.history
        if m.role in {"user", "assistant"}
    ]
    try:
        result = await asc_answer(
            llm=_llm_for(request),
            question=req.question,
            context=context,
            history=history,
        )
    except provider_errors.ProviderError as exc:
        # Our own wording, never the provider's raw text, so it is safe to
        # return. The app shows it as-is ("out of credits — add them…").
        return JSONResponse(
            status_code=provider_errors.HTTP_STATUS.get(exc.code, 502),
            content={"detail": exc.message, **exc.to_payload()},
        )
    except Exception as exc:  # noqa: BLE001
        # The coach is an assist, never a gate. A provider outage must
        # not look like the submission itself broke. The exception text
        # stays in the server log: provider errors can echo request
        # details that have no business in a client-visible message.
        logging.getLogger("genie_swarm.coach").warning("coach failed: %s", type(exc).__name__)
        raise HTTPException(503, "coach unavailable") from exc
    return {
        "answer": result["answer"],
        "usage": result.get("usage", {}),
        "suggested": suggested_questions(req.step_number),
    }


@router.get("/asc/coach/suggestions")
async def asc_coach_suggestions(step: int | None = Query(default=None)):
    """Questions worth offering at this point, so the user is not
    staring at an empty box wondering what they may ask."""
    return {"suggested": suggested_questions(step)}


@router.get("/health")
async def health():
    active = sum(1 for task in state.tasks.values() if not task.done())
    return {"ok": True, "active_jobs": active}


def _to_ship_config(req: ShipRequest) -> ShipConfig:
    return ShipConfig(
        ipa_path=req.ipa_path,
        bundle_id=req.bundle_id,
        apple_id=req.apple_id,
        app_specific_password=req.app_specific_password,
        asc_api_key_id=req.asc_api_key_id,
        asc_api_issuer_id=req.asc_api_issuer_id,
        asc_api_key_path=req.asc_api_key_path,
        poll_after_upload=req.poll_after_upload,
        auto_archive=req.auto_archive,
        team_id=req.team_id,
        scheme=req.scheme,
        workspace_or_project=req.workspace_or_project,
        configuration=req.configuration,
        export_method=req.export_method,
    )
