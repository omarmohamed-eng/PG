import { q } from '../db.js';
import { getSyncState, type DataSource } from './settings.js';

export interface ReviewItem {
  team: string; task_gid: string; task_name: string; assignee_gid: string | null; assignee_name: string | null; person_id: number | null;
  completed: boolean; completed_at: Date | null; brands: string[];
  /** The task is also in what the app has synced, so it can be opened here. */
  local: boolean;
}

/**
 * The tasks sitting in the "For Review" section of these teams' boards, in the order Asana shows them. A task that
 * is on two boards of the same team is one task.
 */
export async function reviewQueue(source: DataSource, teams: string[]): Promise<{ items: ReviewItem[]; asOf: string | null }> {
  const items = teams.length === 0 ? [] : await q<ReviewItem>(`select * from (
      select distinct on (p.team_slug, r.task_gid) p.team_slug as team, r.task_gid, r.task_name, r.assignee_gid, r.assignee_name, r.completed, r.completed_at, r.position, p.priority,
        (select pe.id from people pe where pe.asana_user_gid = r.assignee_gid and pe.active limit 1) as person_id,
        array(select b.name from projects b where b.gid = any(r.project_gids) and b.kind = 'brand' order by b.name) as brands,
        exists(select 1 from asana_tasks t where t.source = r.source and t.gid = r.task_gid and not t.deleted) as local
      from review_queue r join projects p on p.gid = r.project_gid
      where r.source = $1 and p.enabled and p.kind = 'team' and p.team_slug = any($2)
      order by p.team_slug, r.task_gid, p.priority) x order by team, priority, position`, [source, teams]);
  return { items, asOf: (await getSyncState<{ at: string }>(`review_queue:${source}`))?.at ?? null };
}
