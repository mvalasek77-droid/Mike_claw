"""Turn AI-provider errors into problems a person can act on.

When a build fails because the user's Anthropic or OpenAI account is out
of credits, or their key is wrong, the raw SDK exception ("Error code:
402 - {'type': 'error', ...}") tells them nothing. This module maps the
provider's error to one of a few stable codes the app understands, with
a plain message, and says whether trying again could help.

Classification uses the HTTP status, the API error `type`, and the API
`error_code`. Provider messages are for people and change without
notice, so they are matched in exactly one place, as a last resort: a
400 `invalid_request_error` is how Anthropic reports both an empty
credit balance and a customer-set usage limit, and neither has an
`error_code` (confirmed against a real production failure and the
public ErrorDetails list). If that wording ever changes, those cases
fall back to the generic message — never to a wrong one.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Any

# Stable codes the iOS app branches on. Add, never rename.
OUT_OF_CREDITS = "out_of_credits"        # balance empty / billing problem
SPEND_LIMIT = "spend_limit_reached"      # account's monthly spend cap hit
INVALID_KEY = "invalid_api_key"          # key wrong, revoked, or missing
NO_ACCESS = "no_access"                  # key/org not allowed to do this
MODEL_UNAVAILABLE = "model_unavailable"  # model unknown or not on this account
RATE_LIMITED = "rate_limited"            # too many requests right now
OVERLOADED = "provider_overloaded"       # provider busy / having trouble
PROVIDER_ERROR = "provider_error"        # anything else from the provider

ANTHROPIC = "anthropic"
OPENAI = "openai"

_PROVIDER_NAMES = {ANTHROPIC: "Anthropic", OPENAI: "OpenAI"}


@dataclass
class ProviderError(Exception):
    """A provider refused a request for a reason the user can act on."""

    code: str
    provider: str
    message: str
    retryable: bool
    status: int | None = None

    def __str__(self) -> str:  # what logs and the job's error field show
        return self.message

    def to_payload(self) -> dict[str, Any]:
        return {
            "error": self.message,
            "error_code": self.code,
            "provider": self.provider,
            "retryable": self.retryable,
        }


def _messages(provider: str) -> dict[str, tuple[str, bool]]:
    name = _PROVIDER_NAMES.get(provider, "The AI provider")
    return {
        OUT_OF_CREDITS: (
            f"Your {name} account is out of credits. Add credits in your {name} "
            "account, then try again.", False),
        SPEND_LIMIT: (
            f"Your {name} account has reached its monthly spending limit. Raise the "
            f"limit in your {name} account, or wait until it resets, then try again.", False),
        INVALID_KEY: (
            f"{name} didn't accept your API key. Check the key in Settings — it may "
            "have been mistyped, revoked, or deleted.", False),
        NO_ACCESS: (
            f"Your {name} account isn't allowed to make this request. Check the "
            f"key's workspace and permissions in your {name} account.", False),
        MODEL_UNAVAILABLE: (
            f"The model chosen in Settings isn't available on your {name} account. "
            "Pick a different model in Settings and try again.", False),
        RATE_LIMITED: (
            f"{name} is limiting how fast your account can send requests. Wait a "
            "minute, then try again.", True),
        OVERLOADED: (
            f"{name} is busy or having trouble right now. Try again in a few minutes.", True),
        PROVIDER_ERROR: (
            f"{name} returned an error the app doesn't recognise. Try again; if it "
            "keeps happening, check your account.", True),
    }


def _anthropic_details_code(exc: Any) -> str | None:
    code = getattr(exc, "error_code", None)
    if code:
        return str(code)
    body = getattr(exc, "body", None)  # older SDKs: read error.details ourselves
    if isinstance(body, dict):
        err = body.get("error", body)
        details = err.get("details") if isinstance(err, dict) else None
        if isinstance(details, dict) and details.get("error_code"):
            return str(details["error_code"])
    return None


def _anthropic_type(exc: Any) -> str | None:
    t = getattr(exc, "type", None)
    if isinstance(t, str):
        return t
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        err = body.get("error", body)
        if isinstance(err, dict) and isinstance(err.get("type"), str):
            return err["type"]
    return None


_SPEND_LIMIT_CODES = frozenset({
    "enforced_spend_limit_reached",
    "contract_spend_limit_reached",
    "linked_organization_spend_limit_reached",
})


def _anthropic_message(exc: Any) -> str:
    body = getattr(exc, "body", None)
    if isinstance(body, dict):
        err = body.get("error", body)
        if isinstance(err, dict) and isinstance(err.get("message"), str):
            return err["message"]
    return ""


def classify_anthropic(exc: Any) -> str:
    status = getattr(exc, "status_code", None)
    etype = _anthropic_type(exc)
    ecode = _anthropic_details_code(exc)
    if status == 402 or etype == "billing_error":
        return OUT_OF_CREDITS
    if ecode in _SPEND_LIMIT_CODES:
        return SPEND_LIMIT
    if status == 400 and etype == "invalid_request_error" and not ecode:
        # The one message match (see module docstring). Seen in production:
        # "Your credit balance is too low to access the Anthropic API."
        msg = _anthropic_message(exc).lower()
        if "credit balance" in msg:
            return OUT_OF_CREDITS
        if "usage limit" in msg:
            return SPEND_LIMIT
    if status == 401 or etype == "authentication_error":
        return INVALID_KEY
    if status == 403 or etype == "permission_error":
        return NO_ACCESS
    if status == 404 or etype == "not_found_error":
        return MODEL_UNAVAILABLE
    if status == 429 or etype == "rate_limit_error":
        return RATE_LIMITED
    if status == 529 or etype == "overloaded_error" or (isinstance(status, int) and status >= 500):
        return OVERLOADED
    return PROVIDER_ERROR


def classify_openai(exc: Any) -> str:
    status = getattr(exc, "status_code", None)
    code = getattr(exc, "code", None)
    if code == "insufficient_quota":       # OpenAI's "no credits / quota" signal
        return OUT_OF_CREDITS
    if code == "invalid_api_key" or status == 401:
        return INVALID_KEY
    if status == 403:
        return NO_ACCESS
    if code == "model_not_found" or status == 404:
        return MODEL_UNAVAILABLE
    if status == 429:
        return RATE_LIMITED
    if isinstance(status, int) and status >= 500:
        return OVERLOADED
    return PROVIDER_ERROR


def from_exception(exc: BaseException, provider: str) -> ProviderError:
    code = classify_anthropic(exc) if provider == ANTHROPIC else classify_openai(exc)
    message, retryable = _messages(provider)[code]
    return ProviderError(code=code, provider=provider, message=message,
                         retryable=retryable, status=getattr(exc, "status_code", None))


# HTTP status the API answers with when a provider problem stops a request
# that the app made directly (e.g. the submission coach).
HTTP_STATUS = {
    OUT_OF_CREDITS: 402,
    SPEND_LIMIT: 402,
    INVALID_KEY: 401,
    NO_ACCESS: 403,
    MODEL_UNAVAILABLE: 400,
    RATE_LIMITED: 429,
    OVERLOADED: 503,
    PROVIDER_ERROR: 502,
}
