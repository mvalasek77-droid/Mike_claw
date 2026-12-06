"""Resume and Fork continue the same build — same model, same cap.

The bug: /resume built its orchestrator from the server defaults, so a
resumed build ran on Opus (the default model) with no cost cap, no pause
gate, and a meter back at $0."""
from __future__ import annotations

import dataclasses

from genie_swarm import api
from genie_swarm.orchestrator import SwarmConfig


def test_continuation_keeps_the_builds_own_settings():
    own = SwarmConfig(default_model="claude-sonnet-5-5", cost_cap_usd=3.0, pause_gate=api._pause_gate_for_state)
    api.state.job_configs["job_x"] = own
    try:
        cfg = api._config_for_continuation("job_x", None)
        assert cfg.default_model == "claude-sonnet-5-5"
        assert cfg.cost_cap_usd == 3.0
        assert cfg.pause_gate is not None, "a resumed build must still be pausable"
    finally:
        api.state.job_configs.pop("job_x", None)


def test_lifting_the_cap_on_resume_really_lifts_it():
    api.state.job_configs["job_y"] = SwarmConfig(default_model="claude-sonnet-5-5", cost_cap_usd=3.0)
    try:
        cfg = api._config_for_continuation("job_y", {"cost_cap_usd": 6.0, "default_model": "claude-haiku-5-5"})
        assert (cfg.cost_cap_usd, cfg.default_model) == (6.0, "claude-haiku-5-5")
        assert api._config_for_continuation("job_y", {"cost_cap_usd": None}).cost_cap_usd is None
    finally:
        api.state.job_configs.pop("job_y", None)


def test_unknown_build_falls_back_but_stays_pausable():
    cfg = api._config_for_continuation("job_never_seen", None)
    assert cfg.pause_gate is not None
