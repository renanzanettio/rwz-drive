ALTER TABLE transfer_jobs ADD COLUMN series_key TEXT;
ALTER TABLE transfer_jobs ADD COLUMN series_name TEXT;
ALTER TABLE transfer_jobs ADD COLUMN season_number INTEGER;
ALTER TABLE transfer_jobs ADD COLUMN episode_number INTEGER;

UPDATE transfer_jobs AS j
SET (series_key, series_name, season_number, episode_number) = (
  SELECT CASE WHEN json_extract(i.media_key,'$[2]') GLOB 'tt[0-9]*:*'
              THEN json_array('imdb',substr(json_extract(i.media_key,'$[2]'),1,instr(json_extract(i.media_key,'$[2]'),':')-1))
              ELSE json_array('title',i.title) END,
         i.title, i.season, i.episode
  FROM cinema_items i WHERE i.id=j.source_id AND i.owner_id=j.owner_id AND i.kind='series'
) WHERE j.kind='cinema';
UPDATE transfer_jobs SET state='cancelled' WHERE kind='youtube' AND state IN ('queued','running');
