"""Async event bus for fan-out streaming.

Every `BuildJob` gets one `EventStream` that all the swarm agents push to.
HTTP/SSE consumers (and the WebSocket bridge for the iOS client) subscribe
to that stream and receive events in real-time.

Each subscriber queue is bounded. Slow consumers drop old log events instead
of applying backpressure to producer agents.
"""
from __future__ import annotations

import asyncio
from collections import deque
from collections.abc import AsyncIterator, Callable
from typing import Any

from .models import SwarmEvent

# Events a reconnecting client needs to rebuild its progress view: which
# agents have started and finished. Kept per job and replayed on
# subscribe, so a phone whose connection dropped mid-build doesn't lose
# the agents that finished while it was away.
PROGRESS_EVENT_TYPES = frozenset({"agent.started", "agent.finished"})
_HISTORY_LIMIT = 512


class EventStream:
    """Single-job pub/sub.

    Producers call ``publish(event)`` from anywhere in the swarm. Each
    subscriber gets its own ``asyncio.Queue`` so they decode independently.
    """

    def __init__(self, job_id: str, *, max_per_subscriber: int = 1024) -> None:
        self.job_id = job_id
        self._subscribers: list[asyncio.Queue[SwarmEvent | None]] = []
        self._closed = False
        self._lock = asyncio.Lock()
        self._max = max_per_subscriber
        self._history: deque[SwarmEvent] = deque(maxlen=_HISTORY_LIMIT)

    async def publish(self, event: SwarmEvent) -> None:
        async with self._lock:
            if event.type in PROGRESS_EVENT_TYPES:
                self._history.append(event)
            for q in self._subscribers:
                self._put_drop_oldest(q, event)

    async def emit(
        self,
        type_: str,
        *,
        agent: str | None = None,
        **payload: Any,
    ) -> None:
        await self.publish(
            SwarmEvent(type=type_, job_id=self.job_id, agent=agent, payload=payload)
        )

    async def close(self) -> None:
        async with self._lock:
            self._closed = True
            for q in self._subscribers:
                self._put_drop_oldest(q, None)

    async def subscribe(
        self,
        replay_factory: Callable[[], SwarmEvent | None] | None = None,
    ) -> AsyncIterator[SwarmEvent]:
        """Subscribe to future events, optionally replaying current state.

        A subscriber receives only events published after it joins, so a
        client that connects after the job already advanced (the normal
        case: POST /build returns, then the client opens /stream a round
        trip later) would otherwise miss the early planning/building
        transitions and sit at the initial stage forever.

        ``replay_factory`` is called **while the subscriber is registered
        and the publish lock is held**, so the snapshot it returns
        reflects state no earlier than this subscriber's registration and
        no ``publish`` can slip in between. Its event is yielded first,
        before any live event. Passing a state the client already shows is
        harmless — stage mapping is idempotent.
        """
        q: asyncio.Queue[SwarmEvent | None] = asyncio.Queue(maxsize=self._max)
        replay: list[SwarmEvent] = []
        async with self._lock:
            if self._closed:
                return
            self._subscribers.append(q)
            if replay_factory is not None:
                # Agent progress so far, then the authoritative current
                # state. Both read under the lock, so nothing published
                # after this point is missed or duplicated here.
                replay.extend(self._history)
                current = replay_factory()
                if current is not None:
                    replay.append(current)
        try:
            for ev in replay:
                yield ev
            while True:
                ev = await q.get()
                if ev is None:
                    break
                yield ev
        finally:
            async with self._lock:
                if q in self._subscribers:
                    self._subscribers.remove(q)

    @staticmethod
    def _put_drop_oldest(
        q: asyncio.Queue[SwarmEvent | None],
        event: SwarmEvent | None,
    ) -> None:
        if q.full():
            try:
                q.get_nowait()
            except asyncio.QueueEmpty:
                pass
        q.put_nowait(event)


class EventBus:
    """Map of job_id → EventStream. Streams are torn down 5 minutes after
    a job ends so reconnects within that window can replay state."""

    def __init__(self) -> None:
        self._streams: dict[str, EventStream] = {}
        self._lock = asyncio.Lock()

    async def stream_for(self, job_id: str) -> EventStream:
        async with self._lock:
            stream = self._streams.get(job_id)
            if stream is None:
                stream = EventStream(job_id)
                self._streams[job_id] = stream
            return stream

    async def close(self, job_id: str) -> None:
        async with self._lock:
            stream = self._streams.pop(job_id, None)
        if stream:
            await stream.close()
