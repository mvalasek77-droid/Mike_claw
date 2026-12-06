"""Write the Xcode project for a generated app.

The agents write Swift source; nothing used to write a project file, so
a finished build was a folder of loose files that Xcode couldn't open —
the person was stuck at "Open it in Xcode", the second step of the
submission guide. The server runs Linux (no Xcode, no xcodegen), and a
hand-written project from a language model is fragile, so the server
writes one itself, deterministically.

It uses Xcode 16's folder-synchronised groups (objectVersion 77): each
target points at a folder, and Xcode includes every file in it. Nothing
lists individual files, so nothing can drift out of step with what the
agents wrote.

Layout the agents are asked to follow (see LAYOUT_NOTE):
    <App>/            app sources, including the @main App struct
    <App>Tests/       unit tests (optional)
    <App>UITests/     UI tests (optional)
"""
from __future__ import annotations

import hashlib
import json
import re
from dataclasses import dataclass
from pathlib import Path

LAYOUT_NOTE = (
    "Project layout (required): put every app source file, including the "
    "@main App struct, under a top-level folder named after the app with no "
    "spaces (e.g. Tipper/). Put unit tests in <AppName>Tests/ and UI tests in "
    "<AppName>UITests/. Do not create an .xcodeproj, project.yml or "
    "Package.swift — the build server writes the Xcode project from these "
    "folders. Don't write Info.plist either; it's generated."
)

DEPLOYMENT_TARGET = "17.0"
_MAIN_RE = re.compile(r"^\s*@main\b", re.MULTILINE)


@dataclass(frozen=True)
class AppLayout:
    app: str                 # folder (and target/product) name
    unit_tests: str | None   # folder name, if present
    ui_tests: str | None


def find_layout(workspace: Path) -> AppLayout | None:
    """Find the app folder: the top-level folder holding the @main file."""
    app = None
    for swift in sorted(workspace.rglob("*.swift")):
        rel = swift.relative_to(workspace)
        if len(rel.parts) < 2 or rel.parts[0].startswith("."):
            continue
        top = rel.parts[0]
        if top.endswith("Tests"):
            continue
        try:
            if _MAIN_RE.search(swift.read_text(encoding="utf-8", errors="replace")):
                app = top
                break
        except OSError:
            continue
    if app is None:
        return None

    def has_swift(folder: str) -> bool:
        d = workspace / folder
        return d.is_dir() and any(d.rglob("*.swift"))

    return AppLayout(
        app=app,
        unit_tests=f"{app}Tests" if has_swift(f"{app}Tests") else None,
        ui_tests=f"{app}UITests" if has_swift(f"{app}UITests") else None,
    )


def existing_project(workspace: Path) -> Path | None:
    for pattern in ("*.xcodeproj", "*/*.xcodeproj", "*.xcworkspace"):
        found = sorted(workspace.glob(pattern))
        if found:
            return found[0]
    return None


# Dropped inside projects CodeGenie writes. Only those are ever rewritten;
# a project an agent or the person made is left alone.
GENERATED_MARKER = ".codegenie-generated"


def ensure_xcode_project(workspace: Path, bundle_id: str) -> Path | None:
    """Write — or bring up to date — `<App>.xcodeproj` and its scheme.

    Called after the Integrator and again when the build finishes. The
    second call matters: the test folders are written by the test agents,
    which run after the first call, so a project written only then had
    no test targets and `xcodebuild test` / ⌘U failed with "not
    configured for the test action".

    Returns the project, or None when there's a project CodeGenie didn't
    write, or no @main app folder to build one around."""
    found = existing_project(workspace)
    if found is not None and not (found / GENERATED_MARKER).exists():
        return None
    layout = find_layout(workspace)
    if layout is None:
        return None
    _ensure_asset_catalog(workspace / layout.app)
    project = workspace / f"{layout.app}.xcodeproj"
    project.mkdir(parents=True, exist_ok=True)
    (project / "project.pbxproj").write_text(render_pbxproj(layout, bundle_id), encoding="utf-8")
    (project / GENERATED_MARKER).write_text("Written by CodeGenie. Delete this file to stop it being rewritten.\n")
    schemes = project / "xcshareddata" / "xcschemes"
    schemes.mkdir(parents=True, exist_ok=True)
    (schemes / f"{layout.app}.xcscheme").write_text(render_scheme(layout), encoding="utf-8")
    return project


def _ids(app: str):
    def oid(key: str) -> str:
        return hashlib.sha1(f"{app}:{key}".encode()).hexdigest()[:24].upper()
    return oid


