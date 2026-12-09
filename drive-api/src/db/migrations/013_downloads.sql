CREATE TABLE transfer_jobs (
 id TEXT PRIMARY KEY, owner_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind TEXT NOT NULL, target TEXT NOT NULL, source_id TEXT NOT NULL, title TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'queued', error TEXT NOT NULL DEFAULT '', updated INTEGER NOT NULL,
 UNIQUE(owner_id,kind,target,source_id)
);
CREATE INDEX transfers_pending ON transfer_jobs(state,updated);
CREATE TABLE tv_source_choices (
 show_id TEXT PRIMARY KEY REFERENCES tv_online_shows(id) ON DELETE CASCADE,
 provider_id TEXT NOT NULL REFERENCES cinema_manifests(id) ON DELETE CASCADE
);
CREATE TABLE tv_resolved_sources (
 item_id TEXT PRIMARY KEY REFERENCES cinema_items(id) ON DELETE CASCADE,
 provider_id TEXT NOT NULL REFERENCES cinema_manifests(id) ON DELETE CASCADE, source TEXT NOT NULL
);
CREATE TABLE transfer_cache_sizes (
 id TEXT PRIMARY KEY REFERENCES transfer_jobs(id) ON DELETE CASCADE, owner_id TEXT NOT NULL, bytes INTEGER NOT NULL
);
