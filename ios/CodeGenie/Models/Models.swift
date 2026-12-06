import Foundation

struct AppDescription: Codable, Hashable, Identifiable {
    let id: UUID
    var title: String
    var prompt: String
    var category: Category
    var style: Style
    var features: [String]

    init(id: UUID = .init(), title: String, prompt: String, category: Category = .utility, style: Style = .liquidGlass, features: [String] = []) {
        self.id = id; self.title = title; self.prompt = prompt
        self.category = category; self.style = style; self.features = features
    }

    enum Category: String, Codable, CaseIterable, Identifiable {
        case utility, productivity, lifestyle, finance, social, health, education, games, photo
        var id: String { rawValue }
        var label: String { rawValue.capitalized }
        var systemImage: String {
            switch self {
            case .utility: "wrench.and.screwdriver.fill"
            case .productivity: "checklist"
            case .lifestyle: "leaf.fill"
            case .finance: "dollarsign.circle.fill"
            case .social: "bubble.left.and.bubble.right.fill"
            case .health: "heart.fill"
            case .education: "graduationcap.fill"
            case .games: "gamecontroller.fill"
            case .photo: "photo.on.rectangle.angled"
            }
        }
    }

    enum Style: String, Codable, CaseIterable, Identifiable {
        case liquidGlass, minimal, playful, editorial
        var id: String { rawValue }
        var label: String {
            switch self {
            case .liquidGlass: "Liquid Glass"
            case .minimal: "Minimal"
            case .playful: "Playful"
            case .editorial: "Editorial"
            }
        }
    }
}

struct BuildJob: Identifiable, Hashable, Codable {
    let id: UUID
    let description: AppDescription
    var stage: Stage
    var startedAt: Date
    var finishedAt: Date?
    var artifactURL: URL?
    var simulatorPreviewURL: URL?
    /// The identifier this build was signed for. Fixed at build time:
    /// the project carries it, so signing, the App Store Connect
    /// record and the upload must all use this value even if the
    /// user changes their prefix afterwards. Optional so jobs saved
    /// before it existed still load.
    var bundleID: String?

    init(id: UUID = .init(), description: AppDescription, stage: Stage = .planning, startedAt: Date = .now) {
        self.id = id; self.description = description; self.stage = stage; self.startedAt = startedAt
    }

    enum Stage: String, CaseIterable, Hashable, Codable {
        case planning      = "Planning architecture"
        case scaffolding   = "Scaffolding Xcode project"
        case generatingUI  = "Generating UI"
        case wiringLogic   = "Wiring logic"
        case linting       = "Linting & polish"
        case buildingIPA   = "Building IPA"
        case readyForTest  = "Ready to test"
        case shipping      = "Ready to ship"
        case failed        = "Build failed"

        var progress: Double {
            switch self {
            case .planning: 0.05
            case .scaffolding: 0.18
            case .generatingUI: 0.38
            case .wiringLogic: 0.58
            case .linting: 0.74
            case .buildingIPA: 0.88
            case .readyForTest: 0.96
            case .shipping: 1.0
            case .failed: 1.0
            }
        }

        /// What the user reads.
        ///
        /// `rawValue` is the persistence key — it is written into
        /// UserDefaults for every saved job — so it must not change or
        /// existing galleries fail to decode and empty themselves.
        /// Display text lives here instead, which also lets it drop
        /// jargon like "IPA" that means nothing to a first-time
        /// builder.
        var label: String {
            switch self {
            case .planning:     "Planning your app"
            case .scaffolding:  "Setting up the project"
            case .generatingUI: "Designing the screens"
            case .wiringLogic:  "Making it work"
            case .linting:      "Polishing"
            case .buildingIPA:  "Packaging your app"
            case .readyForTest: "Ready to try"
            case .shipping:     "Ready to send to Apple"
            case .failed:       "Something went wrong"
            }
        }

        var systemImage: String {
            switch self {
            case .planning: "rectangle.3.group"
            case .scaffolding: "shippingbox.fill"
            case .generatingUI: "paintbrush.pointed.fill"
            case .wiringLogic: "bolt.horizontal.fill"
            case .linting: "sparkles"
            case .buildingIPA: "hammer.fill"
            case .readyForTest: "play.circle.fill"
            case .shipping: "paperplane.fill"
            case .failed: "exclamationmark.triangle.fill"
            }
        }

        var humanCopy: String {
            switch self {
            case .planning:     "Mapping out screens and data flow."
            case .scaffolding:  "Creating the Xcode project, targets, and asset catalog."
            case .generatingUI: "Drawing your interface in SwiftUI with Liquid Glass."
            case .wiringLogic:  "Connecting models, services, and persistence."
            case .linting:      "Polishing animations, accessibility, and dark mode."
            case .buildingIPA:  "Packaging the app. This happens in Xcode on your Mac, not on CodeGenie's server."
            case .readyForTest: "Written. Next, open it in Xcode on your Mac and run it for the first time."
            case .shipping:     "Ready to send to Apple."
            case .failed:       "We hit a build error — let's diagnose."
            }
        }

