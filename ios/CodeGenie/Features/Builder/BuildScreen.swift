import SwiftUI

/// Shown while a build runs. Top half is the live progress orb + log,
/// bottom half is the BitDrop mini-game so the user has something fun to
/// do while they wait. The game has no effect on the build.
struct BuildScreen: View {
    @EnvironmentObject private var session: AppSession
    @Environment(\.dismiss) private var dismiss
    @Environment(\.openURL) private var openURL

    let initialJob: BuildJob
    /// When non-nil, BuildScreen attaches to an existing backend job
    /// (subscribes to its SSE stream) instead of starting a fresh
    /// build. Used by the Apps tab to open a forked / resumed job's
    /// live transcript without spending tokens.
    let attachToBackendID: String?
    /// The job we attach to on the next run. Starts as `attachToBackendID`
    /// and is cleared when the person taps "Try again", so a retry always
    /// starts a fresh build instead of re-attaching to one that failed —
    /// or that the server no longer has.
    @State private var attachID: String?
    /// Which agents have started and finished, from the server's events.
    @State private var agents = AgentProgress()
    /// Set when the person's AI provider refused the build (out of
    /// credits, bad key…), so the failure screen can say so and link to
    /// the fix.
    @State private var providerProblem: ProviderProblem?
    @State private var showSettingsSheet = false

    @State private var stage: BuildJob.Stage = .planning
    @State private var displayedLog: [LogLine] = []
    @State private var builderTask: Task<Void, Never>?
    @State private var showGame: Bool = true
    @State private var showDiffReview: Bool = false
    @State private var startedAt: Date = .now
    @State private var showAppleDevSetup: Bool = false
    @State private var showGitHubSetup: Bool = false
    @State private var githubSyncing: Bool = false
    @State private var jargonHelp: JargonTerm?
    @State private var shipBanner: String?
    @State private var showWhereIsMyApp: Bool = false
    @State private var showMoreSuccessActions: Bool = false
    @State private var hadConnection: Bool = false
    /// Why the build could not start, in words for the person waiting.
    @State private var startFailure: String?

    enum JargonTerm: String, Identifiable {
        case pipeline, bitdrop, perfection
        var id: String { rawValue }
        var title: String {
            switch self {
            case .pipeline:   "Pipeline"
            case .bitdrop:    "BitDrop"
            case .perfection: "Quality check"
            }
        }
        var body: String {
            switch self {
            case .pipeline:
                "Your app is written by a team of eight AI specialists, mostly one after another: Architect plans the structure, Coder writes the Swift, Designer does the screens, Integrator wires it together. Then Unit Tester and UI Tester write tests, and Code Reviewer and Security Auditor read the code for problems. Nothing is compiled or run on CodeGenie's server — that first happens when you open the project in Xcode on your Mac, which is where the tests run too."
            case .bitdrop:
                "A small built-in puzzle game so you have something to do while the AI works. It's optional and has no effect on your build — it only passes the time."
            case .perfection:
"CodeGenie reads through your finished project looking for the things that most often get a first app rejected or make it feel unfinished: leftover placeholder text, buttons without accessibility labels, missing privacy details, hard-coded secrets. It reads the code; it doesn't run the app, so it can't replace trying it yourself."
            }
        }
    }
    @State private var showSnapshots: Bool = false
    @State private var showSnapshotSettingsSheet: Bool = false
    @State private var perfectionRun: PerfectionRun?
    @State private var perfectionRunning: Bool = false
    @State private var perfectionError: String?
    @State private var perfectionAutostarted: Bool = false
    @StateObject private var game = BitDropGame()
    @StateObject private var swarm = SwarmClient()
    @StateObject private var costs = CostTracker(modelID: Credentials.shared.preferredModelID)
    @StateObject private var diffStream = DiffStream()
    @StateObject private var uploadProgress = UploadProgressTracker()

    /// Only ever used under UI tests. See `AppEnvironment`.
    private let builder: BuilderService = LocalSimulatedBuilder()
    /// Every build a person starts is a real one. The stand-in runs
    /// only when the test suite launches the app, so the screens can
    /// be exercised without a server or tokens.
    private var useRemote: Bool { !AppEnvironment.isUITesting }

    init(job: BuildJob, attachToBackendID: String? = nil) {
        self.initialJob = job
        self.attachToBackendID = attachToBackendID
        _attachID = State(initialValue: attachToBackendID)
    }

