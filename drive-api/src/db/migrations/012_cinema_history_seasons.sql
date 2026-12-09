CREATE TABLE cinema_history (
 owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, media_key TEXT NOT NULL, title_key TEXT NOT NULL,
 title TEXT NOT NULL, kind TEXT NOT NULL, title_id TEXT NOT NULL, video_id TEXT NOT NULL, catalog_id TEXT NOT NULL,
 provider_id TEXT NOT NULL, season INTEGER NOT NULL, episode INTEGER NOT NULL,
 position REAL NOT NULL DEFAULT 0, duration REAL NOT NULL DEFAULT 0, finished INTEGER NOT NULL DEFAULT 0,
 session TEXT NOT NULL, sequence INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0,
 PRIMARY KEY(owner_id,media_key)
);
CREATE INDEX cinema_history_title ON cinema_history(owner_id,title_key,updated_at DESC);
CREATE TABLE cinema_season_queue (
 owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, batch TEXT NOT NULL,
 video_id TEXT NOT NULL, provider_id TEXT NOT NULL, metadata TEXT NOT NULL, version TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued', error TEXT NOT NULL DEFAULT '',
 PRIMARY KEY(owner_id,batch,video_id)
);
CREATE INDEX cinema_history_session ON cinema_history(owner_id,session);
