"""Build the static BoxCall API.

Runs in GitHub Actions, writes plain JSON, and that JSON is served by
GitHub Pages. There is no server, no database, and no bill: Actions is
unmetered on public repositories and Pages serves from a CDN.

Every source is degradable. A title that Bluesky has never heard of, a
Wikipedia article that cannot be resolved, a YouTube key that is absent
— each drops out and leaves its fields null. Null is load-bearing: the
iOS client renormalizes around whatever actually reported, so an absent
source contributes nothing rather than a fabricated zero.
"""
from __future__ import annotations

import argparse
import collections
import datetime as dt
import json
import os
import pathlib
import re
import sys
import time
import unicodedata

import httpx

from . import sentiment
from .sources import bluesky, boxoffice, schedule, tmdb, wikipedia, youtube

SCHEMA_VERSION = 1
# Bluesky asks public clients to be gentle; a short pause between titles
# keeps us far below any plausible per-IP ceiling.
POLITE_DELAY_SECONDS = 0.4


def iso(moment: dt.datetime) -> str:
    return moment.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def load_seed(path: pathlib.Path) -> list[dict]:
    """Fallback slate used when TMDB is unconfigured or unreachable."""
    if not path.exists():
        return []
    try:
        return json.loads(path.read_text())
    except (OSError, json.JSONDecodeError):
        return []


def load_trailer_cache(path: pathlib.Path) -> dict[str, str]:
    if not path.exists():
        return {}
    try:
        data = json.loads(path.read_text())
        return data if isinstance(data, dict) else {}
    except (OSError, json.JSONDecodeError):
        return {}


def save_trailer_cache(path: pathlib.Path, cache: dict[str, str]) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(cache, indent=2, sort_keys=True))


def collect_movie_signal(
    client: httpx.Client,
    movie: dict,
    *,
    now: dt.datetime,
    trailer_cache: dict[str, str],
    youtube_key: str,
    search_budget: list[int],
    bluesky_token: str | None = None,
    bluesky_stats: collections.Counter | None = None,
) -> dict:
    """Gather every free signal we can for one film."""
    title = movie["title"]
    release_year = int(movie["releaseDate"][:4]) if movie.get("releaseDate") else None

    # --- Bluesky: mention volume + sentiment -------------------------
    posts = bluesky.search_posts(client, title, limit=100, now=now,
                                 token=bluesky_token, stats=bluesky_stats)
    summary = sentiment.summarize(posts)

    # --- Wikipedia: attention velocity -------------------------------
    article = movie.get("wikipediaArticle")
    if not article:
        article = wikipedia.resolve_article(client, title, release_year)
        if article:
            movie["wikipediaArticle"] = article
    wiki_views, wiki_velocity = (0, 1.0)
    if article:
        wiki_views, wiki_velocity = wikipedia.fetch_velocity(client, article, today=now.date())

    # --- YouTube: trailer reach --------------------------------------
    video_id = trailer_cache.get(movie["id"])
    if youtube_key and not video_id and search_budget[0] > 0:
        video_id = youtube.resolve_trailer_id(client, youtube_key, title)
        search_budget[0] -= 1
        if video_id:
            trailer_cache[movie["id"]] = video_id

    return {
        "id": movie["id"],
        "title": title,
        "capturedAt": iso(now),
        # Bluesky stands in for the old X signal. Null when the search
        # returned nothing at all, so the client can tell "no data" from
        # "nobody is talking about it".
        "socialMentions24h": summary.sample_size or None,
        "socialSentiment": round(summary.score, 4) if not summary.is_empty else None,
        "socialDispersion": round(summary.dispersion, 4) if not summary.is_empty else None,
        "socialPositive": summary.positive,
        "socialNegative": summary.negative,
        "wikipediaArticle": article,
        "wikipediaViews7d": wiki_views or None,
        "wikipediaVelocity": wiki_velocity,
        "_trailerVideoId": video_id,
    }