    var body: some View {
        ZStack {
            LiquidGlassBackground().ignoresSafeArea()
            VStack(spacing: 0) {
                topBar
                connectionBanner
                ScrollView {
                    VStack(spacing: 18) {
                        progressBlock
                        stageList
                        if showGame { gameBlock }
                        if useRemote { transcriptBlock }
                        if costs.capHit { costCapCallout }
                        else if costsNearingCap { costApproachingCallout }
                        WorkspaceFullBanner(tracker: costs) { showSnapshotSettingsSheet = true }
                        UploadProgressStrip(tracker: uploadProgress)
                        if !diffStream.pending.isEmpty { diffReviewCallout }
                        logBlock
                        Color.clear.frame(height: 24)
                    }
                    .padding(.horizontal, 18)
                    .padding(.top, 12)
                }
                .scrollIndicators(.hidden)
            }
            if stage == .readyForTest { successOverlay }
            if stage == .failed { failureOverlay }
        }
        .task { await runBuild() }
        .onChange(of: swarm.connectionState) { _, newState in
            if newState == .connected { hadConnection = true }
            // A terminal stream failure (server unreachable, or reconnects
            // exhausted) should stop pretending to work: show the failure
            // overlay with a clear reason and a Try again button, instead
            // of freezing on "Reconnecting…".
            if case .failed(let reason) = newState,
               stage != .readyForTest, stage != .shipping {
                startFailure = reason
                Motion.run(.spring(response: 0.5, dampingFraction: 0.85)) { stage = .failed }
            }
        }
        .onChange(of: stage) { _, newStage in
            session.updateStage(newStage, for: initialJob.id)
        }
        .onChange(of: swarm.jobGone) { _, gone in
            // The saved server id points at nothing now. Forget it so the
            // Apps tab and Home stop offering to resume a dead build.
            if gone { session.forgetBackendJob(for: initialJob.id) }
        }
        .sheet(isPresented: $showDiffReview) {
            DiffPreviewView(diffs: diffStream.pending) { decisions in
                Task {
                    try? await diffStream.submit(decisions: decisions)
                    showDiffReview = false
                    Haptics.success()
                }
            }
            .presentationDragIndicator(.visible)
            .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showSettingsSheet) {
            // Fix a rejected key or pick another model without leaving
            // the build; the failure screen's Try again picks it up.
            SettingsView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showAppleDevSetup) {
            AppleDevWalkthroughView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showGitHubSetup) {
            GitHubSetupView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showWhereIsMyApp) {
            WhereIsMyAppView(
                job: initialJob,
                exportURL: swarm.jobID.flatMap { swarm.exportURL(jobID: $0) }
            )
            .presentationDragIndicator(.visible)
            .presentationBackground(.ultraThinMaterial)
        }
        .sheet(item: $jargonHelp) { term in
            jargonExplainSheet(term)
                .presentationDetents([.medium])
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showSnapshotSettingsSheet) {
            SnapshotCapSettingsView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showSnapshots) {
            if let jobID = swarm.jobID {
                SnapshotPickerView(
                    jobID: jobID,
                    client: swarm,
                    onFork: { newID in
                        session.adoptForkedJob(
                            originalDescription: initialJob.description,
                            newID: newID
                        )
                    }
                )
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
            }
        }
        .onDisappear {
            builderTask?.cancel()
            builder.cancel(initialJob.id)
            swarm.closeStream()
        }
    }

    // MARK: Sections

    @ViewBuilder
    private var connectionBanner: some View {
        switch swarm.connectionState {
        case .reconnecting(let attempt, let max):
            HStack(spacing: 8) {
                ProgressView()
                    .tint(.white)
                    .controlSize(.small)
                Text("Reconnecting (\(attempt)/\(max))…")
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(.white.opacity(0.9))
            }
            .frame(maxWidth: .infinity)
            .padding(.vertical, 6)
            .background(LiquidGlass.warning.opacity(0.85))
        case .disconnected where hadConnection && stage != .readyForTest && stage != .failed:
            Button {
                swarm.resumeStream()
            } label: {
                HStack(spacing: 8) {
                    Image(systemName: "wifi.slash")
                        .font(.system(size: 12, weight: .semibold))
                    Text("Disconnected — tap to reconnect")
                        .font(.system(size: 12, weight: .medium, design: .rounded))
                }
                .foregroundStyle(.white.opacity(0.9))
                .frame(maxWidth: .infinity)
                .padding(.vertical, 6)
                .background(LiquidGlass.error.opacity(0.75))
            }
            .buttonStyle(.plain)
        default:
            EmptyView()
        }
    }

