-- People who may see every team without being admins (owner's instruction, 30 Nov: Omar, Samaa and Eslam Embaby;
-- Marwa is an admin). Seeing is separate from approving: Eslam sees everything but decides for Technical only.
alter table people add column if not exists sees_all boolean not null default false;
update people set sees_all = true where asana_user_gid in ('1220564934354294', '1212288171585208', '1208996174096629');
