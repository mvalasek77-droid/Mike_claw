import SwiftUI
import Combine

@MainActor
final class AppSession: ObservableObject {
    @Published var colorScheme: ColorScheme? = nil
    @Published var currentJob: BuildJob?
    /// Created apps the user can return to from the Apps tab. Persisted to
    /// UserDefaults on every mutation; loaded in init. Without persistence
    /// the gallery resets to empty on every launch and creators can't get
    /// back to anything they built — which was the bug we were seeing.
    @Published var recentJobs: [BuildJob] = [] {
        didSet { saveJobs() }
    }
    @Published var pendingPreview: BuildJob?
    @Published var pendingASC: BuildJob?
    /// Backend id we should attach to when the cover opens for
    /// `currentJob`. Cleared on dismiss so a subsequent fresh build
    /// doesn't accidentally attach.
    @Published var currentJobBackendID: String?

    /// Persisted record of an in-progress build so the user can resume
    /// after a crash or force-quit. Shown as a callout on Home.
    @Published var pendingResume: ResumeRecord? {
        didSet { saveResumeRecord() }
    }

    struct ResumeRecord: Codable, Identifiable {
        let backendID: String
        let description: AppDescription
        let startedAt: Date
        var id: String { backendID }
    }

    private static let resumeKey = "codegenie.pendingResume.v1"

    /// Stash for preview→build return. When the user opens a preview
    /// from the success overlay, we nil `currentJob` (dismiss
    /// BuildScreen) and save the return context here. On preview
    /// dismiss, we re-open BuildScreen attached to the same backend
    /// job so the Submit button is still reachable.
    private var returnAfterPreview: (job: BuildJob, backendID: String)?

    /// Cap on persisted jobs so a power user's gallery doesn't bloat
    /// UserDefaults or stall launch decode. ~50 is enough to scroll
    /// through months of builds without choking on disk I/O.
    private static let recentJobsCap = 50
    private static let recentJobsKey = "codegenie.recentJobs.v1"
    private static let backendIDsKey = "codegenie.backendJobIDs.v1"

    init() {
        if let data = UserDefaults.standard.data(forKey: Self.recentJobsKey),
           let decoded = try? JSONDecoder().decode([BuildJob].self, from: data) {
            self.recentJobs = decoded
        }
        if let data = UserDefaults.standard.data(forKey: Self.backendIDsKey),
           let decoded = try? JSONDecoder().decode([UUID: String].self, from: data) {
            self.backendJobIDs = decoded
        }
        if let data = UserDefaults.standard.data(forKey: Self.resumeKey),
           let decoded = try? JSONDecoder().decode(ResumeRecord.self, from: data) {
            self.pendingResume = decoded
        }
    }

    private func saveJobs() {
        let capped = Array(recentJobs.prefix(Self.recentJobsCap))
        guard let data = try? JSONEncoder().encode(capped) else { return }
        UserDefaults.standard.set(data, forKey: Self.recentJobsKey)
    }

    private func saveBackendIDs() {
        guard let data = try? JSONEncoder().encode(backendJobIDs) else { return }
        UserDefaults.standard.set(data, forKey: Self.backendIDsKey)
    }

    func startBuild(from description: AppDescription) -> BuildJob {
        var job = BuildJob(description: description)
        // The same value the build request carries, recorded so later
        // steps keep using it whatever happens to the prefix setting.
        job.bundleID = AppBundleID.make(
            prefix: UserDefaults.standard.string(forKey: "apple.bundlePrefix") ?? "",
            title: description.title
        )
        currentJob = job
        recentJobs.insert(job, at: 0)
        Haptics.selection()
        return job
    }

    /// Adopt a backend job — used after `SwarmClient.fork()` returns a
    /// new job_id. We make a shallow `BuildJob` so the Apps tab can
    /// list it; the live transcript will hydrate from the SSE stream
    /// the moment the user opens it.
    func adoptForkedJob(originalDescription source: AppDescription, newID: String, titleSuffix: String = "(fork)") {
        var copy = source
        copy.title = "\(source.title) \(titleSuffix)"
        let forked = BuildJob(id: UUID(), description: copy, stage: .planning, startedAt: .now)
        // We can't bind newID to BuildJob.id because BuildJob.id is a
        // UUID; the backend's job id is a string. The iOS layer keeps
        // its own UUID and stores the backend id in `description.prompt`
        // is not appropriate. Instead, we put the backend id in
        // a sibling map keyed by BuildJob.id so SnapshotPicker /
        // BuildScreen can resolve it.
        backendJobIDs[forked.id] = newID
        saveBackendIDs()
        recentJobs.insert(forked, at: 0)
        Haptics.success()
    }

    /// Backend job id (string) for an in-app BuildJob. Used so the
    /// Apps tab and BuildScreen can pick up a forked or imported job.
    @Published private(set) var backendJobIDs: [UUID: String] = [:]

    /// Record the backend's job id for a freshly-started build so the
    /// Apps tab can resume it on relaunch. Persists.
    func attachBackendJobID(_ backendID: String, to job: BuildJob) {
        backendJobIDs[job.id] = backendID
        saveBackendIDs()
    }

    /// The server no longer has this job (it restarted or was redeployed),
    /// so stop offering to resume it: drop the saved id and, if Home's
    /// resume callout points at it, clear that too.
    func forgetBackendJob(for jobID: UUID) {
        if let backendID = backendJobIDs.removeValue(forKey: jobID) {
            saveBackendIDs()
            if pendingResume?.backendID == backendID { pendingResume = nil }
        }
        if currentJob?.id == jobID { currentJobBackendID = nil }
    }

