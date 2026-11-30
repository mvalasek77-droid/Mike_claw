"""EventStream / EventBus pub-sub tests."""
from __future__ import annotations

import asyncio

import pytest

from genie_swarm.streaming import EventBus, EventStream


@pytest.mark.asyncio
async def test_subscribe_receives_published_events():
    stream = EventStream(job_id="j")

    received: list[str] = []

    async def consume():
        async for event in stream.subscribe():
            received.append(event.type)
            if event.type == "done":
                break

    consumer = asyncio.create_task(consume())
    # Give the consumer a tick to register itself.
    await asyncio.sleep(0.05)
    await stream.emit("agent.started")
    await stream.emit("done")

    await asyncio.wait_for(consumer, timeout=2.0)
    assert "agent.started" in received
    assert received[-1] == "done"


@pytest.mark.asyncio
async def test_close_terminates_subscribers():
    stream = EventStream(job_id="j")
    received: list[str] = []

    async def consume():
        async for event in stream.subscribe():
            received.append(event.type)

    consumer = asyncio.create_task(consume())
    await asyncio.sleep(0.01)
    await stream.emit("log")
    await stream.close()
    await asyncio.wait_for(consumer, timeout=2.0)
    assert received == ["log"]


@pytest.mark.asyncio
async def test_slow_subscriber_drops_oldest_without_blocking():
    stream = EventStream(job_id="j", max_per_subscriber=3)
    subscriber = stream.subscribe()

    first_event = asyncio.create_task(subscriber.__anext__())
    await asyncio.sleep(0.01)

    await stream.emit("agent.started")
    assert (await asyncio.wait_for(first_event, timeout=2.0)).type == "agent.started"

    for i in range(6):
        await stream.emit("log", sequence=i)

    retained = [
        (await asyncio.wait_for(subscriber.__anext__(), timeout=2.0)).payload["sequence"]
        for _ in range(3)
    ]
    await subscriber.aclose()

    assert retained == [3, 4, 5]


@pytest.mark.asyncio
async def test_subscribe_replays_current_state_to_a_late_subscriber():
    """The bug behind "stuck at 5%": a client subscribes after the job
    already moved past planning, so it missed those events. With a
    replay factory it must receive the current state as its first frame,
    then live events in order."""
    from genie_swarm.models import SwarmEvent

    stream = EventStream(job_id="j")
    current = {"state": "planning"}

    # Early transitions happen before anyone is listening — these are lost.
    await stream.emit("job.state", state="planning")
    current["state"] = "building"
    await stream.emit("job.state", state="building")

    def replay() -> SwarmEvent:
        return SwarmEvent(type="job.state", job_id="j", payload={"state": current["state"]})

    got: list[str | None] = []

    async def consume():
        async for ev in stream.subscribe(replay_factory=replay):
            got.append(ev.payload.get("state"))
            if ev.type == "done":
                break

    consumer = asyncio.create_task(consume())
    await asyncio.sleep(0.02)
    await stream.emit("job.state", state="testing")
    await stream.emit("done")
    await asyncio.wait_for(consumer, timeout=2.0)

    assert got[0] == "building", "first frame must be the replayed current state"
    assert "testing" in got, "live events must still arrive after the replay"


@pytest.mark.asyncio
async def test_subscribe_without_replay_is_unchanged():
    stream = EventStream(job_id="j")
    got: list[str] = []

    async def consume():
        async for ev in stream.subscribe():
            got.append(ev.type)
            if ev.type == "done":
                break

    consumer = asyncio.create_task(consume())
    await asyncio.sleep(0.02)
    await stream.emit("log")
    await stream.emit("done")
    await asyncio.wait_for(consumer, timeout=2.0)
    assert got == ["log", "done"]


@pytest.mark.asyncio
async def test_bus_creates_one_stream_per_job():
    bus = EventBus()
    a = await bus.stream_for("alpha")
    b = await bus.stream_for("alpha")
    c = await bus.stream_for("beta")
    assert a is b
    assert a is not c
