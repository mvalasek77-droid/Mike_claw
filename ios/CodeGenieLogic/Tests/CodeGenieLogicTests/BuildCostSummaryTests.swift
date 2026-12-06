import XCTest
@testable import CodeGenieLogic

final class BuildCostSummaryTests: XCTestCase {

    func testWithNoHistoryItDoesNotInventANumber() {
        let s = BuildCostSummary(pastSpends: [], capUSD: 5)
        XCTAssertNil(s.typicalUSD)
        XCTAssertEqual(s.headline, "Billed by usage")
        XCTAssertFalse(s.headline.contains("$"), "no made-up dollar figure before any real build")
        XCTAssertTrue(s.capLine.contains("$5.00"))
    }

    func testTypicalIsTheMedianOfRealPastSpend() {
        XCTAssertEqual(BuildCostSummary(pastSpends: [1.0, 9.0, 2.0], capUSD: nil).typicalUSD, 2.0)
        XCTAssertEqual(BuildCostSummary(pastSpends: [1.0, 3.0], capUSD: nil).typicalUSD, 2.0)
        XCTAssertEqual(BuildCostSummary(pastSpends: [1.25], capUSD: nil).headline, "About $1.25")
    }

    func testZeroSpendsAreIgnored() {
        let s = BuildCostSummary(pastSpends: [0, 0, 1.5], capUSD: nil)
        XCTAssertEqual(s.pastSpends, [1.5])
        XCTAssertEqual(s.basis, "What your last build cost.")
    }

    func testBasisNamesTheRealRange() {
        let s = BuildCostSummary(pastSpends: [0.8, 2.4, 1.1], capUSD: nil)
        XCTAssertTrue(s.basis.contains("last 3 builds"))
        XCTAssertTrue(s.basis.contains("$0.80") && s.basis.contains("$2.40"))
    }

    func testNoCapIsSaidPlainly() {
        XCTAssertTrue(BuildCostSummary(pastSpends: [], capUSD: nil).capLine.contains("No cost cap"))
    }

    func testRatesLineUsesTheCataloguePrices() throws {
        let sonnet = try XCTUnwrap(ModelCatalogue.model(id: "claude-sonnet-5-5"))
        XCTAssertEqual(BuildCostSummary.ratesLine(for: sonnet),
                       "Claude Sonnet 5.5: $2 per million tokens in, $10 out")
        let haiku = try XCTUnwrap(ModelCatalogue.model(id: "claude-haiku-5-5"))
        XCTAssertTrue(BuildCostSummary.ratesLine(for: haiku).contains("$0.10"))
    }

    func testRelativeCostIsARatioNotADollarGuess() throws {
        let sonnet = try XCTUnwrap(ModelCatalogue.model(id: "claude-sonnet-5-5"))
        let opus = try XCTUnwrap(ModelCatalogue.model(id: "claude-opus-5-5"))
        XCTAssertEqual(ModelCatalogue.relativeCost(of: Array(repeating: sonnet, count: 8), comparedWith: sonnet), 1, accuracy: 1e-9)
        XCTAssertEqual(ModelCatalogue.relativeCost(of: Array(repeating: opus, count: 8), comparedWith: sonnet), 2, accuracy: 1e-9,
                       "Opus 5.5 is exactly twice Sonnet 5.5's prices")
        let half = Array(repeating: opus, count: 4) + Array(repeating: sonnet, count: 4)
        XCTAssertEqual(ModelCatalogue.relativeCost(of: half, comparedWith: sonnet), 1.5, accuracy: 1e-9)
    }
}