def attach_youtube_stats(
    client: httpx.Client, signals: list[dict], youtube_key: str, now: dt.datetime
) -> int:
    """Batch-price every resolved trailer. One quota unit per 50 ids."""
    if not youtube_key:
        for signal in signals:
            signal.pop("_trailerVideoId", None)
            signal["youtubeViews7d"] = None
            signal["youtubeEngagementRate"] = None
        return 0

    ids = [s["_trailerVideoId"] for s in signals if s.get("_trailerVideoId")]
    stats = youtube.fetch_stats(client, youtube_key, ids) if ids else {}

    covered = 0
    for signal in signals:
        video_id = signal.pop("_trailerVideoId", None)
        entry = stats.get(video_id) if video_id else None
        views = (entry or {}).get("views")
        likes = (entry or {}).get("likes")
        if not entry or not views:
            signal["youtubeViews7d"] = None
            signal["youtubeEngagementRate"] = None
            continue
        signal["youtubeViews7d"] = youtube.trailing_week_views(
            views, entry.get("published_at"), now=now
        )
        signal["youtubeEngagementRate"] = (
            round(likes / views, 6) if likes is not None and views > 0 else None
        )
        covered += 1
    return covered


def build(
    out_dir: pathlib.Path,
    *,
    seed_path: pathlib.Path,
    cache_path: pathlib.Path,
    tmdb_key: str,
    youtube_key: str,
    max_movies: int,
    youtube_search_budget: int,
    now: dt.datetime | None = None,
    previous_actuals_path: pathlib.Path | None = None,
) -> dict:
    now = now or dt.datetime.now(dt.timezone.utc)
    out_dir.mkdir(parents=True, exist_ok=True)

    source_status: dict[str, str] = {}
    trailer_cache = load_trailer_cache(cache_path)

    with httpx.Client(
        headers={"User-Agent": wikipedia.USER_AGENT},
        follow_redirects=True,
    ) as client:
        # --- Catalog -------------------------------------------------
        # TMDB (with a key) and the public release calendars both list
        # upcoming films; the bundled seed covers anything they miss.
        tmdb_movies = tmdb.fetch_upcoming(client, tmdb_key, today=now.date()) if tmdb_key else []
        source_status["tmdb"] = (
            f"ok ({len(tmdb_movies)} titles)" if tmdb_movies
            else "not configured" if not tmdb_key else "failed"
        )
        calendar_movies, source_status["schedule"] = schedule.fetch_upcoming(client, today=now.date())
        # The whole calendar is published, a year ahead, so the app can
        # move a film it already lists when the studio moves its date.
        # Only the soonest films are listed for trading and need signals.
        movies = merge_catalog(tmdb_movies, calendar_movies, load_seed(seed_path), today=now.date())
        tracked = movies[:max_movies]

        if not movies:
            raise SystemExit("No upcoming films from any source; nothing to build.")

        # --- Per-movie signals ---------------------------------------
        budget = [youtube_search_budget]
        bluesky_token = bluesky.login(client, os.environ.get("BLUESKY_HANDLE", ""),
                                      os.environ.get("BLUESKY_APP_PASSWORD", ""))
        bluesky_stats: collections.Counter = collections.Counter()
        signals: list[dict] = []
        for index, movie in enumerate(tracked):
            signals.append(
                collect_movie_signal(
                    client,
                    movie,
                    now=now,
                    trailer_cache=trailer_cache,
                    youtube_key=youtube_key,
                    search_budget=budget,
                    bluesky_token=bluesky_token,
                    bluesky_stats=bluesky_stats,
                )
            )
            if index < len(tracked) - 1:
                time.sleep(POLITE_DELAY_SECONDS)

        yt_covered = attach_youtube_stats(client, signals, youtube_key, now)

    social_covered = sum(1 for s in signals if s.get("socialMentions24h"))
    wiki_covered = sum(1 for s in signals if s.get("wikipediaViews7d"))
    source_status["bluesky"] = bluesky.describe(bluesky_stats, social_covered, len(signals),
                                                signed_in=bluesky_token is not None)
    source_status["wikipedia"] = f"ok ({wiki_covered}/{len(signals)} titles)"
    source_status["youtube"] = (
        f"ok ({yt_covered}/{len(signals)} titles)"
        if youtube_key
        else "not configured"
    )

    save_trailer_cache(cache_path, trailer_cache)

    # Cold-start opening estimates for calendar films (TMDB entries carry
    # popularity instead, which the app turns into its own estimate).
    views = {sig["id"]: sig.get("wikipediaViews7d") for sig in signals}
    for movie in movies:
        baseline = movie.pop("baselineOpeningMillions", None)
        if baseline is not None:
            movie["estimatedOpeningMillions"] = schedule.estimate_opening(
                baseline, views.get(movie["id"]), movie["title"])

    # --- Earlier openings ---------------------------------------------
    # A film that already opened is either a limited release now going
    # wide (its opening is history: not listed) or, months later, a
    # re-release: listed, labeled, and projected far lower.
    previous = load_previous_actuals(previous_actuals_path)
    released = collect_released(load_seed(seed_path), now)
    source_status["released"] = f"{len(released)} films released in the past year on file"
    released_openings = {f"released:{i}": {"title": title, "weekendOf": date.isoformat()}
                         for i, (title, date) in enumerate(released)}
    movies, dropped, reissued = apply_earlier_openings(movies, {**previous, **released_openings})

    # --- Box office actuals -----------------------------------------
    # Re-releases are remembered past their date (the calendars drop a film
    # once it opens) so their weekend can still be matched and settled.
    rereleases = pending_rereleases(load_previous_rereleases(previous_actuals_path),
                                    movies, now.date())
    # Match against the bundled seed too: it keeps films that already opened.
    actuals_data = collect_actuals(movies + load_seed(seed_path), now, previous,
                                   rereleases=rereleases)
    added = max(len(actuals_data) - len(previous), 0)
    source_status["boxoffice"] = f"ok ({len(actuals_data)} openings on file, {added} new this run)"

    # Openings found this run can reveal more limited releases.
    movies, dropped_now, _ = apply_earlier_openings(movies, {**actuals_data, **released_openings})
    dropped += dropped_now
    if dropped:
        source_status["schedule"] += f"; {dropped} already opened (limited), not listed"
    if reissued:
        source_status["schedule"] += f"; {reissued} re-releases"

    manifest = {
        "version": SCHEMA_VERSION,
        "generatedAt": iso(now),
        "movieCount": len(movies),
        "sources": source_status,
    }

    write_json(out_dir / "index.json", manifest)
    write_json(
        out_dir / "upcoming.json",
        {"version": SCHEMA_VERSION, "generatedAt": iso(now), "movies": movies},
    )
    write_json(
        out_dir / "signals.json",
        {
            "version": SCHEMA_VERSION,
            "generatedAt": iso(now),
            "signals": {s["id"]: s for s in signals},
        },
    )
    write_json(
        out_dir / "actuals.json",
        {
            "version": SCHEMA_VERSION,
            "generatedAt": iso(now),
            "actuals": actuals_data,
            # Re-releases still waiting for their weekend's number.
            "rereleases": rereleases,
        },
    )
    return manifest