def render_scheme(layout: AppLayout) -> str:
    """A shared scheme: build and run the app; test with every test target.

    Without an explicit scheme, Xcode's automatic one has no Test action
    for this project, so testing from the command line or ⌘U failed."""
    app = layout.app
    oid = _ids(app)
    container = f"container:{app}.xcodeproj"

    def ref(kind: str, name: str, product: str) -> str:
        return (f'<BuildableReference BuildableIdentifier = "primary" BlueprintIdentifier = "{oid(kind + ":target")}" '
                f'BuildableName = "{product}" BlueprintName = "{name}" ReferencedContainer = "{container}"/>')

    app_ref = ref("app", app, f"{app}.app")
    testables = ""
    for kind, folder in (("unit", layout.unit_tests), ("ui", layout.ui_tests)):
        if folder:
            testables += (f'         <TestableReference skipped = "NO" parallelizable = "YES">\n'
                          f'            {ref(kind, folder, folder + ".xctest")}\n'
                          f'         </TestableReference>\n')
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<Scheme LastUpgradeVersion = "1600" version = "1.7">
   <BuildAction parallelizeBuildables = "YES" buildImplicitDependencies = "YES">
      <BuildActionEntries>
         <BuildActionEntry buildForTesting = "YES" buildForRunning = "YES" buildForProfiling = "YES" buildForArchiving = "YES" buildForAnalyzing = "YES">
            {app_ref}
         </BuildActionEntry>
      </BuildActionEntries>
   </BuildAction>
   <TestAction buildConfiguration = "Debug" selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" shouldUseLaunchSchemeArgsEnv = "YES">
      <Testables>
{testables}      </Testables>
   </TestAction>
   <LaunchAction buildConfiguration = "Debug" selectedDebuggerIdentifier = "Xcode.DebuggerFoundation.Debugger.LLDB" selectedLauncherIdentifier = "Xcode.DebuggerFoundation.Launcher.LLDB" launchStyle = "0" useCustomWorkingDirectory = "NO" ignoresPersistentStateOnLaunch = "NO" debugDocumentVersioning = "YES" debugServiceExtension = "internal" allowLocationSimulation = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {app_ref}
      </BuildableProductRunnable>
   </LaunchAction>
   <ProfileAction buildConfiguration = "Release" shouldUseLaunchSchemeArgsEnv = "YES" savedToolIdentifier = "" useCustomWorkingDirectory = "NO" debugDocumentVersioning = "YES">
      <BuildableProductRunnable runnableDebuggingMode = "0">
         {app_ref}
      </BuildableProductRunnable>
   </ProfileAction>
   <AnalyzeAction buildConfiguration = "Debug">
   </AnalyzeAction>
   <ArchiveAction buildConfiguration = "Release" revealArchiveInOrganizer = "YES">
   </ArchiveAction>
</Scheme>
"""


def _ensure_asset_catalog(app_dir: Path) -> None:
    """Xcode's standard empty catalog: an AppIcon slot (Apple rejects an
    upload with no icon — this is where the person drops theirs) and an
    accent colour."""
    catalog = app_dir / "Assets.xcassets"
    if catalog.exists():
        return
    info = {"info": {"author": "xcode", "version": 1}}
    (catalog / "AppIcon.appiconset").mkdir(parents=True)
    (catalog / "AccentColor.colorset").mkdir()
    (catalog / "Contents.json").write_text(json.dumps(info, indent=2))
    (catalog / "AppIcon.appiconset" / "Contents.json").write_text(json.dumps({
        "images": [{"idiom": "universal", "platform": "ios", "size": "1024x1024"}], **info}, indent=2))
    (catalog / "AccentColor.colorset" / "Contents.json").write_text(json.dumps({
        "colors": [{"idiom": "universal"}], **info}, indent=2))


# ---------------------------------------------------------------------------
# pbxproj rendering
# ---------------------------------------------------------------------------

_BARE = re.compile(r"^[A-Za-z0-9_$./]+$")


def _q(value: str) -> str:
    """Quote an OpenStep plist string when it isn't a bare token."""
    if _BARE.match(value) and not value.startswith("$("):
        return value
    return '"' + value.replace("\\", "\\\\").replace('"', '\\"') + '"'


def _settings(d: dict[str, object]) -> str:
    lines = []
    for k in sorted(d):
        v = d[k]
        if isinstance(v, list):
            items = "".join(f"\t\t\t\t\t{_q(str(x))},\n" for x in v)
            lines.append(f"\t\t\t\t{k} = (\n{items}\t\t\t\t);")
        else:
            lines.append(f"\t\t\t\t{k} = {_q(str(v))};")
    return "\n".join(lines)


