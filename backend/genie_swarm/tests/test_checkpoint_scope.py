"""Checkpoints copy the app, never CodeGenie's own bookkeeping.

The bug: each checkpoint copied the whole workspace, including earlier
checkpoints under .codegenie/, so snapshots nested inside each other and
storage roughly doubled at every checkpoint."""
from __future__ import annotations

from pathlib import Path

from genie_swarm.models import AppSpec, BuildJob
from genie_swarm.session import Session, is_internal


def test_checkpoints_do_not_nest_and_skip_internal_files(tmp_path: Path):
    s = Session.open(BuildJob(spec=AppSpec(title="T", prompt="p")), tmp_path)
    (s.workspace / "App").mkdir(parents=True)
    (s.workspace / "App" / "A.swift").write_text("struct A {}\n")
    for label in ("after-architect", "after-build-layer", "after-integrator", "after-tests"):
        cp = s.checkpoint(label)
        assert set(cp.files_snapshot) == {"App/A.swift"}, f"{label}: {sorted(cp.files_snapshot)}"

    nested = [p for p in (s.workspace / ".codegenie" / "snapshots").rglob("*")
              if p.is_file() and ".codegenie" in p.relative_to(s.workspace / ".codegenie").parts]
    assert not nested, f"snapshots nested: {nested[:3]}"


def test_is_internal():
    assert is_internal(Path(".codegenie/snapshots/x/a.swift"))
    assert is_internal(Path(".genie-session.json"))
    assert is_internal(Path("App/.git/HEAD"))
    assert not is_internal(Path("App/A.swift"))
    assert not is_internal(Path("docs/plan.json"))