def merge_catalog(*sources: list[dict], today: dt.date) -> list[dict]:
    """Upcoming films from every source, one entry per title, soonest first.

    Earlier sources win a title; later ones only fill fields it lacks
    (a calendar entry adds the distributor a TMDB entry doesn't carry).
    """
    merged: dict[str, dict] = {}
    for batch in sources:
        for movie in batch:
            if not movie.get("title") or not movie.get("releaseDate"):
                continue
            try:
                if dt.date.fromisoformat(movie["releaseDate"][:10]) < today:
                    continue
            except ValueError:
                continue
            key = title_key(movie["title"])
            if key in merged:
                for field, value in movie.items():
                    merged[key].setdefault(field, value)
            else:
                merged[key] = dict(movie)
    return sorted(merged.values(), key=lambda m: m["releaseDate"])


def title_key(title: str) -> str:
    """Case-, accent- and punctuation-insensitive title, shared with the iOS client."""
    folded = unicodedata.normalize("NFKD", title).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", " ", folded.lower()).strip()


def load_previous_actuals(path: pathlib.Path | None) -> dict[str, dict]:
    if not path or not path.exists():
        return {}
    try:
        data = json.loads(path.read_text())
        actuals = data.get("actuals", {})
        return actuals if isinstance(actuals, dict) else {}
    except (OSError, json.JSONDecodeError, AttributeError):
        return {}