def render_pbxproj(layout: AppLayout, bundle_id: str) -> str:
    app = layout.app
    oid = _ids(app)  # same IDs the scheme refers to

    targets = [("app", app, "com.apple.product-type.application", f"{app}.app", "wrapper.application")]
    if layout.unit_tests:
        targets.append(("unit", layout.unit_tests, "com.apple.product-type.bundle.unit-test",
                        f"{layout.unit_tests}.xctest", "wrapper.cfbundle"))
    if layout.ui_tests:
        targets.append(("ui", layout.ui_tests, "com.apple.product-type.bundle.ui-testing",
                        f"{layout.ui_tests}.xctest", "wrapper.cfbundle"))

    common_target = {
        "CODE_SIGN_STYLE": "Automatic",
        "CURRENT_PROJECT_VERSION": "1",
        "GENERATE_INFOPLIST_FILE": "YES",
        "IPHONEOS_DEPLOYMENT_TARGET": DEPLOYMENT_TARGET,
        "MARKETING_VERSION": "1.0",
        "PRODUCT_NAME": "$(TARGET_NAME)",
        "SWIFT_EMIT_LOC_STRINGS": "NO",
        "SWIFT_VERSION": "5.0",
        "TARGETED_DEVICE_FAMILY": "1,2",
    }
    per_target = {
        "app": {
            **common_target,
            "ASSETCATALOG_COMPILER_APPICON_NAME": "AppIcon",
            "ASSETCATALOG_COMPILER_GLOBAL_ACCENT_COLOR_NAME": "AccentColor",
            "ENABLE_PREVIEWS": "YES",
            "INFOPLIST_KEY_UIApplicationSceneManifest_Generation": "YES",
            "INFOPLIST_KEY_UIApplicationSupportsIndirectInputEvents": "YES",
            "INFOPLIST_KEY_UILaunchScreen_Generation": "YES",
            "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPad":
                "UIInterfaceOrientationPortrait UIInterfaceOrientationPortraitUpsideDown "
                "UIInterfaceOrientationLandscapeLeft UIInterfaceOrientationLandscapeRight",
            "INFOPLIST_KEY_UISupportedInterfaceOrientations_iPhone":
                "UIInterfaceOrientationPortrait UIInterfaceOrientationLandscapeLeft "
                "UIInterfaceOrientationLandscapeRight",
            "LD_RUNPATH_SEARCH_PATHS": ["$(inherited)", "@executable_path/Frameworks"],
            "PRODUCT_BUNDLE_IDENTIFIER": bundle_id,
        },
        "unit": {
            **common_target,
            "BUNDLE_LOADER": "$(TEST_HOST)",
            "PRODUCT_BUNDLE_IDENTIFIER": f"{bundle_id}.tests",
            "TEST_HOST": f"$(BUILT_PRODUCTS_DIR)/{app}.app/$(BUNDLE_EXECUTABLE_FOLDER_PATH)/{app}",
        },
        "ui": {
            **common_target,
            "PRODUCT_BUNDLE_IDENTIFIER": f"{bundle_id}.uitests",
            "TEST_TARGET_NAME": app,
        },
    }
    project_common = {
        # Xcode 16's debug-dylib layout puts the app's code in
        # <App>.debug.dylib behind a stub executable; a hosted unit-test
        # bundle loaded through BUNDLE_LOADER can't survive it, and the
        # runner kills the app before any test runs ("Early unexpected
        # exit … signal kill"). Proven on a Mac: with this off, all unit
        # tests run and pass. Previews still work, just without the dylib.
        "ENABLE_DEBUG_DYLIB": "NO",
        "ALWAYS_SEARCH_USER_PATHS": "NO",
        "CLANG_ENABLE_MODULES": "YES",
        "CLANG_ENABLE_OBJC_ARC": "YES",
        "ENABLE_STRICT_OBJC_MSGSEND": "YES",
        "ENABLE_USER_SCRIPT_SANDBOXING": "YES",
        "GCC_C_LANGUAGE_STANDARD": "gnu17",
        "IPHONEOS_DEPLOYMENT_TARGET": DEPLOYMENT_TARGET,
        "LOCALIZATION_PREFERS_STRING_CATALOGS": "YES",
        "SDKROOT": "iphoneos",
    }
    project_debug = {**project_common, "DEBUG_INFORMATION_FORMAT": "dwarf", "ENABLE_TESTABILITY": "YES",
                     "GCC_OPTIMIZATION_LEVEL": "0", "ONLY_ACTIVE_ARCH": "YES",
                     "SWIFT_ACTIVE_COMPILATION_CONDITIONS": "DEBUG $(inherited)",
                     "SWIFT_OPTIMIZATION_LEVEL": "-Onone"}
    project_release = {**project_common, "DEBUG_INFORMATION_FORMAT": "dwarf-with-dsym",
                       "SWIFT_COMPILATION_MODE": "wholemodule", "VALIDATE_PRODUCT": "YES"}

    o: list[str] = []
    o.append("// !$*UTF8*$!\n{\n\tarchiveVersion = 1;\n\tclasses = {\n\t};\n\tobjectVersion = 77;\n\tobjects = {\n")

    # Test targets depend on the app.
    o.append("/* Begin PBXContainerItemProxy section */\n")
    for kind, name, *_ in targets[1:]:
        o.append(f"\t\t{oid(kind + ':proxy')} = {{\n\t\t\tisa = PBXContainerItemProxy;\n"
                 f"\t\t\tcontainerPortal = {oid('project')};\n\t\t\tproxyType = 1;\n"
                 f"\t\t\tremoteGlobalIDString = {oid('app:target')};\n\t\t\tremoteInfo = {_q(app)};\n\t\t}};\n")
    o.append("/* End PBXContainerItemProxy section */\n\n")

    o.append("/* Begin PBXFileReference section */\n")
    for kind, name, _ptype, product, ftype in targets:
        o.append(f"\t\t{oid(kind + ':product')} = {{isa = PBXFileReference; explicitFileType = {ftype}; "
                 f"includeInIndex = 0; path = {_q(product)}; sourceTree = BUILT_PRODUCTS_DIR; }};\n")
    o.append("/* End PBXFileReference section */\n\n")

    o.append("/* Begin PBXFileSystemSynchronizedRootGroup section */\n")
    for kind, name, *_ in targets:
        o.append(f"\t\t{oid(kind + ':group')} = {{\n\t\t\tisa = PBXFileSystemSynchronizedRootGroup;\n"
                 f"\t\t\tpath = {_q(name)};\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n")
    o.append("/* End PBXFileSystemSynchronizedRootGroup section */\n\n")

    o.append("/* Begin PBXFrameworksBuildPhase section */\n")
    for kind, *_ in targets:
        o.append(f"\t\t{oid(kind + ':frameworks')} = {{\n\t\t\tisa = PBXFrameworksBuildPhase;\n"
                 f"\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n"
                 f"\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n")
    o.append("/* End PBXFrameworksBuildPhase section */\n\n")

    o.append("/* Begin PBXGroup section */\n")
    children = "".join(f"\t\t\t\t{oid(k + ':group')},\n" for k, *_ in targets)
    o.append(f"\t\t{oid('main')} = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n{children}"
             f"\t\t\t\t{oid('products')},\n\t\t\t);\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n")
    products = "".join(f"\t\t\t\t{oid(k + ':product')},\n" for k, *_ in targets)
    o.append(f"\t\t{oid('products')} = {{\n\t\t\tisa = PBXGroup;\n\t\t\tchildren = (\n{products}"
             f"\t\t\t);\n\t\t\tname = Products;\n\t\t\tsourceTree = \"<group>\";\n\t\t}};\n")
    o.append("/* End PBXGroup section */\n\n")

    o.append("/* Begin PBXNativeTarget section */\n")
    for kind, name, ptype, *_ in targets:
        deps = f"\t\t\t\t{oid(kind + ':dep')},\n" if kind != "app" else ""
        o.append(f"\t\t{oid(kind + ':target')} = {{\n\t\t\tisa = PBXNativeTarget;\n"
                 f"\t\t\tbuildConfigurationList = {oid(kind + ':configs')};\n"
                 f"\t\t\tbuildPhases = (\n\t\t\t\t{oid(kind + ':sources')},\n"
                 f"\t\t\t\t{oid(kind + ':frameworks')},\n\t\t\t\t{oid(kind + ':resources')},\n\t\t\t);\n"
                 f"\t\t\tbuildRules = (\n\t\t\t);\n\t\t\tdependencies = (\n{deps}\t\t\t);\n"
                 f"\t\t\tfileSystemSynchronizedGroups = (\n\t\t\t\t{oid(kind + ':group')},\n\t\t\t);\n"
                 f"\t\t\tname = {_q(name)};\n\t\t\tpackageProductDependencies = (\n\t\t\t);\n"
                 f"\t\t\tproductName = {_q(name)};\n\t\t\tproductReference = {oid(kind + ':product')};\n"
                 f"\t\t\tproductType = \"{ptype}\";\n\t\t}};\n")
    o.append("/* End PBXNativeTarget section */\n\n")

    o.append("/* Begin PBXProject section */\n")
    attrs = "".join(
        f"\t\t\t\t\t{oid(k + ':target')} = {{\n\t\t\t\t\t\tCreatedOnToolsVersion = 16.0;\n"
        + (f"\t\t\t\t\t\tTestTargetID = {oid('app:target')};\n" if k != "app" else "")
        + "\t\t\t\t\t};\n"
        for k, *_ in targets)
    tlist = "".join(f"\t\t\t\t{oid(k + ':target')},\n" for k, *_ in targets)
    o.append(f"\t\t{oid('project')} = {{\n\t\t\tisa = PBXProject;\n\t\t\tattributes = {{\n"
             f"\t\t\t\tBuildIndependentTargetsInParallel = 1;\n\t\t\t\tLastSwiftUpdateCheck = 1600;\n"
             f"\t\t\t\tLastUpgradeCheck = 1600;\n\t\t\t\tTargetAttributes = {{\n{attrs}\t\t\t\t}};\n\t\t\t}};\n"
             f"\t\t\tbuildConfigurationList = {oid('project:configs')};\n\t\t\tdevelopmentRegion = en;\n"
             f"\t\t\thasScannedForEncodings = 0;\n\t\t\tknownRegions = (\n\t\t\t\ten,\n\t\t\t\tBase,\n\t\t\t);\n"
             f"\t\t\tmainGroup = {oid('main')};\n\t\t\tminimizedProjectReferenceProxies = 1;\n"
             f"\t\t\tpreferredProjectObjectVersion = 77;\n\t\t\tproductRefGroup = {oid('products')};\n"
             f"\t\t\tprojectDirPath = \"\";\n\t\t\tprojectRoot = \"\";\n\t\t\ttargets = (\n{tlist}\t\t\t);\n\t\t}};\n")
    o.append("/* End PBXProject section */\n\n")

    for section, phase in (("PBXResourcesBuildPhase", "resources"), ("PBXSourcesBuildPhase", "sources")):
        o.append(f"/* Begin {section} section */\n")
        for kind, *_ in targets:
            o.append(f"\t\t{oid(kind + ':' + phase)} = {{\n\t\t\tisa = {section};\n"
                     f"\t\t\tbuildActionMask = 2147483647;\n\t\t\tfiles = (\n\t\t\t);\n"
                     f"\t\t\trunOnlyForDeploymentPostprocessing = 0;\n\t\t}};\n")
        o.append(f"/* End {section} section */\n\n")

    o.append("/* Begin PBXTargetDependency section */\n")
    for kind, *_ in targets[1:]:
        o.append(f"\t\t{oid(kind + ':dep')} = {{\n\t\t\tisa = PBXTargetDependency;\n"
                 f"\t\t\ttarget = {oid('app:target')};\n\t\t\ttargetProxy = {oid(kind + ':proxy')};\n\t\t}};\n")
    o.append("/* End PBXTargetDependency section */\n\n")

    o.append("/* Begin XCBuildConfiguration section */\n")
    configs = [("project", "Debug", project_debug), ("project", "Release", project_release)]
    for kind, *_ in targets:
        configs += [(kind, "Debug", per_target[kind]), (kind, "Release", per_target[kind])]
    for owner, name, settings in configs:
        o.append(f"\t\t{oid(owner + ':' + name)} = {{\n\t\t\tisa = XCBuildConfiguration;\n"
                 f"\t\t\tbuildSettings = {{\n{_settings(settings)}\n\t\t\t}};\n\t\t\tname = {name};\n\t\t}};\n")
    o.append("/* End XCBuildConfiguration section */\n\n")

    o.append("/* Begin XCConfigurationList section */\n")
    for owner in ["project"] + [k for k, *_ in targets]:
        o.append(f"\t\t{oid(owner + ':configs')} = {{\n\t\t\tisa = XCConfigurationList;\n"
                 f"\t\t\tbuildConfigurations = (\n\t\t\t\t{oid(owner + ':Debug')},\n"
                 f"\t\t\t\t{oid(owner + ':Release')},\n\t\t\t);\n"
                 f"\t\t\tdefaultConfigurationIsVisible = 0;\n\t\t\tdefaultConfigurationName = Release;\n\t\t}};\n")
    o.append("/* End XCConfigurationList section */\n")

    o.append(f"\t}};\n\trootObject = {oid('project')};\n}}\n")
    return "".join(o)
