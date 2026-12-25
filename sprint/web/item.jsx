// One item: everything about it, everything that can be done to it. Opens over any page, or as a page of its own.
import { useEffect, useMemo, useRef, useState } from 'preact/hooks';
import {
  appName,
  S,
  T,
  ago,
  api,
  attempt,
  bump,
  commas,
  cx,
  fmtDay,
  fmtFull,
  fmtMin,
  fmtSize,
  go,
  guest,
  itemUrl,
  num,
  oops,
  openItem,
  project,
  putItems,
  setQ,
  st,
  t,
  toast,
  today,
  ty,
  use,
  useChanges,
  useLocal,
  usePhone,
  useTitle,
  user,
  useGet,
} from './lib.js';
import {
  Area,
  Avatar,
  Bar,
  Bones,
  Btn,
  Check,
  DatePick,
  Dialog,
  Drop,
  Html as Raw,
  Ib,
  Icon,
  Inline,
  Input,
  Menu,
  MenuList,
  Note,
  Oops,
  Person,
  Pick,
  PickList,
  Row,
  Seg,
  chooseFiles,
  confirm,
  copy,
  show,
} from './ui.jsx';
import {
  AssigneePick,
  FieldInput,
  ItemMenu,
  Key,
  Line,
  Points,
  Pri,
  PriPick,
  PrMark,
  Square,
  StatusPick,
  TypeIcon,
  UserPick,
  fmtSizeOf,
  labelOpts,
  lateItem,
  priOpts,
  releaseOpts,
  save,
  sprintOpts,
  typeOpts,
  unitName,
  unitOf,
  BoxMark,
  Result,
} from './bits.jsx';
import { Parent, QuickAdd } from './create.jsx';
import { FIELD } from './panels.jsx';
import { Editor } from './lazy.jsx';

/** Text written by people. Item keys in it turn into links, and links to items open here instead of a new tab. */
export function Html({ html, ...p }) {
  const h = useMemo(() => {
    const keys = [...S.projects.values()].map((x) => x.key).join('|');
    if (!html || !keys || !new RegExp(`\\b(${keys})-\\d+`).test(html)) return html;
    const d = document.createElement('template');
    d.innerHTML = html;
    const w = document.createTreeWalker(d.content, 4),
      l = [];
    while (w.nextNode()) if (!w.currentNode.parentElement?.closest('a,code,pre')) l.push(w.currentNode);
    for (const n of l) {
      const parts = n.data.split(new RegExp(`\\b((?:${keys})-\\d+)\\b`));
      if (parts.length < 2) continue;
      n.replaceWith(
        ...parts.map((x, i) => {
          if (i % 2 === 0) return x;
          const a = document.createElement('a');
          a.href = `#/i/${x}`;
          a.textContent = x;
          return a;
        }),
      );
    }
    return d.innerHTML;
  }, [html]);
  return (
    <Raw
      html={h}
      {...p}
      onClick={(e) => {
        const a = e.target.closest('a'),
          m = a && /#\/i\/([A-Z][A-Z0-9]*-\d+)/.exec(a.getAttribute('href'));
        if (m && !e.ctrlKey && !e.metaKey) {
          e.preventDefault();
          e.stopPropagation();
          openItem(m[1]);
        } else if (e.target.tagName === 'IMG') {
          e.stopPropagation();
          zoom(e.target.src);
        } else p.onClick?.(e);
      }}
    />
  );
}
export const zoom = (src, name) =>
  show((done) => (
    <Dialog plain label={name || t('Picture')} class="zoom" width="auto" onClose={() => done()}>
      <img src={src} alt={name || ''} onClick={() => done()} />
      <Ib n="x" label={t('Close')} onClick={() => done()} />
    </Dialog>
  ));

export function ItemDialog({ k }) {
  const close = () => setQ({ item: null, write: null }, false);
  const full = useItem(k);
  return (
    <Dialog plain width={1180} class="itemdlg" label={full.i ? `${full.i.key} ${full.i.summary}` : k} onClose={close}>
      <Item {...full} k={k} close={close} />
    </Dialog>
  );
}
export function ItemPage({ k, inside }) {
  const full = useItem(k);
  useTitle(inside ? null : full.i ? `${full.i.key} ${full.i.summary}` : k);
  useEffect(() => {
    if (!inside && full.i && full.i.key !== k) go(`/i/${full.i.key}`, true);
  }, [full.i?.key]);
  return (
    <div class="itempage">
      <Item {...full} k={k} page />
    </div>
  );
}
function useItem(k) {
  const [d, set] = useState(null),
    [err, setErr] = useState(null),
    live = useRef(k);
  live.current = k;
  const load = () =>
    api.get(`/items/${k}`).then((x) => {
      if (live.current !== k) return;
      S.items.set(x.id, { ...S.items.get(x.id), ...x });
      for (const c of [...x.children, ...x.parents, ...x.linkList.map((l) => l.item)]) if (!S.items.has(c.id)) S.items.set(c.id, c);
      set(x);
      setErr(null);
      bump();
    }, setErr);
  useEffect(() => {
    set(null);
    setErr(null);
    load();
  }, [k]);
  const tm = useRef();
  useChanges(
    (id) => id === d?.id || d?.children.some((c) => c.id === id),
    () => {
      clearTimeout(tm.current);
      tm.current = setTimeout(load, 150);
    },
  );
  const light = use(() => S.items.get(d?.id));
  return { i: d && d.key ? { ...d, ...light, description: d.description } : null, d, err, load };
}
/** Runs an action on the item, then reads it again. */
const act = (i, load) => async (path, body, said) => {
  const r = await attempt(() => api.post(`/items/${i.key}/${path}`, body));
  if (r) {
    if (r.item) putItems([r.item]);
    await load();
    if (said) toast(said);
  }
  return r;
};

