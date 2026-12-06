import SwiftUI

/// "What's new" sheet. Renders a hand-curated list of release notes
/// so users see what got better between updates.
///
/// We deliberately hand-curate rather than auto-pulling from git so
/// the user-facing copy stays terse and useful. Engineering churn
/// (refactors, dependency bumps, test additions) lives in the git log;
/// this list is reserved for things a user can feel.
struct ChangelogView: View {
    /// Only things that work in this version, in words a person can
    /// check. When a feature changes or goes away, change it here too —
    /// release notes that describe removed features are worse than none.
    private let entries: [ChangelogEntry] = [
        .init(
            version: "0.1.0",
            date: "First version",
            highlights: [
                "Describe an app in plain words. A team of eight AI agents writes the Xcode project on CodeGenie's server, using your own Anthropic or OpenAI key.",
                "Live progress while it builds: which agent is working, for how long, and each step it takes.",
                "Pause and continue a build; restart or resume a failed or interrupted one from the Apps tab.",
                "A build cost cap, and what each build spent shown on its card.",
                "Clear messages when your AI account is out of credits or your key is rejected, with a button that goes where it's fixed.",
                "A quality check that reads the finished project for common App Store rejection causes.",
                "A step-by-step guide from Xcode on your Mac through TestFlight to App Review, with an AI coach on every step.",
                "A test plan to work through on your own iPhone before you submit.",
                "Download the project as a .zip, or back it up to your GitHub.",
                "Your API keys stay in this iPhone's Keychain. They're sent with each build over an encrypted connection and never stored on CodeGenie's servers.",
            ]
        ),
    ]

    var body: some View {
        ZStack {
            LiquidGlassBackground().ignoresSafeArea()
            ScrollView {
                VStack(spacing: 18) {
                    header
                    ForEach(entries) { entry in entryCard(entry) }
                    Color.clear.frame(height: 30)
                }
                .padding(.horizontal, 18)
                .padding(.top, 14)
            }
            .scrollIndicators(.hidden)
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack(spacing: 12) {
                CodeGenieLogo(size: 40, animate: false)
                Text("What's new")
                    .font(.system(size: 26, weight: .bold, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText)
                Spacer()
            }
            Text("Notable changes between versions.")
                .font(.system(size: 13, weight: .regular, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func entryCard(_ entry: ChangelogEntry) -> some View {
        GlassCard(title: "v\(entry.version)", icon: "sparkles", tint: LiquidGlass.accent) {
            VStack(alignment: .leading, spacing: 10) {
                Text(entry.date)
                    .font(.system(size: 11, weight: .semibold, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.55))
                    .textCase(.uppercase)
                    .tracking(1.2)
                    .accessibilityHidden(true)
                ForEach(entry.highlights, id: \.self) { line in
                    HStack(alignment: .top, spacing: 8) {
                        Circle()
                            .fill(LiquidGlass.accentSecondary.opacity(0.6))
                            .frame(width: 6, height: 6)
                            .padding(.top, 7)
                            .accessibilityHidden(true)
                        Text(line)
                            .font(.system(size: 14, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.88))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
            }
        }
    }
}

private struct ChangelogEntry: Identifiable, Hashable {
    let version: String
    let date: String
    let highlights: [String]
    var id: String { version }
}

#Preview { ChangelogView() }