def collect_actuals(
    movies: list[dict],
    now: dt.datetime,
    previous: dict[str, dict] | None = None,
    *,
    keep_days: int = 180,
    rereleases: dict[str, dict] | None = None,
) -> dict[str, dict]:
    """Every opening weekend seen so far, keyed by catalog id when known.

    Values are frozen once published: the first number — normally the
    studios' Sunday estimate — is the one every player settles on, so
    nobody is paid on a different figure for the same film. Films that
    aren't in the catalog are still published by title, because the
    catalog drops a film the moment it opens.
    """
    # Drop rows a chart's totals line put there before the parser knew
    # better: a film title has letters, a gross like "$32,618,776" doesn't.
    actuals = {k: v for k, v in (previous or {}).items()
               if re.search(r"[^\W\d_]", v.get("title", ""))}
    try:
        with httpx.Client(
            headers={"User-Agent": boxoffice.USER_AGENT},
            follow_redirects=True,
        ) as client:
            results = boxoffice.fetch_actuals(client, today=now.date())
    except Exception:
        results = []

    by_title = {title_key(m["title"]): m for m in movies if m.get("title")}
    # Frozen per film: the same title on the same weekend is the same
    # opening (Sunday estimate, then Monday's actual). The same title on
    # another weekend is a different film and gets its own entry.
    published = {(title_key(v.get("title", "")), v.get("weekendOf")) for v in actuals.values()}

    for result in results:
        # A re-release's weekend is usually reported as a later week of the
        # original run, so it counts whether or not the chart calls it an
        # opening. It settles under the re-release's own id and title.
        match = _match_rerelease(result, rereleases or {})
        if match:
            release_id, info = match
            already = any(v.get("isRerelease") and v.get("title") == info["title"]
                          and v.get("weekendOf") == result.weekend_of for v in actuals.values())
            if not already:
                key = release_id if release_id not in actuals else f"{release_id}:{result.weekend_of}"
                actuals[key] = {
                    "title": info["title"],
                    "domesticOpeningMillions": result.gross_millions,
                    "isOpeningWeekend": True,
                    "isRerelease": True,
                    "isEstimate": result.is_estimate,
                    "weekendOf": result.weekend_of,
                    "source": result.source,
                    "reportedAt": iso(now),
                }
            continue
        if not result.is_opening_weekend:
            continue
        key_title = title_key(result.title)
        if not key_title or (key_title, result.weekend_of) in published:
            continue
        movie = by_title.get(key_title)
        if movie and not _opens_that_weekend(movie, result.weekend_of):
            movie = None  # a different film that shares the title
        key = movie["id"] if movie else f"title:{key_title.replace(' ', '-')}"
        if key in actuals:
            key = f"{key}:{result.weekend_of}"
        actuals[key] = {
            "title": movie["title"] if movie else result.title,
            "domesticOpeningMillions": result.gross_millions,
            "isOpeningWeekend": True,
            "isEstimate": result.is_estimate,
            "weekendOf": result.weekend_of,
            "source": result.source,
            "reportedAt": iso(now),
        }
        published.add((key_title, result.weekend_of))

    cutoff = (now - dt.timedelta(days=keep_days)).date().isoformat()
    return {k: v for k, v in actuals.items() if (v.get("weekendOf") or "9999") >= cutoff}


# Chart notes that aren't part of a film's title: "(Re-release)",
# "2026 Re-release", "(IMAX)", "[Brand New]".
_TITLE_NOTES = re.compile(r"\([^)]*\)|\[[^\]]*\]|\b(?:\d{4}\s+)?re-?release\b|\bimax\b",
                          re.IGNORECASE)


