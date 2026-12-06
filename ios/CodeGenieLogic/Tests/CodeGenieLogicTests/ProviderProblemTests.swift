import XCTest
@testable import CodeGenieLogic

final class ProviderProblemTests: XCTestCase {

    func testOutOfCreditsPointsAtTheProvidersBillingPage() throws {
        let p = try XCTUnwrap(ProviderProblem(code: "out_of_credits", provider: "anthropic", message: "m"))
        XCTAssertEqual(p.title, "Your Anthropic account is out of credits")
        XCTAssertEqual(p.fix, .openBilling)
        XCTAssertEqual(p.fixURL, AIProvider.anthropic.billingURL)
        XCTAssertEqual(p.fixButtonTitle, "Add credits on Anthropic")
        XCTAssertTrue(p.chargeNote.contains("nothing more was spent"))
    }

    func testSpendLimitIsItsOwnMessageNotOutOfCredits() throws {
        let p = try XCTUnwrap(ProviderProblem(code: "spend_limit_reached", provider: "anthropic", message: nil))
        XCTAssertTrue(p.title.contains("spending limit"))
        XCTAssertEqual(p.fix, .openBilling)
    }

    func testKeyAndModelProblemsAreFixedInSettings() {
        XCTAssertEqual(ProviderProblem(code: "invalid_api_key", provider: "openai", message: nil)?.fix, .openSettings)
        XCTAssertEqual(ProviderProblem(code: "model_unavailable", provider: "anthropic", message: nil)?.fix, .openSettings)
        XCTAssertEqual(ProviderProblem(code: "invalid_api_key", provider: "openai", message: nil)?.fixURL, nil)
    }

    func testTransientProblemsOfferNoFixButtonJustRetry() {
        for code in ["rate_limited", "provider_overloaded", "provider_error"] {
            let p = ProviderProblem(code: code, provider: "anthropic", message: nil)
            XCTAssertEqual(p?.fix, .waitAndRetry, code)
            XCTAssertNil(p?.fixButtonTitle, code)
        }
    }

    func testOpenAIIsNamedWhenItIsTheProvider() {
        XCTAssertEqual(ProviderProblem(code: "out_of_credits", provider: "openai", message: nil)?.title,
                       "Your OpenAI account is out of credits")
        XCTAssertEqual(ProviderProblem(code: "out_of_credits", provider: "openai", message: nil)?.fixURL,
                       AIProvider.openai.billingURL)
    }

    func testNoCodeOrAnUnknownCodeIsNotAProviderProblem() {
        XCTAssertNil(ProviderProblem(code: nil, provider: "anthropic", message: "boom"))
        XCTAssertNil(ProviderProblem(code: "something_new", provider: "anthropic", message: "boom"))
    }
}
