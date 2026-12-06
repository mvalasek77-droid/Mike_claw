"""Saving a checkpoint must never destroy the ones the build made.

The bug: POST /snapshot built a *blank* session and saved it over the
real one, which also pruned every other checkpoint's files — so one tap
of "Save checkpoint" wiped the build's checkpoints and conversation, and
Resume, Fork and Roll back had nothing left."""
from __future__ import annotations

from pathlib import Path

import pytest
from fastapi import HTTPException

from genie_swarm import api
from genie_swarm.models import AppSpec, BuildJob
from genie_swarm.session import LIVE_SESSIONS, Session


@pytest.fixture
def built(tmp_path, monkeypatch):
    import dataclasses
    monkeypatch.setattr(api.state, "config", dataclasses.replace(api.state.config, workspace_root=tmp_path))
    job = BuildJob(spec=AppSpec(title="T", prompt="p"))
    s = Session.open(job, tmp_path)
    (s.workspace / "App").mkdir()
    (s.workspace / "App" / "A.swift").write_text("struct A {}\n")
    s.checkpoint("after-architect")
    s.checkpoint("after-integrator")
    s.save()
    api.state.jobs[job.id] = job
    yield job, s
    api.state.jobs.pop(job.id, None)
    LIVE_SESSIONS.pop(job.id, None)


async def _labels(job_id: str) -> list[str]:
    return [x["label"] for x in (await api.list_snapshots(job_id))["snapshots"]]


@pytest.mark.asyncio
async def test_manual_checkpoint_keeps_the_builds_checkpoints(built):
    job, _ = built
    await api.take_snapshot(job.id, {"label": "mine"})
    assert await _labels(job.id) == ["after-architect", "after-integrator", "mine"]
    reloaded = Session.load(api.state.config.workspace_root, job.id)
    assert reloaded.checkpoints[0].files_snapshot, "earlier checkpoint files still on disk"


@pytest.mark.asyncio
async def test_checkpoint_saved_during_a_build_survives_the_builds_next_save(built):
    job, live = built
    LIVE_SESSIONS[job.id] = live          # the build is running
    await api.take_snapshot(job.id, {"label": "mine"})
    live.checkpoint("after-tests")        # the build carries on...
    live.save()                           # ...and saves its session
    assert "mine" in [c.label for c in Session.load(api.state.config.workspace_root, job.id).checkpoints]


@pytest.mark.asyncio
async def test_rolling_back_a_running_build_is_refused(built):
    job, live = built
    LIVE_SESSIONS[job.id] = live
    with pytest.raises(HTTPException) as e:
        await api.restore_snapshot(job.id, {"label": "after-architect"})
    assert e.value.status_code == 409
