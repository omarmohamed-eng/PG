// Parts that load only when they are first opened, so the first page stays light.
import { useEffect, useState } from 'preact/hooks';
import { bump } from './lib.js';
import { Bones, Oops } from './ui.jsx';

export const lazy = (load, name, wait = <Bones />) => { let C, p; const get = () => (p ||= load().then((m) => { C = m[name]; bump(); }).catch((e) => { p = null; throw e; })); const X = (props) => { const [e, set] = useState(null), [, draw] = useState(0); useEffect(() => { if (!C) get().then(() => draw(1), (x) => set({ ...x, code: 'offline' })); }, [e]); if (e) return <Oops e={e} again={() => set(null)} />; return C ? <C {...props} /> : wait; }; X.load = get; return X; };
export const Editor = lazy(() => import('./editor.jsx'), 'Editor', <div class="editor wait" />);
