// Code hosting: GitHub (and anything that sends the same webhook) tells us about branches, commits, pull requests, builds and releases.
// Items are found by their key in a branch name, commit message or pull request title.
import crypto from 'node:crypto';
import { all, get, idOfKey, insert, J, run, tx, update, val } from './db.js';
import { isAdmin, seeItem, visibleProjects, visibleSql } from './access.js';
import { audit } from './audit.js';
import { emit, metaChanged, touched } from './bus.js';
import * as items from './items.js';
import { bad, denied, esc, minutes, missing, norm, now, token, uniq } from './util.js';

const KEY = /\b([A-Z][A-Z0-9]{1,9}-\d{1,7})\b/gi;
export const keysIn = (...texts) =>
  uniq(
    texts.flatMap((t) =>
      [
        ...String(t ?? '')
          .replace(/_/g, ' ')
          .matchAll(KEY),
      ].map((m) => m[1].toUpperCase()),
    ),
  );
const idsOf = (...texts) =>
  uniq(
    keysIn(...texts)
      .map(idOfKey)
      .filter(Boolean),
  );
const link = (devId, ids) => {
  for (const i of ids) run('INSERT OR IGNORE INTO dev_items VALUES (?,?)', devId, i);
  touched(ids);
};
function put(repo, kind, ref, row, ids) {
  const old = get('SELECT * FROM dev WHERE repo_id=? AND kind=? AND ref=?', repo.id, kind, String(ref));
  const data = { ...J(old?.data, {}), ...(row.data || {}) };
  let id;
  if (old) {
    update('dev', old.id, { ...row, data });
    id = old.id;
  } else id = insert('dev', { repo_id: repo.id, kind, ref: String(ref), at: now(), ...row, data });
  link(id, ids);
  return {
    id,
    fresh: !old,
    before: old?.state ?? null,
    items: all('SELECT item_id FROM dev_items WHERE dev_id=?', id).map((x) => x.item_id),
  };
}
const tell = (type, ids, more) => {
  for (const id of ids) {
    const i = get('SELECT id, project_id FROM items WHERE id=?', id);
    if (i) emit({ type, itemId: i.id, projectId: i.project_id, userId: null, via: 'code', chain: [], ...more });
  }
};
/** The person here who made a change there: same email, or same GitHub name in the profile. */
const author = (email, login) =>
  (email && get('SELECT * FROM users WHERE email=? AND active=1', email)) ||
  (login && all('SELECT * FROM users WHERE active=1').find((u) => norm(J(u.prefs, {}).github) === norm(login))) ||
  null;

