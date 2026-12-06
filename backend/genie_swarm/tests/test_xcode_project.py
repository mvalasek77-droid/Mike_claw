"""The server writes an Xcode project the person can open.

There's no Xcode here, so these check the project file's syntax with a
small OpenStep-plist parser, that every object it references exists, and
that the targets/settings Xcode needs are present. The real proof is
`xcodebuild` on a Mac."""
from __future__ import annotations

import re
from pathlib import Path

import pytest

from genie_swarm.privacy_manifest import ensure_privacy_manifest
from genie_swarm.xcode_project import ensure_xcode_project, find_layout


# --- minimal OpenStep plist parser -----------------------------------------

_TOKEN = re.compile(r'\s*(?://[^\n]*\n|/\*.*?\*/)?', re.S)


class _P:
    def __init__(self, s: str):
        self.s, self.i = s, 0

    def ws(self):
        while True:
            m = re.compile(r'\s+|//[^\n]*\n|/\*.*?\*/', re.S).match(self.s, self.i)
            if not m or m.end() == self.i:
                return
            self.i = m.end()

    def value(self):
        self.ws()
        c = self.s[self.i]
        if c == "{":
            self.i += 1
            d = {}
            while True:
                self.ws()
                if self.s[self.i] == "}":
                    self.i += 1
                    return d
                k = self.string()
                self.ws()
                assert self.s[self.i] == "=", f"expected = at {self.i}"
                self.i += 1
                d[k] = self.value()
                self.ws()
                assert self.s[self.i] == ";", f"expected ; at {self.i}: {self.s[self.i-40:self.i+10]!r}"
                self.i += 1
        if c == "(":
            self.i += 1
            arr = []
            while True:
                self.ws()
                if self.s[self.i] == ")":
                    self.i += 1
                    return arr
                arr.append(self.value())
                self.ws()
                if self.s[self.i] == ",":
                    self.i += 1
        return self.string()

    def string(self):
        self.ws()
        if self.s[self.i] == '"':
            j, out = self.i + 1, []
            while self.s[j] != '"':
                if self.s[j] == "\\":
                    j += 1
                out.append(self.s[j])
                j += 1
            self.i = j + 1
            return "".join(out)
        m = re.compile(r'[A-Za-z0-9_$./]+').match(self.s, self.i)
        assert m, f"bad token at {self.i}: {self.s[self.i:self.i+20]!r}"
        self.i = m.end()
        return m.group(0)


def parse_pbxproj(text: str) -> dict:
    assert text.startswith("// !$*UTF8*$!")
    p = _P(text)
    root = p.value()
    p.ws()
    assert p.i == len(text), "trailing content after the root object"
    return root


# --- fixtures ----------------------------------------------------------------

def _tip_workspace(tmp: Path, with_tests: bool = True) -> Path:
    (tmp / "Tipper" / "Views").mkdir(parents=True)
    (tmp / "Tipper" / "TipperApp.swift").write_text("import SwiftUI\n\n@main\nstruct TipperApp: App {}\n")
    (tmp / "Tipper" / "Views" / "ContentView.swift").write_text("struct ContentView {}\n")
    if with_tests:
        (tmp / "TipperTests").mkdir()
        (tmp / "TipperTests" / "T.swift").write_text("import XCTest\n")
        (tmp / "TipperUITests").mkdir()
        (tmp / "TipperUITests" / "U.swift").write_text("import XCTest\n")
    (tmp / "docs").mkdir()
    (tmp / "docs" / "plan.json").write_text("{}")
    return tmp


def test_finds_the_app_folder_from_the_main_struct(tmp_path):
    layout = find_layout(_tip_workspace(tmp_path))
    assert layout and layout.app == "Tipper"
    assert layout.unit_tests == "TipperTests" and layout.ui_tests == "TipperUITests"


def test_no_main_struct_means_no_project(tmp_path):
    (tmp_path / "Loose").mkdir()
    (tmp_path / "Loose" / "A.swift").write_text("struct A {}\n")
    assert ensure_xcode_project(tmp_path, "com.x.y") is None


def test_writes_a_well_formed_project_with_every_reference_defined(tmp_path):
    ws = _tip_workspace(tmp_path)
    project = ensure_xcode_project(ws, "com.jane.tipper")
    assert project == ws / "Tipper.xcodeproj"
    plist = parse_pbxproj((project / "project.pbxproj").read_text())

    objects = plist["objects"]
    assert plist["objectVersion"] == "77"
    assert plist["rootObject"] in objects

    ids = set(objects)
    refs = set(re.findall(r"\b[0-9A-F]{24}\b", (project / "project.pbxproj").read_text()))
    assert refs <= ids, f"dangling references: {refs - ids}"

    targets = {o["name"]: o for o in objects.values() if o.get("isa") == "PBXNativeTarget"}
    assert set(targets) == {"Tipper", "TipperTests", "TipperUITests"}
    assert targets["Tipper"]["productType"] == "com.apple.product-type.application"
    for t in targets.values():
        group = objects[t["fileSystemSynchronizedGroups"][0]]
        assert group["isa"] == "PBXFileSystemSynchronizedRootGroup"
        assert (ws / group["path"]).is_dir(), "each target points at a real folder"

    def settings(target: str) -> dict:
        cfg = objects[objects[targets[target]["buildConfigurationList"]]["buildConfigurations"][0]]
        return cfg["buildSettings"]

    app = settings("Tipper")
    assert app["PRODUCT_BUNDLE_IDENTIFIER"] == "com.jane.tipper"
    assert app["GENERATE_INFOPLIST_FILE"] == "YES"
    assert app["CODE_SIGN_STYLE"] == "Automatic"
    assert settings("TipperTests")["TEST_HOST"].endswith("/Tipper")
    assert settings("TipperUITests")["TEST_TARGET_NAME"] == "Tipper"


