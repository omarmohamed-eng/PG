// Parts that load only when they are first opened, so the first page stays light.
import { useEffect, useState } from 'preact/hooks';
import { S, api, bump } from './lib.js';
import { Bones, Oops } from './ui.jsx';

/** After an update on the server, the parts of the old version are gone. */
const updated = async () => {
  const h = await api.get('/hello').catch(() => null);
  return !!(h?.build && S.build && h.build !== S.build);
};
export const lazy = (load, name, wait = <Bones />) => {
  let C, p;
  const get = () =>
    (p ||= load()
      .then((m) => {
        C = m[name];
        bump();
      })
      .catch((e) => {
        p = null;
        throw e;
      }));
  const X = (props) => {
    const [e, set] = useState(null),
      [, draw] = useState(0);
    useEffect(() => {
      if (!C)
        get().then(
          () => draw(1),
          async () => {
            if (await updated()) location.reload();
            else set({ code: 'offline' });
          },
        );
    }, [e]);
    if (e) return <Oops e={e} again={() => set(null)} />;
    return C ? <C {...props} /> : wait;
  };
  X.load = get;
  return X;
};
export const Editor = lazy(() => import('./editor.jsx'), 'Editor', <div class="editor wait" />);
