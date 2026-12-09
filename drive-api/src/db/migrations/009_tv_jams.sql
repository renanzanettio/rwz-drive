ALTER TABLE watch_jams ADD COLUMN channel_id TEXT REFERENCES tv_channels(id) ON DELETE CASCADE;
