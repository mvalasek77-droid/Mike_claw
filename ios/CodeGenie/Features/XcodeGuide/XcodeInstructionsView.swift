import SwiftUI

/// The Mac half of making an app, at a glance.
///
/// CodeGenie writes the Xcode project on its server; everything that
/// compiles, runs, signs or uploads it happens in Xcode on the person's
/// Mac. This is the short overview — the submission guide walks through
/// each step screen by screen, with an AI coach — so every line here
/// must match what that guide actually asks them to do.
struct XcodeStep: Identifiable, Hashable {
    let id = UUID()
    let number: Int
    let title: String
    let summary: String
    let detail: String
    let icon: String
}

extension XcodeStep {
    static let all: [XcodeStep] = [
        .init(number: 1, title: "Install Xcode",
              summary: "Free, from the Mac App Store",
              detail: "You need a Mac. Get Xcode from the Mac App Store — it's free and a large download, so give it a while. You need Xcode 16 or later; an older one can't open the project. Open it once and accept the license; if it offers to install extra components, let it.",
              icon: "macbook"),
        .init(number: 2, title: "Get the project onto your Mac",
              summary: "Download it, or pull it from GitHub",
              detail: "Your finished build's Xcode project lives on CodeGenie's server. The submission guide's first step shows how to get it to your Mac: download it as a .zip and send it over with AirDrop or Files, or back it up to GitHub and download it there. Double-click the .zip on the Mac to unpack it.",
              icon: "arrow.down.doc.fill"),
        .init(number: 3, title: "Open it and sign in",
              summary: "One account, one checkbox",
              detail: "Double-click the .xcodeproj file. In Xcode, go to Settings → Accounts and add your Apple ID. Then select the project, open Signing & Capabilities, tick \"Automatically manage signing\", and choose your team.",
              icon: "person.badge.key.fill"),
        .init(number: 4, title: "Run it in the Simulator",
              summary: "The first time anyone sees it run",
              detail: "Pick an iPhone in the bar at the top of the window and press ⌘R. This is the first time the code is compiled at all, so a few errors are normal — the guide's coach can explain what an error means and what to change.",
              icon: "display"),
        .init(number: 5, title: "Run it on your own iPhone",
              summary: "Plug in, trust, run",
              detail: "Connect your iPhone with a cable and tap Trust. On the iPhone, turn on Developer Mode (Settings → Privacy & Security). Choose your iPhone at the top of Xcode and press ⌘R. With a free Apple ID the app keeps working for 7 days; with the paid Apple Developer Program it's a year.",
              icon: "iphone.gen3"),
        .init(number: 6, title: "Upload to Apple",
              summary: "Archive, then Distribute",
              detail: "This needs the Apple Developer Program ($99 a year) and an app record in App Store Connect. First add your app icon: a 1024×1024 PNG with no transparency, dragged onto Assets → AppIcon — Apple rejects an upload without one. Then choose \"Any iOS Device\" at the top, Product → Archive, then Distribute App → App Store Connect. From there it goes to TestFlight and, when you're ready, App Review — the guide covers every screen.",
              icon: "paperplane.fill"),
    ]
}

struct XcodeInstructionsView: View {
    @Environment(\.dismiss) private var dismiss
    @State private var expanded: XcodeStep.ID?

