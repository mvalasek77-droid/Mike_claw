"""Stand-in for the AI provider, for an end-to-end run without credit.

Answers each agent the way a real model would — tool calls that write a
real tip-calculator app, then a closing message — and records what the
server sent it, so the run can check what each agent was told and given.
"""
from __future__ import annotations

import asyncio
import json
import re

import anthropic
import httpx2 as httpx

from genie_swarm import provider_errors
from genie_swarm.llm import LLMClient, LLMResponse
from genie_swarm.models import ToolCall

PLAN = json.dumps({
    "app": "Tipper",
    "screens": ["ContentView"],
    "models": ["TipCalculator"],
    "files": ["Tipper/Models/TipCalculator.swift", "Tipper/Views/ContentView.swift",
              "Tipper/TipperApp.swift", "TipperTests/TipCalculatorTests.swift",
              "TipperUITests/TipperUITests.swift"],
}, indent=2)

CALCULATOR = '''import Foundation

/// Splits a bill, with tip, between a number of people.
struct TipCalculator: Equatable {
    var bill: Decimal
    var tipPercent: Int
    var people: Int

    static let presetPercents = [10, 15, 18, 20, 25]

    /// Nil when the inputs can't be split (no bill, nobody to split with).
    var isValid: Bool { bill > 0 && people > 0 && (0...100).contains(tipPercent) }

    var tip: Decimal { isValid ? rounded(bill * Decimal(tipPercent) / 100) : 0 }
    var total: Decimal { isValid ? bill + tip : 0 }

    /// Each person's share, rounded up to the cent so the total is covered.
    var perPerson: Decimal {
        guard isValid else { return 0 }
        var share = total / Decimal(people)
        var result = Decimal()
        NSDecimalRound(&result, &share, 2, .up)
        return result
    }

    private func rounded(_ value: Decimal) -> Decimal {
        var v = value, out = Decimal()
        NSDecimalRound(&out, &v, 2, .plain)
        return out
    }
}
'''

CONTENT_VIEW = '''import SwiftUI

struct ContentView: View {
    @State private var billText = ""
    @State private var tipPercent = 18
    @State private var people = 1

    private var calculator: TipCalculator {
        TipCalculator(bill: Decimal(string: billText) ?? 0, tipPercent: tipPercent, people: people)
    }

    var body: some View {
        NavigationStack {
            Form {
                Section("Bill") {
                    TextField("Amount", text: $billText)
                        .keyboardType(.decimalPad)
                        .accessibilityIdentifier("billField")
                }
                Section("Tip") {
                    Picker("Tip", selection: $tipPercent) {
                        ForEach(TipCalculator.presetPercents, id: \\.self) { Text("\\($0)%") }
                    }
                    .pickerStyle(.segmented)
                }
                Section("Split") {
                    Stepper("\\(people) \\(people == 1 ? "person" : "people")", value: $people, in: 1...50)
                }
                Section("Each person pays") {
                    Text(calculator.perPerson, format: .currency(code: Locale.current.currency?.identifier ?? "USD"))
                        .font(.largeTitle.bold())
                        .accessibilityIdentifier("perPerson")
                    if !calculator.isValid {
                        Text("Enter the bill to see each share.").foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Tipper")
        }
    }
}
'''

APP = '''import SwiftUI

@main
struct TipperApp: App {
    var body: some Scene {
        WindowGroup { ContentView() }
    }
}
'''

UNIT_TESTS = '''import XCTest
@testable import Tipper

final class TipCalculatorTests: XCTestCase {
    func testEighteenPercentOnFiftySplitTwo() {
        let c = TipCalculator(bill: 50, tipPercent: 18, people: 2)
        XCTAssertEqual(c.tip, 9)
        XCTAssertEqual(c.total, 59)
        XCTAssertEqual(c.perPerson, 29.5)
    }
    func testSharesRoundUpToCoverTheTotal() {
        XCTAssertEqual(TipCalculator(bill: 10, tipPercent: 0, people: 3).perPerson, Decimal(string: "3.34"))
    }
    func testInvalidInputsGiveZero() {
        XCTAssertEqual(TipCalculator(bill: 0, tipPercent: 18, people: 2).perPerson, 0)
        XCTAssertEqual(TipCalculator(bill: 20, tipPercent: 18, people: 0).perPerson, 0)
    }
}
'''