        /// The build reached an output a person can act on — try it or
        /// ship it. These are the only states that do NOT invite a
        /// restart.
        var isTerminalSuccess: Bool { self == .readyForTest || self == .shipping }

        /// The build either failed or stopped partway (interrupted,
        /// force-quit, or paused and never resumed). The Apps gallery
        /// offers to restart or resume these so a stalled app is never a
        /// dead card.
        var isRestartable: Bool { !isTerminalSuccess }

        /// A short status word + colour hint for a gallery badge, so a
        /// person can see at a glance which apps need attention.
        var statusKind: StatusKind {
            if self == .failed { return .failed }
            if isTerminalSuccess { return .done }
            return .inProgress
        }

        enum StatusKind { case done, inProgress, failed }
    }
}

/// Real progress for a server build, read from the agents' own start and
/// finish events.
///
/// The server's coarse `job.state` changes only a few times per build, and
/// its first step ("planning") is a single agent that can make dozens of
/// model calls — minutes of work. A bar driven by `job.state` alone sits at
/// 5% long enough to look frozen while the build is busy. This counts the
/// agents that have actually finished instead.
struct AgentProgress: Equatable {
    /// The standard swarm: four build agents, then four test agents.
    static let standardAgentCount = 8

    /// The server's agent titles, in the order they run. Must match
    /// `title=` in backend/genie_swarm/agents/base.py exactly — that's
    /// the name each agent.started / agent.finished event carries.
    static let standardAgents: [String] = ["🏗️ Architect", "💻 Coder", "🎨 Designer", "🔗 Integrator", "🧪 Unit Tester", "📱 UI Tester", "👁️ Code Reviewer", "🔒 Security Auditor"]

    enum AgentState: Equatable { case waiting, working, done }

    func state(of agent: String) -> AgentState {
        if finished.contains(agent) { return .done }
        if running.contains(agent) { return .working }
        return .waiting
    }

    private(set) var finished: Set<String> = []
    private(set) var running: [String] = []
    private var startedAt: [String: Date] = [:]

    mutating func agentStarted(_ name: String, at date: Date = .now) {
        if !running.contains(name) { running.append(name) }
        // A retry re-announces the same agent; keep its first start time
        // so the elapsed counter doesn't jump back to zero.
        if startedAt[name] == nil { startedAt[name] = date }
    }

    mutating func agentFinished(_ name: String) {
        running.removeAll { $0 == name }
        startedAt[name] = nil
        finished.insert(name)
    }

    /// 5% before any agent finishes, rising evenly to 95% as the eight
    /// agents finish. The last 5% belongs to the server saying it's done.
    /// Extra (custom) agents can't push it past 95%.
    var fraction: Double {
        let done = min(finished.count, Self.standardAgentCount)
        return 0.05 + 0.90 * Double(done) / Double(Self.standardAgentCount)
    }

    /// When the longest-running current agent started, for an honest
    /// "working for 1:12" counter. Nil when nothing is running.
    var currentSince: Date? { running.compactMap { startedAt[$0] }.min() }

    /// "🏗️ Architect is working", or "💻 Coder and 🎨 Designer are working"
    /// when two run in parallel. Nil before the first agent starts.
    var statusLine: String? {
        switch running.count {
        case 0: return nil
        case 1: return "\(running[0]) is working"
        default:
            let head = running.dropLast().joined(separator: ", ")
            return "\(head) and \(running.last!) are working"
        }
    }

    /// "Agent 3 of 8", counting the one in progress.
    var countLine: String {
        let current = min(finished.count + max(running.count, 1), Self.standardAgentCount)
        return "Agent \(current) of \(Self.standardAgentCount)"
    }
}

/// Why the person's own AI provider refused a build, read from the
/// server's failure event. Lets the app say "your Anthropic account is out
/// of credits" with a button that goes where it's fixed, instead of a raw
/// error string.
struct ProviderProblem: Equatable {
    /// Wire codes from the server (`provider_errors.py`). Stable.
    enum Kind: String {
        case outOfCredits = "out_of_credits"
        case spendLimit = "spend_limit_reached"
        case invalidKey = "invalid_api_key"
        case noAccess = "no_access"
        case modelUnavailable = "model_unavailable"
        case rateLimited = "rate_limited"
        case overloaded = "provider_overloaded"
        case other = "provider_error"
    }

    /// What the person can do about it.
    enum Fix: Equatable {
        case openBilling      // add credits / raise the limit on the provider's site
        case openSettings     // fix the key or pick another model in the app
        case waitAndRetry     // nothing to change; try again later
    }

    let kind: Kind
    let provider: AIProvider
    /// The server's plain-language explanation.
    let message: String

    /// Nil when the failure wasn't a provider problem (no or unknown code).
    init?(code: String?, provider: String?, message: String?) {
        guard let code, let kind = Kind(rawValue: code) else { return nil }
        self.kind = kind
        self.provider = provider.flatMap(AIProvider.init(rawValue:)) ?? .anthropic
        self.message = message ?? ""
    }