    private var topBar: some View {
        HStack {
            Button {
                builderTask?.cancel()
                builder.cancel(initialJob.id)
                Haptics.warning()
                dismiss()
            } label: {
                Image(systemName: "chevron.down")
                    .font(.system(size: 16, weight: .semibold))
                    .padding(10)
                    .background(.white.opacity(0.08), in: Circle())
                    .foregroundStyle(LiquidGlass.primaryText)
            }
            .accessibilityLabel("Minimize build")
            Spacer()
            VStack(spacing: 4) {
                Text(initialJob.description.title)
                    .font(.system(size: 16, weight: .semibold, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText)
                    .lineLimit(1)
                    .truncationMode(.middle)
                if useRemote { PauseStatusBadge(swarm: swarm) }
            }
            Spacer()
            if let jobID = swarm.jobID, useRemote {
                let haltedOrHalting = swarm.isPaused || swarm.pauseRequested
                Button { Task { await togglePause(jobID: jobID) } } label: {
                    Image(systemName: haltedOrHalting ? "play.fill" : "pause.fill")
                        .font(.system(size: 14, weight: .semibold))
                        .padding(10)
                        .background(.white.opacity(0.08), in: Circle())
                        .foregroundStyle(haltedOrHalting ? LiquidGlass.success : LiquidGlass.primaryText)
                }
                .disabled(stage == .failed || stage.isTerminalSuccess)
                .accessibilityLabel(haltedOrHalting ? "Continue build" : "Pause build")
                Button { showSnapshots = true } label: {
                    Image(systemName: "clock.arrow.circlepath")
                        .font(.system(size: 14, weight: .semibold))
                        .padding(10)
                        .background(.white.opacity(0.08), in: Circle())
                        .foregroundStyle(LiquidGlass.primaryText)
                }
                .accessibilityLabel("Open snapshots")
                Button { Task { await saveCheckpoint(jobID: jobID) } } label: {
                    Image(systemName: "bookmark.fill")
                        .font(.system(size: 14, weight: .semibold))
                        .padding(10)
                        .background(.white.opacity(0.08), in: Circle())
                        .foregroundStyle(LiquidGlass.primaryText)
                }
                .accessibilityLabel("Save checkpoint")
            }
            Button { showGame.toggle(); Haptics.selection() } label: {
                Image(systemName: showGame ? "gamecontroller.fill" : "gamecontroller")
                    .font(.system(size: 16, weight: .semibold))
                    .padding(10)
                    .background(.white.opacity(0.08), in: Circle())
                    .foregroundStyle(LiquidGlass.primaryText)
            }
            .accessibilityLabel(showGame ? "Hide BitDrop" : "Show BitDrop")
        }
        .padding(.horizontal, 16).padding(.top, 12).padding(.bottom, 8)
    }

    private var progressBlock: some View {
        GlassSurface(tier: .deep) {
            VStack(spacing: 14) {
                TimelineView(.periodic(from: startedAt, by: 1)) { context in
                    ProgressOrb(progress: displayedProgress, label: stage.label,
                                subtitle: progressSubtitle(now: context.date))
                }
                HStack(spacing: 8) {
                    // Real elapsed time. There is no honest ETA: a build's
                    // length depends on the model and the app, so we don't
                    // invent one.
                    TimelineView(.periodic(from: startedAt, by: 1)) { context in
                        StatPill(label: "Elapsed",
                                 value: ElapsedText.format(context.date.timeIntervalSince(startedAt)),
                                 icon: "timer")
                    }
                    StatPill(label: "Score", value: "\(game.score)", icon: "star.fill")
                    if useRemote {
                        CostBadge(tracker: costs)
                        RetryBadge(tracker: costs)
                    }
                }
            }
            .padding(20)
            .frame(maxWidth: .infinity)
        }
    }

    /// One-line preview row with a "What's this?" link. Tapping the
    /// link opens a focused explainer sheet so the user can learn the
    /// term without losing their place in the build.
    private func jargonTip(_ preview: String, action: @escaping () -> Void) -> some View {
        Button(action: { Haptics.selection(); action() }) {
            HStack(alignment: .top, spacing: 6) {
                Image(systemName: "info.circle.fill")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(LiquidGlass.accent.opacity(0.9))
                    .padding(.top, 2)
                Text(preview)
                    .font(.system(size: 11, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                    .multilineTextAlignment(.leading)
                    .fixedSize(horizontal: false, vertical: true)
                Spacer(minLength: 0)
            }
            .padding(8)
            .background(.white.opacity(0.04), in: RoundedRectangle(cornerRadius: 8))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Open a longer explanation")
    }

    private func jargonExplainSheet(_ term: JargonTerm) -> some View {
        ZStack {
            LiquidGlassBackground().ignoresSafeArea()
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    HStack(spacing: 10) {
                        Image(systemName: "info.circle.fill")
                            .font(.system(size: 28, weight: .bold))
                            .foregroundStyle(LiquidGlass.accent)
                        Text(term.title)
                            .font(.system(size: 26, weight: .bold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                    }
                    Text(term.body)
                        .font(.system(size: 14, weight: .regular, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.85))
                        .lineSpacing(3)
                    PrimaryButton(title: "Got it", systemImage: "checkmark", style: .filled) {
                        Haptics.selection()
                        jargonHelp = nil
                    }
                }
                .padding(.horizontal, 22)
                .padding(.top, 18)
            }
            .scrollIndicators(.hidden)
        }
    }

    private var stageList: some View {
        GlassCard(title: "Pipeline", icon: "list.bullet.rectangle", tint: LiquidGlass.accent) {
            VStack(alignment: .leading, spacing: 8) {
                jargonTip("Each row is one of the 8 AI agents working on your app. A tick means that agent has finished; the spinner shows who's working now.") {
                    jargonHelp = .pipeline
                }
                if useRemote {
                    ForEach(AgentProgress.standardAgents, id: \.self) { name in
                        AgentRow(name: name, state: stage.isTerminalSuccess ? .done : agents.state(of: name))
                    }
                } else {
                    // Offline builder used by the UI tests only.
                    ForEach(BuildJob.Stage.allCases.filter { $0 != .failed && $0 != .shipping }, id: \.self) { s in
                        PipelineRow(stage: s, current: stage)
                    }
                }
            }
        }
    }

    private var gameBlock: some View {
        GlassCard(title: "BitDrop", icon: "square.stack.3d.up.fill", tint: LiquidGlass.accentSecondary) {
            VStack(spacing: 10) {
                jargonTip("A small puzzle to play while CodeGenie builds. Totally optional.") { jargonHelp = .bitdrop }
                BitDropView(game: game)
                Text("Clear rows of Swift symbols while your app builds.")
                    .font(.system(size: 12, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
                    .multilineTextAlignment(.center)
            }
        }
    }

    private var transcriptBlock: some View {
        GlassCard(title: "Live transcript", icon: "waveform", tint: LiquidGlass.accent) {
            TranscriptView(client: swarm)
        }
    }

    /// True when the live spend has crossed 80% of the cap but the cap
    /// itself hasn't been hit yet. Gives the user a chance to lift the
    /// cap or stop deliberately before the build halts mid-agent.
    private var costsNearingCap: Bool {
        guard let cap = costs.backendCapUSD, cap > 0 else { return false }
        return costs.backendSpendUSD >= cap * 0.8
    }

    private var costApproachingCallout: some View {
        GlassSurface(tier: .raised, corner: 18) {
            HStack(spacing: 12) {
                Image(systemName: "gauge.with.dots.needle.67percent")
                    .font(.system(size: 22, weight: .bold))
                    .foregroundStyle(LiquidGlass.warning)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(LiquidGlass.warning.opacity(0.18)))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Spend approaching cap")
                        .font(.system(size: 14, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText)
                    Text(costs.backendCapUSD.map {
                        String(format: "$%.2f of $%.2f used. Build will pause if it crosses.", costs.backendSpendUSD, $0)
                    } ?? "Approaching the safety cap.")
                    .font(.system(size: 11, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                }
                Spacer()
            }
            .padding(12)
        }
    }

    /// Shown when the build's `stage` flips to `.failed`. Replaces the
    /// silent "✗ build failed" log line with an actionable surface:
    /// last log lines, a retry CTA, and a "save and exit" escape hatch.
    private var failureOverlay: some View {
        ZStack {
            Color.black.opacity(0.55).ignoresSafeArea()
            GlassSurface(tier: .deep) {
                ScrollView {
                    VStack(spacing: 14) {
                        Image(systemName: providerProblem?.fix == .openBilling ? "creditcard.trianglebadge.exclamationmark" : "xmark.octagon.fill")
                            .font(.system(size: 56, weight: .bold))
                            .foregroundStyle((providerProblem == nil ? LiquidGlass.error : LiquidGlass.warning).opacity(0.85))
                            .accessibilityHidden(true)
                        Text(providerProblem?.title ?? "Build failed")
                            .font(.system(size: 24, weight: .bold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                            .multilineTextAlignment(.center)
                        Text(startFailure ?? "Something tripped during the build. The transcript below has the last few lines — usually that's enough to spot what went wrong.")
                            .font(.system(size: 13, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.8))
                            .multilineTextAlignment(.center)
                        if let problem = providerProblem {
                            if let title = problem.fixButtonTitle {
                                PrimaryButton(title: title,
                                              systemImage: problem.fix == .openBilling ? "arrow.up.right.square" : "gearshape.fill",
                                              style: .filled) {
                                    Haptics.selection()
                                    if let url = problem.fixURL { openURL(url) } else { showSettingsSheet = true }
                                }
                            }
                            Text(problem.chargeNote)
                                .font(.system(size: 12, weight: .regular, design: .rounded))
                                .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
                                .multilineTextAlignment(.center)
                        } else {
                            recentLogTail
                        }
                        PrimaryButton(title: "Try again", systemImage: "arrow.clockwise", style: .filled) {
                            Task { await runBuild() }
                        }
                        if let jobID = swarm.jobID, !swarm.jobGone {
                            PrimaryButton(title: "Resume from last checkpoint", systemImage: "clock.arrow.circlepath", style: .glass) {
                                Task {
                                    do {
                                        try await swarm.resume(jobID: jobID)
                                        Haptics.success()
                                    } catch {
                                        Haptics.error()
                                        if (error as? SwarmError)?.statusCode == 404 {
                                            session.forgetBackendJob(for: initialJob.id)
                                        }
                                        // The server keeps jobs in memory — after a
                                        // restart the checkpoint is gone, so resume
                                        // 404s. Surface that and steer to a fresh run.
                                        startFailure = "Couldn't resume that build (the server no longer has it — jobs are cleared when the server restarts). Tap “Try again” to start it fresh."
                                    }
                                }
                            }
                        }
                        Button("Close — I'll look at this later") {
                            Haptics.selection()
                            dismiss()
                        }
                        .font(.system(size: 13, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.55))
                    }
                    .padding(24)
                }
                .frame(maxHeight: 540)
                .scrollIndicators(.hidden)
            }
            .padding(.horizontal, 28)
        }
        .transition(.opacity)
        .accessibilityElement(children: .contain)
        .accessibilityLabel("Build failed. Try again, resume from checkpoint, or close.")
    }

    private var recentLogTail: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(displayedLog.suffix(5)) { line in
                Text(line.text)
                    .font(.system(size: 11, weight: .regular, design: .monospaced))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                    .lineLimit(2)
                    .truncationMode(.middle)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(12)
        .background(.black.opacity(0.35), in: RoundedRectangle(cornerRadius: 10))
    }

    private var costCapCallout: some View {
        GlassSurface(tier: .deep, corner: 18) {
            HStack(spacing: 12) {
                Image(systemName: "exclamationmark.triangle.fill")
                    .font(.system(size: 22, weight: .bold))
                    .foregroundStyle(LiquidGlass.warning)
                    .frame(width: 44, height: 44)
                    .background(Circle().fill(LiquidGlass.warning.opacity(0.18)))
                VStack(alignment: .leading, spacing: 2) {
                    Text("Cost cap hit")
                        .font(.system(size: 15, weight: .semibold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText)
                    Text(costs.backendCapUSD.map {
                        String(format: "Stopped at $%.3f of $%.2f cap", costs.backendSpendUSD, $0)
                    } ?? "Build halted by the cost cap.")
                    .font(.system(size: 12, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                }
                Spacer()
                Button { Task { await liftCapAndResume() } } label: {
                    Text("Lift cap × 2")
                        .font(.system(size: 13, weight: .semibold, design: .rounded))
                        .padding(.horizontal, 12).padding(.vertical, 8)
                        .background(LiquidGlass.auroraGradient.opacity(0.85), in: Capsule())
                        .foregroundStyle(LiquidGlass.primaryText)
                }
                .buttonStyle(.plain)
                .accessibilityLabel("Double the cap and resume the build")
            }
            .padding(14)
        }
    }

    private var diffReviewCallout: some View {
        Button { showDiffReview = true; Haptics.selection() } label: {
            GlassSurface(tier: .deep, corner: 18) {
                HStack(spacing: 12) {
                    Image(systemName: "doc.text.magnifyingglass")
                        .font(.system(size: 22, weight: .bold))
                        .foregroundStyle(LiquidGlass.accentSecondary)
                        .frame(width: 44, height: 44)
                        .background(Circle().fill(LiquidGlass.accentSecondary.opacity(0.18)))
                    VStack(alignment: .leading, spacing: 2) {
                        Text("\(diffStream.pending.count) changes proposed")
                            .font(.system(size: 15, weight: .semibold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                        Text("Review and apply selectively")
                            .font(.system(size: 12, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
                    }
                    Spacer()
                    Image(systemName: "chevron.right").foregroundStyle(LiquidGlass.primaryText.opacity(0.55))
                }
                .padding(14)
            }
        }
        .buttonStyle(.plain)
    }

    private var logBlock: some View {
        GlassCard(title: "Build log", icon: "terminal.fill", tint: LiquidGlass.success) {
            VStack(alignment: .leading, spacing: 4) {
                ForEach(displayedLog) { line in
                    HStack(alignment: .top, spacing: 8) {
                        Text(line.time)
                            .font(.system(size: 11, weight: .regular, design: .monospaced))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.4))
                        Text(line.text)
                            .font(.system(size: 12, weight: .regular, design: .monospaced))
                            .foregroundStyle(line.tone.color)
                            .frame(maxWidth: .infinity, alignment: .leading)
                    }
                }
            }
        }
    }

    private var successOverlay: some View {
        ZStack {
            Color.black.opacity(0.45).ignoresSafeArea()
            GlassSurface(tier: .deep) {
                ScrollView {
                    VStack(spacing: 14) {
                        Image(systemName: "checkmark.seal.fill")
                            .font(.system(size: 56, weight: .bold))
                            .foregroundStyle(LiquidGlass.success)
                            .accessibilityHidden(true)
                        Text("Your app is built")
                            .font(.system(size: 24, weight: .bold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                        Text("Built — but not yet tested. AI wrote it and nobody has seen it run. Next, put it on your iPhone and try it; the guide takes you through that one step at a time.")
                            .font(.system(size: 14, weight: .regular, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.8))
                            .multilineTextAlignment(.center)
                        if let perfectionRun {
                            perfectionSummary(perfectionRun)
                        } else if perfectionRunning {
                            HStack(spacing: 8) {
                                ProgressView().controlSize(.small).tint(LiquidGlass.accent)
                                Text("Checking it for common App Store problems…")
                                    .font(.system(size: 12, weight: .medium, design: .rounded))
                                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                            }
                        }
                        successActions
                    }
                    .padding(24)
                }
                .frame(maxHeight: 620)
                .scrollIndicators(.hidden)
            }
            .padding(.horizontal, 28)
        }
        .transition(.opacity)
    }

    /// Everything the user can do once the build is green.
    ///
    /// Split out of `successOverlay` because a ViewBuilder block takes
    /// at most ten children and that stack had grown to fourteen.
    @ViewBuilder
    private var successActions: some View {
        // One obvious next step, one way to look, one way out. The
        // rest is real but not what a first build needs in its face.
        PrimaryButton(title: "Put it on my iPhone", systemImage: "iphone.gen3", style: .filled) {
            // Keep the original id — ASCSubmissionStore keys its saved
            // progress on it, and Home looks the job back up in
            // recentJobs by the same id.
            session.openAppStoreConnect(for: initialJob)
        }
        .accessibilityHint("Opens the step-by-step guide: Xcode on your Mac, TestFlight, then testing. Your progress is saved.")
        PrimaryButton(title: "See what was built", systemImage: "doc.text.magnifyingglass", style: .glass) {
            session.openPreview(for: initialJob)
        }
        Button {
            Haptics.selection()
            dismiss()
        } label: {
            Text("Done for now")
                .font(.system(size: 15, weight: .semibold, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                .frame(maxWidth: .infinity, minHeight: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityHint("Returns to Home. Your app stays in the Apps tab.")

        DisclosureGroup("More options", isExpanded: $showMoreSuccessActions) {
            VStack(spacing: 10) {
                appLocationCard
                if let jobID = swarm.jobID {
                    PrimaryButton(
                        title: perfectionRunning ? "Checking…" : "Run the quality check again",
                        systemImage: "checkmark.shield",
                        style: .glass
                    ) {
                        Task { await runPerfection(jobID: jobID) }
                    }
                    .disabled(perfectionRunning)
                }
                PrimaryButton(
                    title: githubSyncing ? "Pushing to GitHub…" : "Back up to GitHub",
                    systemImage: "chevron.left.forwardslash.chevron.right",
                    style: .glass
                ) {
                    Task { await backupToGitHub() }
                }
                .disabled(githubSyncing)
            }
            .padding(.top, 10)
        }
        .font(.system(size: 13, weight: .semibold, design: .rounded))
        .tint(LiquidGlass.primaryText.opacity(0.6))

        if let perfectionError {
            Text(perfectionError)
                .font(.system(size: 12, weight: .semibold, design: .rounded))
                .foregroundStyle(LiquidGlass.error.opacity(0.9))
                .multilineTextAlignment(.center)
        }
        if let banner = shipBanner {
            Text(banner)
                .font(.system(size: 12, weight: .medium, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))
                .multilineTextAlignment(.center)
                .transition(.opacity)
        }
    }

    private var appLocationCard: some View {
        Button {
            Haptics.selection()
            showWhereIsMyApp = true
        } label: {
            VStack(alignment: .leading, spacing: 8) {
                HStack(spacing: 8) {
                    Image(systemName: "tray.full.fill")
                        .font(.system(size: 14, weight: .bold))
                        .foregroundStyle(LiquidGlass.accent)
                    Text("Where is my app?")
                        .font(.system(size: 13, weight: .bold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText)
                    Spacer()
                    Image(systemName: "chevron.right")
                        .font(.system(size: 11, weight: .semibold))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.45))
                }
                VStack(alignment: .leading, spacing: 4) {
                    locationRow(icon: "square.grid.2x2.fill", text: "Apps tab — tap to reopen any time")
                    locationRow(icon: "square.and.arrow.down", text: "Download — save the Xcode project as a zip")
                    locationRow(icon: "chevron.left.forwardslash.chevron.right", text: "GitHub — back up so you never lose it")
                    locationRow(icon: "iphone.gen3", text: "Your iPhone — via Apple's TestFlight")
                }
            }
            .padding(12)
            .background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .overlay(RoundedRectangle(cornerRadius: 14, style: .continuous).strokeBorder(.white.opacity(0.1)))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Where is my app? Saved in the Apps tab, downloadable as a project, backed up to GitHub, or installed via TestFlight.")
        .accessibilityHint("Opens a full explanation of each place")
    }

    private func locationRow(icon: String, text: String) -> some View {
        HStack(spacing: 6) {
            Image(systemName: icon)
                .font(.system(size: 10, weight: .semibold))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.5))
                .frame(width: 16)
            Text(text)
                .font(.system(size: 12, weight: .medium, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
        }
    }

    private func perfectionSummary(_ run: PerfectionRun) -> some View {
        VStack(alignment: .leading, spacing: 9) {
            HStack(spacing: 10) {
                Image(systemName: run.isReady ? "checkmark.shield.fill" : "exclamationmark.shield.fill")
                    .font(.system(size: 18, weight: .bold))
                    .foregroundStyle(run.isReady ? LiquidGlass.success : LiquidGlass.warning)
                    .accessibilityHidden(true)
                VStack(alignment: .leading, spacing: 2) {
                    Text("Quality check")
                        .font(.system(size: 13, weight: .bold, design: .rounded))
                        .foregroundStyle(LiquidGlass.primaryText)
                    Text("\(run.gateLabel) · \(Int(run.score))/100 · \(run.filesScanned) file\(run.filesScanned == 1 ? "" : "s") read")
                        .font(.system(size: 11, weight: .semibold, design: .monospaced))
                        .foregroundStyle(LiquidGlass.primaryText.opacity(0.65))
                }
                Spacer()
            }
            Text(run.summary)
                .font(.system(size: 12, weight: .regular, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))
                .fixedSize(horizontal: false, vertical: true)
            if let top = run.findings.first {
                Text(top.recommendation ?? top.title)
                    .font(.system(size: 11, weight: .medium, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.62))
                    .lineLimit(3)
            }
        }
        .padding(.vertical, 4)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("Quality check: \(run.gateLabel), \(Int(run.score)) out of 100")
    }

    // MARK: Build coroutine

    private func runBuild() async {
        builderTask?.cancel()
        startedAt = .now
        startFailure = nil
        providerProblem = nil
        if stage == .failed {
            // "Try again" means start over. Re-attaching to the job that
            // just failed (or that the server has forgotten) would only
            // fail the same way again.
            stage = .planning
            attachID = nil
            agents = AgentProgress()
        }
        Telemetry.shared.recordBuildStarted()
        if useRemote {
            await runRemoteBuild()
        } else {
            builderTask = Task {
                await builder.start(initialJob) { newStage in
                    Motion.run(.spring(response: 0.5, dampingFraction: 0.85)) {
                        stage = newStage
                    }
                    appendLog(for: newStage)
                    if newStage == .readyForTest || newStage == .failed {
                        Telemetry.shared.recordBuildFinished(
                            succeeded: newStage == .readyForTest,
                            retries: costs.retryAttempts,
                            secondsElapsed: Date().timeIntervalSince(startedAt)
                        )
                    }
                }
            }
        }
    }

    private func runRemoteBuild() async {
        session.activeSwarmClient = swarm
        costs.bind(to: swarm)
        diffStream.bind(to: swarm)
        uploadProgress.bind(to: swarm)
        CustomAgentLog.shared.bind(to: swarm)
        JobCostLog.shared.bind(to: swarm)
        do {
            // Attach to an existing backend job (forked / resumed)
            // instead of starting a new build. We don't burn tokens
            // when the user is just inspecting a job's live state.
            let id: String
            if let backendID = attachID {
                id = backendID
            } else {
                id = try await swarm.startBuild(spec: AppSpec(initialJob.description))
                session.attachBackendJobID(id, to: initialJob)
                session.registerBackendJob(backendID: id, description: initialJob.description)
            }
            swarm.openStream(jobID: id) { event in
                Task { @MainActor in
                    // The agents' own start/finish events are the real
                    // progress signal: job.state changes only a few times,
                    // and "planning" alone is minutes of one agent's work.
                    if event.type == "agent.started", let name = event.agent {
                        agents.agentStarted(name)
                        push(.accent, formattedTime(), "▶ \(name) started")
                    } else if event.type == "agent.finished", let name = event.agent {
                        agents.agentFinished(name)
                        let ms = (event.payload["duration_ms"] as? Int) ?? 0
                        let tools = (event.payload["tool_calls"] as? Int) ?? 0
                        push(.ok, formattedTime(),
                             "✓ \(name) finished in \(ElapsedText.format(Double(ms) / 1000)) · \(tools) step\(tools == 1 ? "" : "s")")
                    }
                    // Mirror backend stage into the local UI.
                    if event.type == "job.state",
                       let s = event.payload["state"] as? String {
                        // Only states that represent real forward progress
                        // move the bar. Control states — paused, resumed,
                        // resuming — and anything unrecognised must leave the
                        // stage alone. Mapping them to .planning (the old
                        // `default`) snapped a running build back to 5%.
                        let mapped: BuildJob.Stage?
                        switch s {
                        case "planning":  mapped = .planning
                        case "building":  mapped = .generatingUI
                        case "testing":   mapped = .linting
                        case "succeeded": mapped = .readyForTest
                        case "failed":    mapped = .failed
                        default:          mapped = nil
                        }
                        if let mapped {
                            // The server now says why a build stopped; show
                            // that instead of the generic "something tripped".
                            if mapped == .failed {
                                let why = event.payload["error"] as? String
                                // A provider refusal (no credits, bad key…)
                                // gets its own title and a button to fix it.
                                providerProblem = ProviderProblem(
                                    code: event.payload["error_code"] as? String,
                                    provider: event.payload["provider"] as? String,
                                    message: why
                                )
                                if let why, !why.isEmpty {
                                    startFailure = providerProblem != nil ? why : "The build stopped on the server: \(why)"
                                }
                            }
                            let changed = mapped != stage
                            Motion.run(.spring(response: 0.5, dampingFraction: 0.85)) { stage = mapped }
                            // Real status only — the canned lines in
                            // appendLog(for:) belong to the offline test
                            // builder. Every reconnect replays the current
                            // status, so log it only when it changes.
                            if changed {
                                push(mapped == .failed ? .err : .info, formattedTime(), "status: \(s)")
                            }
                            if mapped == .readyForTest {
                                session.clearResumeRecord()
                                startPerfectionIfNeeded(jobID: id)
                                keepProjectCopy(backendID: id)
                            }
                        }
                    }
                }
            }
        } catch {
            // Say so. This used to fall through to a timer that walked
            // the progress bar to "Your app is built" with nothing
            // behind it.
            let reason = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            push(.warn, formattedTime(), "couldn't start the build: \(reason)")
            startFailure = Self.startFailureMessage(reason)
            Telemetry.shared.recordBuildFinished(
                succeeded: false,
                retries: 0,
                secondsElapsed: Date().timeIntervalSince(startedAt)
            )
            Motion.run(.spring(response: 0.5, dampingFraction: 0.85)) { stage = .failed }
            Haptics.error()
        }
    }

    private static func startFailureMessage(_ reason: String) -> String {
        // Be honest about where a build actually runs. The app is a
        // client; the AI that assembles your app runs on the build
        // service. If that service can't be reached, no build can
        // start — and that is a hosting/connection problem, not
        // anything the user typed. Don't send a first-timer hunting
        // for a setting they have no reason to touch.
        "The build didn't start, so nothing was made and nothing was charged. CodeGenie couldn't reach the build service that assembles your app. \(reason) Check your internet connection. If it keeps happening, the build service may not be available yet — that's on our side, not anything you did. (Power user mode in Settings lets you point CodeGenie at your own build server.)"
    }

    private func formattedTime() -> String {
        let f = DateFormatter(); f.dateFormat = "HH:mm:ss"
        return f.string(from: .now)
    }

    private func runPerfection(jobID: String) async {
        perfectionRunning = true
        perfectionError = nil
        defer { perfectionRunning = false }
        do {
            let run = try await swarm.runPerfection(jobID: jobID)
            perfectionRun = run
            shipBanner = run.isReady
                ? "Quality check passed."
                : "The quality check found things to fix before you submit."
            if run.isReady { Haptics.success() } else { Haptics.warning() }
        } catch {
            perfectionError = "Could not run Perfection Mode: \(error)"
            Haptics.error()
        }
    }

    private func startPerfectionIfNeeded(jobID: String) {
        guard !perfectionAutostarted, !perfectionRunning, perfectionRun == nil else { return }
        perfectionAutostarted = true
        shipBanner = nil
        Task { await runPerfection(jobID: jobID) }
    }

    /// Wired to the "Back up to GitHub" CTA in the success overlay.
    /// Pushes the finished workspace to the user's configured GitHub
    /// repo on a fresh branch. If no GitHub credentials are set yet,
    /// opens the walkthrough first.
    private func backupToGitHub() async {
        let creds = Credentials.shared
        guard creds.hasGithub else {
            showGitHubSetup = true
            Haptics.warning()
            return
        }
        let repoSlug = creds.githubDefaultRepo.isEmpty
            ? "\(creds.githubUsername)/\(slugify(initialJob.description.title))"
            : creds.githubDefaultRepo
        guard let jobID = swarm.jobID else {
            shipBanner = "No active job to back up."
            Haptics.error()
            return
        }
        githubSyncing = true
        defer { githubSyncing = false }
        let config = GitHubSyncConfig(
            repoURL: "https://github.com/\(repoSlug).git",
            branch: "codegenie/\(initialJob.description.title.lowercased().replacingOccurrences(of: " ", with: "-"))",
            commitMessage: "CodeGenie build: \(initialJob.description.title)",
            token: creds.githubPAT,
            openPR: false
        )
        do {
            let result = try await swarm.syncGitHub(jobID: jobID, config: config)
            shipBanner = result.ok
                ? "Pushed to \(result.remote) on \(result.branch)"
                : "GitHub push failed."
            Haptics.success()
        } catch {
            shipBanner = "GitHub push failed: \(error)"
            Haptics.error()
        }
    }

    /// Lowercases + replaces spaces/punctuation with hyphens so we
    /// produce a repo name that GitHub accepts.
    private func slugify(_ s: String) -> String {
        let allowed = CharacterSet.alphanumerics.union(.init(charactersIn: "-_"))
        let scalars = s.lowercased().replacingOccurrences(of: " ", with: "-").unicodeScalars
        return String(String.UnicodeScalarView(scalars.map { allowed.contains($0) ? $0 : Unicode.Scalar("-") }))
    }

    private func saveCheckpoint(jobID: String) async {
        do {
            let label = try await swarm.snapshot(jobID: jobID)
            shipBanner = "Checkpoint saved: \(label)"
            Haptics.success()
        } catch {
            shipBanner = "Snapshot failed: \(error)"
            Haptics.error()
        }
    }

    /// Save the finished project on this iPhone straight away, so the
    /// guide can still send it to the Mac after the server restarts
    /// (which clears its copy). Quiet: the guide fetches it again if this
    /// didn't finish.
    private func keepProjectCopy(backendID: String) {
        let jobID = initialJob.id
        Task {
            guard let downloaded = try? await swarm.downloadExport(jobID: backendID) else { return }
            if (try? ProjectArchiveStore.keep(downloaded, for: jobID)) != nil {
                push(.ok, formattedTime(), "✓ project saved on this iPhone")
            }
        }
    }

    private func togglePause(jobID: String) async {
        do {
            if swarm.isPaused || swarm.pauseRequested {
                try await swarm.unpause(jobID: jobID)
                shipBanner = "Build continuing."
            } else {
                try await swarm.pause(jobID: jobID)
                shipBanner = swarm.isPaused
                    ? "Paused. Nothing more is spent until you continue."
                    : "Pausing — the build stops before its next AI call, usually within a minute. Nothing more is spent while it's paused."
            }
            Haptics.selection()
        } catch {
            shipBanner = "Pause/continue failed: \(error)"
            Haptics.error()
        }
    }

    /// Wired to the "Lift cap × 2" callout that appears when the
    /// backend halts the build via cost.cap_hit. We bump the cap
    /// 2× (or +$5 minimum), persist it, then POST /resume so the
    /// orchestrator picks up from the latest checkpoint.
    private func liftCapAndResume() async {
        guard let jobID = swarm.jobID else { return }
        let current = Credentials.shared.costCapUSD ?? costs.backendCapUSD ?? 5.0
        let newCap = max(current * 2.0, current + 5.0)
        Credentials.shared.setCostCap(newCap)
        do {
            try await swarm.resume(jobID: jobID)
            shipBanner = String(format: "Cap lifted to $%.2f — resuming.", newCap)
            Haptics.success()
        } catch {
            shipBanner = "Resume failed: \(error)"
            Haptics.error()
        }
    }

    /// Single source of truth — see `AppBundleID`.
    private func defaultBundleID(for title: String) -> String {
        initialJob.bundleID ?? AppBundleID.make(title: title)
    }

    private func appendLog(for stage: BuildJob.Stage) {
        let formatter = DateFormatter()
        formatter.dateFormat = "HH:mm:ss"
        let time = formatter.string(from: .now)
        switch stage {
        case .planning:
            push(.info, time, "↪ planning architecture")
            push(.info, time, "  · screens: 4   · models: 3   · services: 2")
        case .scaffolding:
            push(.info, time, "↪ xcodebuild -create-xcframework")
            push(.dim,  time, "  Project.pbxproj written (1.2 KB)")
        case .generatingUI:
            push(.accent, time, "✻ generating SwiftUI views")
            push(.dim,    time, "  HomeView.swift, DetailView.swift…")
        case .wiringLogic:
            push(.accent, time, "✻ wiring view-models + services")
        case .linting:
            push(.warn, time, "⚠ swiftlint: 2 warnings, 0 errors")
            push(.dim,  time, "  auto-fixed.")
        case .buildingIPA:
            push(.info, time, "↪ xcodebuild archive -scheme App")
        case .readyForTest:
            push(.ok, time, "✓ build succeeded — .app ready")
        case .shipping:
            push(.ok, time, "✓ archive uploaded to App Store Connect")
        case .failed:
            push(.err, time, "✗ build failed — see diagnostics")
        }
    }

    private func push(_ tone: LogLine.Tone, _ time: String, _ text: String) {
        displayedLog.append(LogLine(time: time, text: text, tone: tone))
    }

    /// For a real build, the bar follows finished agents, so it moves
    /// during the long "planning" step instead of sitting at 5%. Terminal
    /// states keep their own value.
    private var displayedProgress: Double {
        guard useRemote, stage != .failed, !stage.isTerminalSuccess else { return stage.progress }
        return max(stage.progress, agents.fraction)
    }

    /// Who is working right now and for how long, when we know; otherwise
    /// the stage's own description.
    private func progressSubtitle(now: Date) -> String {
        guard useRemote, stage != .failed, !stage.isTerminalSuccess,
              let status = agents.statusLine else { return stage.humanCopy }
        var line = "\(agents.countLine) · \(status)"
        if let since = agents.currentSince {
            line += " for \(ElapsedText.format(now.timeIntervalSince(since)))"
        }
        return line
    }

    private struct LogLine: Identifiable {
        let id = UUID()
        let time: String
        let text: String
        let tone: Tone
        enum Tone {
            case info, accent, ok, warn, err, dim
            var color: Color {
                switch self {
                case .info: return LiquidGlass.primaryText.opacity(0.85)
                case .accent: return LiquidGlass.accent
                case .ok: return LiquidGlass.success
                case .warn: return LiquidGlass.warning
                case .err: return LiquidGlass.error
                case .dim: return LiquidGlass.primaryText.opacity(0.55)
                }
            }
        }
    }
}

private struct PipelineRow: View {
    let stage: BuildJob.Stage
    let current: BuildJob.Stage

    private var status: Status {
        if stage.progress < current.progress { return .done }
        if stage == current { return .active }
        return .pending
    }
    private enum Status { case pending, active, done }

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                Circle().fill(status == .pending ? Color.white.opacity(0.1) : LiquidGlass.accent.opacity(0.25))
                    .frame(width: 26, height: 26)
                switch status {
                case .done:
                    Image(systemName: "checkmark").font(.system(size: 11, weight: .bold))
                        .foregroundStyle(LiquidGlass.success)
                case .active:
                    Circle().stroke(LiquidGlass.accent, lineWidth: 2).frame(width: 14, height: 14)
                case .pending:
                    Circle().fill(.white.opacity(0.4)).frame(width: 6, height: 6)
                }
            }
            Text(stage.label)
                .font(.system(size: 13, weight: status == .active ? .semibold : .regular, design: .rounded))
                .foregroundStyle(status == .pending ? LiquidGlass.primaryText.opacity(0.5) : LiquidGlass.primaryText)
            Spacer()
            if status == .active {
                ProgressView().tint(LiquidGlass.primaryText).scaleEffect(0.7)
            }
        }
    }
}

/// One of the eight agents, with its real status from the server's
/// agent.started / agent.finished events.
private struct AgentRow: View {
    let name: String
    let state: AgentProgress.AgentState

    var body: some View {
        HStack(spacing: 12) {
            ZStack {
                Circle().fill(state == .waiting ? Color.white.opacity(0.1) : LiquidGlass.accent.opacity(0.25))
                    .frame(width: 26, height: 26)
                switch state {
                case .done:
                    Image(systemName: "checkmark").font(.system(size: 11, weight: .bold))
                        .foregroundStyle(LiquidGlass.success)
                case .working:
                    Circle().stroke(LiquidGlass.accent, lineWidth: 2).frame(width: 14, height: 14)
                case .waiting:
                    Circle().fill(.white.opacity(0.4)).frame(width: 6, height: 6)
                }
            }
            Text(name)
                .font(.system(size: 13, weight: state == .working ? .semibold : .regular, design: .rounded))
                .foregroundStyle(state == .waiting ? LiquidGlass.primaryText.opacity(0.5) : LiquidGlass.primaryText)
            Spacer()
            if state == .working {
                ProgressView().tint(LiquidGlass.primaryText).scaleEffect(0.7)
            }
        }
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(name), \(state == .done ? "finished" : state == .working ? "working" : "waiting")")
    }
}