def test_app_without_tests_gets_just_the_app_target(tmp_path):
    ws = _tip_workspace(tmp_path, with_tests=False)
    plist = parse_pbxproj((ensure_xcode_project(ws, "com.x.tip") / "project.pbxproj").read_text())
    names = [o["name"] for o in plist["objects"].values() if o.get("isa") == "PBXNativeTarget"]
    assert names == ["Tipper"]


def test_existing_project_is_left_alone(tmp_path):
    ws = _tip_workspace(tmp_path)
    (ws / "Mine.xcodeproj").mkdir()
    assert ensure_xcode_project(ws, "com.x.y") is None
    assert not (ws / "Tipper.xcodeproj").exists()


def test_icon_slot_is_created_and_privacy_manifest_lands_inside_the_app(tmp_path):
    ws = _tip_workspace(tmp_path)
    ensure_xcode_project(ws, "com.x.tip")
    assert (ws / "Tipper" / "Assets.xcassets" / "AppIcon.appiconset" / "Contents.json").exists()
    manifest = ensure_privacy_manifest(ws)
    assert manifest == ws / "Tipper" / "PrivacyInfo.xcprivacy", \
        "inside the app folder, so the synchronised group bundles it"


def test_same_inputs_give_the_same_project(tmp_path):
    a = _tip_workspace(tmp_path / "a")
    b = _tip_workspace(tmp_path / "b")
    pa = (ensure_xcode_project(a, "com.x.tip") / "project.pbxproj").read_text()
    pb = (ensure_xcode_project(b, "com.x.tip") / "project.pbxproj").read_text()
    assert pa == pb


def _targets(project: Path) -> dict:
    objs = parse_pbxproj((project / "project.pbxproj").read_text())["objects"]
    return {o["name"]: (oid, o["productType"]) for oid, o in objs.items() if o.get("isa") == "PBXNativeTarget"}


def test_test_targets_appear_when_tests_are_written_after_the_project(tmp_path):
    """The real order in a build: the project is written after the
    Integrator, the test agents add their folders later. The end-of-build
    refresh must add the test targets — without it, `xcodebuild test`
    failed with "Scheme Tipper is not currently configured for the test
    action" (found on a Mac)."""
    ws = _tip_workspace(tmp_path, with_tests=False)
    project = ensure_xcode_project(ws, "com.x.tip")
    assert set(_targets(project)) == {"Tipper"}

    (ws / "TipperTests").mkdir()
    (ws / "TipperTests" / "T.swift").write_text("import XCTest\n")
    (ws / "TipperUITests").mkdir()
    (ws / "TipperUITests" / "U.swift").write_text("import XCTest\n")
    assert ensure_xcode_project(ws, "com.x.tip") == project, "refreshed, not skipped"

    targets = _targets(project)
    assert {n: t for n, (_, t) in targets.items()} == {
        "Tipper": "com.apple.product-type.application",
        "TipperTests": "com.apple.product-type.bundle.unit-test",
        "TipperUITests": "com.apple.product-type.bundle.ui-testing",
    }


def test_shared_scheme_tests_every_test_target(tmp_path):
    import xml.etree.ElementTree as ET

    ws = _tip_workspace(tmp_path)
    project = ensure_xcode_project(ws, "com.x.tip")
    scheme = project / "xcshareddata" / "xcschemes" / "Tipper.xcscheme"
    root = ET.parse(scheme).getroot()
    ids = {name: oid for name, (oid, _) in _targets(project).items()}

    testables = root.findall("./TestAction/Testables/TestableReference/BuildableReference")
    assert {r.get("BlueprintName") for r in testables} == {"TipperTests", "TipperUITests"}
    for r in root.iter("BuildableReference"):
        assert r.get("BlueprintIdentifier") == ids[r.get("BlueprintName")], "scheme points at the real targets"
        assert r.get("ReferencedContainer") == "container:Tipper.xcodeproj"
    launch = root.find("./LaunchAction/BuildableProductRunnable/BuildableReference")
    assert launch.get("BuildableName") == "Tipper.app"


def test_a_project_codegenie_did_not_write_is_never_rewritten(tmp_path):
    ws = _tip_workspace(tmp_path)
    mine = ws / "Tipper.xcodeproj"
    mine.mkdir()
    (mine / "project.pbxproj").write_text("hand-made")
    assert ensure_xcode_project(ws, "com.x.tip") is None
    assert (mine / "project.pbxproj").read_text() == "hand-made"


def test_debug_dylib_is_off_so_hosted_unit_tests_can_run(tmp_path):
    """With Xcode's debug-dylib layout on, the test runner killed the app
    before any test ran (found on a Mac; turning it off made all unit
    tests pass). Off at project level, in both configurations, and no
    target turns it back on."""
    ws = _tip_workspace(tmp_path)
    objs = parse_pbxproj((ensure_xcode_project(ws, "com.x.tip") / "project.pbxproj").read_text())["objects"]
    project = next(o for o in objs.values() if o.get("isa") == "PBXProject")
    configs = [objs[c] for c in objs[project["buildConfigurationList"]]["buildConfigurations"]]
    assert {c["name"] for c in configs} == {"Debug", "Release"}
    assert all(c["buildSettings"].get("ENABLE_DEBUG_DYLIB") == "NO" for c in configs)
    for o in objs.values():
        if o.get("isa") == "XCBuildConfiguration" and o not in configs:
            assert o["buildSettings"].get("ENABLE_DEBUG_DYLIB", "NO") == "NO", "a target re-enabled it"
