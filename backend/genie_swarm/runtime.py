"""ConversationRuntime — the tool-use loop.

Inspired by Claude Code's runtime: an agent calls the model, gets back
either a final answer or a list of tool calls, executes the calls in the
sandbox, appends the results to the transcript, and loops until the
model decides it's done (or we hit `max_steps`).

Each step emits streaming events via the bus so the iOS client can show
live tool calls, log lines, and diffs as they happen.
"""
from __future__ import annotations

import asyncio
import time
from collections.abc import Awaitable, Callable
from dataclasses import dataclass, field

from .llm import DEFAULT_MODEL, LLMClient, LLMResponse
from .models import Message, ToolCall, ToolResult
from .sandbox import Sandbox
from .streaming import EventStream
from .tools import ToolRegistry
from .tools.base import ToolContext


@dataclass
class RuntimeConfig:
    model: str = DEFAULT_MODEL
    max_steps: int = 32
    max_parallel_tool_calls: int = 4
    temperature: float = 0.2
    # Thinking tokens count against this ceiling, so it has to leave
    # room for reasoning as well as the reply.
    max_tokens: int = 16000
    # Anthropic's recommended starting point for agentic coding and
    # multi-step tool use on current models. "high" spent far more
    # thinking tokens (billed as output) on every step of every agent.
    effort: str = "medium"


@dataclass
class AgentRun:
    """The output of a single ConversationRuntime.run() invocation."""
    final_message: Message
    transcript: list[Message] = field(default_factory=list)
    tool_calls: int = 0
    duration_ms: int = 0
    usage: dict[str, int] = field(default_factory=dict)


class ConversationRuntime:
    """Drives one agent through a tool-use loop until the LLM stops calling tools."""

    def __init__(
        self,
        *,
        agent_name: str,
        system_prompt: str,
        llm: LLMClient,
        tools: ToolRegistry,
        sandbox: Sandbox,
        events: EventStream,
        config: RuntimeConfig | None = None,
        before_step: Callable[[], Awaitable[None]] | None = None,
        on_usage: Callable[[dict], Awaitable[None]] | None = None,
    ) -> None:
        self.agent = agent_name
        # Awaited before every model call — where a pause takes effect.
        # One agent can make dozens of calls over many minutes, so pausing
        # only between agents meant a pause could take ten minutes to land.
        self.before_step = before_step
        # Called with each model call's usage, so spend is counted (and the
        # cost cap enforced) per call — not once the whole agent is done.
        self.on_usage = on_usage
        self.system = system_prompt
        self.llm = llm
        self.tools = tools
        self.sandbox = sandbox
        self.events = events
        self.config = config or RuntimeConfig()

    async def run(self, *, user: str, transcript: list[Message] | None = None) -> AgentRun:
        msgs: list[Message] = list(transcript or [])
        msgs.append(Message(role="user", content=user, agent=self.agent))

        await self.events.emit("agent.started", agent=self.agent)
        started = time.time()
        usage = {"input_tokens": 0, "output_tokens": 0}
        tool_calls_total = 0

        for step in range(self.config.max_steps):
            if self.before_step is not None:
                await self.before_step()
            response = await self._call_llm(msgs)
            for key, value in response.usage.items():
                usage[key] = usage.get(key, 0) + (value or 0)
            if self.on_usage is not None:
                await self.on_usage(response.usage)

            # Append the assistant turn (text + any tool requests).
            assistant_msg = Message(
                role="assistant",
                content=response.text,
                tool_calls=response.tool_calls,
                agent=self.agent,
                provider_blocks=response.provider_blocks,
            )
            msgs.append(assistant_msg)

            if response.stop_reason == "refusal":
                # A policy decline is not a finished agent. Say so,
                # rather than letting an empty reply pass as success.
                await self.events.emit(
                    "error", agent=self.agent,
                    message="the model declined this request; try rewording the app description",
                )
                assistant_msg.content = response.text or "(model declined the request)"

            if response.text:
                await self.events.emit(
                    "agent.thought", agent=self.agent, text=response.text
                )

            if not response.tool_calls:
                duration = int((time.time() - started) * 1000)
                await self.events.emit(
                    "agent.finished",
                    agent=self.agent,
                    duration_ms=duration,
                    tool_calls=tool_calls_total,
                    **usage,
                )
                return AgentRun(
                    final_message=assistant_msg,
                    transcript=msgs,
                    tool_calls=tool_calls_total,
                    duration_ms=duration,
                    usage=usage,
                )

            # Execute the model's tool calls in parallel — Cursor-style.
            tool_calls_total += len(response.tool_calls)
            results = await self._execute_tools(response.tool_calls)
            for r in results:
                msgs.append(Message(role="tool", tool_result=r, agent=self.agent))

        # Hit the step ceiling. Surface a clear error rather than looping.
        await self.events.emit(
            "error", agent=self.agent,
            message=f"runtime hit max_steps={self.config.max_steps}",
        )
        duration = int((time.time() - started) * 1000)
        return AgentRun(
            final_message=Message(
                role="assistant",
                content="(max_steps exceeded)",
                agent=self.agent,
            ),
            transcript=msgs,
            tool_calls=tool_calls_total,
            duration_ms=duration,
            usage=usage,
        )

    # ------------------------------------------------------------------
    # Helpers
    # ------------------------------------------------------------------

    async def _call_llm(self, msgs: list[Message]) -> LLMResponse:
        return await self.llm.complete(
            model=self.config.model,
            system=self.system,
            messages=msgs,
            tools=[t.as_anthropic() for t in self.tools.all()],
            max_tokens=self.config.max_tokens,
            temperature=self.config.temperature,
            effort=self.config.effort,
        )

    async def _execute_tools(self, calls: list[ToolCall]) -> list[ToolResult]:
        sem = asyncio.Semaphore(self.config.max_parallel_tool_calls)
        ctx = ToolContext(
            job_id=self.events.job_id,
            agent=self.agent,
            workspace=str(self.sandbox.policy.workspace),
        )

        async def _one(call: ToolCall) -> ToolResult:
            async with sem:
                await self.events.emit(
                    "tool.call", agent=self.agent,
                    tool=call.name, arguments=call.arguments, call_id=call.id,
                )
                result = await self.tools.invoke(call, self.sandbox, ctx)
                await self.events.emit(
                    "tool.result", agent=self.agent,
                    tool=call.name,
                    ok=result.ok,
                    duration_ms=result.duration_ms,
                    call_id=call.id,
                    content_preview=result.content[:600],
                )
                return result

        return await asyncio.gather(*(_one(c) for c in calls))