function Item({ i, d, err, load, close, page, k }) {
  const phone = usePhone(),
    box = useRef(),
    [over, setOver] = useState(false),
    [sub, setSub] = useState(false),
    [linking, setLinking] = useState(false);
  if (err) return <Oops e={err} again={load} />;
  if (!i)
    return (
      <div class="itemwait">
        <b class="mut">{k}</b>
        <Bones n={8} h={24} />
      </div>
    );
  const p = project(i.projectId),
    run = act(i, load),
    e = d.can.edit,
    lv = ty(i.typeId)?.level ?? 0;
  if (!p) return <Oops e={{ code: 'no_item' }} />;
  const send = async (files) => {
    for (const f of files) {
      const r = await fetch(`/api/items/${i.key}/files?name=${encodeURIComponent(f.name)}`, {
        method: 'POST',
        headers: { 'x-sprint': '1', 'content-type': f.type || 'application/octet-stream' },
        body: f,
      }).catch(() => null);
      if (!r?.ok) oops({ code: r ? (await r.json().catch(() => ({}))).error : 'offline' });
    }
    load();
  };
  const canSub = d.can.create && (lv > 0 || (lv === 0 && p.types.some((x) => x.level < 0)));
  const add = (d.can.comment || canSub || e || !guest()) && (
    <Menu
      button={(b) => (
        <Btn small icon="plus" {...b}>
          {t('Add')}
        </Btn>
      )}
      items={[
        d.can.comment && { icon: 'paperclip', label: t('Attach files'), onClick: async () => send(await chooseFiles()) },
        canSub && { icon: 'list-checks', label: lv > 0 ? t('Item under this one') : t('Subtask'), onClick: () => setSub(true) },
        e && { icon: 'link', label: t('Link to another item'), onClick: () => setLinking('item') },
        e && { icon: 'globe', label: t('Web link'), onClick: () => setLinking('web') },
        e &&
          p.tabs.includes('tests') && {
            icon: 'flask-conical',
            label: t('Test@log'),
            sub: (c) => <TestPick i={i} d={d} p={p} load={load} close={c} />,
          },
        !guest() && { icon: 'goal', label: t('Goal'), sub: (c) => <GoalPick i={i} d={d} run={run} close={c} /> },
      ]}
    />
  );
  const watch = d.watchers.includes(S.me.id),
    star = S.me.stars.some((s) => s.kind === 'item' && s.id === i.id);
  const side = <Side i={i} d={d} p={p} run={run} load={load} lv={lv} />;
  return (
    <div
      class={cx('item', over && 'dropping')}
      ref={box}
      onDragOver={(x) => {
        if (x.dataTransfer?.types.includes('Files') && d.can.comment) {
          x.preventDefault();
          setOver(true);
        }
      }}
      onDragLeave={(x) => {
        if (!x.currentTarget.contains(x.relatedTarget)) setOver(false);
      }}
      onDrop={(x) => {
        if (!x.dataTransfer?.files.length) return;
        x.preventDefault();
        setOver(false);
        send([...x.dataTransfer.files]);
      }}
    >
      <header class="itemtop">
        <nav class="crumbs" aria-label={t('Where it is')}>
          <a href={`#/p/${p.key}`}>
            <Square p={p} s={19} />
            <span class="cut">{p.name}</span>
          </a>
          {d.parents.map((x) => (
            <span key={x.id}>
              <i>/</i>
              <TypeIcon id={x.typeId} s={15} />
              <Key i={x} />
            </span>
          ))}
          <span>
            <i>/</i>
            {e ? (
              <Drop
                button={(b) => (
                  <button type="button" class="tybtn" aria-label={t('Type')} {...b}>
                    <TypeIcon id={i.typeId} s={16} />
                  </button>
                )}
              >
                {(c) => (
                  <PickList options={typeOpts(p, lv)} value={i.typeId} close={c} onChange={(v) => save(i, { typeId: v }).then(load)} />
                )}
              </Drop>
            ) : (
              <TypeIcon id={i.typeId} s={16} />
            )}
            <a class="key" href={`#/i/${i.key}`}>
              {i.key}
            </a>
          </span>
        </nav>
        <span class="sp" />
        {!phone && (
          <Drop
            align="end"
            button={(b) => (
              <button type="button" class={cx('watchbtn', watch && 'on')} aria-label={`${t('Watchers')}: ${d.watchers.length}`} {...b}>
                <Icon n="eye" s={17} />
                {d.watchers.length || ''}
              </button>
            )}
          >
            {(c) => <Watch d={d} i={i} run={run} close={c} watch={watch} p={p} />}
          </Drop>
        )}
        <Ib
          n="star"
          s={17}
          on={star}
          class={star && 'gold'}
          label={star ? t('Remove from starred') : t('Add to starred')}
          onClick={async () => {
            const { toggleStar } = await import('./shell.jsx');
            toggleStar('item', i.id);
          }}
        />
        <Ib n="link" s={17} label={t('Copy link')} onClick={() => copy(itemUrl(i.key)).then(() => toast(t('Link copied')))} />
        {!page && !phone && <Ib n="maximize-2" s={16} label={t('Open as a page')} onClick={() => go(`/i/${i.key}`)} />}
        <ItemMenu
          i={i}
          extra={[
            phone && { icon: watch ? 'eye-off' : 'eye', label: watch ? t('Stop watching') : t('Watch'), onClick: () => run('watch') },
            p.can.log && {
              icon: 'timer',
              label: S.me.timer?.itemId === i.id ? t('Timer is running') : t('Start a timer'),
              off: S.me.timer?.itemId === i.id,
              onClick: () => startTimer(i),
            },
            {
              icon: 'thumbs-up',
              label: d.votes.includes(S.me.id) ? t('Take back my vote') : t('Vote for this'),
              hint: d.votes.length || undefined,
              onClick: () => run('vote'),
            },
            { icon: 'printer', label: t('Print'), onClick: () => print() },
          ]}
        />
        {!page && <Ib n="x" s={19} label={t('Close')} onClick={close} />}
      </header>
      {i.archivedAt && (
        <Note
          icon="archive"
          end={
            d.can.remove && (
              <button type="button" class="link" onClick={() => run('archive', { on: false }, t('{key} is back', { key: i.key }))}>
                {t('Bring it back')}
              </button>
            )
          }
        >
          {t('This item is archived. It is hidden from boards and lists.')}
        </Note>
      )}
      <div class="itemin">
        <div class="itemmain">
          <h1 class="itemname" dir="auto">
            <Inline value={i.summary} long disabled={!e} label={t('Title')} onSave={(v) => v && save(i, { summary: v })} />
          </h1>
          <div class="itembtns">
            {phone && <StatusPick i={i} big />}
            {add}
            {lv === 0 && i.pr && <PrMark pr={i.pr} />}
            {p.manual.length > 0 && p.can.edit && (
              <Menu
                button={(b) => (
                  <Btn small icon="zap" {...b}>
                    {t('Run a rule')}
                  </Btn>
                )}
                items={p.manual.map((m) => ({
                  icon: 'play',
                  label: m.name,
                  onClick: () => run(`run/${m.id}`, {}, t('"{name}" ran', { name: m.name })),
                }))}
              />
            )}
          </div>
          <Approval i={i} d={d} run={run} />
          {i.blockedBy.length > 0 && (
            <Note tone="warn" icon="ban">
              {t('Blocked by')}{' '}
              {i.blockedBy.map((b, n) => (
                <span key={b}>
                  {n > 0 && ', '}
                  <a
                    href={`#/i/${b}`}
                    onClick={(x) => {
                      x.preventDefault();
                      openItem(b);
                    }}
                  >
                    {b}
                  </a>
                </span>
              ))}
            </Note>
          )}
          {i.flagged && !i.blockedBy.length && (
            <Note
              tone="warn"
              icon="flag"
              end={
                e && (
                  <button type="button" class="link" onClick={() => save(i, { flagged: false })}>
                    {t('Remove flag')}
                  </button>
                )
              }
            >
              {t('Flagged as stuck')}
            </Note>
          )}
          {phone && (
            <details class="phoneside">
              <summary>
                {t('Details')}
                <Icon n="chevron-down" s={16} />
              </summary>
              {side}
            </details>
          )}
          <Description i={i} d={d} e={e} load={load} p={p} />
          {d.fileList.length > 0 && <Files d={d} i={i} load={load} send={send} />}
          {(d.children.length > 0 || sub) && <Kids i={i} d={d} p={p} lv={lv} sub={sub} setSub={setSub} canSub={canSub} />}
          {(d.linkList.length > 0 || d.webLinks.length > 0 || linking) && (
            <Links i={i} d={d} e={e} run={run} load={load} linking={linking} setLinking={setLinking} />
          )}
          {d.testList.length > 0 && <Tested i={i} d={d} e={e} p={p} load={load} />}
          <Activity i={i} d={d} load={load} run={run} p={p} />
        </div>
        {!phone && <aside class="itemside">{side}</aside>}
      </div>
      {over && (
        <div class="dropnote">
          <Icon n="upload" s={26} />
          {t('Drop to attach')}
        </div>
      )}
    </div>
  );
}
export const startTimer = async (i) => {
  if (await attempt(() => api.post(`/timer/${i.id}`))) {
    S.me = { ...S.me, timer: { itemId: i.id, key: i.key, summary: i.summary, at: new Date().toISOString() } };
    bump();
    toast(t('The timer is running on {key}', { key: i.key }));
  }
};
const Sec = ({ title, n, children, end }) => (
  <section class="isec">
    <header>
      <h3>
        {title}
        {n != null && <small>{n}</small>}
      </h3>
      <span class="sp" />
      {end}
    </header>
    {children}
  </section>
);
function Watch({ d, run, close, watch, p }) {
  return (
    <div class="watchpop">
      <MenuList
        close={close}
        items={[
          { icon: watch ? 'eye-off' : 'eye', label: watch ? t('Stop watching') : t('Watch'), onClick: () => run('watch') },
          d.can.edit && {
            icon: 'user-plus',
            label: t('Add someone'),
            sub: (c) => (
              <PickList
                search
                options={[...S.users.values()]
                  .filter((u) => u.active && !d.watchers.includes(u.id) && p)
                  .map((u) => ({ id: u.id, label: u.name, node: <Avatar u={u} size={22} tip={false} /> }))}
                close={c}
                onChange={(v) => run('watchers', { userId: v, on: true })}
              />
            ),
          },
        ]}
      />
      {d.watchers.length > 0 && (
        <ul>
          {d.watchers.map((u) => (
            <li key={u}>
              <Person id={u} />
              {d.can.edit && u !== S.me.id && (
                <Ib n="x" s={14} label={t('Remove')} onClick={() => run('watchers', { userId: u, on: false })} />
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
function GoalPick({ i, d, run, close }) {
  const [l, set] = useState(null);
  useEffect(() => {
    api.get('/goals').then(
      (x) => set(x.filter((g) => !g.archived)),
      () => set([]),
    );
  }, []);
  return l ? (
    <PickList
      multi
      options={l.map((g) => ({ id: g.id, label: g.name }))}
      value={d.goals.map((g) => g.id)}
      close={close}
      empty={t('No goals yet.')}
      onChange={(v, x) => run('goals', { goalId: x, on: v.includes(x) })}
    />
  ) : (
    <Bones n={3} />
  );
}

function Approval({ i, d, run }) {
  const a = d.approvals[0];
  if (!a || a.state !== 'pending') return null;
  const mine = a.approvers.includes(S.me.id),
    my = a.votes.find((v) => v.userId === S.me.id),
    yes = a.votes.filter((v) => v.vote === 'yes').length;
  const vote = (v) =>
    show((done) => (
      <VoteBox
        v={v}
        done={async (note) => {
          done();
          if (note !== null) run('approval', { vote: v, note }, v === 'yes' ? t('Approved') : t('Declined'));
        }}
      />
    ));
  return (
    <div class="approval">
      <Icon n="stamp" s={20} />
      <div>
        <b>{mine && !my ? t('Waiting for your approval') : t('Waiting for approval')}</b>
        <p>{t('{yes} of {n} approved', { yes, n: a.need })}</p>
        <span class="appr">
          {a.approvers.map((u) => {
            const v = a.votes.find((x) => x.userId === u);
            return (
              <span key={u} class={cx('apf', v?.vote)}>
                <Avatar id={u} size={26} />
                {v && <Icon n={v.vote === 'yes' ? 'circle-check' : 'circle-x'} s={14} w={2.4} />}
              </span>
            );
          })}
        </span>
      </div>
      <span class="sp" />
      {mine && (
        <>
          <Btn onClick={() => vote('no')}>{t('Decline')}</Btn>
          <Btn kind="hot" icon="check" disabled={my?.vote === 'yes'} onClick={() => vote('yes')}>
            {my?.vote === 'yes' ? t('You approved') : t('Approve')}
          </Btn>
        </>
      )}
    </div>
  );
}
function VoteBox({ v, done }) {
  const [n, set] = useState('');
  return (
    <Dialog
      title={v === 'yes' ? t('Approve this?') : t('Decline this?')}
      width={440}
      onClose={() => done(null)}
      foot={
        <>
          <Btn onClick={() => done(null)}>{t('Cancel')}</Btn>
          <Btn kind={v === 'yes' ? 'hot' : 'bad hot'} disabled={v === 'no' && !n.trim()} onClick={() => done(n)}>
            {v === 'yes' ? t('Approve') : t('Decline')}
          </Btn>
        </>
      }
    >
      <Row label={v === 'yes' ? t('Note, if you want') : t('Why, so they can fix it')}>
        <Area autofocus value={n} onInput={set} dir="auto" />
      </Row>
    </Dialog>
  );
}

function Description({ i, d, e, load, p }) {
  const [edit, setEdit] = useState(false),
    ed = useRef(),
    [busy, setBusy] = useState(false);
  useEffect(() => setEdit(false), [i.id]);
  const done = async () => {
    setBusy(true);
    const h = ed.current?.html() ?? '';
    const r = h === d.description ? true : await save(i, { description: h });
    if (r) {
      await load();
      setEdit(false);
    }
    setBusy(false);
  };
  if (edit)
    return (
      <Sec title={t('Description')}>
        <Editor
          api={ed}
          autofocus
          value={d.description}
          projectId={p.id}
          onSubmit={done}
          onCancel={() => setEdit(false)}
          placeholder={t('Add the details. Type / for headings, lists and tables, @ to mention someone.')}
          min={140}
        />
        <div class="edbtns">
          <Btn kind="hot" small busy={busy} onClick={done}>
            {t('Save')}
          </Btn>
          <Btn small kind="quiet" onClick={() => setEdit(false)}>
            {t('Cancel')}
          </Btn>
          <span class="mut">Ctrl + Enter</span>
        </div>
      </Sec>
    );
  /** Only this box is sent, so two people can go through the list together. */
  const tick = async (x) => {
    if (!e) return x.preventDefault();
    const n = [...x.currentTarget.querySelectorAll('li[data-checked]')].indexOf(x.target.closest('li[data-checked]'));
    if (n < 0) return;
    const r = await attempt(() => api.patch(`/items/${i.key}`, { ticks: [{ n, text: d.boxTexts[n], on: x.target.checked }] }));
    if (r) putItems([r]);
    else x.target.checked = !x.target.checked;
    load();
  };
  return (
    <Sec
      title={t('Description')}
      n={i.boxes && <BoxMark x={i.boxes} />}
      end={e && d.description && <Ib n="pencil" s={15} label={t('Edit')} onClick={() => setEdit(true)} />}
    >
      {d.description ? (
        <Html
          html={d.description}
          class={e && 'editable'}
          onClick={(x) => {
            if (x.target.type === 'checkbox') tick(x);
            else if (e && !getSelection().toString() && !x.target.closest('a,img,label')) setEdit(true);
          }}
        />
      ) : e ? (
        <button type="button" class="adddesc" onClick={() => setEdit(true)}>
          {t('Add a description')}
        </button>
      ) : (
        <p class="mut">{t('No description')}</p>
      )}
    </Sec>
  );
}
function Files({ d, i, load, send }) {
  const del = async (f) => {
    if (await confirm(t('Delete {name}?', { name: f.name }), t('This cannot be undone.'), t('Delete'), { bad: true })) {
      await attempt(() => api.del(`/files/${f.id}`));
      load();
    }
  };
  const url = (f) => `/api/files/${f.id}/${encodeURIComponent(f.name)}`;
  const mayDel = (f) => f.userId === S.me.id || d.can.manage;
  return (
    <Sec
      title={t('Files')}
      n={d.fileList.length}
      end={d.can.comment && <Ib n="plus" s={16} label={t('Attach files')} onClick={async () => send(await chooseFiles())} />}
    >
      <div class="files">
        {d.fileList.map((f) => {
          const pic = /^image\/(png|jpe?g|gif|webp|avif)/.test(f.mime),
            vid = /^video\/(mp4|webm)/.test(f.mime);
          return (
            <figure key={f.id}>
              <button
                type="button"
                class="thumb"
                onClick={() => (pic ? zoom(url(f), f.name) : window.open(url(f), '_blank'))}
                aria-label={f.name}
              >
                {pic ? (
                  <img src={url(f)} alt="" loading="lazy" />
                ) : vid ? (
                  <video src={url(f)} preload="metadata" muted />
                ) : (
                  <Icon
                    n={
                      /pdf/.test(f.mime)
                        ? 'file-text'
                        : /zip|rar|7z|tar/.test(f.mime)
                          ? 'file-archive'
                          : /sheet|csv|excel/.test(f.mime)
                            ? 'file-spreadsheet'
                            : /^audio/.test(f.mime)
                              ? 'file-audio'
                              : 'file'
                    }
                    s={30}
                    w={1.4}
                  />
                )}
              </button>
              <figcaption>
                <span class="cut" title={f.name}>
                  {f.name}
                </span>
                <small>
                  {fmtSize(f.size)} · {ago(f.at)}
                </small>
              </figcaption>
              <Menu
                align="end"
                button={(b) => (
                  <button type="button" class="ib fmenu" aria-label={t('More actions')} {...b}>
                    <Icon n="ellipsis" s={16} />
                  </button>
                )}
                items={[
                  {
                    icon: 'download',
                    label: t('Download'),
                    onClick: () => {
                      location.href = `${url(f)}?dl=1`;
                    },
                  },
                  {
                    icon: 'link',
                    label: t('Copy link'),
                    onClick: () => copy(location.origin + url(f)).then(() => toast(t('Link copied'))),
                  },
                  mayDel(f) && { icon: 'trash-2', label: t('Delete'), bad: true, onClick: () => del(f) },
                ]}
              />
            </figure>
          );
        })}
      </div>
    </Sec>
  );
}
function Kids({ i, d, p, lv, sub, setSub, canSub }) {
  const kids = use(() => [...S.items.values()].filter((x) => x.parentId === i.id && !x.archivedAt).sort((a, b) => a.rank - b.rank));
  const done = kids.filter((x) => st(x.statusId)?.cat === 'done').length,
    prog = kids.filter((x) => st(x.statusId)?.cat === 'prog').length,
    u = unitOf(p),
    size = kids.reduce((n, x) => n + (u === 'time' ? x.estimate || 0 : x.points || 0), 0);
  const [limit, setLimit] = useState(40);
  const level = lv > 0 ? (p.types.filter((x) => x.level < lv && x.level >= 0).sort((a, b) => b.level - a.level)[0]?.level ?? 0) : -1;
  return (
    <Sec
      title={lv > 0 ? t('Items under this one') : t('Subtasks')}
      n={kids.length || null}
      end={canSub && <Ib n="plus" s={16} label={t('Add')} onClick={() => setSub(true)} />}
    >
      {kids.length > 0 && (
        <div class="kidbar">
          <Bar n={kids.length} done={done} prog={prog} />
          <span>
            {t('{n}% done', { n: Math.round((done / kids.length) * 100) })}
            {size > 0 && lv > 0 && `, ${fmtSizeOf(size, u)} ${u === 'time' ? '' : unitName(u, size)}`}
          </span>
        </div>
      )}
      <div class="kids-list">
        {kids.slice(0, limit).map((x) => (
          <KidLine key={x.id} i={x} u={u} lv={lv} />
        ))}
        {kids.length > limit && (
          <Btn small onClick={() => setLimit(limit + 200)}>
            {t('Show {n} more', { n: kids.length - limit })}
          </Btn>
        )}
        {sub && (
          <QuickAdd
            p={p}
            level={level}
            start="line"
            base={{ parentId: i.id }}
            onClose={() => setSub(false)}
            placeholder={lv > 0 ? t('What needs to be done?') : t('What is the small step?')}
          />
        )}
      </div>
    </Sec>
  );
}
const KidLine = ({ i, u, lv }) => (
  <div
    class="line"
    onClick={() => openItem(i.key)}
    onKeyDown={(e) => {
      if (e.key === 'Enter' && e.target === e.currentTarget) openItem(i.key);
    }}
  >
    <TypeIcon id={i.typeId} />
    <Key i={i} />
    <span class="cut sum" dir="auto">
      {i.summary}
    </span>
    <PriPick i={i} />
    {lv > 0 && u === 'points' && <Points n={i.points} />}
    <AssigneePick i={i} size={22} />
    <span onClick={(e) => e.stopPropagation()}>
      <StatusPick i={i} />
    </span>
  </div>
);

export const LINKS = {
  blocks: [T('blocks'), T('is blocked by')],
  relates: [T('relates to'), T('relates to')],
  duplicates: [T('duplicates'), T('is duplicated by')],
  clones: [T('was cloned from'), T('was cloned to')],
  causes: [T('causes'), T('is caused by')],
};
const LINKW = [
  ['blocks', 'blocks'],
  ['is blocked by', 'blocks', 1],
  ['relates to', 'relates'],
  ['duplicates', 'duplicates'],
  ['is duplicated by', 'duplicates', 1],
  ['causes', 'causes'],
  ['is caused by', 'causes', 1],
];
function Links({ i, d, e, run, load, linking, setLinking }) {
  const g = new Map();
  for (const l of d.linkList) {
    const k = LINKS[l.kind][l.out ? 0 : 1];
    if (!g.has(k)) g.set(k, []);
    g.get(k).push(l);
  }
  return (
    <Sec
      title={t('Links')}
      n={d.linkList.length + d.webLinks.length || null}
      end={e && <Ib n="plus" s={16} label={t('Link to another item')} onClick={() => setLinking('item')} />}
    >
      {linking === 'item' && <LinkForm i={i} run={run} close={() => setLinking(false)} />}
      {linking === 'web' && <WebForm run={run} close={() => setLinking(false)} />}
      {[...g].map(([k, l]) => (
        <div key={k}>
          <h4>{t(k)}</h4>
          {l
            .map((x) => <Line key={x.id} i={x.item} end={<Pri p={x.item.priority} />} />)
            .map((el, n) => (
              <div class="linkrow" key={l[n].id}>
                {el}
                {e && (
                  <Ib
                    n="x"
                    s={15}
                    label={t('Remove the link')}
                    onClick={async () => {
                      await attempt(() => api.del(`/links/${l[n].id}`));
                      load();
                    }}
                  />
                )}
              </div>
            ))}
        </div>
      ))}
      {d.webLinks.length > 0 && (
        <div>
          <h4>{t('Web')}</h4>
          {d.webLinks.map((w) => (
            <div class="linkrow" key={w.id}>
              <a class="line" href={w.url} target="_blank" rel="noreferrer">
                <Icon n="globe" s={16} />
                <span class="cut sum">{w.title}</span>
                <span class="mut cut">{new URL(w.url).host}</span>
              </a>
              {e && (
                <Ib
                  n="x"
                  s={15}
                  label={t('Remove the link')}
                  onClick={async () => {
                    await attempt(() => api.del(`/web/${w.id}`));
                    load();
                  }}
                />
              )}
            </div>
          ))}
        </div>
      )}
    </Sec>
  );
}
/** Tests of the library to choose from, or a new one. */
function TestPick({ i, d, p, load, close }) {
  const [lib] = useGet(`/projects/${p.id}/tests`),
    have = d.testList.filter((x) => x.covers).map((x) => x.num);
  const write = async () => {
    close();
    if (await (await import('./quality.jsx')).testFor(p, i)) load();
  };
  const add = async (n) => {
    if (await attempt(() => api.post(`/items/${i.key}/tests`, { num: n }))) load();
  };
  return lib ? (
    <PickList
      search
      placeholder={t('Find a test')}
      empty={t('No tests yet')}
      options={lib.tests
        .filter((x) => !x.archivedAt && !have.includes(x.num))
        .map((x) => ({ id: x.num, label: x.name, words: `T${x.num} ${x.folder} ${x.name}`, hint: `T${x.num}` }))}
      close={close}
      onChange={add}
      foot={
        <button type="button" class="link" onClick={write}>
          {t('Write a new one')}
        </button>
      }
    />
  ) : (
    <Bones n={3} />
  );
}
/** The tests that speak for this item, and the one that found it when it is a bug. */
function Tested({ i, d, e, p, load }) {
  return (
    <Sec
      title={t('Tests')}
      n={d.testList.length}
      end={
        e && (
          <Drop align="end" button={(b) => <Ib n="plus" s={16} label={t('Add a test')} {...b} />}>
            {(close) => <TestPick i={i} d={d} p={p} load={load} close={close} />}
          </Drop>
        )
      }
    >
      {d.testList.map((x) => (
        <div class="linkrow" key={x.num}>
          <div class="line" onClick={async () => (await import('./quality.jsx')).showTest(p, x.num).then(load)}>
            <Result r={x.last} sign />
            <button type="button" class="key">{`T${x.num}`}</button>
            <span class="cut sum" dir="auto">
              {x.name}
            </span>
            {x.found && <small class="mut cut">{t('found this in {name}', { name: x.found })}</small>}
            {!x.found && x.lastAt && <small class="mut nowrap">{ago(x.lastAt)}</small>}
            {e && x.roundId && (
              <Btn
                small
                icon="play"
                onClick={(ev) => {
                  ev.stopPropagation();
                  go(`/p/${p.key}/tests/rounds/${x.roundId}?test=${x.num}`);
                }}
              >
                {t('Try it now')}
              </Btn>
            )}
          </div>
          {e && !!x.covers && (
            <Ib
              n="x"
              s={15}
              label={t('Remove {key}', { key: `T${x.num}` })}
              onClick={async () => {
                await attempt(() => api.post(`/items/${i.key}/tests`, { num: x.num, on: false }));
                load();
              }}
            />
          )}
        </div>
      ))}
    </Sec>
  );
}
function LinkForm({ i, run, close }) {
  const [kind, setKind] = useState('relates to'),
    [q, setQ_] = useState(''),
    [l, set] = useState([]);
  useEffect(() => {
    const tm = setTimeout(
      () =>
        q
          ? api.get(`/find?q=${encodeURIComponent(q)}`).then((r) => set(r.items.filter((x) => x.id !== i.id)))
          : set(
              [...S.items.values()]
                .filter((x) => x.projectId === i.projectId && x.id !== i.id && !x.archivedAt)
                .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
                .slice(0, 6),
            ),
      140,
    );
    return () => clearTimeout(tm);
  }, [q]);
  const add = async (x) => {
    if (await run('links', { kind, to: x.key })) close();
  };
  return (
    <div class="linkform">
      <Pick value={kind} options={LINKW.map(([k]) => ({ id: k, label: t(k) }))} onChange={setKind} />
      <div>
        <Input
          autofocus
          data-esc
          value={q}
          onInput={setQ_}
          placeholder={t('Search by title or key')}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              close();
            }
            if (e.key === 'Enter' && l[0]) add(l[0]);
          }}
        />
        <div class="linkfound">
          {l.slice(0, 7).map((x) => (
            <Line key={x.id} i={x} face={false} onClick={() => add(x)} />
          ))}
        </div>
      </div>
      <Ib n="x" s={16} label={t('Close')} onClick={close} />
    </div>
  );
}
function WebForm({ run, close }) {
  const [u, setU] = useState(''),
    [n, setN] = useState('');
  return (
    <form
      class="linkform web"
      onSubmit={async (e) => {
        e.preventDefault();
        if (await run('web', { url: /^https?:/.test(u) ? u : `https://${u}`, title: n })) close();
      }}
    >
      <Input autofocus value={u} onInput={setU} placeholder="https://" dir="ltr" aria-label={t('Link')} />
      <Input value={n} onInput={setN} placeholder={t('Name, if you want')} />
      <Btn type="submit" kind="hot" disabled={!u}>
        {t('Add')}
      </Btn>
      <Ib n="x" s={16} label={t('Close')} onClick={close} />
    </form>
  );
}

// ---- comments, history, time
function Activity({ i, d, load, run, p }) {
  const [tab, setTab] = useLocal('activity', 'comments'),
    [newest, setNewest] = useLocal('newest', true);
  const opts = [
    { id: 'comments', label: `${t('Comments')}${d.commentList.length ? ` ${d.commentList.length}` : ''}` },
    { id: 'history', label: t('History') },
    { id: 'work', label: t('Time') },
  ];
  const cs = newest ? [...d.commentList].reverse() : d.commentList;
  return (
    <Sec
      title={t('Activity')}
      end={
        <>
          {tab === 'comments' && d.commentList.length > 1 && (
            <button type="button" class="link sort" onClick={() => setNewest(!newest)}>
              <Icon n={newest ? 'arrow-down-wide-narrow' : 'arrow-up-narrow-wide'} s={15} />
              {newest ? t('Newest first') : t('Oldest first')}
            </button>
          )}
        </>
      }
    >
      <Seg value={tab} onChange={setTab} options={opts} label={t('Activity')} />
      {tab === 'comments' && (
        <>
          {d.can.comment && newest && <Compose i={i} p={p} run={run} />}
          {cs.map((c) => (
            <Comment key={c.id} c={c} d={d} load={load} p={p} />
          ))}
          {d.can.comment && !newest && <Compose i={i} p={p} run={run} />}
          {!d.can.comment && !cs.length && <p class="mut">{t('No comments yet.')}</p>}
        </>
      )}
      {tab === 'history' && <History d={d} />}
      {tab === 'work' && <Work i={i} d={d} load={load} run={run} />}
    </Sec>
  );
}
const EMOJI = ['👍', '✅', '❤️', '🎉', '👀', '🙏', '😂', '🚀'];
function Compose({ i, p, run }) {
  const [open, setOpen] = useState(S.route.q.write === '1'),
    ed = useRef(),
    [team, setTeam] = useState(false),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const f = (e) => {
      setOpen(true);
      setTimeout(() => {
        ed.current?.insert(e.detail);
      }, 120);
    };
    addEventListener('sprint:reply', f);
    return () => removeEventListener('sprint:reply', f);
  }, []);
  const guests = p.members.some((m) => user(m.userId)?.role === 'guest');
  const send = async () => {
    const h = ed.current?.html();
    if (!h) return;
    setBusy(true);
    const r = await run('comments', { body: h, teamOnly: team });
    setBusy(false);
    if (r) {
      ed.current?.clear();
      setOpen(false);
      if (S.route.q.write) setQ({ write: null });
    }
  };
  return (
    <div class="compose">
      <Avatar u={S.me} size={30} tip={false} />
      {open ? (
        <div>
          <Editor
            api={ed}
            autofocus
            small
            projectId={p.id}
            onSubmit={send}
            onCancel={() => setOpen(false)}
            placeholder={t('Write a comment. Use @ to mention someone and # for an item.')}
            min={64}
          />
          <div class="edbtns">
            <Btn small kind="hot" busy={busy} onClick={send}>
              {t('Send')}
            </Btn>
            <Btn small kind="quiet" onClick={() => setOpen(false)}>
              {t('Cancel')}
            </Btn>
            <span class="sp" />
            {guests && <Check on={team} onChange={setTeam} label={t('Hide from guests')} />}
          </div>
        </div>
      ) : (
        <button type="button" class="writebtn" data-key="comment" onClick={() => setOpen(true)}>
          {t('Write a comment')}
          <kbd>M</kbd>
        </button>
      )}
    </div>
  );
}
function Comment({ c, d, load, p }) {
  const [edit, setEdit] = useState(false),
    ed = useRef(),
    mine = c.userId === S.me.id;
  const react = (e) => attempt(() => api.post(`/comments/${c.id}/react`, { emoji: e })).then(load);
  const fix = async () => {
    if (await attempt(() => api.patch(`/comments/${c.id}`, { body: ed.current.html() }))) {
      setEdit(false);
      load();
    }
  };
  const u = user(c.userId);
  return (
    <article class={cx('comment', c.teamOnly && 'team')}>
      <Avatar id={c.userId} size={30} tip={false} />
      <div>
        <header>
          <b>{u?.name || c.author || t('Someone who left')}</b>
          <time data-tip={fmtFull(c.at)}>{ago(c.at)}</time>
          {c.editedAt && <small class="mut">{t('edited')}</small>}
          {c.teamOnly && <span class="pill warn">{t('Hidden from guests')}</span>}
        </header>
        {edit ? (
          <>
            <Editor api={ed} small autofocus value={c.body} projectId={p.id} onSubmit={fix} onCancel={() => setEdit(false)} />
            <div class="edbtns">
              <Btn small kind="hot" onClick={fix}>
                {t('Save')}
              </Btn>
              <Btn small kind="quiet" onClick={() => setEdit(false)}>
                {t('Cancel')}
              </Btn>
            </div>
          </>
        ) : (
          <Html html={c.body} />
        )}
        <footer>
          {Object.entries(c.reactions).map(([e, l]) => (
            <button
              type="button"
              key={e}
              class={cx('react', l.includes(S.me.id) && 'on')}
              data-tip={commas(l.map((x) => user(x)?.name))}
              onClick={() => react(e)}
            >
              {e} {l.length}
            </button>
          ))}
          <Drop
            button={(b) => (
              <button type="button" class="ib" aria-label={t('React')} data-tip={t('React')} {...b}>
                <Icon n="smile-plus" s={15} />
              </button>
            )}
          >
            {(close) => (
              <div class="emoji">
                {EMOJI.map((e) => (
                  <button
                    type="button"
                    key={e}
                    onClick={() => {
                      close();
                      react(e);
                    }}
                  >
                    {e}
                  </button>
                ))}
              </div>
            )}
          </Drop>
          {d.can.comment && u && (
            <button
              type="button"
              class="link"
              onClick={() =>
                dispatchEvent(
                  new CustomEvent('sprint:reply', {
                    detail: `<span data-type="mention" data-id="${u.id}" data-label="${u.name}">@${u.name}</span> `,
                  }),
                )
              }
            >
              {t('Reply')}
            </button>
          )}
          {mine && (
            <button type="button" class="link" onClick={() => setEdit(true)}>
              {t('Edit')}
            </button>
          )}
          {(mine || d.can.manage) && (
            <button
              type="button"
              class="link"
              onClick={async () => {
                if (await confirm(t('Delete this comment?'), t('This cannot be undone.'), t('Delete'), { bad: true })) {
                  await attempt(() => api.del(`/comments/${c.id}`));
                  load();
                }
              }}
            >
              {t('Delete')}
            </button>
          )}
        </footer>
      </div>
    </article>
  );
}
const VIA = {
  automation: T('by a rule'),
  workflow: T('by the workflow'),
  github: T('from GitHub'),
  import: T('from the import'),
  form: T('from a form'),
  api: T('through the API'),
  plan: T('from a plan'),
  estimate: T('estimating together'),
};
const short = (x) => (String(x).length < 22 ? 'nw' : undefined);
export function Change({ h }) {
  const f = FIELD[h.field] ? t(FIELD[h.field]).toLowerCase() : h.field,
    v = (x) =>
      h.field === 'due' || h.field === 'start'
        ? fmtDay(x, true)
        : ['time', 'estimate', 'remaining', 'worklog'].includes(h.field)
          ? fmtMin(Number(x)) || x
          : h.field === 'priority' || h.field === 'resolution'
            ? t(x)
            : x;
  if (h.field === 'created') return t('created it');
  if (h.field === 'link') {
    const x = /^(.*) (\S+)$/.exec(h.b || h.a || '');
    return (
      <>
        {h.b ? t('added the link') : t('removed the link')}{' '}
        {x && (
          <b>
            {t(x[1])} <bdi>{x[2]}</bdi>
          </b>
        )}
      </>
    );
  }
  if (h.field === 'file')
    return (
      <>
        {h.b ? t('added the file') : t('removed the file')} <b dir="auto">{h.b || h.a}</b>
      </>
    );
  if (h.field === 'spent') {
    const n = Number(h.b || 0) - Number(h.a || 0);
    return n < 0 ? t('took back {n} of work', { n: fmtMin(-n) }) : t('logged {n} of work', { n: fmtMin(n) });
  }
  if (h.field === 'description') return t('changed the description');
  if (h.field === 'box')
    return (
      <>
        {h.b ? t('ticked') : t('took the tick off')} <b dir="auto">{h.b || h.a}</b>
      </>
    );
  if (h.field === 'archived') return h.b === 'Yes' ? t('archived it') : t('brought it back from the archive');
  if (h.field === 'approval') return h.b === 'Approved' ? t('approved it') : t('declined it');
  if (h.field === 'flagged') return h.b && !['0', 'false', 'No'].includes(h.b) ? t('flagged it as stuck') : t('removed the flag');
  return (
    <>
      {h.a && h.b ? t('changed {field}', { field: f }) : h.b ? t('set {field}', { field: f }) : t('cleared {field}', { field: f })}{' '}
      {h.a && (
        <s dir="auto" class={short(v(h.a))}>
          {v(h.a)}
        </s>
      )}
      {h.a && h.b && <Icon n="arrow-right" s={13} />}
      {h.b && (
        <b dir="auto" class={short(v(h.b))}>
          {v(h.b)}
        </b>
      )}
    </>
  );
}
const History = ({ d }) => (
  <ol class="hist">
    {d.history.map((h) => (
      <li key={h.id}>
        <Avatar id={h.userId} size={24} />
        <div>
          <span>{user(h.userId)?.name || appName()}</span> <Change h={h} />{' '}
          <small>
            {ago(h.at)}
            {VIA[h.via] ? `, ${t(VIA[h.via])}` : ''}
          </small>
        </div>
      </li>
    ))}
  </ol>
);
function Work({ i, d, load, run }) {
  const [v, set] = useState({ minutes: '', day: today(), note: '', remaining: '' }),
    put = (x) => set({ ...v, ...x });
  const log = async (e) => {
    e.preventDefault();
    if (
      await run(
        'work',
        { minutes: v.minutes, day: v.day, note: v.note, ...(v.remaining ? { remaining: v.remaining } : {}) },
        t('Time added'),
      )
    )
      set({ minutes: '', day: today(), note: '', remaining: '' });
  };
  return (
    <div class="work">
      {d.can.log && (
        <form onSubmit={log}>
          <Input
            value={v.minutes}
            onInput={(x) => put({ minutes: x })}
            placeholder={t('Time spent, like 1h 30m')}
            aria-label={t('Time spent')}
          />
          <DatePick value={v.day} onChange={(x) => put({ day: x || today() })} />
          <Input
            value={v.note}
            onInput={(x) => put({ note: x })}
            placeholder={t('What you did')}
            aria-label={t('What you did')}
            dir="auto"
          />
          <Input
            value={v.remaining}
            onInput={(x) => put({ remaining: x })}
            placeholder={i.remaining != null ? t('Left: {time}', { time: fmtMin(i.remaining) }) : t('Time left')}
            aria-label={t('Time left')}
          />
          <Btn type="submit" kind="hot" disabled={!v.minutes.trim()}>
            {t('Add time')}
          </Btn>
        </form>
      )}
      {d.worklogs.map((w) => (
        <div class="wrow" key={w.id}>
          <Avatar id={w.userId} size={26} />
          <b>{fmtMin(w.minutes)}</b>
          <span class="mut">{fmtDay(w.day)}</span>
          <span class="cut sum" dir="auto">
            {w.note}
          </span>
          {(w.userId === S.me.id || d.can.manage) && (
            <Ib
              n="trash-2"
              s={15}
              label={t('Delete')}
              onClick={async () => {
                await attempt(() => api.del(`/work/${w.id}`));
                load();
              }}
            />
          )}
        </div>
      ))}
      {!d.worklogs.length && <p class="mut">{t('No time has been added yet.')}</p>}
    </div>
  );
}

// ---- the details at the side
const F = ({ label, children, k }) => (
  <div class="f">
    <span class="fl">{label}</span>
    <div class="fv" data-key={k}>
      {children}
    </div>
  </div>
);
function Side({ i, d, p, run, load, lv }) {
  const e = d.can.edit,
    [more, setMore] = useLocal('morefields', false),
    u = unitOf(p),
    defs = [...S.fields, ...p.fields].filter((f) => !f.types.length || f.types.includes(i.typeId));
  const put = (x) => save(i, x);
  const row = (key, label, has, node) => ({ key, label, has, node });
  const lb = i.labels;
  const rows = [
    row(
      'assignee',
      t('Assignee'),
      true,
      <UserPick plain disabled={!d.can.assign} value={i.assigneeId} projectId={p.id} onChange={(v) => put({ assigneeId: v })} />,
    ),
    row(
      'priority',
      t('Priority'),
      true,
      <Pick plain disabled={!e} value={i.priority} options={priOpts()} onChange={(v) => put({ priority: v })} />,
    ),
    row(
      'parent',
      lv === 0 ? t('Epic') : t('Under'),
      lv === 0 || i.parentId,
      lv >= Math.max(...p.types.map((x) => x.level)) ? null : (
        <Parent plain p={p} lv={lv} disabled={!e} value={i.parentId} onChange={(v) => put({ parentId: v }).then(load)} />
      ),
    ),
    row(
      'sprint',
      t('Sprint'),
      p.kind === 'scrum',
      lv === 0 && (p.kind === 'scrum' || i.sprintId) ? (
        <div>
          <Pick
            plain
            disabled={!e}
            value={i.sprintId}
            options={() =>
              sprintOpts(p, true).filter((o) => o.id === null || o.id === i.sprintId || S.idx.sprints.get(o.id)?.state !== 'closed')
            }
            onChange={(v) => put({ sprintId: v })}
          />
          {d.pastSprints.length > 0 && <small class="mut">{t('Before: {list}', { list: commas(d.pastSprints.map((s) => s.name)) })}</small>}
        </div>
      ) : null,
    ),
    row(
      'points',
      t('Story points'),
      true,
      u === 'points' && lv >= 0 ? (
        lv > 0 ? (
          <span class="fix">{i.kids ? t('{done} of {n} done', { done: num(i.kids.pointsDone), n: num(i.kids.points) }) : '–'}</span>
        ) : (
          <PointsField i={i} e={e} p={p} />
        )
      ) : null,
    ),
    row('due', t('Due date'), true, <DatePick plain disabled={!e} late={lateItem(i)} value={i.due} onChange={(v) => put({ due: v })} />),
    row('start', t('Start date'), !!i.start, <DatePick plain disabled={!e} value={i.start} onChange={(v) => put({ start: v })} />),
    row(
      'labels',
      t('Labels'),
      lb.length > 0,
      <Pick
        plain
        multi
        disabled={!e}
        value={lb}
        options={() => labelOpts(lb)}
        create={(x) => put({ labels: [...lb, x.replace(/\s+/g, '-')] })}
        onChange={(v) => put({ labels: v })}
        show={(c) =>
          c.length ? (
            <span class="chips">
              {c.map((x) => (
                <span class="chip mini" key={x.id}>
                  {x.label}
                </span>
              ))}
            </span>
          ) : (
            <span>{t('None')}</span>
          )
        }
      />,
    ),
    row(
      'components',
      t('Components'),
      i.components.length > 0,
      p.components.length ? (
        <Pick
          plain
          multi
          disabled={!e}
          value={i.components}
          options={p.components.map((c) => ({ id: c.id, label: c.name }))}
          onChange={(v) => put({ components: v })}
        />
      ) : null,
    ),
    row(
      'releases',
      t('Release'),
      i.releases.length > 0,
      p.releases.length ? (
        <Pick plain multi disabled={!e} value={i.releases} options={releaseOpts(p)} onChange={(v) => put({ releases: v })} />
      ) : null,
    ),
    row(
      'affects',
      t('Affects'),
      i.affects.length > 0,
      p.releases.length ? (
        <Pick plain multi disabled={!e} value={i.affects} options={releaseOpts(p)} onChange={(v) => put({ affects: v })} />
      ) : null,
    ),
    row(
      'team',
      t('Team'),
      !!i.teamId,
      S.teams.length ? (
        <Pick
          plain
          disabled={!e}
          value={i.teamId}
          options={[{ id: null, label: t('None') }, ...S.teams.map((x) => ({ id: x.id, label: x.name }))]}
          onChange={(v) => put({ teamId: v })}
        />
      ) : null,
    ),
    ...defs.map((f) =>
      row(
        `f${f.id}`,
        f.name,
        i.fields[f.id] != null || f.required,
        <FieldInput plain f={f} disabled={!e} value={i.fields[f.id]} projectId={p.id} onChange={(v) => put({ fields: { [f.id]: v } })} />,
      ),
    ),
    row(
      'reporter',
      t('Reporter'),
      true,
      <UserPick plain disabled={!e} value={i.reporterId} projectId={p.id} onChange={(v) => put({ reporterId: v })} />,
    ),
    row(
      'security',
      t('Who can see it'),
      !!i.securityId,
      p.levels.length ? (
        <Pick
          plain
          disabled={!e}
          icon={i.securityId ? 'lock' : undefined}
          value={i.securityId}
          options={[
            { id: null, label: t('Everyone in the project') },
            ...p.levels.map((l) => ({ id: l.id, label: l.name, node: <Icon n="lock" s={15} /> })),
          ]}
          onChange={(v) => put({ securityId: v })}
        />
      ) : null,
    ),
  ].filter((r) => r.node);
  const shown = rows.filter((r) => r.has || more),
    rest = rows.length - rows.filter((r) => r.has).length;
  return (
    <>
      <div class="statusrow">
        <StatusPick i={i} big />
        {i.resolution && st(i.statusId)?.cat === 'done' && (
          <Drop
            button={(b) => (
              <button type="button" class="resol" disabled={!e} {...b}>
                <Icon n="check" s={15} w={2.4} />
                {t(i.resolution)}
              </button>
            )}
          >
            {(c) => (
              <PickList
                close={c}
                value={i.resolution}
                options={['Done', "Won't do", 'Duplicate', 'Cannot reproduce'].map((r) => ({ id: r, label: t(r) }))}
                onChange={(v) => put({ resolution: v })}
              />
            )}
          </Drop>
        )}
        {i.assigneeId !== S.me.id && d.can.assign && (
          <button type="button" class="link" onClick={() => put({ assigneeId: S.me.id })}>
            {t('Assign to me')}
          </button>
        )}
      </div>
      <div class="fbox">
        {shown.map((r) => (
          <F key={r.key} k={r.key} label={r.label}>
            {r.node}
          </F>
        ))}
        {rest > 0 && (
          <button type="button" class="link morebtn" onClick={() => setMore(!more)}>
            {more ? t('Hide empty fields') : t('{n} more fields', { n: rest })}
          </button>
        )}
      </div>
      {(u === 'time' || i.estimate != null || i.spent > 0) && lv <= 0 && <Track i={i} e={e} put={put} />}
      <Dev i={i} d={d} p={p} />
      {d.goals.length > 0 && (
        <div class="fbox">
          <h4>{t('Goals')}</h4>
          {d.goals.map((g) => (
            <a key={g.id} class="goalrow" href={`#/goals/${g.id}`}>
              <Icon n="goal" s={16} />
              <span class="cut">{g.name}</span>
            </a>
          ))}
        </div>
      )}
      <p class="stamps">
        <span data-tip={fmtFull(i.createdAt)}>{t('Created {when}', { when: ago(i.createdAt) })}</span>
        <span data-tip={fmtFull(i.updatedAt)}>{t('Changed {when}', { when: ago(i.updatedAt) })}</span>
        {i.resolvedAt && <span data-tip={fmtFull(i.resolvedAt)}>{t('Finished {when}', { when: ago(i.resolvedAt) })}</span>}
        {d.source && <span>{t('Came from {source}', { source: d.source })}</span>}
      </p>
    </>
  );
}
function PointsField({ i, e, p }) {
  const [hint, set] = useState(null);
  useEffect(() => {
    set(null);
    if (i.points == null && e)
      api.get(`/projects/${p.id}/alike?title=${encodeURIComponent(i.summary)}`).then(
        (r) => set(r.points),
        () => {},
      );
  }, [i.id, i.points == null]);
  return (
    <div>
      <Inline
        type="number"
        value={i.points}
        disabled={!e}
        placeholder={t('None')}
        label={t('Story points')}
        onSave={(v) => save(i, { points: v === '' ? null : Number(v) })}
      />
      {hint && i.points == null && (
        <button type="button" class="link small" onClick={() => save(i, { points: hint.points })}>
          {t('Similar items took {n}. Use it', { n: num(hint.points) })}
        </button>
      )}
    </div>
  );
}
function Track({ i, e, put }) {
  const est = i.estimate || 0,
    spent = i.spent || 0,
    left = i.remaining ?? Math.max(0, est - spent),
    all = Math.max(est, spent + left, 1),
    over = est && spent + left > est;
  return (
    <div class="fbox">
      <h4>{t('Time')}</h4>
      <div class="track">
        <i style={{ width: `${(spent / all) * 100}%` }} />
      </div>
      <div class="trackn">
        <span>{t('{time} spent', { time: fmtMin(spent) })}</span>
        <span class={over && 'bad-ink'}>{t('{time} left', { time: fmtMin(left) })}</span>
      </div>
      <F label={t('Estimate')}>
        <Inline
          value={i.estimate == null ? '' : fmtMin(i.estimate)}
          disabled={!e}
          placeholder={t('None')}
          label={t('Time estimate')}
          onSave={(v) => put({ estimate: v || null })}
        />
      </F>
      {!!e && (
        <F label={t('Time left')}>
          <Inline
            value={i.remaining == null ? '' : fmtMin(i.remaining)}
            placeholder={t('None')}
            label={t('Time left')}
            onSave={(v) => put({ remaining: v || null })}
          />
        </F>
      )}
    </div>
  );
}
export const branchName = (i) =>
  `${i.key}-${i.summary
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 50)
    .replace(/-$/, '')}`.replace(/-$/, '');
function Dev({ i, d, p }) {
  const [open, setOpen] = useState(false),
    by = (k) => d.dev.filter((x) => x.kind === k),
    pr = by('pr'),
    br = by('branch'),
    co = by('commit'),
    bu = by('build'),
    de = by('deploy');
  if (!d.dev.length && (ty(i.typeId)?.level ?? 0) > 0) return null;
  const say = (x) => copy(x).then(() => toast(t('Copied')));
  const copyBranch = (
    <Menu
      align="end"
      button={(b) => (
        <Btn small icon="git-branch" {...b}>
          {t('Branch')}
        </Btn>
      )}
      items={[
        { icon: 'copy', label: t('Copy the branch name'), about: branchName(i), onClick: () => say(branchName(i)) },
        {
          icon: 'terminal',
          label: t('Copy the git command'),
          about: `git checkout -b ${branchName(i)}`,
          onClick: () => say(`git checkout -b ${branchName(i)}`),
        },
        { icon: 'git-commit-horizontal', label: t('Copy the commit start'), about: `${i.key} `, onClick: () => say(`${i.key} `) },
      ]}
    />
  );
  return (
    <div class="fbox dev">
      <header>
        <h4>{t('Development')}</h4>
        <span class="sp" />
        {p.can.edit && copyBranch}
      </header>
      {pr.map((x) => (
        <a key={x.id} class="devrow" href={x.url} target="_blank" rel="noreferrer">
          <PrMark pr={{ num: x.ref, state: x.state, url: x.url, checks: x.data.checks }} />
          <span class="cut" dir="auto">
            {x.title}
          </span>
          <small>{x.data.approvals ? t('{n} approved', { n: x.data.approvals }) : ago(x.at)}</small>
        </a>
      ))}
      {br
        .filter((b) => !pr.length || open)
        .map((x) => (
          <a key={x.id} class="devrow" href={x.url || undefined} target="_blank" rel="noreferrer">
            <Icon n="git-branch" s={15} />
            <span class="cut mono">{x.ref}</span>
          </a>
        ))}
      {de.slice(0, open ? 9 : 1).map((x) => (
        <a key={x.id} class="devrow" href={x.url || undefined} target="_blank" rel="noreferrer">
          <Icon n="rocket" s={15} />
          <span class="cut">{x.title || x.ref}</span>
          <span class={cx('pill', x.state === 'success' ? 'ok' : x.state === 'failed' ? 'bad' : x.state === 'old' ? '' : 'info')}>
            {x.state === 'success' ? t('live') : x.state === 'failed' ? t('failed') : x.state === 'old' ? t('replaced') : t('running')}
          </span>
        </a>
      ))}
      {open &&
        [...bu, ...co].map((x) => (
          <a key={x.id} class="devrow" href={x.url || undefined} target="_blank" rel="noreferrer">
            <Icon n={x.kind === 'build' ? 'hammer' : 'git-commit-horizontal'} s={15} />
            <span class="cut">{x.title || x.ref}</span>
            <small>{ago(x.at)}</small>
          </a>
        ))}
      {co.length + bu.length + (pr.length ? br.length : 0) + Math.max(0, de.length - 1) > 0 && (
        <button type="button" class="link morebtn" onClick={() => setOpen(!open)}>
          {open ? t('Show less') : co.length + bu.length ? t('Commits and builds: {n}', { n: co.length + bu.length }) : t('Show more')}
        </button>
      )}
      {!d.dev.length && <p class="mut">{t('Put {key} in a branch, commit or pull request name and it shows here.', { key: i.key })}</p>}
    </div>
  );
}
