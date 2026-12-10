import Foundation

struct Movie: Identifiable, Codable, Hashable {
    let id: String
    let title: String
    let studio: String
    let releaseDate: Date
    let posterEmoji: String            // fallback identifier
    let posterURL: String?             // real poster from TMDB / provider
    let tagline: String
    let consensusOpeningMillions: Double
    let impliedVolPct: Double
    let genre: String
    let addedAt: Date                  // for "NEW" badge on Slate

    // Rich facts (nil when the provider doesn't know them)
    let director: String?
    let cast: [String]
    let synopsis: String?
    /// Search query used by the YouTube trailer link.
    /// Defaults to "<title> official trailer".
    let trailerQuery: String?
    /// Rotten Tomatoes-style critic score 0-100 if known pre-release.
    let criticScore: Int?
    /// Published opening-weekend projection from the trades, when one
    /// exists. This is the anchor the chain is priced off; sentiment
    /// then moves the number up or down from here.
    let tradeProjection: TradeProjection?

    init(
        id: String,
        title: String,
        studio: String,
        releaseDate: Date,
        posterEmoji: String,
        posterURL: String? = nil,
        tagline: String,
        consensusOpeningMillions: Double,
        impliedVolPct: Double,
        genre: String,
        addedAt: Date = Date(),
        director: String? = nil,
        cast: [String] = [],
        synopsis: String? = nil,
        trailerQuery: String? = nil,
        criticScore: Int? = nil,
        tradeProjection: TradeProjection? = nil
    ) {
        self.id = id
        self.title = title
        self.studio = studio
        self.releaseDate = releaseDate
        self.posterEmoji = posterEmoji
        self.posterURL = posterURL
        self.tagline = tagline
        self.consensusOpeningMillions = consensusOpeningMillions
        self.impliedVolPct = impliedVolPct
        self.genre = genre
        self.addedAt = addedAt
        self.director = director
        self.cast = cast
        self.synopsis = synopsis
        self.trailerQuery = trailerQuery
        self.criticScore = criticScore
        self.tradeProjection = tradeProjection
    }

    var daysToRelease: Int {
        let cal = Calendar.current
        let start = cal.startOfDay(for: Date())
        let end = cal.startOfDay(for: releaseDate)
        return cal.dateComponents([.day], from: start, to: end).day ?? 0
    }

    /// The data feed marks a re-release by appending this to the title
    /// (backend/pipeline build.py `REISSUE_LABEL`).
    static let rereleaseSuffix = " (Re-release)"

    var isRerelease: Bool { title.hasSuffix(Movie.rereleaseSuffix) }

    var isSettled: Bool {
        Date() > releaseDate.addingTimeInterval(3 * 86400)
    }

    /// Case- and punctuation-insensitive title. Matches the data pipeline's
    /// `title_key`, so the same film lines up across sources.
    static func titleKey(_ title: String) -> String {
        title.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: nil)
            .lowercased()
            .components(separatedBy: CharacterSet(charactersIn: "abcdefghijklmnopqrstuvwxyz0123456789").inverted)
            .filter { !$0.isEmpty }
            .joined(separator: " ")
    }

    /// Contracts can be bought and sold until the movie opens; then they
    /// lock until the opening weekend number settles them (usually Sunday).
    var isTradingOpen: Bool {
        Date() < opensAt
    }

    var isNewlyAdded: Bool {
        Date().timeIntervalSince(addedAt) < 48 * 3600
    }

    /// Opening-day Friday midnight local, for the countdown.
    var opensAt: Date {
        Calendar.current.startOfDay(for: releaseDate)
    }

    var resolvedTrailerQuery: String {
        trailerQuery ?? "\(title) official trailer"
    }

    /// A copy with the given fields replaced.
    func with(releaseDate: Date? = nil,
              posterURL: String? = nil,
              synopsis: String? = nil,
              consensusOpeningMillions: Double? = nil,
              impliedVolPct: Double? = nil) -> Movie {
        Movie(id: id, title: title, studio: studio,
              releaseDate: releaseDate ?? self.releaseDate,
              posterEmoji: posterEmoji,
              posterURL: posterURL ?? self.posterURL,
              tagline: tagline,
              consensusOpeningMillions: consensusOpeningMillions ?? self.consensusOpeningMillions,
              impliedVolPct: impliedVolPct ?? self.impliedVolPct,
              genre: genre, addedAt: addedAt, director: director, cast: cast,
              synopsis: synopsis ?? self.synopsis,
              trailerQuery: trailerQuery, criticScore: criticScore,
              tradeProjection: tradeProjection)
    }
}
