-- Hot dog ratings: after a date, the lot makes the bidder's hot dog longer or
-- shorter. One row per pair. Read and written by the matching Worker.
CREATE TABLE IF NOT EXISTS hotdog_ratings (
  rater_id   TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  bidder_id  TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  match_id   TEXT NOT NULL,
  inches     INTEGER NOT NULL CHECK (inches BETWEEN -3 AND 3 AND inches != 0),
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  PRIMARY KEY (rater_id, bidder_id)
);
CREATE INDEX IF NOT EXISTS idx_hotdog_bidder ON hotdog_ratings(bidder_id, created_at);
