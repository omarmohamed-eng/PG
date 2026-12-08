-- Breaks really taken, recorded by an admin, the team's lead or a team editor: who, from when to when. They are drawn
-- in purple on the day's timeline and summarised per person (how often, how long, at what time of day).
create table if not exists breaks (
  id bigserial primary key,
  source text not null default 'live' check (source in ('demo', 'live')),
  person_id int not null references people(id) on delete cascade,
  started_at timestamptz not null, ended_at timestamptz not null check (ended_at > started_at),
  note text,
  recorded_by int references users(id), recorded_by_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists breaks_person on breaks (source, person_id, started_at);
