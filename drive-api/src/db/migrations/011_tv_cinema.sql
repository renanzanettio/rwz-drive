CREATE TABLE tv_online_shows (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  provider_id TEXT NOT NULL REFERENCES cinema_manifests(id) ON DELETE CASCADE,
  catalog_id TEXT NOT NULL, series_id TEXT NOT NULL, name TEXT NOT NULL,
  UNIQUE(owner_id,provider_id,catalog_id,series_id)
);
CREATE TABLE tv_online_episodes (
  show_id TEXT NOT NULL REFERENCES tv_online_shows(id) ON DELETE CASCADE,
  video_id TEXT NOT NULL,
  item_id TEXT NOT NULL UNIQUE REFERENCES cinema_items(id) ON DELETE CASCADE,
  version_name TEXT NOT NULL,
  duration_ms INTEGER NOT NULL CHECK(duration_ms>0),
  PRIMARY KEY(show_id,video_id)
);
