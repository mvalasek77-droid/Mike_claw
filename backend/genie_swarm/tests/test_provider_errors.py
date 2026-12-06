"""Provider errors become problems a person can act on.

Builds the SDKs' own exception objects from real response bodies, so the
classification is checked against what the SDK actually raises.
"""
from __future__ import annotations

import asyncio
from pathlib import Path

import anthropic
import httpx2 as httpx
import openai
import pytest
from fastapi.testclient import TestClient

from genie_swarm import api, provider_errors as pe
from genie_swarm.llm import LLMClient, LLMResponse
from genie_swarm.models import AppSpec, BuildJob
from genie_swarm.orchestrator import SwarmConfig, SwarmOrchestrator
from genie_swarm.streaming import EventBus

_REQ = httpx.Request("POST", "https://api.anthropic.com/v1/messages")


def _anthropic_error(status: int, etype: str, error_code: str | None = None):
    err: dict = {"type": etype, "message": "provider wording we must not rely on"}
    if error_code:
        err["details"] = {"error_code": error_code}
    resp = httpx.Response(status, json={"type": "error", "error": err}, request=_REQ)
    return anthropic.AsyncAnthropic(api_key="x")._make_status_error_from_response(resp)


def _openai_error(status: int, code: str | None):
    req = httpx.Request("POST", "https://api.openai.com/v1/chat/completions")
    body = {"error": {"message": "words", "type": "x", "code": code}}
    resp = httpx.Response(status, json=body, request=req)
    return openai.AsyncOpenAI(api_key="x")._make_status_error_from_response(resp)


@pytest.mark.parametrize("status,etype,code,expected", [
    (402, "billing_error", None, pe.OUT_OF_CREDITS),
    (429, "rate_limit_error", "enforced_spend_limit_reached", pe.SPEND_LIMIT),
    (401, "authentication_error", None, pe.INVALID_KEY),
    (403, "permission_error", None, pe.NO_ACCESS),
    (404, "not_found_error", None, pe.MODEL_UNAVAILABLE),
    (429, "rate_limit_error", None, pe.RATE_LIMITED),
    (529, "overloaded_error", None, pe.OVERLOADED),
    (500, "api_error", None, pe.OVERLOADED),
])
def test_anthropic_errors_classify_by_status_type_and_code(status, etype, code, expected):
    err = pe.from_exception(_anthropic_error(status, etype, code), pe.ANTHROPIC)
    assert err.code == expected
    assert "provider wording" not in err.message, "never echo the provider's text"
    assert "Anthropic" in err.message


def test_out_of_credits_and_spend_cap_are_not_retryable():
    for status, etype, code in [(402, "billing_error", None),
                                (429, "rate_limit_error", "enforced_spend_limit_reached")]:
        assert pe.from_exception(_anthropic_error(status, etype, code), pe.ANTHROPIC).retryable is False
    assert pe.from_exception(_anthropic_error(429, "rate_limit_error"), pe.ANTHROPIC).retryable is True


@pytest.mark.parametrize("status,code,expected", [
    (429, "insufficient_quota", pe.OUT_OF_CREDITS),
    (401, "invalid_api_key", pe.INVALID_KEY),
    (404, "model_not_found", pe.MODEL_UNAVAILABLE),
    (429, None, pe.RATE_LIMITED),
])
def test_openai_errors_classify(status, code, expected):
    err = pe.from_exception(_openai_error(status, code), pe.OPENAI)
    assert err.code == expected
    assert "OpenAI" in err.message


@pytest.mark.asyncio
async def test_out_of_credits_fails_the_build_at_once_with_its_code(tmp_path: Path):
    calls = 0

    class BrokeLLM(LLMClient):
        async def complete(self, **kwargs) -> LLMResponse:
            nonlocal calls
            calls += 1
            raise pe.from_exception(_anthropic_error(402, "billing_error"), pe.ANTHROPIC)

    bus = EventBus()
    orch = SwarmOrchestrator(llm=BrokeLLM(), bus=bus, config=SwarmConfig(
        workspace_root=tmp_path / "ws", parallel_build=False, parallel_test=False,
        skip_tests=True, max_crash_recoveries=3))
    job = BuildJob(spec=AppSpec(title="Broke", prompt="p"))
    seen: list[tuple[str, dict]] = []

    async def collect():
        stream = await bus.stream_for(job.id)
        async for ev in stream.subscribe():
            seen.append((ev.type, ev.payload))
            if ev.type == "done":
                break

    consumer = asyncio.create_task(collect())
    await asyncio.sleep(0.01)
    with pytest.raises(pe.ProviderError):
        await orch.execute(job)
    await asyncio.wait_for(consumer, timeout=5)

    assert calls == 1, "an empty account must not be retried agent after agent"
    assert not [t for t, _ in seen if t == "retry.attempt"]
    failed = [p for t, p in seen if t == "job.state" and p.get("state") == "failed"]
    assert failed and failed[-1]["error_code"] == pe.OUT_OF_CREDITS
    assert failed[-1]["provider"] == "anthropic"


def test_coach_answers_out_of_credits_with_402_and_the_code(monkeypatch):
    async def broke(**kwargs):
        raise pe.from_exception(_anthropic_error(402, "billing_error"), pe.ANTHROPIC)

    monkeypatch.setattr(api, "asc_answer", broke)
    client = TestClient(api.app)
    r = client.post("/api/coding/swarm/asc/coach",
                    headers={"x-anthropic-key": "sk-ant-x"},
                    json={"question": "help", "step_number": 1})
    assert r.status_code == 402
    assert r.json()["error_code"] == pe.OUT_OF_CREDITS
    assert "out of credits" in r.json()["detail"]


def _anthropic_error_msg(status: int, etype: str, message: str):
    resp = httpx.Response(status, json={"type": "error", "error": {"type": etype, "message": message}},
                          request=_REQ)
    return anthropic.AsyncAnthropic(api_key="x")._make_status_error_from_response(resp)


def test_real_low_credit_error_is_out_of_credits():
    """Verbatim from a production failure (job_a8f4c56edb60): Anthropic
    reports an empty balance as a plain 400 invalid_request_error with no
    error_code, not a 402."""
    exc = _anthropic_error_msg(
        400, "invalid_request_error",
        "Your credit balance is too low to access the Anthropic API. "
        "Please go to Plans & Billing to upgrade or purchase credits.")
    err = pe.from_exception(exc, pe.ANTHROPIC)
    assert err.code == pe.OUT_OF_CREDITS
    assert err.retryable is False


def test_customer_set_usage_limit_is_spend_limit():
    exc = _anthropic_error_msg(400, "invalid_request_error",
                               "You have reached your specified API usage limits.")
    assert pe.from_exception(exc, pe.ANTHROPIC).code == pe.SPEND_LIMIT


@pytest.mark.parametrize("code", ["contract_spend_limit_reached", "linked_organization_spend_limit_reached"])
def test_other_spend_limit_codes(code):
    assert pe.from_exception(_anthropic_error(400, "invalid_request_error", code), pe.ANTHROPIC).code == pe.SPEND_LIMIT


def test_an_ordinary_bad_request_stays_generic():
    exc = _anthropic_error_msg(400, "invalid_request_error", "messages: roles must alternate")
    assert pe.from_exception(exc, pe.ANTHROPIC).code == pe.PROVIDER_ERROR
