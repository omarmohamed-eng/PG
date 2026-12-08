-- Real project configuration (not demo data): Yammak and Data Tasks, verified first.
-- Field GIDs are matched per project membership; admins can change them in /projects.
insert into projects (gid, name, enabled, team_slug, priority, field_map, requirements, options) values
  ('1210182543396088', 'Yammak', true, 'marketing', 10, '{"estimated_time":"1208071392530748","start_time":"1209261269888418","end_time":"1220662028593887","importance":"1204601663373271","status":"1208086853596939","total_time":"1220663920902334"}', '{"total_time":true,"description":true,"start_end":false,"date":true}', '{"attributionFallback":"none","dateFallback":"none"}'),
  ('1203264719876738', 'Data Tasks', true, 'data', 20, '{"estimated_time":"1208071392530748","start_time":"1209261269888418","end_time":"1220662028593887","importance":"1204601663373271","status":"1208086853596939","total_time":"1220654123082988"}', '{"total_time":true,"description":true,"start_end":true,"date":true}', '{"attributionFallback":"none","dateFallback":"none"}')
on conflict (gid) do nothing;
