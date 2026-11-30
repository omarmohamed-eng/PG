-- Omar Mohamed leads the Data team and also logs task time, so he is a member of it again (owner's correction).
update people set team_slug = 'data' where asana_user_gid = '1212288171585208' and team_slug is null;