/** Commands in a commit message: "CLN-12 #in-review #time 1h 30m #comment Fixed the date" */
export function commands(message, user) {
  const done = [];
  if (!user) return done;
  for (const line of String(message).split('\n')) {
    const keys = keysIn(line.split('#')[0]);
    if (!keys.length || !line.includes('#')) continue;
    for (const part of line.slice(line.indexOf('#')).split(/(?=#[a-z])/i)) {
      const m = /^#([\w-]+)\s*(.*)$/s.exec(part.trim());
      if (!m) continue;
      const cmd = m[1].toLowerCase(),
        rest = m[2].trim();
      for (const k of keys)
        try {
          const i = seeItem(user, k),
            ctx = { user, via: 'code' };
          if (cmd === 'comment') items.comment(ctx, i.id, { body: `<p>${esc(rest)}</p>` });
          else if (cmd === 'time') {
            const t = /^((?:\d+(?:\.\d+)?\s*[wdhm]\s*)+)(.*)$/i.exec(rest);
            if (!t) continue;
            items.work(ctx, i.id, { minutes: minutes(t[1]), note: t[2] });
          } else {
            const s = items
              .transitionsFor(user, i)
              .find(
                (t) =>
                  norm(get('SELECT name FROM statuses WHERE id=?', t.to).name).replace(/ /g, '-') === cmd ||
                  norm(t.name).replace(/ /g, '-') === cmd,
              );
            if (!s) continue;
            items.move(ctx, i.id, { to: s.to });
          }
          done.push(`${k} ${cmd}`);
        } catch (e) {
          if (!e.code) throw e;
        }
    }
  }
  return done;
}
export function github(tok, event, raw, signature) {
  const repo = get('SELECT * FROM repos WHERE token=?', String(tok));
  if (!repo) throw missing();
  const want = Buffer.from(`sha256=${crypto.createHmac('sha256', repo.secret).update(raw).digest('hex')}`),
    got = Buffer.from(String(signature || ''));
  if (want.length !== got.length || !crypto.timingSafeEqual(want, got)) throw denied('bad_signature');
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    throw bad('bad_json');
  }
  if (b.repository?.full_name && (!repo.url || repo.name !== b.repository.full_name))
    update('repos', repo.id, { url: b.repository.html_url, name: b.repository.full_name });
  update('repos', repo.id, { last_event_at: now() });
  return tx(() => {
    if (event === 'push') {
      const branch = String(b.ref || '').replace(/^refs\/heads\//, '');
      if (b.ref?.startsWith('refs/tags/')) return { ok: true };
      if (b.deleted) {
        run("UPDATE dev SET state='deleted' WHERE repo_id=? AND kind='branch' AND ref=?", repo.id, branch);
        return { ok: true };
      }
      let n = 0;
      const onBranch = idsOf(branch);
      if (onBranch.length) {
        const d = put(
          repo,
          'branch',
          branch,
          {
            title: branch,
            url: `${repo.url || b.repository?.html_url}/tree/${encodeURIComponent(branch)}`,
            state: 'open',
            author: b.pusher?.name,
            at: now(),
          },
          onBranch,
        );
        if (d.fresh) tell('branch.created', onBranch, { branch: { name: branch } });
      }
      for (const c of b.commits || []) {
        const ids = uniq([...idsOf(c.message), ...onBranch]);
        if (!ids.length) continue;
        const d = put(
          repo,
          'commit',
          c.id,
          {
            title: c.message.split('\n')[0].slice(0, 300),
            url: c.url,
            author: c.author?.name,
            at: new Date(c.timestamp || Date.now()).toISOString(),
            data: { branch, files: (c.added?.length || 0) + (c.modified?.length || 0) + (c.removed?.length || 0) },
          },
          ids,
        );
        n++;
        if (d.fresh) {
          commands(c.message, author(c.author?.email, c.author?.username));
          tell('commit.pushed', idsOf(c.message), { commit: { message: c.message, url: c.url } });
        }
      }
      return { ok: true, commits: n };
    }
    if (event === 'create' && b.ref_type === 'branch') {
      const ids = idsOf(b.ref);
      if (ids.length) {
        const d = put(
          repo,
          'branch',
          b.ref,
          { title: b.ref, url: `${b.repository?.html_url}/tree/${encodeURIComponent(b.ref)}`, state: 'open', author: b.sender?.login },
          ids,
        );
        if (d.fresh) tell('branch.created', ids, { branch: { name: b.ref } });
      }
      return { ok: true };
    }
    if (event === 'delete' && b.ref_type === 'branch') {
      run("UPDATE dev SET state='deleted' WHERE repo_id=? AND kind='branch' AND ref=?", repo.id, b.ref);
      return { ok: true };
    }
    if (event === 'pull_request') {
      const p = b.pull_request,
        ids = idsOf(p.title, p.head?.ref, p.body),
        state = p.merged_at ? 'merged' : p.state === 'closed' ? 'closed' : p.draft ? 'draft' : 'open';
      const d = put(
        repo,
        'pr',
        p.number,
        {
          title: p.title,
          url: p.html_url,
          state,
          author: p.user?.login,
          at: p.updated_at || now(),
          data: {
            branch: p.head?.ref,
            into: p.base?.ref,
            openedAt: p.created_at,
            mergedAt: p.merged_at,
            closedAt: p.closed_at,
            add: p.additions,
            del: p.deletions,
            files: p.changed_files,
            sha: p.head?.sha,
            reviewers: (p.requested_reviewers || []).map((r) => r.login),
          },
        },
        ids,
      );
      touched(d.items);
      const pr = { title: p.title, url: p.html_url, number: p.number, state, author: p.user?.login };
      if (b.action === 'opened' || b.action === 'reopened' || b.action === 'ready_for_review') tell('pr.opened', d.items, { pr });
      if (b.action === 'closed') {
        tell(p.merged_at ? 'pr.merged' : 'pr.closed', d.items, { pr });
        if (p.merged_at) commands(`${p.title}\n${p.body || ''}`, author(null, p.merged_by?.login || p.user?.login));
      }
      if (b.action === 'review_requested' && b.requested_reviewer) {
        const u = author(null, b.requested_reviewer.login);
        if (u) items.notify({ user: null, via: 'code' }, [u.id], 'review', d.items[0] ?? null, { title: p.title, url: p.html_url });
      }
      return { ok: true };
    }
    if (event === 'pull_request_review') {
      const p = b.pull_request,
        old = get("SELECT * FROM dev WHERE repo_id=? AND kind='pr' AND ref=?", repo.id, String(p.number)),
        v = J(old?.data, {}).votes || {};
      if (['approved', 'changes_requested', 'commented', 'dismissed'].includes(b.review?.state)) {
        if (b.review.state === 'dismissed') delete v[b.review.user.login];
        else if (b.review.state !== 'commented' || !v[b.review.user.login]) v[b.review.user.login] = b.review.state;
      }
      const d = put(
        repo,
        'pr',
        p.number,
        {
          title: p.title,
          url: p.html_url,
          ...(old ? {} : { state: p.state }),
          at: now(),
          data: {
            votes: v,
            approvals: Object.values(v).filter((x) => x === 'approved').length,
            firstReviewAt: J(old?.data, {}).firstReviewAt || b.review.submitted_at || now(),
          },
        },
        idsOf(p.title, p.head?.ref),
      );
      touched(d.items);
      return { ok: true };
    }
    if (event === 'workflow_run' || event === 'check_suite') {
      const w = b.workflow_run || b.check_suite;
      const pr = get("SELECT * FROM dev WHERE repo_id=? AND kind='pr' AND json_extract(data,'$.sha')=?", repo.id, w.head_sha);
      const state =
        w.status !== 'completed'
          ? 'running'
          : ['success', 'neutral', 'skipped'].includes(w.conclusion)
            ? 'success'
            : w.conclusion === 'cancelled'
              ? 'cancelled'
              : 'failed';
      if (pr) {
        update('dev', pr.id, { data: { ...J(pr.data, {}), checks: state } });
        touched(all('SELECT item_id FROM dev_items WHERE dev_id=?', pr.id).map((x) => x.item_id));
      }
      if (event !== 'workflow_run') return { ok: true };
      const ids = uniq([
        ...idsOf(w.head_branch, w.head_commit?.message, w.display_title),
        ...(pr ? all('SELECT item_id FROM dev_items WHERE dev_id=?', pr.id).map((x) => x.item_id) : []),
      ]);
      const d = put(
        repo,
        'build',
        w.id,
        {
          title: w.name,
          url: w.html_url,
          state,
          author: w.actor?.login,
          at: w.updated_at || now(),
          data: { number: w.run_number, branch: w.head_branch, startedAt: w.run_started_at, sha: w.head_sha },
        },
        ids,
      );
      if (state !== 'running' && d.before !== state)
        tell('build.done', d.items, { state, build: { name: `${w.name} #${w.run_number}`, url: w.html_url } });
      return { ok: true };
    }
    if (event === 'deployment_status' || event === 'deployment') {
      const dp = b.deployment,
        s = b.deployment_status,
        state =
          !s || ['pending', 'queued', 'in_progress'].includes(s.state)
            ? 'running'
            : s.state === 'success'
              ? 'success'
              : s.state === 'inactive'
                ? 'old'
                : 'failed';
      const sha = dp.sha,
        near = all(
          "SELECT x.item_id FROM dev d JOIN dev_items x ON x.dev_id=d.id WHERE d.repo_id=? AND ((d.kind='commit' AND d.ref=?) OR (d.kind='pr' AND json_extract(d.data,'$.sha')=?) OR (d.kind='pr' AND d.state='merged' AND json_extract(d.data,'$.mergedAt')<=? AND json_extract(d.data,'$.mergedAt')>COALESCE((SELECT max(at) FROM dev p WHERE p.repo_id=d.repo_id AND p.kind='deploy' AND p.state IN ('success','old') AND p.title=? AND p.ref<>?),'')))",
          repo.id,
          sha,
          sha,
          dp.created_at || now(),
          dp.environment,
          String(dp.id),
        ).map((x) => x.item_id);
      const env = /prod|live/i.test(dp.environment)
        ? 'production'
        : /stag|pre/i.test(dp.environment)
          ? 'staging'
          : /dev|test|preview/i.test(dp.environment)
            ? 'development'
            : dp.environment;
      const d = put(
        repo,
        'deploy',
        dp.id,
        {
          title: dp.environment,
          url: s?.environment_url || s?.target_url || null,
          ...(state === 'old' ? {} : { state }),
          author: dp.creator?.login,
          at: s?.created_at || dp.created_at || now(),
          data: { env, ref: dp.ref, sha },
        },
        uniq([...near, ...idsOf(dp.ref)]),
      );
      if (['success', 'failed'].includes(state) && d.before !== state)
        tell('deploy.done', d.items, { state, env, deploy: { env: dp.environment, url: s?.environment_url || '' } });
      return { ok: true };
    }
    return { ok: true, ignored: event };
  });
}

// ---- the Development pages
export const repoOut = (r, secret) => ({
  id: r.id,
  name: r.name,
  url: r.url,
  lastEventAt: r.last_event_at,
  hook: secret ? `/hooks/github/${r.token}` : undefined,
  secret: secret ? r.secret : undefined,
});
export const repos = (u) => {
  if (!isAdmin(u)) throw denied();
  return all('SELECT * FROM repos ORDER BY name').map((r) => repoOut(r, true));
};
export function addRepo(ctx, { name }) {
  if (!isAdmin(ctx.user)) throw denied();
  const n = String(name || '')
    .trim()
    .replace(/^https?:\/\/[^/]+\//, '')
    .replace(/\.git$/, '')
    .slice(0, 140);
  if (!n) throw bad('name_needed');
  const id = insert('repos', { name: n, token: token(18), secret: token(24), created_at: now() });
  audit(ctx, 'code', 'repository added', n);
  return repoOut(get('SELECT * FROM repos WHERE id=?', id), true);
}
export function dropRepo(ctx, id) {
  if (!isAdmin(ctx.user)) throw denied();
  const r = get('SELECT * FROM repos WHERE id=?', Number(id));
  if (!r) throw missing();
  run('DELETE FROM repos WHERE id=?', r.id);
  audit(ctx, 'code', 'repository removed', r.name);
  metaChanged();
}
export function projectDev(u, projectId) {
  const rows = all(
    `SELECT DISTINCT d.*, r.name repo FROM dev d JOIN dev_items x ON x.dev_id=d.id JOIN items i ON i.id=x.item_id JOIN repos r ON r.id=d.repo_id WHERE i.project_id=? AND d.kind IN ('pr','build','deploy','branch') AND ${visibleSql(u)} ORDER BY d.at DESC LIMIT 600`,
    projectId,
  );
  const keys = new Map();
  for (const k of all(
    `SELECT x.dev_id, i.key, i.summary, i.id FROM dev_items x JOIN items i ON i.id=x.item_id WHERE i.project_id=? AND ${visibleSql(u)}`,
    projectId,
  )) {
    if (!keys.has(k.dev_id)) keys.set(k.dev_id, []);
    keys.get(k.dev_id).push({ id: k.id, key: k.key, summary: k.summary });
  }
  return rows.map((d) => ({
    id: d.id,
    kind: d.kind,
    ref: d.ref,
    title: d.title,
    url: d.url,
    state: d.state,
    author: d.author,
    at: d.at,
    repo: d.repo,
    data: J(d.data, {}),
    items: keys.get(d.id) || [],
  }));
}
/** Pull requests waiting on this person, and their own open ones. */
export function myReviews(u) {
  const me = norm(J(u.prefs, {}).github || '');
  const ids =
    visibleProjects(u)
      .map((p) => p.id)
      .join(',') || 0;
  const rows = all(
    `SELECT DISTINCT d.*, r.name repo FROM dev d JOIN repos r ON r.id=d.repo_id JOIN dev_items x ON x.dev_id=d.id JOIN items i ON i.id=x.item_id WHERE d.kind='pr' AND d.state IN ('open','draft') AND i.project_id IN (${ids}) AND ${visibleSql(u)} ORDER BY d.at`,
  );
  return rows.map((d) => {
    const x = J(d.data, {}),
      list = all(
        `SELECT i.id, i.key, i.summary, i.assignee_id a FROM dev_items x JOIN items i ON i.id=x.item_id WHERE x.dev_id=? AND ${visibleSql(u)}`,
        d.id,
      );
    const asked =
        !!me && (x.reviewers || []).some((r) => norm(r) === me) && !x.votes?.[Object.keys(x.votes || {}).find((k) => norm(k) === me)],
      mine = (!!me && norm(d.author) === me) || list.some((i) => i.a === u.id);
    return {
      id: d.id,
      ref: d.ref,
      title: d.title,
      url: d.url,
      state: d.state,
      author: d.author,
      repo: d.repo,
      at: d.at,
      data: x,
      asked,
      mine,
      items: list.map(({ a, ...i }) => i),
    };
  });
}
export const prTimes = (u, projectId, since) =>
  all(
    `SELECT DISTINCT d.id, d.ref, d.title, d.url, d.state, d.author, d.data FROM dev d JOIN dev_items x ON x.dev_id=d.id JOIN items i ON i.id=x.item_id WHERE d.kind='pr' AND i.project_id=? AND ${visibleSql(u)} AND json_extract(d.data,'$.openedAt')>=?`,
    projectId,
    since,
  ).map((d) => ({ ...d, data: J(d.data, {}) }));
export const deploysOf = (u, projectId, since) =>
  all(
    `SELECT DISTINCT d.id, d.title, d.state, d.at, d.data FROM dev d JOIN dev_items x ON x.dev_id=d.id JOIN items i ON i.id=x.item_id WHERE d.kind='deploy' AND i.project_id=? AND ${visibleSql(u)} AND d.at>=? ORDER BY d.at`,
    projectId,
    since,
  ).map((d) => ({ ...d, data: J(d.data, {}) }));
export const lastEvent = () => val('SELECT max(last_event_at) FROM repos');
