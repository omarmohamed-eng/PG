-- Comments on tasks, text exactly as written in Asana. The assignee's from–to time ranges in them are read as a
-- work log: summed, compared with the Total time, and used as the verified intervals of that day's entry.
create table if not exists task_comments (
  source text not null, gid text not null, task_gid text not null, created_by_gid text, created_by_name text,
  created_at timestamptz not null, text text not null, primary key (source, gid)
);
create index if not exists task_comments_task on task_comments (source, task_gid);
