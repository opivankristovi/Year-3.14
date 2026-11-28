-- Migration 4: achievement definitions (reference data). Keys match app/src/core/web/player.ts and the Steam achievements.
-- xp_reward stays 0 so that XP matches the client's formula in docs/engine.md exactly.
insert into achievements (key, title, description, hidden) values
  ('first_song',  'First notes',          'Finish your first song.', false),
  ('ten_songs',   'Warmed up',            'Finish 10 songs.', false),
  ('full_combo',  'Unbroken',             'Finish a song without missing a single note.', false),
  ('s_rank',      'Top of the class',     'Earn an S grade.', false),
  ('combo_100',   'Hundred in a row',     'Reach a combo of 100.', false),
  ('perfect_50',  'Pinpoint',             'Land 50 Perfect hits in a single song.', true),
  ('both_hands',  'Two hands, one tune',  'Finish a song with both hands.', false),
  ('daily_first', 'Daily habit',          'Finish a daily challenge.', false),
  ('calibrated',  'In sync',              'Run latency calibration.', false),
  ('importer',    'Bring your own',       'Add a MIDI file of your own.', true)
on conflict (key) do update
  set title = excluded.title, description = excluded.description, hidden = excluded.hidden;
