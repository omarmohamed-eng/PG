#!/usr/bin/env bash
# Read-only status report. Prints no tokens, passwords or invite links. Safe to paste into a chat.
DIR=${DIGITELL_DIR:-/opt/digitell-ops}; ENVF=${DIGITELL_ENV:-/opt/digitell-ops.env}
cd "$DIR/deploy/server" || exit 1
C="docker compose --env-file $ENVF -f compose.yml"
sql() { $C exec -T db psql -U digitell -tA -F' | ' -c "$1" 2>&1 < /dev/null; }
echo "== version";      git -C "$DIR" log --oneline -1
echo "== containers";   $C ps --format '{{.Service}} | {{.State}} | {{.Status}}'
echo "== url";          grep '^PUBLIC_URL=' "$ENVF"; echo "tunnel now: $($C logs tunnel 2>&1 | grep -o 'https://[a-z0-9-]*\.trycloudflare\.com' | tail -1)"
echo "== settings";     grep -E '^(SYNC_INTERVAL_SEC|SYNC_COMPLETED_SINCE_DAYS)=' "$ENVF" || echo "(sync settings: defaults)"; for k in ASANA_ACCESS_TOKEN ASANA_CLIENT_ID ASANA_CLIENT_SECRET CF_TUNNEL_TOKEN; do grep -q "^$k=." "$ENVF" && echo "$k: set" || echo "$k: not set"; done
echo "== health";       curl -s -m 5 http://127.0.0.1:3010/healthz; echo
echo "== asana token";  curl -s -o /dev/null -m 15 -w "HTTP %{http_code}\n" -H "Authorization: Bearer $(grep '^ASANA_ACCESS_TOKEN=' "$ENVF" | cut -d= -f2-)" https://app.asana.com/api/1.0/users/me
echo "== sync";         sql "select key, left(value::text, 420) from sync_state where key in ('progress:live','coverage:live','last_success:live','worker_heartbeat') order by key"
echo "== projects";     sql "select name, case when enabled then 'on' else 'off' end, coalesce(team_slug,'-') from projects order by priority"
echo "== data (live)";  sql "select 'tasks', count(*), 'subtasks', count(*) filter (where parent_gid is not null), 'completed', count(*) filter (where completed) from asana_tasks where source='live'"
                        sql "select 'time records', count(*), 'counted', count(*) filter (where countable), 'minutes', coalesce(sum(duration_minutes) filter (where countable),0) from time_records where source='live'"
                        sql "select reason_code, count(*) from time_records where source='live' group by 1 order by 2 desc"
echo "== yesterday + today per person (counted minutes)"
sql "select p.team_slug, p.display_name, r.work_date, count(*) filter (where r.countable), coalesce(sum(r.duration_minutes) filter (where r.countable),0) from people p left join time_records r on r.source='live' and r.person_gid=p.asana_user_gid and r.work_date >= current_date - 1 group by 1,2,3 order by 1,2,3"
echo "== acceptance";   sql "select task_gid, raw_total, duration_minutes, interval_minutes, discrepancy_minutes, work_date, countable from time_records where source='live' and task_gid in ('1220718539442545','1220774158083277')"
echo "== roster";       sql "select team_slug, count(*) from people where active group by 1 order by 1"
echo "== users";        sql "select count(*) filter (where is_admin), 'admins', count(*), 'users' from users where active"
echo "== webhooks";     sql "select id, resource_gid, asana_webhook_gid is not null as registered, secret_enc is not null as handshake, last_heartbeat_at, last_event_at from webhooks"
echo "== app log (errors and sync lines)"; $C logs --tail 200 app 2>&1 | grep -v '/invite/' | grep -E "\[worker\]|[Ee]rror" | tail -8 | cut -c1-260
echo "== OpenClaw";     docker ps --format '{{.Names}} | {{.Status}} | {{.Ports}}' | grep -v '^digitell' | cut -c1-160
echo "== ports 80/443"; (ss -ltnp 2>/dev/null | grep -E ':(80|443) ' | awk '{print $4, $NF}' | cut -c1-90) || true; ss -ltn 2>/dev/null | grep -q ':443 ' || echo "443: free"
echo "== backups";      ls /etc/cron.d/digitell-backup 2>/dev/null; ls -la /opt/digitell-ops-backups 2>/dev/null | tail -4
echo "== disk";         df -h / | tail -1 | awk '{print $3" used of "$2" ("$5")"}'