    var title: String {
        let name = provider.displayName
        switch kind {
        case .outOfCredits:     return "Your \(name) account is out of credits"
        case .spendLimit:       return "You've hit your \(name) spending limit"
        case .invalidKey:       return "\(name) didn't accept your API key"
        case .noAccess:         return "Your \(name) key isn't allowed to do this"
        case .modelUnavailable: return "That model isn't on your \(name) account"
        case .rateLimited:      return "\(name) asked us to slow down"
        case .overloaded:       return "\(name) is busy right now"
        case .other:            return "\(name) returned an error"
        }
    }

    var fix: Fix {
        switch kind {
        case .outOfCredits, .spendLimit, .noAccess: return .openBilling
        case .invalidKey, .modelUnavailable:        return .openSettings
        case .rateLimited, .overloaded, .other:     return .waitAndRetry
        }
    }

    var fixButtonTitle: String? {
        switch kind {
        case .outOfCredits:     return "Add credits on \(provider.displayName)"
        case .spendLimit:       return "Raise the limit on \(provider.displayName)"
        case .noAccess:         return "Open my \(provider.displayName) account"
        case .invalidKey:       return "Check my key in Settings"
        case .modelUnavailable: return "Choose another model"
        case .rateLimited, .overloaded, .other: return nil
        }
    }

    var fixURL: URL? { fix == .openBilling ? provider.billingURL : nil }

    /// Spelled out because "build failed" after a payment problem makes
    /// people worry they were charged for nothing.
    var chargeNote: String {
        "The build stopped as soon as \(provider.displayName) refused it, so nothing more was spent. "
        + "Anything already built is kept — after fixing this, tap “Resume” to continue from the last checkpoint."
    }
}

/// What can honestly be said about a build's cost before it runs.
///
/// There is no reliable per-build prediction: a build makes many model
/// calls and how many depends on the app. So instead of an invented
/// figure, this offers the model's real prices, what this person's own
/// past builds actually cost (from the server's cost events), and the
/// cap that bounds this one.
struct BuildCostSummary: Equatable {
    /// Real spends of recent builds, most recent first. Zeros dropped.
    let pastSpends: [Double]
    let capUSD: Double?

    init(pastSpends: [Double], capUSD: Double?) {
        self.pastSpends = pastSpends.filter { $0 > 0 }
        self.capUSD = capUSD
    }

    var hasHistory: Bool { !pastSpends.isEmpty }

    /// The middle of what past builds cost — less thrown by one runaway
    /// or one that stopped early than an average.
    var typicalUSD: Double? {
        guard hasHistory else { return nil }
        let sorted = pastSpends.sorted()
        let mid = sorted.count / 2
        return sorted.count.isMultiple(of: 2) ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid]
    }

    /// "About $1.20" from real history, or "Billed by usage" without it.
    var headline: String {
        guard let typical = typicalUSD else { return "Billed by usage" }
        return "About \(Self.money(typical))"
    }

    /// Where the headline comes from, in plain words.
    var basis: String {
        guard hasHistory else {
            return "There's no reliable way to predict a build's cost before it runs — it depends on how much the agents need to do."
        }
        let n = pastSpends.count
        if n == 1 { return "What your last build cost." }
        let lo = pastSpends.min()!, hi = pastSpends.max()!
        return "The middle of your last \(n) builds, which ranged from \(Self.money(lo)) to \(Self.money(hi))."
    }

    var capLine: String {
        guard let cap = capUSD else {
            return "No cost cap is set, so nothing stops a build early. You can set one in Settings → Build cost cap."
        }
        return "Your cost cap stops a build if it reaches \(Self.money(cap))."
    }

    static func money(_ usd: Double) -> String { String(format: "$%.2f", usd) }

    /// "$2 per million tokens in, $10 out" — the provider's real prices.
    static func ratesLine(for model: AIModel) -> String {
        "\(model.displayName): \(price(model.inputUSDPerMTok)) per million tokens in, \(price(model.outputUSDPerMTok)) out"
    }

    private static func price(_ v: Double) -> String {
        v.rounded() == v ? String(format: "$%.0f", v) : String(format: "$%.2f", v)
    }
}

/// Elapsed time as m:ss (or h:mm:ss), for counters that must be honest.
enum ElapsedText {
    static func format(_ seconds: TimeInterval) -> String {
        let s = max(0, Int(seconds))
        let h = s / 3600, m = (s % 3600) / 60, sec = s % 60
        return h > 0
            ? String(format: "%d:%02d:%02d", h, m, sec)
            : String(format: "%d:%02d", m, sec)
    }
}

struct AppStoreMetadata: Codable, Hashable {
    var name: String
    var subtitle: String
    var primaryCategory: String
    var keywords: [String]
    var description: String
    var promotionalText: String
    var supportURL: String
    var marketingURL: String
    var ageRating: String
    var price: String
    // Added after the first release. Optional so that submissions saved
    // before these existed still decode instead of being discarded.
    /// Required by Apple for every app, even one that collects nothing.
    var privacyPolicyURL: String?
    /// The "© 2026 Your Name" line. Required on the version page.
    var copyright: String?
    /// What the reviewer reads in App Review Information.
    var reviewNotes: String?
    /// Whether the app has a sign-in the reviewer needs credentials for.
    var requiresLogin: Bool?
}
