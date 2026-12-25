// A page made of sections with a list at its side: the profile and the admin pages.
import { cx, go, t, usePhone } from './lib.js';
import { Icon, Pick } from './ui.jsx';

/** list: [id, name, icon, group]. The name and the group are texts that were marked with T(). */
export function Sections({ base, title, about, list, at, wide, children }) {
  const phone = usePhone();
  let g;
  const groups = list.some((x) => x[3]);
  return (
    <div class="page">
      <header class="phead">
        <div>
          <h1>{title}</h1>
          {about && <p>{about}</p>}
        </div>
      </header>
      <div class="setpage">
        {phone ? (
          <Pick
            class="setpick"
            value={at}
            options={list.map(([id, l, i, group]) => ({
              id,
              label: t(l),
              node: <Icon n={i} s={17} />,
              group: groups ? t(group) : undefined,
            }))}
            onChange={(x) => go(`${base}/${x}`)}
            search={false}
          />
        ) : (
          <nav class="setnav" aria-label={title}>
            {list.map(([id, l, i, group]) => {
              const h = group && group !== g && (g = group);
              return [
                h && <h6 key={h}>{t(h)}</h6>,
                <a key={id} href={`#${base}/${id}`} class={cx(id === at && 'on')} aria-current={id === at ? 'page' : undefined}>
                  <Icon n={i} s={17} />
                  {t(l)}
                </a>,
              ];
            })}
          </nav>
        )}
        <div class={cx('setbody', wide && 'wide_')}>{children}</div>
      </div>
    </div>
  );
}
