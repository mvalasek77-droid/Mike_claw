import SwiftUI

struct SettingsView: View {
    /// How to leave Settings. Nil when presented as a sheet (we just
    /// dismiss); the Settings tab passes a closure that returns to the
    /// Home tab, where there is no sheet to dismiss.
    var onBack: (() -> Void)? = nil

    @StateObject private var creds = Credentials.shared
    @State private var anthropicDraft: String = ""
    @State private var openaiDraft: String = ""
    @State private var backendDraft: String = ""
    @State private var backendFlash = false
    @State private var revealAnthropic = false
    @State private var revealOpenAI = false
    @State private var savedFlash: AIProvider?
    @State private var showTutorial = false
    @State private var showAgentRouting = false
    @State private var showAppleDev = false
    @State private var showChangelog = false
    @State private var showCustomAgents = false
    @State private var showCrashLog = false
    @State private var showAdmin = false
    @State private var showGitHub = false
    @State private var showXcodeReadiness = false
    @StateObject private var telemetry = Telemetry.shared
    @StateObject private var userMode = UserMode.shared
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        ZStack {
            LiquidGlassBackground().ignoresSafeArea()
            ScrollView {
                VStack(spacing: 18) {
                    header
                    if Credentials.AuthMode.offered.count > 1 { authModePicker }
                    if creds.authMode == .byok { keyEntryBlock }
                    if creds.authMode == .codegenie { hostedBlock }
                    modelComparison
                    estimatorBlock
                    modeBlock
                    shipChecklistHeader
                    xcodeReadinessBlock
                    appleDevBlock
                    githubBlock
                    if userMode.isPower {
                        backendBlock
                        costCapBlock
                        agentRoutingBlock
                        customAgentsBlock
                        adminBlock
                    }
                    tutorialBlock
                    telemetryBlock
                    aboutBlock
                    Color.clear.frame(height: 30)
                }
                .padding(.horizontal, 20)
                .padding(.top, 14)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .keyboardDoneBar()
        }
        .sheet(isPresented: $showTutorial) {
            TutorialView(mode: .replay) { showTutorial = false }
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showAgentRouting) {
            AgentRoutingView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showAppleDev) {
            AppleDevWalkthroughView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showGitHub) {
            GitHubSetupView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showXcodeReadiness) {
            XcodeReadinessView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showChangelog) {
            ChangelogView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showCustomAgents) {
            CustomAgentsView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showCrashLog) {
            CrashLogView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showAdmin) {
            AdminView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .onAppear {
            anthropicDraft = creds.anthropicKey
            openaiDraft    = creds.openaiKey
            backendDraft   = creds.backendURL
        }
    }

    /// Section header for the four ship-readiness tiles. Treated as a
    /// quartet because every first-timer needs all four before their
    /// app can leave their phone.
    private var shipChecklistHeader: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text("Ship checklist")
                .font(.system(size: 18, weight: .bold, design: .rounded))
                .foregroundStyle(.white)
            Text("Four things to set up once. CodeGenie walks you through each.")
                .font(.system(size: 12, weight: .regular, design: .rounded))
                .foregroundStyle(.white.opacity(0.6))
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(.top, 8)
    }

    private var xcodeReadinessBlock: some View {
        navTile(
            title: "Xcode",
            subtitle: "Apple's free build tool. We explain what it is and how to install.",
            icon: "hammer.fill",
            tint: LiquidGlass.accentSecondary
        ) { showXcodeReadiness = true }
    }

    private var githubBlock: some View {
        navTile(
            title: "GitHub",
            subtitle: creds.hasGithub ? "Connected as @\(creds.githubUsername)" : "Optional — back up your code. We'll help you sign up if you don't have an account.",
            icon: "chevron.left.forwardslash.chevron.right",
            tint: creds.hasGithub ? LiquidGlass.success : LiquidGlass.accentSecondary
        ) { showGitHub = true }
    }

