import XCTest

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
