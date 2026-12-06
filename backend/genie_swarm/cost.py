"""Cost tracking + per-build USD cap.

The orchestrator instantiates one `CostMeter` per job. After every
agent finishes, we add its `(input_tokens, output_tokens)` against the
model that ran and convert to USD using a static price map. If the
running total crosses `cap_usd`, the meter raises `BudgetExceeded` so
the orchestrator can short-circuit cleanly and emit a `cost.cap_hit`
SwarmEvent. The iOS UI surfaces both the live spend and the cap.

Prices are per million tokens, USD, mirrored from the iOS-side
`ModelCatalogue` so the two stay coherent. Update this dict whenever a
vendor changes their rate card.
"""
from __future__ import annotations

from dataclasses import dataclass

from .llm import canonical_model


# Per-million-token prices. Falls back to a conservative flagship rate
# when the model is unknown (better to over-estimate than to silently
# let costs balloon past the cap).
DEFAULT_PRICES: dict[str, tuple[float, float]] = {
    # Anthropic — frontier (premium, charged at more credits on the plan)
    "claude-fable-5-2":    (10.0, 50.0),
    "astra-6-1":           (15.0, 75.0),
    # Anthropic
    "claude-opus-5-5":     (4.0,  20.0),
    "claude-sonnet-5-5":   (2.0,  10.0),
    "claude-haiku-5-5":    (0.10, 0.50),
    # OpenAI
    "gpt-5":               (12.5, 50.0),
    "gpt-5-mini":          (0.25, 2.0),
}
_FALLBACK_PRICE = (15.0, 75.0)


class BudgetExceeded(Exception):
    """Raised when the running USD spend crosses `cap_usd`."""
    def __init__(self, *, spent: float, cap: float):
        super().__init__(f"build budget exceeded: ${spent:.4f} > ${cap:.4f}")
        self.spent = spent
        self.cap = cap


CACHE_WRITE_MULTIPLIER = 1.25
CACHE_READ_MULTIPLIER = 0.1


@dataclass
class CostMeter:
    cap_usd: float | None = None
    prices: dict[str, tuple[float, float]] | None = None

    input_tokens: int = 0
    output_tokens: int = 0
    cache_write_tokens: int = 0
    cache_read_tokens: int = 0
    spend_usd: float = 0.0

    def record(
        self,
        *,
        model: str,
        input_tokens: int,
        output_tokens: int,
        cache_write_tokens: int = 0,
        cache_read_tokens: int = 0,
    ) -> None:
        """Add usage from one model call. Raises `BudgetExceeded` if the
        running total now exceeds the cap — callers should handle that
        and emit a `cost.cap_hit` event before re-raising or stopping.

        Cached input is priced at Anthropic's multipliers: writes 1.25x
        the input price, reads 0.1x. Current models bill reads lower
        than that, so the meter errs high — the safe side for a cap."""
        prices = self.prices or DEFAULT_PRICES
        ip, op = prices.get(canonical_model(model), _FALLBACK_PRICE)
        delta = (
            (input_tokens / 1_000_000.0) * ip
            + (max(0, cache_write_tokens) / 1_000_000.0) * ip * CACHE_WRITE_MULTIPLIER
            + (max(0, cache_read_tokens) / 1_000_000.0) * ip * CACHE_READ_MULTIPLIER
            + (output_tokens / 1_000_000.0) * op
        )
        self.cache_write_tokens += max(0, cache_write_tokens)
        self.cache_read_tokens += max(0, cache_read_tokens)

        self.input_tokens += max(0, input_tokens)
        self.output_tokens += max(0, output_tokens)
        self.spend_usd += max(0.0, delta)

        if self.cap_usd is not None and self.spend_usd > self.cap_usd:
            raise BudgetExceeded(spent=self.spend_usd, cap=self.cap_usd)

    def snapshot(self) -> dict:
        """Plain-JSON view of the current totals, suitable for emitting
        as a `cost.update` SwarmEvent payload."""
        return {
            "input_tokens": self.input_tokens,
            "output_tokens": self.output_tokens,
            "spend_usd": round(self.spend_usd, 5),
            "cap_usd": self.cap_usd,
        }
