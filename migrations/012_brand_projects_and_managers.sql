-- A task belongs on its team's board AND on the brand (client) it is for. Projects are told apart by kind so a task
-- in progress that sits on only one of the two can be flagged.
alter table projects add column if not exists kind text not null default 'brand' check (kind in ('team', 'brand'));
update projects set kind = 'team' where gid in ('1203264719876735', '1203972818696668', '1203264719876738', '1209999000000002');

-- Samaa Ahmed is the project manager and Omar Mohamed leads the Data team: neither logs task time, so they are not
-- counted as members of a team (owner's instruction). Their accounts, what they see and what they approve stay.
update people set team_slug = null where asana_user_gid in ('1220564934354294', '1212288171585208');
