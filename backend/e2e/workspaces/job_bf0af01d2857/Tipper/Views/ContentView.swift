import SwiftUI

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
                        ForEach(TipCalculator.presetPercents, id: \.self) { Text("\($0)%") }
                    }
                    .pickerStyle(.segmented)
                }
                Section("Split") {
                    Stepper("\(people) \(people == 1 ? "person" : "people")", value: $people, in: 1...50)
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