    private var costCapBlock: some View {
        GlassCard(title: "Build cost cap", icon: "exclamationmark.triangle.fill", tint: LiquidGlass.warning) {
            VStack(alignment: .leading, spacing: 10) {
                Toggle(isOn: Binding(
                    get: { creds.costCapUSD != nil },
                    set: { on in
                        creds.setCostCap(on ? (creds.costCapUSD ?? 5.00) : nil)
                        Haptics.selection()
                    }
                )) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Halt the build over $X")
                            .font(.system(size: 14, weight: .semibold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                        Text("Backend stops cleanly when rolling USD spend crosses the cap.")
                            .font(.system(size: 11, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
                    }
                }
                .tint(LiquidGlass.warning)

                if let cap = creds.costCapUSD {
                    HStack(spacing: 12) {
                        Image(systemName: "dollarsign.circle.fill")
                            .foregroundStyle(LiquidGlass.warning)
                        Slider(
                            value: Binding(
                                get: { cap },
                                set: { creds.setCostCap(($0 * 100).rounded() / 100) }
                            ),
                            in: 0.50...50.0,
                            step: 0.25
                        )
                        .tint(LiquidGlass.warning)
                        Text(String(format: "$%.2f", cap))
                            .font(.system(size: 14, weight: .bold, design: .monospaced))
                            .foregroundStyle(LiquidGlass.primaryText)
                            .frame(width: 56, alignment: .trailing)
                    }
                }
            }
        }
    }

    private var agentRoutingBlock: some View {
        navTile(
            title: "Route per agent",
            subtitle: routingSubtitle,
            icon: "arrow.triangle.branch",
            tint: LiquidGlass.warning
        ) { showAgentRouting = true }
    }

    private var customAgentsBlock: some View {
        let count = creds.customAgents.filter(\.enabled).count
        let subtitle = count == 0
            ? "Add your own swarm member."
            : "\(count) active custom agent\(count == 1 ? "" : "s")"
        return navTile(
            title: "Custom agents",
            subtitle: subtitle,
            icon: "person.crop.circle.badge.plus",
            tint: LiquidGlass.accentSecondary
        ) { showCustomAgents = true }
    }

    private var appleDevBlock: some View {
        navTile(
            title: "Apple Developer",
            subtitle: creds.hasAppleDevCreds ? "Connected — CodeGenie can check your app's TestFlight and review status" : "Connect to see your app's TestFlight and review status here",
            icon: "applelogo",
            tint: creds.hasAppleDevCreds ? LiquidGlass.success : LiquidGlass.accent
        ) { showAppleDev = true }
    }

    private var routingSubtitle: String {
        let n = creds.agentModels.count
        if n == 0 { return "Send each agent to its best model." }
        return "\(n) of 8 agents overridden."
    }

    /// Power-user disclosure. Off by default — first-time users see
    /// a simple Settings surface. Flipping it reveals every advanced
    /// block (build server, cost cap, per-agent routing, custom agents,
    /// Admin).
    private var modeBlock: some View {
        GlassCard(title: "Power user mode", icon: "wand.and.rays", tint: LiquidGlass.accentSecondary) {
            VStack(alignment: .leading, spacing: 8) {
                Toggle(isOn: Binding(
                    get: { userMode.isPower },
                    set: { userMode.setTier($0 ? .power : .justBuild) }
                )) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(userMode.isPower ? "Showing all controls" : "Simple mode")
                            .font(.system(size: 14, weight: .semibold, design: .rounded))
                            .foregroundStyle(.white)
                        Text(userMode.isPower
                             ? "Build server, cost cap, per-agent routing, custom agents, Admin."
                             : "Just build apps. The advanced surface is one tap away when you want it.")
                            .font(.system(size: 12, weight: .regular, design: .rounded))
                            .foregroundStyle(.white.opacity(0.7))
                            .fixedSize(horizontal: false, vertical: true)
                    }
                }
                .tint(LiquidGlass.accent)
            }
        }
    }

    private var tutorialBlock: some View {
        navTile(
            title: "Watch the tour",
            subtitle: "The whole trip from idea to App Store, in six stops.",
            icon: "play.rectangle.fill",
            tint: LiquidGlass.accentSecondary
        ) { showTutorial = true }
    }

