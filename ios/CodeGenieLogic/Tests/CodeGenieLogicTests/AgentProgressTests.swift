import XCTest
@testable import CodeGenieLogic

final class AgentProgressTests: XCTestCase {

    func testStartsAtFivePercentWithNothingRunning() {
        let p = AgentProgress()
        XCTAssertEqual(p.fraction, 0.05, accuracy: 0.0001)
        XCTAssertNil(p.statusLine)
        XCTAssertNil(p.currentSince)
        XCTAssertEqual(p.countLine, "Agent 1 of 8")
    }

    func testTheBarMovesWhileTheFirstAgentIsStillWorkingOnlyWhenItFinishes() {
        var p = AgentProgress()
        p.agentStarted("🏗️ Architect")
        XCTAssertEqual(p.fraction, 0.05, accuracy: 0.0001, "starting isn't progress")
        XCTAssertEqual(p.statusLine, "🏗️ Architect is working")
        p.agentFinished("🏗️ Architect")
        XCTAssertEqual(p.fraction, 0.05 + 0.90 / 8, accuracy: 0.0001)
        XCTAssertNil(p.statusLine)
    }

    func testParallelAgentsAreNamedTogether() {
        var p = AgentProgress()
        p.agentStarted("💻 Coder")
        p.agentStarted("🎨 Designer")
        XCTAssertEqual(p.statusLine, "💻 Coder and 🎨 Designer are working")
    }

    func testAllEightFinishedIsNinetyFivePercentNeverMore() {
        var p = AgentProgress()
        for i in 0..<10 {  // eight standard + two custom agents
            p.agentStarted("agent \(i)")
            p.agentFinished("agent \(i)")
        }
        XCTAssertEqual(p.fraction, 0.95, accuracy: 0.0001,
                       "the last 5% belongs to the server saying it's done")
        XCTAssertEqual(p.countLine, "Agent 8 of 8")
    }

    func testARetryDoesNotResetTheElapsedCounterOrDoubleCount() {
        var p = AgentProgress()
        let t0 = Date(timeIntervalSince1970: 1_000)
        p.agentStarted("🏗️ Architect", at: t0)
        p.agentStarted("🏗️ Architect", at: t0.addingTimeInterval(60))
        XCTAssertEqual(p.currentSince, t0)
        XCTAssertEqual(p.running.count, 1)
        p.agentFinished("🏗️ Architect")
        p.agentFinished("🏗️ Architect")
        XCTAssertEqual(p.finished.count, 1)
    }

    func testElapsedFormatting() {
        XCTAssertEqual(ElapsedText.format(0), "0:00")
        XCTAssertEqual(ElapsedText.format(72), "1:12")
        XCTAssertEqual(ElapsedText.format(3_725), "1:02:05")
        XCTAssertEqual(ElapsedText.format(-5), "0:00")
    }
}
