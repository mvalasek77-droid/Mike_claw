"""Spend is counted per model call, cached input included.

Before: usage was tallied once an agent finished, so the cost cap could
not stop a long agent mid-run and the app showed $0 until it was done;
and nothing was cached, so every call re-paid the whole conversation."""
from __future__ import annotations

import asyncio
import types
from pathlib import Path

import pytest

from genie_swarm.cost import BudgetExceeded, CostMeter
from genie_swarm.llm import AnthropicClient, LLMClient, LLMResponse
from genie_swarm.models import AppSpec, BuildJob, Message, ToolCall
from genie_swarm.orchestrator import SwarmConfig, SwarmOrchestrator
from genie_swarm.streaming import EventBus


def test_cached_input_is_priced_and_counted():
    m = CostMeter(prices={"m": (2.0, 10.0)})
    m.record(model="m", input_tokens=1_000_000, output_tokens=0)
    assert m.spend_usd == pytest.approx(2.0)
    m.record(model="m", input_tokens=0, output_tokens=0, cache_write_tokens=1_000_000)
    assert m.spend_usd == pytest.approx(2.0 + 2.5), "writes at 1.25x input"
    m.record(model="m", input_tokens=0, output_tokens=0, cache_read_tokens=1_000_000)
    assert m.spend_usd == pytest.approx(4.5 + 0.2), "reads at 0.1x input"
    assert (m.cache_write_tokens, m.cache_read_tokens) == (1_000_000, 1_000_000)


@pytest.mark.asyncio
async def test_cap_stops_a_runaway_agent_mid_run(tmp_path: Path):
    calls = 0

    class Chatty(LLMClient):
        """Keeps calling tools forever, ~$1 per call on Sonnet prices."""
        async def complete(self, **kw) -> LLMResponse:
            nonlocal calls
            calls += 1
            return LLMResponse(text="", stop_reason="tool_use",
                               usage={"input_tokens": 250_000, "output_tokens": 50_000},
                               tool_calls=[ToolCall(name="list_dir", arguments={"path": "."})])

    bus = EventBus()
    orch = SwarmOrchestrator(llm=Chatty(), bus=bus, config=SwarmConfig(
        workspace_root=tmp_path / "ws", parallel_build=False, skip_tests=True,
        cost_cap_usd=2.5, default_model="claude-sonnet-5-5"))
    job = BuildJob(spec=AppSpec(title="T", prompt="p"))
    seen: list[str] = []

    async def collect():
        stream = await bus.stream_for(job.id)
        async for ev in stream.subscribe():
            seen.append(ev.type)
            if ev.type == "done":
                break

    consumer = asyncio.create_task(collect())
    await asyncio.sleep(0.01)
    await orch.execute(job)
    await asyncio.wait_for(consumer, timeout=5)

    assert calls == 3, f"stopped at the call that crossed $2.50, not after 32 steps (made {calls})"
    assert seen.count("cost.update") == 2, "spend reported after each call, live"
    assert "cost.cap_hit" in seen


@pytest.mark.asyncio
async def test_anthropic_requests_ask_for_caching_and_report_cached_tokens(monkeypatch):
    sent: dict = {}

    class FakeMessages:
        async def create(self, **kw):
            sent.update(kw)
            usage = types.SimpleNamespace(input_tokens=10, output_tokens=5,
                                          cache_creation_input_tokens=1000, cache_read_input_tokens=9000)
            return types.SimpleNamespace(content=[], stop_reason="end_turn", usage=usage)

    class FakeClient:
        def __init__(self, **kw):
            self.messages = FakeMessages()
            self.beta = types.SimpleNamespace(messages=FakeMessages())

    import anthropic
    monkeypatch.setattr(anthropic, "AsyncAnthropic", FakeClient)
    out = await AnthropicClient(api_key="k").complete(
        model="claude-haiku-5-5", system="s", messages=[Message(role="user", content="hi")], tools=[])
    assert sent["cache_control"] == {"type": "ephemeral"}
    assert out.usage["cache_creation_input_tokens"] == 1000
    assert out.usage["cache_read_input_tokens"] == 9000
