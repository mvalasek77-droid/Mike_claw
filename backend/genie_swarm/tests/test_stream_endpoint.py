"""/stream behaviour that keeps a phone connected through a long build.

Covers the three things that broke "Reconnecting 1/10" on a real run:
  - a keepalive during long silent stretches (one model call can take
    a minute with nothing to report)
  - replay of agent progress when a client reconnects mid-build
  - a clean end when a client reconnects after the build is over
"""
from __future__ import annotations

import asyncio

import pytest

from genie_swarm import api
from genie_swarm.models import AppSpec, BuildJob, JobState
from genie_swarm.streaming import EventStream


def _new_job(state: JobState) -> BuildJob:
    job = BuildJob(spec=AppSpec(title="T", prompt="p"))
    job.state = state
    api.state.jobs[job.id] = job
    return job


async def _frames(body, n: int, timeout: float = 2.0) -> list[str]:
    out = []
    for _ in range(n):
        chunk = await asyncio.wait_for(body.__anext__(), timeout=timeout)
        out.append(chunk.decode() if isinstance(chunk, bytes) else chunk)
    return out


def _req(ip: str = "unknown"):
    """Minimal Starlette Request so the endpoint can be called directly.

    The SSE concurrency budget is keyed per client ip, which the endpoint
    reads off the request; tests drive it without an ASGI server.
    """
    from starlette.requests import Request
    return Request({
        "type": "http",
        "method": "GET",
        "headers": [(b"x-forwarded-for", ip.encode())],
        "client": (ip, 1234),
        "path": "/",
        "query_string": b"",
    })

@pytest.mark.asyncio
async def test_running_job_gets_keepalives_while_silent(monkeypatch):
    monkeypatch.setattr(api, "STREAM_HEARTBEAT_S", 0.05)
    job = _new_job(JobState.building)
    api.state.tasks[job.id] = asyncio.create_task(asyncio.sleep(30))  # "still running"
    try:
        resp = await api.stream(job.id, _req())
        body = resp.body_iterator
        first, second = await _frames(body, 2)
        assert first.startswith("event: job.state"), "replayed current state comes first"
        assert '"building"' in first
        assert second == ": keepalive\n\n", "silence must produce a keepalive, not nothing"
        await body.aclose()
    finally:
        api.state.tasks.pop(job.id).cancel()
        api.state.jobs.pop(job.id, None)


@pytest.mark.asyncio
async def test_reconnect_mid_build_replays_agent_progress(monkeypatch):
    monkeypatch.setattr(api, "STREAM_HEARTBEAT_S", 5)
    job = _new_job(JobState.building)
    api.state.tasks[job.id] = asyncio.create_task(asyncio.sleep(30))
    try:
        stream = await api.state.bus.stream_for(job.id)
        # Happened while the phone was disconnected.
        await stream.emit("agent.started", agent="🏗️ Architect")
        await stream.emit("agent.finished", agent="🏗️ Architect", duration_ms=1000, tool_calls=3)
        await stream.emit("log", line="not a progress event, not replayed")
        await stream.emit("agent.started", agent="💻 Coder")

        resp = await api.stream(job.id, _req())
        body = resp.body_iterator
        frames = await _frames(body, 4)
        assert [f.split("\n", 1)[0] for f in frames] == [
            "event: agent.started", "event: agent.finished",
            "event: agent.started", "event: job.state",
        ]
        assert "Architect" in frames[0] and "Coder" in frames[2]
        await body.aclose()
    finally:
        api.state.tasks.pop(job.id).cancel()
        api.state.jobs.pop(job.id, None)


@pytest.mark.asyncio
async def test_reconnect_after_build_ended_gets_done_and_closes():
    job = _new_job(JobState.failed)  # no task: the build is over
    try:
        resp = await api.stream(job.id, _req())
        body = resp.body_iterator
        state_frame, done_frame = await _frames(body, 2)
        assert '"failed"' in state_frame
        assert done_frame.startswith("event: done")
        assert '"replayed": true' in done_frame
        with pytest.raises(StopAsyncIteration):
            await asyncio.wait_for(body.__anext__(), timeout=1.0)
    finally:
        api.state.jobs.pop(job.id, None)


@pytest.mark.asyncio
async def test_event_stream_history_holds_only_progress_events():
    stream = EventStream(job_id="j")
    await stream.emit("agent.started", agent="A")
    await stream.emit("log", line="x")
    await stream.emit("cost.update", usd=0.1)
    await stream.emit("agent.finished", agent="A")

    got = []
    sub = stream.subscribe(replay_factory=lambda: None)
    got.append((await sub.__anext__()).type)
    got.append((await sub.__anext__()).type)
    await sub.aclose()
    assert got == ["agent.started", "agent.finished"]

@pytest.mark.asyncio
async def test_sse_budget_is_freed_when_a_stream_ends():
    """Eight sequential streams must all be allowed.

    The counter used to be incremented in middleware and never decremented,
    so it measured *lifetime* connections: a phone that reconnected five
    times was locked out of its own build with a permanent 429, which the
    app could only report as a failed build.
    """
    job = _new_job(JobState.building)
    api.state.tasks[job.id] = asyncio.create_task(asyncio.sleep(30))
    api.rate_limiter.reset()
    try:
        for _ in range(8):
            resp = await api.stream(job.id, _req())      # must not raise 429
            body = resp.body_iterator
            await _frames(body, 1)                        # client sees the replay
            await body.aclose()                           # then drops
        assert api.rate_limiter._sse_active["unknown"] == 0, "slots must come back"
    finally:
        api.state.tasks.pop(job.id).cancel()
        api.state.jobs.pop(job.id, None)
        api.rate_limiter.reset()


@pytest.mark.asyncio
async def test_sse_limit_counts_concurrent_streams_only():
    """The cap is about concurrency, so it frees up as streams close."""
    job = _new_job(JobState.building)
    api.state.tasks[job.id] = asyncio.create_task(asyncio.sleep(30))
    api.rate_limiter.reset()
    open_streams = []
    try:
        for _ in range(api.rate_limiter.max_sse):
            resp = await api.stream(job.id, _req())
            await _frames(resp.body_iterator, 1)
            open_streams.append(resp)
        with pytest.raises(Exception) as err:
            await api.stream(job.id, _req())
        assert getattr(err.value, "status_code", None) == 429

        await open_streams.pop().body_iterator.aclose()   # one reconnect drops
        resp = await api.stream(job.id, _req())           # and may reconnect
        await _frames(resp.body_iterator, 1)
        open_streams.append(resp)
    finally:
        for r in open_streams:
            await r.body_iterator.aclose()
        api.state.tasks.pop(job.id).cancel()
        api.state.jobs.pop(job.id, None)
        api.rate_limiter.reset()
