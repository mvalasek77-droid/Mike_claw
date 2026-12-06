import SwiftUI

struct ProjectsGalleryView: View {
    @EnvironmentObject private var session: AppSession
    @State private var query: String = ""
    @State private var showDescribe = false
    /// Set when the user picks "Compare with…" from a row's context menu.
    @State private var compareOrigin: BuildJob?
    @State private var showWhereIsMyApp = false
    @State private var jobToDelete: BuildJob?
    @StateObject private var submissions = ASCSubmissionStore.shared

    private var filtered: [BuildJob] {
        let q = query.trimmingCharacters(in: .whitespaces).lowercased()
        guard !q.isEmpty else { return session.recentJobs }
        return session.recentJobs.filter {
            $0.description.title.lowercased().contains(q)
                || $0.description.prompt.lowercased().contains(q)
        }
    }

    var body: some View {
        ZStack {
            LiquidGlassBackground().ignoresSafeArea()
            ScrollView {
                VStack(spacing: 16) {
                    header
                    searchBar
                    if session.recentJobs.isEmpty {
                        emptyState
                    } else {
                        whereIsMyAppRow
                        ForEach(filtered) { job in
                            VStack(spacing: 10) {
                                Button {
                                    session.openJob(job, backendID: session.backendJobIDs[job.id])
                                } label: {
                                    ProjectCard(
                                        job: job,
                                        backendID: session.backendJobIDs[job.id],
                                        spend: session.backendJobIDs[job.id].flatMap { JobCostLog.shared.spend(for: $0) },
                                        submissionStatus: submissions.record(for: job.id).flatMap {
                                            $0.completedSteps.isEmpty && !$0.isSubmitted ? nil : $0.statusLine
                                        }
                                    )
                                }
                                .buttonStyle(.plain)
                                .accessibilityLabel("Open \(job.description.title)")
                                .accessibilityHint("Opens this app's build")
                                .overlay(alignment: .bottomTrailing) {
                                    JobActionsMenu(job: job) { jobToDelete = job }
                                        .padding(4)
                                }

                                // A failed or stalled build is never a dead
                                // card: give it an obvious way back in.
                                if job.stage.isRestartable {
                                    restartActions(for: job)
                                }
                            }
                            .contextMenu {
                                if job.stage.isRestartable {
                                    Button {
                                        session.restartJob(job)
                                    } label: {
                                        Label("Start over", systemImage: "arrow.clockwise")
                                    }
                                    if session.backendJobIDs[job.id] != nil {
                                        Button {
                                            session.resumeJob(job)
                                        } label: {
                                            Label("Resume where it left off", systemImage: "clock.arrow.circlepath")
                                        }
                                    }
                                }
                                if session.backendJobIDs[job.id] != nil {
                                    Button {
                                        compareOrigin = job
                                        Haptics.selection()
                                    } label: {
                                        Label("Compare with…", systemImage: "rectangle.split.2x1")
                                    }
                                }
                                Button(role: .destructive) {
                                    jobToDelete = job
                                } label: {
                                    Label("Remove from gallery", systemImage: "trash")
                                }
                            }
                        }
                    }
                    Color.clear.frame(height: 30)
                }
                .padding(.horizontal, 20)
                .padding(.top, 14)
            }
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
            .keyboardDoneBar()
        }
        .sheet(isPresented: $showDescribe) {
            DescribeAppView { description in
                showDescribe = false
                _ = session.startBuild(from: description)
            }
            .presentationDragIndicator(.visible)
            .presentationBackground(.ultraThinMaterial)
        }
        .sheet(isPresented: $showWhereIsMyApp) {
            WhereIsMyAppView()
                .presentationDragIndicator(.visible)
                .presentationBackground(.ultraThinMaterial)
        }
        .sheet(item: $compareOrigin) { job in
            if let backend = session.backendJobIDs[job.id] {
                CompareJobsPickerView(originJob: job, originBackendID: backend)
                    .environmentObject(session)
                    .presentationDragIndicator(.visible)
                    .presentationBackground(.ultraThinMaterial)
            }
        }
        .alert("Remove this app?", isPresented: Binding(
            get: { jobToDelete != nil },
            set: { if !$0 { jobToDelete = nil } }
        )) {
            Button("Remove", role: .destructive) {
                if let job = jobToDelete {
                    session.deleteJob(job)
                    Haptics.warning()
                }
                jobToDelete = nil
            }
            Button("Cancel", role: .cancel) { jobToDelete = nil }
        } message: {
            if let job = jobToDelete {
                Text("\u{201C}\(job.description.title)\u{201D} will be removed from your gallery. The build on the server is not affected.")
            }
        }
    }

    // MARK: Sections

    private var header: some View {
        HStack {
            Text("My Apps")
                .font(.system(size: 28, weight: .bold, design: .rounded))
                .foregroundStyle(LiquidGlass.primaryText)
            Spacer()
            Button { showDescribe = true } label: {
                Image(systemName: "plus")
                    .font(.system(size: 16, weight: .bold))
                    .foregroundStyle(LiquidGlass.primaryText)
                    .frame(width: 38, height: 38)
                    .background(LiquidGlass.auroraGradient, in: Circle())
            }
            .accessibilityLabel("New build")
        }
    }