UI_TESTS = '''import XCTest

final class TipperUITests: XCTestCase {
    func testEnteringABillShowsAShare() {
        let app = XCUIApplication()
        app.launch()
        let field = app.textFields["billField"]
        field.tap()
        field.typeText("40")
        XCTAssertTrue(app.staticTexts["perPerson"].exists)
    }
}
'''

WRITES = {
    "Architect":      [("docs/plan.json", PLAN)],
    "Coder":          [("Tipper/Models/TipCalculator.swift", CALCULATOR)],
    "Designer":       [("Tipper/Views/ContentView.swift", CONTENT_VIEW)],
    "Integrator":     [("Tipper/TipperApp.swift", APP)],
    "Unit Tester":    [("TipperTests/TipCalculatorTests.swift", UNIT_TESTS)],
    "UI Tester":      [("TipperUITests/TipperUITests.swift", UI_TESTS)],
}

CLOSING = {
    "Unit Tester": "Wrote 3 XCTest cases for TipCalculator. The tests were written but not run — "
                   "they run in Xcode on your Mac (Product > Test).",
    "Code Reviewer": '[]',
    "Security Auditor": "No hard-coded secrets, no network use, no sensitive data. Nothing blocking.",
}


def _low_credit_error() -> Exception:
    """Exactly what Anthropic sent in production (job_a8f4c56edb60)."""
    req = httpx.Request("POST", "https://api.anthropic.com/v1/messages")
    resp = httpx.Response(400, request=req, json={"type": "error", "error": {
        "type": "invalid_request_error",
        "message": "Your credit balance is too low to access the Anthropic API. "
                   "Please go to Plans & Billing to upgrade or purchase credits."}})
    sdk_exc = anthropic.AsyncAnthropic(api_key="x")._make_status_error_from_response(resp)
    return provider_errors.from_exception(sdk_exc, provider_errors.ANTHROPIC)


class TipAppLLM(LLMClient):
    def __init__(self, delay_s: float = 0.6) -> None:
        self.delay_s = delay_s
        self.out_of_credit = False   # flip to simulate an empty account
        self.calls: list[dict] = []  # what the server sent, per call

    @staticmethod
    def _role(system: str) -> str:
        m = re.search(r"You are the \*\*([^*]+)\*\*", system)
        if m:
            return m.group(1)
        return "Coach" if "App Store Connect" in system or "coach" in system.lower() else "?"

    async def complete(self, **kw) -> LLMResponse:
        role = self._role(kw["system"])
        tools = sorted(t.get("name", "") for t in kw.get("tools") or [])
        self.calls.append({"role": role, "model": kw["model"], "tools": tools,
                           "no_toolchain_note": "there is no xcode" in kw["system"].lower()})
        await asyncio.sleep(self.delay_s)
        if self.out_of_credit:
            raise _low_credit_error()
        usage = {"input_tokens": 2400, "output_tokens": 700}
        if role == "Coach":
            return LLMResponse(text="Open App Store Connect, choose Apps, then the blue + to create your app's record.",
                               tool_calls=[], stop_reason="end_turn", usage=usage)
        # Agents receive the whole build's conversation so far. Only this
        # agent's own turn counts: messages after its task (the last user
        # message).
        msgs = kw["messages"]
        last_user = max((i for i, m in enumerate(msgs) if m.role == "user"), default=-1)
        already_wrote = any(m.role == "tool" for m in msgs[last_user + 1:])
        writes = WRITES.get(role)
        if writes and not already_wrote:
            return LLMResponse(text="", stop_reason="tool_use", usage=usage, tool_calls=[
                ToolCall(name="write_file", arguments={"path": p, "body": b}) for p, b in writes])
        return LLMResponse(text=CLOSING.get(role, f"{role} done."), tool_calls=[],
                           stop_reason="end_turn", usage=usage)
