import { useEffect, useRef, useState } from 'react';
import { Editor } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import { variables } from './ComposerContent';

const paths = {
  bold: 'M6 4h7a4 4 0 0 1 0 8H6z M6 12h8a4 4 0 0 1 0 8H6z',
  italic: 'M10 4h10M4 20h10M15 4 9 20',
  underline: 'M6 4v7a6 6 0 1 0 12 0V4M5 21h14',
  heading: 'M4 5v14M14 5v14M4 12h10M17 15q1-3 3-1c2 2-2 4-3 6h4',
  bulletList: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  orderedList: 'M9 7h12M9 17h12M3 5l1-1v6M3 10h2M2 15c.6-2 4-1.6 3 1l-3 4h4',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 1 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 1 0 7 7L12 19',
  undo: 'M9 5 3 11l6 6M3 11h10a7 7 0 0 1 7 7',
  redo: 'M15 5l6 6-6 6M21 11H11a7 7 0 0 0-7 7',
  attach: 'm21 11-9.5 9.5a6 6 0 0 1-8.5-8.5l10-10a4 4 0 0 1 5.7 5.7L8.5 18a2 2 0 0 1-2.8-2.8L15 6',
  close: 'M6 6l12 12M6 18 18 6',
  send: 'M21 3 3 10l8 3 3 8zM21 3 11 13',
};
export function ComposeIcon({ name }: { name: keyof typeof paths }) {
  return <svg aria-hidden="true" width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
    strokeLinecap="round" strokeLinejoin="round" strokeWidth={name === 'bold' ? 3 : 1.8}>
    <path d={paths[name]} />
  </svg>;
}

function safeLink(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password;
  } catch { return false; }
}

const tools = [
  ['bold', 'Vet', (editor: Editor) => editor.chain().focus().toggleBold().run()],
  ['italic', 'Cursief', (editor: Editor) => editor.chain().focus().toggleItalic().run()],
  ['underline', 'Onderstrepen', (editor: Editor) => editor.chain().focus().toggleUnderline().run()],
  ['heading', 'Tussentitel', (editor: Editor) => editor.chain().focus().toggleHeading({level: 2}).run()],
  ['bulletList', 'Opsomming', (editor: Editor) => editor.chain().focus().toggleBulletList().run()],
  ['orderedList', 'Genummerde lijst', (editor: Editor) => editor.chain().focus().toggleOrderedList().run()],
  ['link', 'Link invoegen of wijzigen', (editor: Editor) => {
    const input = window.prompt('Vul de volledige link in. Laat het veld leeg om de link te verwijderen.', editor.getAttributes('link').href || 'https://');
    if (input === null) return;
    const url = input.trim();
    if (!url) return editor.chain().focus().extendMarkRange('link').unsetLink().run();
    if (!safeLink(url)) return window.alert('Gebruik een geldig adres dat begint met https://');
    if (editor.state.selection.empty && !editor.isActive('link')) {
      return editor.chain().focus().insertContent({type:'text', text:url, marks:[{type:'link', attrs:{href:url}}]}).run();
    }
    return editor.chain().focus().extendMarkRange('link').setLink({href:url}).run();
  }],
  ['undo', 'Ongedaan maken', (editor: Editor) => editor.chain().focus().undo().run()],
  ['redo', 'Opnieuw uitvoeren', (editor: Editor) => editor.chain().focus().redo().run()],
] as const;

export default function ComposerEditor({ initial, disabled, preview = false, template = false, onChange }: {
  initial: string;
  disabled: boolean;
  preview?: boolean;
  template?: boolean;
  onChange: (html: string, text: string, dirty: boolean) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor>();
  const [, refreshTools] = useState(0);
  const [failed, setFailed] = useState(false);
  const notify = useRef(onChange);
  notify.current = onChange;
  const content = useRef(initial);
  useEffect(() => {
    const element = mount.current;
    if (!element) return;
    try {
      const current = new Editor({
        element,
        content: content.current,
        injectCSS: false,
        extensions: [StarterKit.configure({
          code: false, codeBlock: false, horizontalRule: false, strike: false, trailingNode: false,
          heading: {levels: [2]},
          link: {openOnClick: false, autolink: false, linkOnPaste: false, isAllowedUri: safeLink},
        })],
        editorProps: {
          attributes: {
            role: 'textbox', 'aria-label': template ? 'Sjabloontekst' : 'Bericht',
            'aria-multiline': 'true', 'aria-required': 'true', spellcheck: 'true', lang: 'nl',
            class: 'compose-writing',
          },
          handleClick: (_view, _pos, event) => {
            if (event.target instanceof HTMLElement && event.target.closest('a')) {
              event.preventDefault();
              return true;
            }
            return false;
          },
        },
        onUpdate: ({editor}) => notify.current(editor.getHTML(), editor.getText(), true),
        onTransaction: ({transaction}) => {
          if (transaction.docChanged || transaction.selectionSet || transaction.storedMarksSet) {
            refreshTools(value => value + 1);
          }
        },
      });
      notify.current(current.getHTML(), current.getText(), false);
      setEditor(current);
      return () => current.destroy();
    } catch { setFailed(true); }
  }, [template]);

  useEffect(() => {
    editor?.setEditable(!disabled && !preview, false);
  }, [editor, disabled, preview]);

  if (failed) return <p role="alert">Het schrijfveld kon niet laden. Sluit de mail en probeer het opnieuw.</p>;
  return <div className="compose-rich" data-preview={preview}>
    {template && <div className="compose-vars">
      <span>Veld invoegen</span>
      {variables.map(field => <button key={field} type="button" disabled={disabled || !editor}
        onClick={() => editor?.chain().focus().insertContent(`{{${field}}}`).run()}>{field}</button>)}
    </div>}
    {!preview && <div className="compose-tools" role="group" aria-label="Tekstopmaak">
      {tools.map(([name, label, apply]) => {
        const history = name === 'undo' || name === 'redo';
        return <button type="button" key={name} title={label} aria-label={label}
          aria-pressed={history ? undefined : !!editor?.isActive(name)}
          disabled={disabled || !editor || (history && !editor.can()[name]())}
          onMouseDown={event => event.preventDefault()} onClick={() => editor && apply(editor)}>
          <ComposeIcon name={name}/>
        </button>;
      })}
    </div>}
    <div ref={mount} />
  </div>;
}