    var body: some View {
        ZStack {
            LiquidGlassBackground().ignoresSafeArea()
            ScrollView {
                VStack(spacing: 18) {
                    header
                    aiCaution
                    ForEach(XcodeStep.all) { step in
                        StepCard(step: step, isExpanded: expanded == step.id) {
                            Motion.run(.spring(response: 0.45, dampingFraction: 0.85)) {
                                expanded = expanded == step.id ? nil : step.id
                            }
                            Haptics.selection()
                        }
                    }
                    cheatSheet
                    Color.clear.frame(height: 24)
                }
                .padding(.horizontal, 20)
                .padding(.top, 12)
            }
            .scrollIndicators(.hidden)
        }
        .overlay(alignment: .topTrailing) {
            Button { dismiss() } label: {
                Image(systemName: "xmark.circle.fill")
                    .font(.system(size: 28))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7), .black.opacity(0.4))
            }
            .padding(.top, 12)
            .padding(.trailing, 16)
            .accessibilityLabel("Close")
        }
    }

    private var header: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Xcode, step by step")
                .font(.system(size: 30, weight: .bold, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText)
            Text("What you'll do on your Mac to turn CodeGenie's project into an app on your iPhone. The submission guide walks through each step in detail, with an AI coach.")
                .font(.system(size: 15, weight: .regular, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var aiCaution: some View {
        GlassSurface(tier: .flat, corner: 16) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: "exclamationmark.bubble.fill")
                    .font(.system(size: 18))
                    .foregroundStyle(LiquidGlass.warning)
                Text("AI wrote this code and nothing has compiled it yet. The first time it runs is in Xcode on your Mac, so expect to fix a few things there — the guide's coach can help you read any error.")
                    .font(.system(size: 13, weight: .medium, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.85))
                    .lineSpacing(2)
            }
            .padding(14)
        }
    }

    private var cheatSheet: some View {
        GlassCard(title: "Xcode shortcuts", icon: "command", tint: LiquidGlass.accent) {
            VStack(alignment: .leading, spacing: 6) {
                cheat("⌘R", "Run on the Simulator or your iPhone")
                cheat("⌘B", "Build without running")
                cheat("⌘U", "Run the tests")
                cheat("⌘.", "Stop the running app")
                cheat("⌘⇧K", "Clean build folder")
                cheat("⌘⇧Y", "Show or hide the debug area")
            }
        }
    }

    private func cheat(_ key: String, _ desc: String) -> some View {
        HStack(spacing: 12) {
            Text(key)
                .font(.system(size: 13, weight: .semibold, design: .monospaced))
                .padding(.horizontal, 8).padding(.vertical, 4)
                .background(.white.opacity(0.08), in: RoundedRectangle(cornerRadius: 6))
                .overlay(RoundedRectangle(cornerRadius: 6).strokeBorder(.white.opacity(0.18)))
                .foregroundStyle(LiquidGlass.primaryText)
            Text(desc)
                .font(.system(size: 13, weight: .regular, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.8))
            Spacer()
        }
        .accessibilityElement(children: .combine)
    }
}

private struct StepCard: View {
    let step: XcodeStep
    let isExpanded: Bool
    let onTap: () -> Void

    var body: some View {
        Button(action: onTap) {
            GlassSurface(tier: isExpanded ? .deep : .raised) {
                VStack(alignment: .leading, spacing: 12) {
                    HStack(spacing: 14) {
                        ZStack {
                            Circle().fill(LiquidGlass.auroraGradient)
                            Text("\(step.number)")
                                .font(.system(size: 16, weight: .bold, design: .rounded))
                                .foregroundStyle(LiquidGlass.primaryText)
                        }
                        .frame(width: 38, height: 38)

                        VStack(alignment: .leading, spacing: 2) {
                            Text(step.title)
                                .font(.system(size: 17, weight: .semibold, design: .rounded))
                                .foregroundStyle(LiquidGlass.primaryText)
                            Text(step.summary)
                                .font(.system(size: 13, weight: .regular, design: .rounded))
                                .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                        }
                        Spacer()
                        Image(systemName: step.icon)
                            .font(.system(size: 22))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                            .accessibilityHidden(true)
                    }

                    if isExpanded {
                        Divider().background(.white.opacity(0.15))
                        Text(step.detail)
                            .font(.system(size: 14, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.85))
                            .lineSpacing(3)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
                .padding(16)
            }
        }
        .buttonStyle(.plain)
        .accessibilityHint(isExpanded ? "Collapses this step" : "Shows the details for this step")
    }
}

#Preview { XcodeInstructionsView() }
