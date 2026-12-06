import Foundation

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