    /// Keep the saved job in step with the build as it progresses.
    ///
    /// The gallery reads `stage` from here. Nothing used to write it
    /// back, so every app sat at "Planning your app, 5%" forever, and
    /// Home could not tell a finished build from one that never ran.
    func updateStage(_ stage: BuildJob.Stage, for jobID: UUID) {
        guard let index = recentJobs.firstIndex(where: { $0.id == jobID }),
              recentJobs[index].stage != stage
        else { return }
        recentJobs[index].stage = stage
        if stage == .readyForTest || stage == .failed {
            recentJobs[index].finishedAt = .now
        }
    }

    /// Remove a job from the gallery (user swipe-to-delete from Apps tab).
    func deleteJob(_ job: BuildJob) {
        recentJobs.removeAll { $0.id == job.id }
        ProjectArchiveStore.remove(job.id)
        // Home's "resume your build" prompt must not keep offering an app
        // that's been removed.
        if let backendID = backendJobIDs[job.id], pendingResume?.backendID == backendID {
            pendingResume = nil
        }
        backendJobIDs[job.id] = nil
        saveBackendIDs()
        // A submission for an app that no longer exists here would
        // linger on Home with nothing to open.
        ASCSubmissionStore.shared.discard(jobID: job.id)
    }

    /// Open an existing job in the BuildScreen. If `backendID` is set
    /// we'll attach to its SSE stream instead of starting a new build.
    func openJob(_ job: BuildJob, backendID: String? = nil) {
        currentJobBackendID = backendID
        currentJob = job
        Haptics.selection()
    }

    /// Start a failed or stalled app over from scratch — a brand-new
    /// build with the same description. We deliberately drop any old
    /// backend job id so BuildScreen starts fresh instead of trying to
    /// re-attach to a build the server has long since discarded.
    func restartJob(_ job: BuildJob) {
        clearResumeRecord()
        openJob(job, backendID: nil)
    }

    /// Re-attach to a job's existing backend build to pick up a paused
    /// or interrupted one where it left off. Falls back to a fresh
    /// start when we have no backend id for it (e.g. it never got past
    /// the first request).
    func resumeJob(_ job: BuildJob) {
        openJob(job, backendID: backendJobIDs[job.id])
    }

    @discardableResult
    func startBuildAndOpen(from description: AppDescription) -> BuildJob {
        currentJobBackendID = nil
        return startBuild(from: description)
    }

    /// Build the same app again, told what was wrong with the last
    /// one. The submission in progress follows the new build, so the
    /// user returns to where they were rather than to step one.
    func rebuild(_ job: BuildJob, fixing brief: String) {
        let marker = "\n\nProblems found in the previous build"
        let original = job.description.prompt.components(separatedBy: marker).first ?? job.description.prompt
        let description = AppDescription(
            title: job.description.title,
            prompt: original + marker + ". This build must have none of them:\n" + brief,
            category: job.description.category,
            style: job.description.style,
            features: job.description.features
        )
        let fresh = startBuildAndOpen(from: description)
        ASCSubmissionStore.shared.move(from: job.id, to: fresh)
    }

    func openPreview(for job: BuildJob) {
        if let bid = currentJobBackendID {
            returnAfterPreview = (job: job, backendID: bid)
        }
        currentJob = nil
        pendingPreview = job
    }

    func returnToBuildAfterPreview() {
        // The user chose to go on to submission from the built-app
        // screen. Present that now the first cover has finished
        // dismissing; two covers changing in one update can drop one.
        if let job = queuedSubmission {
            queuedSubmission = nil
            returnAfterPreview = nil
            pendingASC = job
            return
        }
        guard let stash = returnAfterPreview else { return }
        returnAfterPreview = nil
        currentJobBackendID = stash.backendID
        currentJob = stash.job
    }

    func openAppStoreConnect(for job: BuildJob) {
        if pendingPreview != nil {
            queuedSubmission = job
            pendingPreview = nil
            return
        }
        currentJob = nil
        pendingASC = job
    }

    private var queuedSubmission: BuildJob?

    // MARK: - App lifecycle

    /// The active SwarmClient for the current build, if any. Set by
    /// BuildScreen so the session can suspend/resume it across
    /// foreground/background transitions.
    weak var activeSwarmClient: SwarmClient?

    func handleScenePhase(_ phase: ScenePhase) {
        switch phase {
        case .background:
            activeSwarmClient?.suspendStream()
        case .active:
            activeSwarmClient?.resumeStream()
        case .inactive:
            // Deliberately untouched. iPad's Stage Manager and the app
            // switcher pass through here without backgrounding, and
            // dropping the stream each time would flicker the build.
            break
        @unknown default:
            break
        }
    }

    // MARK: - Resume record

    func registerBackendJob(backendID: String, description: AppDescription) {
        pendingResume = ResumeRecord(
            backendID: backendID,
            description: description,
            startedAt: .now
        )
    }

    func clearResumeRecord() {
        pendingResume = nil
    }

    func resumePendingBuild() {
        guard let record = pendingResume else { return }
        let job = BuildJob(description: record.description)
        currentJobBackendID = record.backendID
        backendJobIDs[job.id] = record.backendID
        saveBackendIDs()
        currentJob = job
        Haptics.selection()
    }

    private func saveResumeRecord() {
        if let record = pendingResume,
           let data = try? JSONEncoder().encode(record) {
            UserDefaults.standard.set(data, forKey: Self.resumeKey)
        } else {
            UserDefaults.standard.removeObject(forKey: Self.resumeKey)
        }
    }
}
