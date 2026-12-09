CREATE TABLE cinema_manifests (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 name TEXT NOT NULL, url TEXT NOT NULL, UNIQUE(owner_id,url)
);
CREATE TABLE cinema_items (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 media_key TEXT NOT NULL, source TEXT NOT NULL, title TEXT NOT NULL, kind TEXT NOT NULL,
 season INTEGER NOT NULL, episode INTEGER NOT NULL, episode_title TEXT NOT NULL, used_at INTEGER NOT NULL,
 UNIQUE(owner_id,media_key,source)
);
CREATE TABLE cinema_imports (
 owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_key TEXT NOT NULL,
 file_id TEXT NOT NULL REFERENCES files(id) ON DELETE CASCADE, PRIMARY KEY(owner_id,media_key)
);
-- Keep room tokens, member secrets and playback state during the table rebuild.
CREATE TEMP TABLE saved_jam_members AS SELECT * FROM watch_jam_members;
DROP TABLE watch_jam_members;
CREATE TABLE next_watch_jams (
  id TEXT PRIMARY KEY,
  token TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  host_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  playlist_json TEXT NOT NULL,
  file_id TEXT REFERENCES files(id) ON DELETE CASCADE,
  position_seconds REAL NOT NULL DEFAULT 0,
  anchored_at INTEGER NOT NULL,
  paused INTEGER NOT NULL DEFAULT 1,
  playback_rate REAL NOT NULL DEFAULT 1,
  guests_control INTEGER NOT NULL DEFAULT 0,
  auto_next INTEGER NOT NULL DEFAULT 1,
  revision INTEGER NOT NULL DEFAULT 1,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL,
  closed_at INTEGER,
  media_kind TEXT NOT NULL DEFAULT 'video' CHECK(media_kind IN ('audio','video')),
  channel_id TEXT REFERENCES tv_channels(id) ON DELETE CASCADE,
  cinema_id TEXT REFERENCES cinema_items(id) ON DELETE CASCADE,
  CHECK ((file_id IS NULL) = (cinema_id IS NOT NULL))
);
INSERT INTO next_watch_jams SELECT *, NULL FROM watch_jams;
DROP TABLE watch_jams;
ALTER TABLE next_watch_jams RENAME TO watch_jams;
CREATE INDEX idx_watch_jams_host ON watch_jams(host_user_id,expires_at);
CREATE TABLE watch_jam_members (
  id TEXT PRIMARY KEY,
  room_id TEXT NOT NULL REFERENCES watch_jams(id) ON DELETE CASCADE,
  secret_hash TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role TEXT NOT NULL CHECK(role IN ('host','guest')),
  last_seen_at INTEGER NOT NULL,
  left_at INTEGER
);
CREATE INDEX idx_watch_jam_members_room ON watch_jam_members(room_id, last_seen_at);
INSERT INTO watch_jam_members SELECT * FROM saved_jam_members;
DROP TABLE saved_jam_members;
CREATE TABLE cinema_pending (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_key TEXT NOT NULL
);
