import XCTest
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