def base_title_key(title: str) -> str:
    """title_key without labels and chart notes, so "The Odyssey (Re-release)"
    and a chart's "The Odyssey 2026 Re-release" both read "the odyssey"."""
    return title_key(_TITLE_NOTES.sub(" ", title))


def load_previous_rereleases(path: pathlib.Path | None) -> dict[str, dict]:
    if not path or not path.exists():
        return {}
    try:
        pending = json.loads(path.read_text()).get("rereleases", {})
        return pending if isinstance(pending, dict) else {}
    except (OSError, json.JSONDecodeError, AttributeError):
        return {}


# Re-releases labeled before the pipeline remembered them past their date.
# Each drops out on its own `keep_days` after its weekend.
EARLIER_REISSUES: dict[str, dict] = {
    "sched_spider-man-brand-new-day": {"title": "Spider-Man: Brand New Day (Re-release)",
                                       "releaseDate": "2026-12-04"},
}


def pending_rereleases(previous: dict[str, dict], movies: list[dict], today: dt.date,
                       *, keep_days: int = 10) -> dict[str, dict]:
    """Re-releases whose weekend may still need a number: every one listed
    now, plus earlier ones until `keep_days` after their date."""
    cutoff = (today - dt.timedelta(days=keep_days)).isoformat()
    out = {k: v for k, v in {**EARLIER_REISSUES, **(previous or {})}.items()
           if isinstance(v, dict) and v.get("title") and (v.get("releaseDate") or "") >= cutoff}
    for movie in movies:
        if movie.get("isRerelease"):
            out[movie["id"]] = {"title": movie["title"], "releaseDate": movie["releaseDate"][:10]}
    return out


def _match_rerelease(result, rereleases: dict[str, dict]) -> tuple[str, dict] | None:
    """The pending re-release a chart row reports on: same film, and the
    row's weekend is the re-release's own."""
    key = base_title_key(result.title)
    if not key or not result.weekend_of:
        return None
    for release_id, info in rereleases.items():
        if base_title_key(info.get("title", "")) == key and \
                _opens_that_weekend({"releaseDate": info.get("releaseDate", "")}, result.weekend_of):
            return release_id, info
    return None


def _opens_that_weekend(movie: dict, weekend_of: str) -> bool:
    """True when the film's release date falls in that weekend's week.

    Wednesday and Thursday openers report the following Friday's weekend.
    A film with no date can't be ruled out.
    """
    try:
        release = dt.date.fromisoformat(movie["releaseDate"][:10])
        friday = dt.date.fromisoformat(weekend_of)
    except (KeyError, TypeError, ValueError):
        return True
    return friday - dt.timedelta(days=6) <= release <= friday + dt.timedelta(days=2)


def collect_released(seed: list[dict], now: dt.datetime) -> list[tuple[str, dt.date]]:
    """(title, release date) for films that already opened: the bundled
    seed's past entries plus Box Office Mojo's yearly release lists."""
    today = now.date()
    released: list[tuple[str, dt.date]] = []
    for movie in seed:
        try:
            date = dt.date.fromisoformat(movie["releaseDate"][:10])
        except (KeyError, TypeError, ValueError):
            continue
        if date < today and movie.get("title"):
            released.append((movie["title"], date))
    try:
        with httpx.Client(headers={"User-Agent": boxoffice.USER_AGENT},
                          follow_redirects=True) as client:
            released.extend(boxoffice.fetch_released(client, today=today))
    except Exception:  # noqa: BLE001 — the seed alone still catches the big ones
        pass
    return released


# An earlier opening this close before a listed date is the same release
# going wide; further back, the listing is a re-release.
REISSUE_AFTER_DAYS = 60
# Re-releases open at a small fraction of a first run: Interstellar's
# 10th-anniversary IMAX run did $4.4M, and a re-issue only months after
# opening does less (Spider-Man: Brand New Day's Dec 2026 run didn't
# register as an opening at all). 4% puts a $65M film near $2.6M.
REISSUE_OPENING_FACTOR = 0.04
REISSUE_LABEL = " (Re-release)"


