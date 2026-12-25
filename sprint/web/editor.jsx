// The text editor: headings, lists, check lists, tables, code, pictures, @people and / for everything else.
import { Editor as Tip, Extension, mergeAttributes } from '@tiptap/core';
import Image from '@tiptap/extension-image';
import Mention from '@tiptap/extension-mention';
import Placeholder from '@tiptap/extension-placeholder';
import { TableKit } from '@tiptap/extension-table';
import TaskItem from '@tiptap/extension-task-item';
import TaskList from '@tiptap/extension-task-list';
import StarterKit from '@tiptap/starter-kit';
import Suggestion from '@tiptap/suggestion';
import { PluginKey } from '@tiptap/pm/state';
import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { S, api, attempt, cx, norm, req, t, toast } from './lib.js';
import { nameHit } from '../shared/names.js';
import { Avatar, Icon, chooseFiles, prompt } from './ui.jsx';
import { TypeIcon, people } from './bits.jsx';

export async function upload(f) {
  const r = await req('POST', `/files?name=${encodeURIComponent(f.name || 'picture.png')}`, f, { raw: true, type: f.type });
  return r;
}
/** A small list under the caret, for people, items and commands. */
function popup(View) {
  return () => {
    let box,
      cur = 0,
      props;
    const draw = () => {
      if (!box) return;
      render(
        props.items.length ? (
          <div class="pop suggest" style={{ position: 'static' }}>
            <div class="opts">
              {props.items.map((x, n) => (
                <button
                  type="button"
                  key={x.id}
                  class={cx(n === cur && 'cur')}
                  onPointerDown={(e) => {
                    e.preventDefault();
                    props.command(x);
                  }}
                >
                  <View x={x} />
                </button>
              ))}
            </div>
          </div>
        ) : null,
        box,
      );
      const r = props.clientRect?.();
      if (!r) return;
      const h = box.offsetHeight,
        w = box.offsetWidth;
      box.style.left = `${Math.max(8, Math.min(document.dir === 'rtl' ? r.right - w : r.left, innerWidth - w - 8))}px`;
      box.style.top = `${r.bottom + h + 10 > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6}px`;
      box.querySelector('.cur')?.scrollIntoView({ block: 'nearest' });
    };
    return {
      onStart: (p) => {
        props = p;
        cur = 0;
        box = document.createElement('div');
        box.className = 'suggestbox';
        box.dataset.esc = '1';
        document.body.append(box);
        draw();
        draw();
      },
      onUpdate: (p) => {
        props = p;
        cur = Math.min(cur, Math.max(0, p.items.length - 1));
        draw();
      },
      onKeyDown: ({ event: e }) => {
        const n = props.items.length;
        if (e.key === 'Escape') {
          box.style.display = 'none';
          return true;
        }
        if (!n) return false;
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          cur = (cur + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
          draw();
          return true;
        }
        if (e.key === 'Enter' || e.key === 'Tab') {
          props.command(props.items[cur]);
          return true;
        }
        return false;
      },
      onExit: () => {
        if (box) {
          render(null, box);
          box.remove();
          box = null;
        }
      },
    };
  };
}
const BLOCKS = (pic) => [
  { id: 'h1', label: t('Big heading'), icon: 'heading-1', words: 'h1 heading title عنوان', run: (c) => c.setNode('heading', { level: 2 }) },
  { id: 'h2', label: t('Small heading'), icon: 'heading-2', words: 'h2 heading عنوان', run: (c) => c.setNode('heading', { level: 3 }) },
  { id: 'ul', label: t('Bullet list'), icon: 'list', words: 'bullet list قائمة', run: (c) => c.toggleBulletList() },
  { id: 'ol', label: t('Numbered list'), icon: 'list-ordered', words: 'number list ترقيم', run: (c) => c.toggleOrderedList() },
  { id: 'task', label: t('Check list'), icon: 'list-checks', words: 'todo check task مهام', run: (c) => c.toggleTaskList() },
  { id: 'quote', label: t('Quote'), icon: 'text-quote', words: 'quote اقتباس', run: (c) => c.toggleBlockquote() },
  { id: 'code', label: t('Code'), icon: 'square-code', words: 'code كود', run: (c) => c.toggleCodeBlock() },
  {
    id: 'table',
    label: t('Table'),
    icon: 'table',
    words: 'table جدول',
    run: (c) => c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }),
  },
  {
    id: 'img',
    label: t('Picture'),
    icon: 'image',
    words: 'image picture صورة',
    run: (c) => {
      setTimeout(pic);
      return c;
    },
  },
  { id: 'hr', label: t('Line'), icon: 'minus', words: 'line divider خط', run: (c) => c.setHorizontalRule() },
];
export function Editor({ value, onChange, placeholder, projectId, min = 60, api: out, autofocus, onSubmit, onCancel, small }) {
  const host = useRef(),
    ed = useRef(),
    [, draw] = useState(0),
    cb = useRef({});
  cb.current = { onChange, onSubmit, onCancel };
  useEffect(() => {
    let e;
    const put = async (files) => {
      for (const f of files) {
        if (!/^image\//.test(f.type)) {
          toast(t('Only pictures go inside the text. Use Attach for other files.'), { bad: true });
          continue;
        }
        const r = await attempt(() => upload(f));
        if (r) e.chain().focus().setImage({ src: r.url, alt: f.name }).run();
      }
    };
    const pic = async () => put(await chooseFiles('image/*'));
    e = new Tip({
      element: host.current,
      content: value || '',
      autofocus: autofocus ? 'end' : false,
      extensions: [
        StarterKit.configure({ heading: { levels: [2, 3, 4] }, link: { openOnClick: false, autolink: true, defaultProtocol: 'https' } }),
        Image,
        TableKit.configure({ table: { resizable: false } }),
        TaskList,
        TaskItem.configure({ nested: true }),
        Placeholder.configure({ placeholder }),
        Mention.extend({
          renderHTML: ({ node }) => [
            'span',
            mergeAttributes({ 'data-type': 'mention', 'data-id': node.attrs.id, 'data-label': node.attrs.label }),
            `@${node.attrs.label}`,
          ],
        }).configure({
          suggestion: {
            char: '@',
            items: ({ query }) => {
              const n = norm(query);
              return people(projectId)
                .filter((u) => !n || nameHit(u.name, query))
                .slice(0, 7)
                .map((u) => ({ id: u.id, label: u.name, u }));
            },
            render: popup(({ x }) => (
              <>
                <Avatar u={x.u} size={22} tip={false} />
                <span class="lb">{x.label}</span>
              </>
            )),
          },
        }),
        Extension.create({
          name: 'slash',
          addProseMirrorPlugins() {
            return [
              Suggestion({
                editor: this.editor,
                pluginKey: new PluginKey('slash'),
                char: '/',
                items: ({ query }) => {
                  const n = norm(query);
                  return BLOCKS(pic).filter((b) => !n || norm(`${b.label} ${b.words}`).includes(n));
                },
                command: ({ editor, range, props }) => {
                  props.run(editor.chain().focus().deleteRange(range)).run();
                },
                render: popup(({ x }) => (
                  <>
                    <Icon n={x.icon} s={17} />
                    <span class="lb">{x.label}</span>
                  </>
                )),
              }),
            ];
          },
        }),
        Extension.create({
          name: 'items',
          addProseMirrorPlugins() {
            return [
              Suggestion({
                editor: this.editor,
                pluginKey: new PluginKey('items'),
                char: '#',
                items: async ({ query }) =>
                  query
                    ? (await api.get(`/find?q=${encodeURIComponent(query)}`).catch(() => ({ items: [] }))).items
                        .slice(0, 6)
                        .map((i) => ({ id: i.id, i }))
                    : [...S.items.values()]
                        .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
                        .slice(0, 5)
                        .map((i) => ({ id: i.id, i })),
                command: ({ editor, range, props }) => {
                  editor
                    .chain()
                    .focus()
                    .insertContentAt(range, [
                      {
                        type: 'text',
                        text: props.i.key,
                        marks: [{ type: 'link', attrs: { href: `${location.origin}/#/i/${props.i.key}` } }],
                      },
                      { type: 'text', text: ' ' },
                    ])
                    .run();
                },
                render: popup(({ x }) => (
                  <>
                    <TypeIcon id={x.i.typeId} tip={false} />
                    <span class="key">{x.i.key}</span>
                    <span class="lb cut">{x.i.summary}</span>
                  </>
                )),
              }),
            ];
          },
        }),
        Extension.create({
          name: 'keys',
          addKeyboardShortcuts() {
            return {
              'Mod-Enter': () => {
                if (!cb.current.onSubmit) return false;
                cb.current.onSubmit();
                return true;
              },
            };
          },
        }),
      ],
      editorProps: {
        attributes: { dir: 'auto', 'aria-label': placeholder || t('Text'), role: 'textbox', 'aria-multiline': 'true' },
        handlePaste: (_, ev) => {
          const f = [...(ev.clipboardData?.files || [])];
          if (!f.length) return false;
          ev.preventDefault();
          put(f);
          return true;
        },
        handleDrop: (_, ev) => {
          const f = [...(ev.dataTransfer?.files || [])];
          if (!f.length) return false;
          ev.preventDefault();
          ev.stopPropagation();
          put(f);
          return true;
        },
      },
      onUpdate: () => {
        cb.current.onChange?.(e.isEmpty ? '' : e.getHTML());
        draw((n) => n + 1);
      },
      onSelectionUpdate: () => draw((n) => n + 1),
      onFocus: () => draw((n) => n + 1),
    });
    ed.current = e;
    e.pic = pic;
    if (out)
      out.current = {
        html: () => (e.isEmpty ? '' : e.getHTML()),
        clear: () => e.commands.clearContent(),
        focus: () => e.commands.focus('end'),
        insert: (x) => e.chain().focus('end').insertContent(x).run(),
      };
    draw(1);
    return () => {
      e.destroy();
      if (out) out.current = null;
    };
  }, []);
  const e = ed.current,
    B = ({ n, icon, label, run, at }) => (
      <button
        type="button"
        class={cx('eb', e?.isActive(...(at || [n])) && 'on')}
        aria-label={label}
        data-tip={label}
        onPointerDown={(x) => x.preventDefault()}
        onClick={() => run(e.chain().focus()).run()}
      >
        <Icon n={icon} s={16} />
      </button>
    );
  const link = async () => {
    const old = e.getAttributes('link').href;
    const u = await prompt(t('Link'), { value: old || 'https://', optional: true, yes: t('Save') });
    if (u === null) return;
    if (!u || u === 'https://') e.chain().focus().extendMarkRange('link').unsetLink().run();
    else
      e.chain()
        .focus()
        .extendMarkRange('link')
        .setLink({ href: /^(https?:|mailto:|\/|#)/.test(u) ? u : `https://${u}` })
        .run();
  };
  return (
    <div
      class={cx('editor', small && 'sm')}
      data-esc
      onKeyDown={(x) => {
        if (x.key === 'Escape' && onCancel) {
          x.stopPropagation();
          onCancel();
        }
      }}
    >
      {e && (
        <div class="etools" role="toolbar" aria-label={t('Text tools')}>
          <B n="bold" icon="bold" label={t('Bold')} run={(c) => c.toggleBold()} />
          <B n="italic" icon="italic" label={t('Italic')} run={(c) => c.toggleItalic()} />
          {!small && <B n="strike" icon="strikethrough" label={t('Strike through')} run={(c) => c.toggleStrike()} />}
          <B n="code" icon="code" label={t('Code')} run={(c) => c.toggleCode()} />
          <button type="button" class={cx('eb', e.isActive('link') && 'on')} aria-label={t('Link')} data-tip={t('Link')} onClick={link}>
            <Icon n="link" s={16} />
          </button>
          <i class="vr" />
          {!small && <B at={['heading', { level: 2 }]} icon="heading" label={t('Heading')} run={(c) => c.toggleHeading({ level: 2 })} />}
          <B n="bulletList" icon="list" label={t('Bullet list')} run={(c) => c.toggleBulletList()} />
          <B n="orderedList" icon="list-ordered" label={t('Numbered list')} run={(c) => c.toggleOrderedList()} />
          <B n="taskList" icon="list-checks" label={t('Check list')} run={(c) => c.toggleTaskList()} />
          {!small && (
            <>
              <B n="blockquote" icon="text-quote" label={t('Quote')} run={(c) => c.toggleBlockquote()} />
              <B n="codeBlock" icon="square-code" label={t('Code block')} run={(c) => c.toggleCodeBlock()} />
              <B
                n="table"
                icon="table"
                label={t('Table')}
                run={(c) => (e.isActive('table') ? c.deleteTable() : c.insertTable({ rows: 3, cols: 3, withHeaderRow: true }))}
              />
              {e.isActive('table') && (
                <>
                  <button type="button" class="eb tx" onClick={() => e.chain().focus().addRowAfter().run()}>
                    {t('+ row')}
                  </button>
                  <button type="button" class="eb tx" onClick={() => e.chain().focus().addColumnAfter().run()}>
                    {t('+ column')}
                  </button>
                  <button type="button" class="eb tx" onClick={() => e.chain().focus().deleteRow().run()}>
                    {t('- row')}
                  </button>
                  <button type="button" class="eb tx" onClick={() => e.chain().focus().deleteColumn().run()}>
                    {t('- column')}
                  </button>
                </>
              )}
            </>
          )}
          <button type="button" class="eb" aria-label={t('Picture')} data-tip={t('Picture')} onClick={() => e.pic()}>
            <Icon n="image" s={16} />
          </button>
        </div>
      )}
      <div class="ehost" ref={host} style={{ '--min': `${min}px` }} onClick={() => !e?.isFocused && e?.commands.focus('end')} />
    </div>
  );
}