    /// "So where actually is it?" is the first question after a build
    /// finishes, and the Apps tab is where people come looking.
    private var whereIsMyAppRow: some View {
        Button {
            Haptics.selection()
            showWhereIsMyApp = true
        } label: {
            HStack(spacing: 10) {
                Image(systemName: "questionmark.circle.fill")
                    .font(.system(size: 15, weight: .bold))
                    .foregroundStyle(LiquidGlass.accent)
                    .accessibilityHidden(true)
                Text("Where is my app?")
                    .font(.system(size: 13, weight: .semibold, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.85))
                Spacer()
                Image(systemName: "chevron.right")
                    .font(.system(size: 11, weight: .semibold))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.4))
            }
            .padding(.horizontal, 14).padding(.vertical, 11)
            .background(.white.opacity(0.05), in: RoundedRectangle(cornerRadius: 14, style: .continuous))
            .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Where is my app?")
        .accessibilityHint("Explains where your builds are saved and how to get them onto a phone")
    }

    private var searchBar: some View {
        HStack(spacing: 8) {
            Image(systemName: "magnifyingglass").foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
            TextField("Search your apps", text: $query)
                .textFieldStyle(.plain)
                .foregroundStyle(LiquidGlass.primaryText)
                .font(.system(size: 14, weight: .medium, design: .rounded))
            if !query.isEmpty {
                Button { query = "" } label: {
                    Image(systemName: "xmark.circle.fill").foregroundStyle(LiquidGlass.primaryText.opacity(0.5))
                }
            }
        }
        .padding(.horizontal, 14).padding(.vertical, 10)
        .background(.white.opacity(0.06), in: Capsule())
        .overlay(Capsule().strokeBorder(.white.opacity(0.12)))
    }

    private var emptyState: some View {
        GlassSurface(tier: .raised) {
            VStack(spacing: 16) {
                CodeGenieLogo(size: 80, animate: true)
                Text("No apps yet")
                    .font(.system(size: 20, weight: .bold, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText)
                Text("Describe an idea and CodeGenie will scaffold a real Xcode project for you.")
                    .font(.system(size: 14, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.7))
                    .multilineTextAlignment(.center)
                    .padding(.horizontal, 12)
                PrimaryButton(title: "Start your first build", systemImage: "wand.and.stars", style: .filled) {
                    showDescribe = true
                }
                .frame(maxWidth: 240)
            }
            .padding(24)
            .frame(maxWidth: .infinity)
        }
    }

    /// The restart/resume row shown under a failed or stalled card.
    /// Failed builds lead with "Start over"; an interrupted build that
    /// still has a backend checkpoint leads with "Resume".
    @ViewBuilder
    private func restartActions(for job: BuildJob) -> some View {
        let hasCheckpoint = session.backendJobIDs[job.id] != nil
        let failed = job.stage.statusKind == .failed
        HStack(spacing: 10) {
            if failed {
                restartPill(title: "Start over", icon: "arrow.clockwise", tint: LiquidGlass.accent) {
                    session.restartJob(job)
                }
                if hasCheckpoint {
                    restartPill(title: "Resume", icon: "clock.arrow.circlepath", tint: LiquidGlass.accentSecondary, filled: false) {
                        session.resumeJob(job)
                    }
                }
            } else {
                // Interrupted / paused mid-build.
                restartPill(title: hasCheckpoint ? "Resume" : "Restart", icon: "clock.arrow.circlepath", tint: LiquidGlass.accent) {
                    hasCheckpoint ? session.resumeJob(job) : session.restartJob(job)
                }
                if hasCheckpoint {
                    restartPill(title: "Start over", icon: "arrow.clockwise", tint: LiquidGlass.accentSecondary, filled: false) {
                        session.restartJob(job)
                    }
                }
            }
            Spacer(minLength: 0)
        }
        .padding(.horizontal, 2)
    }

    private func restartPill(title: String, icon: String, tint: Color, filled: Bool = true, action: @escaping () -> Void) -> some View {
        Button {
            Haptics.selection()
            action()
        } label: {
            HStack(spacing: 6) {
                Image(systemName: icon).font(.system(size: 12, weight: .bold))
                Text(title).font(.system(size: 13, weight: .semibold, design: .rounded))
            }
            .padding(.horizontal, 14).padding(.vertical, 9)
            .frame(minHeight: 40)
            .foregroundStyle(filled ? .white : tint)
            .background(
                Group {
                    if filled { Capsule().fill(tint.opacity(0.9)) }
                    else { Capsule().strokeBorder(tint.opacity(0.6)) }
                }
            )
        }
        .buttonStyle(.plain)
        .accessibilityLabel(title)
    }
}