    private var adminBlock: some View {
        navTile(
            title: "Admin",
            subtitle: "Storage maintenance + workspace archive.",
            icon: "wrench.and.screwdriver.fill",
            tint: LiquidGlass.warning
        ) { showAdmin = true }
    }

    /// The hosted address the app ships pointing at. Keep in sync with
    /// Credentials.backendURL and backend/fly.toml.
    private static let defaultBackendURL = "https://codegenie-swarm.fly.dev"

    /// True when the current draft is a full http(s) address with a host.
    /// Mirrors the validation inside `Credentials.setBackendURL`, which
    /// silently ignores anything malformed.
    private var backendDraftIsValidURL: Bool {
        let t = backendDraft.trimmingCharacters(in: .whitespaces)
        guard let u = URL(string: t),
              let s = u.scheme?.lowercased(),
              s == "https" || s == "http",
              u.host != nil else { return false }
        return true
    }

    /// Where builds are actually run. CodeGenie is only a client; the
    /// AI swarm that assembles an app lives on this server. If it is
    /// unreachable, no build can start — so power users need to see and
    /// change this address, not be told to "check Settings" for a field
    /// that used not to exist.
    private var backendBlock: some View {
        GlassCard(title: "Build server", icon: "externaldrive.connected.to.line.below.fill", tint: LiquidGlass.accent) {
            VStack(alignment: .leading, spacing: 12) {
                Text("Every build is sent to this address, where the AI agents assemble your app. The default is CodeGenie's hosted service. If you run the backend yourself, point CodeGenie at your own server here.")
                    .font(.system(size: 13, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))
                    .fixedSize(horizontal: false, vertical: true)

                TextField(Self.defaultBackendURL, text: $backendDraft)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .keyboardType(.URL)
                    .textFieldStyle(.plain)
                    .font(.system(size: 14, weight: .medium, design: .monospaced))
                    .foregroundStyle(LiquidGlass.primaryText)
                    .padding(.horizontal, 12).padding(.vertical, 10)
                    .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(.white.opacity(0.12)))

                HStack(spacing: 8) {
                    PrimaryButton(title: "Save", systemImage: "checkmark", style: .filled) {
                        creds.setBackendURL(backendDraft)
                        backendDraft = creds.backendURL
                        backendFlash = true
                        Haptics.success()
                    }
                    .frame(maxWidth: 140)
                    .disabled(!backendDraftIsValidURL)

                    if backendDraft.trimmingCharacters(in: .whitespaces) != Self.defaultBackendURL {
                        PrimaryButton(title: "Reset", systemImage: "arrow.uturn.backward", style: .glass) {
                            creds.setBackendURL(Self.defaultBackendURL)
                            backendDraft = Self.defaultBackendURL
                            Haptics.selection()
                        }
                        .frame(maxWidth: 120)
                    }
                    Spacer()
                }

                if !backendDraft.trimmingCharacters(in: .whitespaces).isEmpty, !backendDraftIsValidURL {
                    Label("Enter a full address starting with https://", systemImage: "exclamationmark.triangle.fill")
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.warning)
                }

                if backendFlash {
                    Label("Build server saved", systemImage: "checkmark.seal.fill")
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.success)
                        .transition(.opacity)
                        .task {
                            try? await Task.sleep(nanoseconds: 1_500_000_000)
                            withAnimation { backendFlash = false }
                        }
                }
            }
        }
    }

    private func navTile(title: String, subtitle: String, icon: String, tint: Color, action: @escaping () -> Void) -> some View {
        Button(action: { Haptics.selection(); action() }) {
            GlassSurface(tier: .raised, corner: 22) {
                HStack(spacing: 14) {
                    Image(systemName: icon)
                        .font(.system(size: 22, weight: .bold))
                        .foregroundStyle(tint)
                        .frame(width: 44, height: 44)
                        .background(Circle().fill(tint.opacity(0.18)))
                        .accessibilityHidden(true)
                    VStack(alignment: .leading, spacing: 2) {
                        Text(title)
                            .font(.system(size: 16, weight: .semibold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                        Text(subtitle)
                            .font(.system(size: 12, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
                    }
                    Spacer()
                    Image(systemName: "chevron.right").foregroundStyle(LiquidGlass.primaryText.opacity(0.5))
                }
                .padding(16)
            }
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel(title)
        .accessibilityHint(subtitle)
    }

    // MARK: Sections

    private var header: some View {
        VStack(alignment: .leading, spacing: 14) {
            Button {
                Haptics.selection()
                if let onBack { onBack() } else { dismiss() }
            } label: {
                HStack(spacing: 6) {
                    Image(systemName: "chevron.left")
                        .font(.system(size: 15, weight: .bold))
                    Text("Home")
                        .font(.system(size: 15, weight: .semibold, design: .rounded))
                }
                .foregroundStyle(LiquidGlass.primaryText)
                .padding(.horizontal, 12).padding(.vertical, 8)
                .frame(minHeight: 44)
                .background(.white.opacity(0.08), in: Capsule())
                .contentShape(Capsule())
            }
            .buttonStyle(.plain)
            .accessibilityLabel("Back to Home")
            .accessibilityHint("Closes Settings")

            HStack(spacing: 12) {
                CodeGenieLogo(size: 44, animate: false)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Settings")
                        .font(.system(size: 28, weight: .bold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText)
                    Text("Pick a provider, see costs, ship.")
                        .font(.system(size: 13, weight: .regular, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                }
                Spacer()
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private var authModePicker: some View {
        GlassCard(title: "How CodeGenie pays for builds", icon: "creditcard.fill", tint: LiquidGlass.accent) {
            VStack(alignment: .leading, spacing: 10) {
                ForEach(Credentials.AuthMode.offered) { mode in
                    AuthModeRow(
                        mode: mode,
                        selected: creds.authMode == mode,
                        action: { creds.setAuthMode(mode); Haptics.selection() }
                    )
                }
            }
        }
    }

    private var keyEntryBlock: some View {
        VStack(spacing: 12) {
            keyRow(provider: .anthropic, draft: $anthropicDraft, reveal: $revealAnthropic)
            keyRow(provider: .openai,    draft: $openaiDraft,    reveal: $revealOpenAI)
        }
    }

    private func keyRow(provider: AIProvider, draft: Binding<String>, reveal: Binding<Bool>) -> some View {
        let stored = (provider == .anthropic) ? creds.anthropicKey : creds.openaiKey
        return GlassCard(
            title: provider.displayName,
            icon: provider == .anthropic ? "a.circle.fill" : "o.circle.fill",
            tint: provider == .anthropic ? LiquidGlass.accentSecondary : LiquidGlass.success
        ) {
            VStack(alignment: .leading, spacing: 12) {
                Text("Pay-per-token. Set your key once — it stays in the iOS Keychain.")
                    .font(.system(size: 13, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))

                HStack(spacing: 10) {
                    Group {
                        if reveal.wrappedValue {
                            TextField(provider.keyEnvVar, text: draft).textInputAutocapitalization(.never)
                        } else {
                            SecureField(provider.keyEnvVar, text: draft)
                        }
                    }
                    .textFieldStyle(.plain)
                    .font(.system(size: 14, weight: .medium, design: .monospaced))
                    .foregroundStyle(LiquidGlass.primaryText)
                    .padding(.horizontal, 12).padding(.vertical, 10)
                    .background(.white.opacity(0.06), in: RoundedRectangle(cornerRadius: 10))
                    .overlay(RoundedRectangle(cornerRadius: 10).strokeBorder(.white.opacity(0.12)))

                    Button { reveal.wrappedValue.toggle() } label: {
                        Image(systemName: reveal.wrappedValue ? "eye.slash" : "eye")
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.8))
                            .frame(width: 38, height: 38)
                            .background(.white.opacity(0.08), in: Circle())
                    }
                    .accessibilityLabel(reveal.wrappedValue ? "Hide key" : "Show key")
                }

                HStack(spacing: 8) {
                    PrimaryButton(title: "Save", systemImage: "checkmark", style: .filled) {
                        creds.setKey(draft.wrappedValue, for: provider)
                        savedFlash = provider
                        Haptics.success()
                    }
                    .frame(maxWidth: 140)

                    if !stored.isEmpty {
                        PrimaryButton(title: "Clear", systemImage: "trash", style: .glass) {
                            creds.clearKey(for: provider); draft.wrappedValue = ""
                        }
                        .frame(maxWidth: 110)
                    }

                    Spacer()

                    Link(destination: provider.consoleURL) {
                        HStack(spacing: 4) {
                            Text("Get key").font(.system(size: 13, weight: .semibold, design: .rounded))
                            Image(systemName: "arrow.up.right.square").font(.system(size: 12, weight: .semibold))
                        }
                        .foregroundStyle(LiquidGlass.accent)
                    }
                }

                if savedFlash == provider {
                    Label("Saved to Keychain", systemImage: "lock.shield.fill")
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.success)
                        .transition(.opacity)
                        .task {
                            try? await Task.sleep(nanoseconds: 1_500_000_000)
                            withAnimation { savedFlash = nil }
                        }
                }
            }
        }
    }

    private var hostedBlock: some View {
        GlassCard(title: "CodeGenie plan", icon: "sparkles", tint: LiquidGlass.accent) {
            VStack(alignment: .leading, spacing: 12) {
                Text("CodeGenie pays the AI bill. Plans renew monthly through your Apple ID and can be cancelled any time in Settings → Apple ID → Subscriptions.")
                    .font(.system(size: 13, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.8))
                    .fixedSize(horizontal: false, vertical: true)

                HStack(spacing: 10) {
                    ForEach(SubscriptionService.Tier.allCases, id: \.self) { tier in
                        PlanPill(
                            label: tier.displayName,
                            subtitle: tier == .studio ? "Unlimited builds" : "\(tier.monthlyBuilds) builds / month",
                            price: tier == .free ? tier.price : "\(tier.price)/mo",
                            highlighted: tier == .free
                        )
                    }
                }
            }
        }
    }

    private func pricingRow(label: String, value: String) -> some View {
        HStack(alignment: .top, spacing: 8) {
            Image(systemName: "info.circle.fill")
                .font(.system(size: 11, weight: .bold))
                .foregroundStyle(LiquidGlass.accent.opacity(0.85))
                .padding(.top, 3)
            VStack(alignment: .leading, spacing: 1) {
                Text(label)
                    .font(.system(size: 12, weight: .semibold, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.85))
                Text(value)
                    .font(.system(size: 11, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
            }
        }
    }

    private var modelComparison: some View {
        GlassCard(title: "Models & pricing", icon: "tablecells", tint: LiquidGlass.accentSecondary) {
            VStack(alignment: .leading, spacing: 0) {
                ForEach(ModelCatalogue.all) { model in
                    ModelRow(
                        model: model,
                        selected: creds.preferredModelID == model.id,
                        onPick: { creds.setPreferredModel(model.id); Haptics.selection() }
                    )
                    if model.id != ModelCatalogue.all.last?.id {
                        Divider().background(.white.opacity(0.08))
                    }
                }
            }
        }
    }

    /// Real numbers only: the chosen model's prices, what your builds
    /// actually cost (from the server's cost events), and the total so far.
    private var estimatorBlock: some View {
        let model = ModelCatalogue.model(id: creds.preferredModelID) ?? ModelCatalogue.fallback
        let summary = BuildCostSummary(pastSpends: JobCostLog.shared.recentSpends(), capUSD: creds.costCapUSD)
        let total = JobCostLog.shared.totalUSD
        return GlassCard(title: "What builds cost", icon: "dollarsign.circle.fill", tint: LiquidGlass.success) {
            VStack(alignment: .leading, spacing: 8) {
                HStack(alignment: .firstTextBaseline) {
                    Text(summary.headline)
                        .font(.system(size: summary.hasHistory ? 32 : 22, weight: .bold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText)
                        .contentTransition(.numericText())
                    if summary.hasHistory {
                        Text("per build").font(.system(size: 13, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
                    }
                    Spacer()
                    Text(model.displayName)
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .padding(.horizontal, 10).padding(.vertical, 5)
                        .background(.white.opacity(0.08), in: Capsule())
                        .foregroundStyle(LiquidGlass.primaryText)
                }
                Text(summary.basis)
                    .font(.system(size: 12, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                    .fixedSize(horizontal: false, vertical: true)
                Text(BuildCostSummary.ratesLine(for: model) + ".")
                    .font(.system(size: 12, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
                    .fixedSize(horizontal: false, vertical: true)
                if total > 0 {
                    Text("Spent on builds so far: \(BuildCostSummary.money(total)).")
                        .font(.system(size: 12, weight: .regular, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
                }
            }
        }
    }

    private var telemetryBlock: some View {
        GlassCard(title: "Build telemetry", icon: "chart.bar.fill", tint: LiquidGlass.accentSecondary) {
            VStack(alignment: .leading, spacing: 12) {
                Toggle(isOn: Binding(
                    get: { telemetry.enabled },
                    set: { telemetry.setEnabled($0); Haptics.selection() }
                )) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Track build outcomes")
                            .font(.system(size: 14, weight: .semibold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                        Text("On-device only. Nothing leaves your phone.")
                            .font(.system(size: 11, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
                    }
                }
                .tint(LiquidGlass.accent)

                if telemetry.enabled && (telemetry.snapshot.buildsStarted > 0) {
                    Divider().background(.white.opacity(0.1))
                    let s = telemetry.snapshot
                    metricRow("Builds run",    "\(s.buildsStarted)")
                    metricRow("Success rate",  String(format: "%.0f%%", s.successRate * 100))
                    metricRow("Avg retries",   String(format: "%.1f", s.averageRetries))
                    metricRow("Avg time",      String(format: "%.0fs", s.averageSeconds))
                    Button("Reset stats") { telemetry.reset(); Haptics.tap() }
                        .font(.system(size: 12, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.warning)
                        .padding(.top, 4)
                }
            }
        }
    }

    private func metricRow(_ k: String, _ v: String) -> some View {
        HStack {
            Text(k).font(.system(size: 13, weight: .medium, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))
            Spacer()
            Text(v).font(.system(size: 13, weight: .semibold, design: .monospaced))
                .foregroundStyle(LiquidGlass.primaryText)
        }
    }

    private var aboutBlock: some View {
        GlassCard(title: "About CodeGenie", icon: "info.circle.fill", tint: LiquidGlass.accent) {
            VStack(alignment: .leading, spacing: 6) {
                aboutRow("Version", "\(Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "0.1.0") (build \(Bundle.main.object(forInfoDictionaryKey: "CFBundleVersion") as? String ?? "1"))")
                aboutRow("Engine", "Genie Swarm — 8 agents")
                aboutRow("Theme", "iOS 26 Liquid Glass")
                aboutRow("Repo", "github.com/mvalasek77-droid/Mike_claw")
                Button {
                    showChangelog = true
                    Haptics.selection()
                } label: {
                    HStack {
                        Text("What's new")
                            .font(.system(size: 13, weight: .semibold, design: .rounded))
                        Spacer()
                        Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold))
                    }
                    .foregroundStyle(LiquidGlass.accent)
                    .padding(.top, 8)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Open changelog")
                Button {
                    showCrashLog = true
                    Haptics.selection()
                } label: {
                    HStack {
                        Text("Recent build failures")
                            .font(.system(size: 13, weight: .semibold, design: .rounded))
                        Spacer()
                        Image(systemName: "chevron.right").font(.system(size: 12, weight: .semibold))
                    }
                    .foregroundStyle(LiquidGlass.warning)
                    .padding(.top, 4)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Open recent build failures")
            }
        }
    }

    private func aboutRow(_ k: String, _ v: String) -> some View {
        HStack {
            Text(k).font(.system(size: 13, weight: .semibold, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
                .frame(width: 80, alignment: .leading)
            Text(v).font(.system(size: 13, weight: .medium, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText)
            Spacer()
        }
    }
}

// MARK: - Sub-views

private struct AuthModeRow: View {
    let mode: Credentials.AuthMode
    let selected: Bool
    let action: () -> Void

    var body: some View {
        Button(action: action) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(selected ? LiquidGlass.accent : LiquidGlass.primaryText.opacity(0.4))
                    .font(.system(size: 22))
                    .padding(.top, 1)
                VStack(alignment: .leading, spacing: 4) {
                    Text(mode.label)
                        .font(.system(size: 15, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText)
                    Text(mode.blurb)
                        .font(.system(size: 12, weight: .regular, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                        .multilineTextAlignment(.leading)
                }
                Spacer()
            }
            .padding(.vertical, 4)
        }
        .buttonStyle(.plain)
    }
}

private struct PlanPill: View {
    let label: String, subtitle: String, price: String, highlighted: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            Text(label)
                .font(.system(size: 13, weight: .bold, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText)
            Text(price)
                .font(.system(size: 18, weight: .bold, design: .rounded))
                .foregroundStyle(highlighted ? LiquidGlass.success : LiquidGlass.primaryText)
            Text(subtitle)
                .font(.caption2)
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
                .lineLimit(2)
        }
        .padding(10)
        .frame(maxWidth: .infinity, alignment: .leading)
        .background(.white.opacity(highlighted ? 0.10 : 0.04), in: RoundedRectangle(cornerRadius: 12))
        .overlay(
            RoundedRectangle(cornerRadius: 12)
                .strokeBorder(highlighted ? LiquidGlass.success.opacity(0.5) : .white.opacity(0.1))
        )
    }
}

private struct ModelRow: View {
    let model: AIModel
    let selected: Bool
    let onPick: () -> Void

    var body: some View {
        Button(action: onPick) {
            HStack(alignment: .top, spacing: 12) {
                Image(systemName: selected ? "largecircle.fill.circle" : "circle")
                    .foregroundStyle(selected ? LiquidGlass.accent : LiquidGlass.primaryText.opacity(0.4))
                    .padding(.top, 2)

                VStack(alignment: .leading, spacing: 4) {
                    HStack(spacing: 8) {
                        Text(model.displayName)
                            .font(.system(size: 15, weight: .semibold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                        TierBadge(tier: model.tier)
                        if model.isPremium {
                            Label("\(model.creditsPerBuild) credits", systemImage: "bolt.fill")
                                .font(.system(size: 10, weight: .bold, design: .rounded))
                                .labelStyle(.titleAndIcon)
                                .padding(.horizontal, 6).padding(.vertical, 2)
                                .background(LiquidGlass.warning.opacity(0.18), in: Capsule())
                                .foregroundStyle(LiquidGlass.warning)
                                .accessibilityLabel("Costs \(model.creditsPerBuild) credits per build")
                        }
                        Spacer()
                        Text(String(format: "$%.0f / $%.0f", model.inputUSDPerMTok, model.outputUSDPerMTok))
                            .font(.system(size: 12, weight: .medium, design: .monospaced))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.85))
                    }
                    Text(model.tagline)
                        .font(.system(size: 12, weight: .regular, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
                    Text("Best for: \(model.bestFor)")
                        .font(.caption2)
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.5))
                    if let note = model.note {
                        HStack(alignment: .top, spacing: 5) {
                            Image(systemName: "exclamationmark.circle.fill")
                                .font(.system(size: 10, weight: .bold))
                                .foregroundStyle(LiquidGlass.warning)
                                .accessibilityHidden(true)
                            Text(note)
                                .font(.caption2)
                                .foregroundStyle(LiquidGlass.warning.opacity(0.95))
                                .fixedSize(horizontal: false, vertical: true)
                        }
                        .padding(.top, 2)
                        .accessibilityElement(children: .combine)
                        .accessibilityLabel(note)
                    }
                }
            }
            .padding(.vertical, 10)
        }
        .buttonStyle(.plain)
    }
}

private struct TierBadge: View {
    let tier: AIModel.Tier
    var body: some View {
        Text(tier.label)
            .font(.system(size: 10, weight: .bold, design: .rounded))
            .padding(.horizontal, 6).padding(.vertical, 2)
            .background(tint, in: Capsule())
            .foregroundStyle(LiquidGlass.primaryText)
    }
    private var tint: Color {
        switch tier {
        case .frontier: LiquidGlass.warning
        case .flagship: LiquidGlass.accent
        case .balanced: LiquidGlass.accentSecondary
        case .fast:     LiquidGlass.success
        }
    }
}