def apply_earlier_openings(movies: list[dict], openings: dict[str, dict]) -> tuple[list[dict], int, int]:
    """(movies, how many dropped, how many re-releases).

    A film whose opening is on file shortly before its listed date is a
    limited release going wide and is dropped. One that opened months
    earlier, or that the calendar marks as a re-issue, stays listed as a
    re-release: the title says so and the opening estimate is cut to
    what re-releases actually do.
    """
    earlier = previous_openings(movies, openings)
    out: list[dict] = []
    dropped = reissued = 0
    for movie in movies:
        opened = earlier.get(movie["id"])
        if opened is not None:
            release = dt.date.fromisoformat(movie["releaseDate"][:10])
            if (release - opened).days < REISSUE_AFTER_DAYS:
                dropped += 1
                continue
            movie["isRerelease"] = True
            movie["originalReleaseDate"] = opened.isoformat()
        if movie.get("isRerelease"):
            label_rerelease(movie)
            reissued += 1
        out.append(movie)
    return out, dropped, reissued


def label_rerelease(movie: dict) -> None:
    """Mark the title and scale the opening estimate down, once."""
    if movie["title"].endswith(REISSUE_LABEL):
        return
    movie["title"] += REISSUE_LABEL
    base = movie.get("estimatedOpeningMillions")
    if base is None:  # TMDB entries: the app's popularity heuristic
        base = 2.0 + min(200.0, max(1.0, float(movie.get("popularity") or 30))) / 3.5
    movie["estimatedOpeningMillions"] = round(max(1.0, base * REISSUE_OPENING_FACTOR), 1)


def previous_openings(movies: list[dict], actuals: dict[str, dict], *,
                      within_days: int = 365) -> dict[str, dt.date]:
    """For each listed film with an opening on file in the year before its
    listed date (more than a day before), the latest such opening."""
    openings: dict[str, list[dt.date]] = {}
    for entry in actuals.values():
        try:
            openings.setdefault(title_key(entry.get("title", "")), []).append(
                dt.date.fromisoformat(entry["weekendOf"]))
        except (KeyError, TypeError, ValueError):
            continue
    out: dict[str, dt.date] = {}
    for movie in movies:
        try:
            release = dt.date.fromisoformat(movie["releaseDate"][:10])
        except (KeyError, TypeError, ValueError):
            continue
        for weekend in openings.get(title_key(movie.get("title", "")), []):
            if release - dt.timedelta(days=within_days) <= weekend < release - dt.timedelta(days=1):
                out[movie["id"]] = max(weekend, out.get(movie["id"], weekend))
    return out


def already_opened(movies: list[dict], actuals: dict[str, dict], *, within_days: int = 365) -> set[str]:
    """Ids of listed films with an earlier opening on file."""
    return set(previous_openings(movies, actuals, within_days=within_days))


def write_json(path: pathlib.Path, payload: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(payload, indent=2, sort_keys=True, default=str))


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description="Build the static BoxCall API.")
    parser.add_argument("--out", default="site/api/v1", help="Output directory.")
    parser.add_argument("--seed", default="backend/pipeline/seed_movies.json")
    parser.add_argument("--cache", default=".cache/trailer_ids.json")
    parser.add_argument("--max-movies", type=int, default=80)
    parser.add_argument(
        "--youtube-search-budget",
        type=int,
        default=8,
        help="Max search.list calls per run (100 quota units each).",
    )
    parser.add_argument(
        "--previous-actuals",
        default=None,
        help="Last published actuals.json; its openings are carried forward unchanged.",
    )
    args = parser.parse_args(argv)

    manifest = build(
        pathlib.Path(args.out),
        seed_path=pathlib.Path(args.seed),
        cache_path=pathlib.Path(args.cache),
        tmdb_key=os.getenv("TMDB_API_KEY", ""),
        youtube_key=os.getenv("YOUTUBE_API_KEY", ""),
        max_movies=args.max_movies,
        youtube_search_budget=args.youtube_search_budget,
        previous_actuals_path=pathlib.Path(args.previous_actuals) if args.previous_actuals else None,
    )
    print(json.dumps(manifest, indent=2))
    return 0


if __name__ == "__main__":
    sys.exit(main())