/// The visible "⋯" button on a build: everything you can do with it, so
/// nothing depends on discovering a long-press. Used on the Apps tab and
/// in Home's "Recent builds".
struct JobActionsMenu: View {
    @EnvironmentObject private var session: AppSession
    let job: BuildJob
    /// Asks the parent to confirm removal (it owns the alert).
    var onRemove: () -> Void

    var body: some View {
        Menu {
            Button {
                session.openJob(job, backendID: session.backendJobIDs[job.id])
            } label: {
                Label("Open", systemImage: "arrow.up.forward.app")
            }
            if job.stage.isRestartable {
                Button {
                    session.restartJob(job)
                } label: {
                    Label("Start over", systemImage: "arrow.clockwise")
                }
                if session.backendJobIDs[job.id] != nil {
                    Button {
                        session.resumeJob(job)
                    } label: {
                        Label("Resume where it left off", systemImage: "clock.arrow.circlepath")
                    }
                }
            }
            Divider()
            Button(role: .destructive) {
                onRemove()
            } label: {
                Label("Remove", systemImage: "trash")
            }
        } label: {
            Image(systemName: "ellipsis.circle")
                .font(.system(size: 20, weight: .semibold))
                .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .accessibilityLabel("Actions for \(job.description.title)")
    }
}

private struct ProjectCard: View {
    let job: BuildJob
    var backendID: String? = nil
    var spend: JobCostLog.Spend? = nil
    /// Where this app is on its way to the store, if it has started.
    var submissionStatus: String? = nil

    var body: some View {
        GlassSurface(tier: .raised, corner: 22) {
            VStack(alignment: .leading, spacing: 10) {
                HStack(spacing: 12) {
                    Image(systemName: job.description.category.systemImage)
                        .font(.system(size: 18))
                        .foregroundStyle(LiquidGlass.accent)
                        .frame(width: 38, height: 38)
                        .background(Circle().fill(LiquidGlass.accent.opacity(0.18)))
                    VStack(alignment: .leading, spacing: 2) {
                        Text(job.description.title)
                            .font(.system(size: 16, weight: .semibold, design: .rounded))
                            .foregroundStyle(LiquidGlass.primaryText)
                        Text(job.description.category.label)
                            .font(.caption2)
                            .foregroundStyle(LiquidGlass.primaryText.opacity(0.6))
                    }
                    Spacer()
                    Text(job.stage.label)
                        .font(.system(size: 11, weight: .semibold, design: .rounded))
                        .padding(.horizontal, 8).padding(.vertical, 4)
                        .background(Self.badgeTint(job.stage).opacity(0.18), in: Capsule())
                        .overlay(Capsule().strokeBorder(Self.badgeTint(job.stage).opacity(0.4)))
                        .foregroundStyle(Self.badgeTint(job.stage))
                }
                Text(job.description.prompt)
                    .font(.system(size: 13, weight: .regular, design: .rounded))
                    .foregroundStyle(LiquidGlass.primaryText.opacity(0.75))
                    .lineLimit(2)
                HStack(spacing: 6) {
                    if let submissionStatus {
                        HStack(spacing: 4) {
                            Image(systemName: "paperplane.fill")
                                .font(.system(size: 9, weight: .bold))
                                .accessibilityHidden(true)
                            Text(submissionStatus)
                                .font(.system(size: 10, weight: .semibold, design: .rounded))
                                .lineLimit(1)
                        }
                        .padding(.horizontal, 6).padding(.vertical, 3)
                        .background(LiquidGlass.accentSecondary.opacity(0.18), in: Capsule())
                        .overlay(Capsule().strokeBorder(LiquidGlass.accentSecondary.opacity(0.35)))
                        .foregroundStyle(LiquidGlass.accentSecondary)
                        .accessibilityLabel("Submission: \(submissionStatus)")
                    }
                    if let spend, spend.usd > 0 {
                        HStack(spacing: 4) {
                            Image(systemName: "dollarsign.circle.fill")
                                .font(.system(size: 9, weight: .bold))
                                .accessibilityHidden(true)
                            Text(String(format: "$%.3f spent", spend.usd))
                                .font(.system(size: 10, weight: .semibold, design: .monospaced))
                        }
                        .padding(.horizontal, 6).padding(.vertical, 3)
                        .background(LiquidGlass.success.opacity(0.18), in: Capsule())
                        .overlay(Capsule().strokeBorder(LiquidGlass.success.opacity(0.35)))
                        .foregroundStyle(LiquidGlass.success)
                        .accessibilityLabel(String(format: "Spent %.3f dollars on this build", spend.usd))
                    }
                }
            }
            .padding(16)
        }
    }

    /// Colour the stage badge so a person can scan the gallery and see
    /// which apps are done, mid-build, or failed.
    static func badgeTint(_ stage: BuildJob.Stage) -> Color {
        switch stage.statusKind {
        case .done:       LiquidGlass.success
        case .inProgress: LiquidGlass.accent
        case .failed:     LiquidGlass.error
        }
    }
}
