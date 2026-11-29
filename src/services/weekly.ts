import { sumMetrics } from '../lib/metrics.js';
import type { Schedule } from '../lib/schedule.js';
import { workdaysInRange } from '../lib/schedule.js';
import { addDays, weekStart } from '../lib/time.js';
import type { Principal } from './auth.js';
import type { DataSource } from './settings.js';
import { dayMetricsFor, listPeople, loadRange } from './team.js';

/** Rule-based weekly summary (no AI): per-person totals and the change against the previous week. */
export async function weeklySummary(source: DataSource, team: string, anyDate: string, p: Principal, schedule: Schedule, nowMs = Date.now()) {
  const start = weekStart(anyDate);
  const prevStart = addDays(start, -7);
  const people = await listPeople(team);
  const data = await loadRange(source, people, prevStart, addDays(start, 6), p, schedule.timezone);
  const week = (s: string) => workdaysInRange(s, addDays(s, 6), schedule);
  const rows = people.map((person) => {
    const days = week(start).map((d) => dayMetricsFor(person, d, data, schedule, nowMs, null));
    const prev = week(prevStart).map((d) => dayMetricsFor(person, d, data, schedule, nowMs, null));
    return { person, days, total: sumMetrics(days), prev: sumMetrics(prev) };
  });
  const team_total = sumMetrics(rows.flatMap((r) => r.days));
  const highlights: string[] = [];
  for (const r of rows) {
    if (r.total.uncovered > 0) highlights.push(`${r.person.display_name}: ${Math.round(r.total.uncovered / 60 * 10) / 10}h uncovered`);
    if (r.total.completed > 0 && r.total.recorded === 0) highlights.push(`${r.person.display_name}: ${r.total.completed} completed task(s) but no recorded time`);
  }
  return { start, end: addDays(start, 6), rows, team: team_total, highlights };
}
