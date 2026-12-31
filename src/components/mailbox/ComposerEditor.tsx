import { useEffect, useId, useRef, useState } from 'react';
import { Editor, Extension, Mark } from '@tiptap/core';
import StarterKit from '@tiptap/starter-kit';
import {formats, formatStyle} from '../../lib/mailbox/formatting';
import { variables } from './ComposerContent';
import {mailImage, type ImageActions} from './ComposerImages';
import './editor-format.css';

const paths = {
  bold: 'M6 4h7a4 4 0 0 1 0 8H6z M6 12h8a4 4 0 0 1 0 8H6z',
  italic: 'M10 4h10M4 20h10M15 4 9 20',
  underline: 'M6 4v7a6 6 0 1 0 12 0V4M5 21h14',
  heading: 'M4 5v14M14 5v14M4 12h10M17 15q1-3 3-1c2 2-2 4-3 6h4',
  bulletList: 'M8 6h13M8 12h13M8 18h13M3 6h.5M3 12h.5M3 18h.5',
  orderedList: 'M9 7h12M9 17h12M3 5l1-1v6M3 10h2M2 15c.6-2 4-1.6 3 1l-3 4h4',
  link: 'M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 1 0-7-7L12 5M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 1 0 7 7L12 19',
  image: 'M3 5h18v14H3z M3 16l5-5 5 5 3-3 5 5 M16 9a1.5 1.5 0 1 1-3 0 1.5 1.5 0 1 1 3 0',
  format: 'M2 19 8 5l6 14M4 14h8M16 11c5-2 6 0 6 3v5M22 14c-8-1-8 7-2 5l2-1',
  highlight: 'm6 13 10-10 5 5-10 10-5-5z M7 14l-4 4h5l2-2M3 21h18',
  left: 'M3 5h18M3 10h11M3 15h18M3 20h9',
  center: 'M3 5h18M6 10h12M3 15h18M8 20h8',
  right: 'M3 5h18M10 10h11M3 15h18M12 20h9',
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

const choices = [
  ['mailSize','data-mail-size','Tekstgrootte'],
  ['mailColor','data-mail-color','Tekstkleur'],
] as const;
function textMark(name:string,attribute:keyof typeof formats) {
  return Mark.create({
    name,
    addAttributes: () => ({value:{default:null,parseHTML:(element:HTMLElement) => element.getAttribute(attribute)}}),
    parseHTML: () => [{tag:'span['+attribute+']',getAttrs:(element:HTMLElement) =>
      formatStyle(attribute,element.getAttribute(attribute)) ? {} : false}],
    renderHTML: ({mark}) => ['span',{[attribute]:mark.attrs.value},0],
  });
}
const alignment = Extension.create({
  name:'mailAlign',
  addGlobalAttributes: () => [{
    types:['paragraph','heading'],
    attributes:{'data-mail-align':{
      default:null,parseHTML:element => {
        const value = element.getAttribute('data-mail-align');
        return formatStyle('data-mail-align',value) ? value : null;
      },
    }},
  }],
});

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

export default function ComposerEditor({ initial, disabled, preview = false, template = false, images, signature, onChange }: {
  initial: string;
  disabled: boolean;
  preview?: boolean;
  template?: boolean;
  images?: ImageActions;
  signature?: string;
  onChange: (html: string, text: string, dirty: boolean) => void;
}) {
  const mount = useRef<HTMLDivElement>(null);
  const [editor, setEditor] = useState<Editor>();
  const [, refreshTools] = useState(0);
  const [failed, setFailed] = useState(false);
  const [expanded,setExpanded] = useState(false);
  const formatId = useId();
  const more = useRef<HTMLButtonElement>(null);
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
        }), alignment, ...choices.map(([name,attribute]) => textMark(name,attribute)),
          textMark('mailHighlight','data-mail-highlight'), ...(images && !template ? [mailImage(images)] : [])],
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

  useEffect(() => {
    if (expanded && editor?.isFocused) editor.commands.scrollIntoView();
  }, [editor, expanded]);

  if (failed) return <p role="alert">Het schrijfveld kon niet laden. Sluit de mail en probeer het opnieuw.</p>;
  const button = ([name,label,apply]:typeof tools[number]) => {
    const history = name === 'undo' || name === 'redo';
    return <button type="button" key={name} title={label} aria-label={label} data-tool={name}
      aria-pressed={history ? undefined : !!editor?.isActive(name)}
      disabled={disabled || !editor || (history && !editor.can()[name]())}
      onMouseDown={event => event.preventDefault()} onClick={() => editor && apply(editor)}>
      <ComposeIcon name={name}/>
    </button>;
  };
  return <div className="compose-rich" data-preview={preview} onKeyDown={event => {
    if (expanded && !preview && event.key === 'Escape' && !event.nativeEvent.isComposing) {
      event.preventDefault();
      event.stopPropagation();
      setExpanded(false);
      if (!(event.target instanceof HTMLElement && event.target.isContentEditable)) more.current?.focus();
    }
  }}>
    {template && <div className="compose-vars">
      <span>Veld invoegen</span>
      {variables.map(field => <button key={field} type="button" disabled={disabled || !editor}
        onClick={() => editor?.chain().focus().insertContent(`{{${field}}}`).run()}>{field}</button>)}
    </div>}
    {!preview && <>
      <div className="compose-tools" role="group" aria-label="Tekstopmaak">
        {tools.slice(0,-2).map(button)}
        {images && !template && <button type="button" data-tool="image" title="Afbeelding invoegen" aria-label="Afbeelding invoegen"
          disabled={disabled || !editor} onMouseDown={event => event.preventDefault()} onClick={() => editor && images.pick(editor)}>
          <ComposeIcon name="image"/>
        </button>}
        <button type="button" ref={more} className="compose-more" title="Meer opmaak" aria-label="Meer opmaak"
          aria-expanded={expanded} aria-controls={formatId} disabled={disabled || !editor}
          onMouseDown={event => event.preventDefault()} onClick={() => setExpanded(!expanded)}>
          <ComposeIcon name="format"/><span>Meer opmaak</span>
        </button>
        {tools.slice(-2).map(button)}
      </div>
      <div className="compose-format" id={formatId} hidden={!expanded} role="group" aria-label="Extra opmaak">
        {choices.map(([name,attribute,label]) => {
          const value = editor?.isActive(name) ? editor.getAttributes(name).value : '';
          return <label key={name}><span>{label}
            {name === 'mailColor' && <span className="compose-swatch" aria-hidden="true" data-mail-color={value}/>}</span>
            <select aria-label={label} disabled={disabled || !editor} value={value}
              onChange={event => {
                const next = event.target.value;
                if (formatStyle(attribute,next)) editor?.chain().focus().setMark(name,{value:next}).run();
                else editor?.chain().focus().unsetMark(name).run();
              }}>
              <option value="">Standaard</option>
              {Object.entries(formats[attribute]).map(([key,option]) => <option key={key} value={key}>{option.label}</option>)}
            </select>
          </label>;
        })}
        <div className="compose-format-buttons">
          {tools.slice(3,6).map(button)}
          <button type="button" aria-label="Markeren" title="Markeren" aria-pressed={!!editor?.isActive('mailHighlight')}
            disabled={disabled || !editor} onMouseDown={event => event.preventDefault()}
            onClick={() => editor?.chain().focus().toggleMark('mailHighlight',{value:'yes'}).run()}>
            <ComposeIcon name="highlight"/><span>Markeren</span>
          </button>
          {(['left','center','right'] as const).map(value => {
            const label = value === 'left' ? 'Links uitlijnen' : formats['data-mail-align'][value].label;
            const attrs = {'data-mail-align':value === 'left' ? null : value};
            return <button type="button" key={value} aria-label={label} title={label} aria-pressed={!!editor?.isActive(attrs)}
              disabled={disabled || !editor} onMouseDown={event => event.preventDefault()}
              onClick={() => editor?.chain().focus().updateAttributes('paragraph',attrs).updateAttributes('heading',attrs).run()}>
              <ComposeIcon name={value}/>
            </button>;
          })}
        </div>
      </div>
    </>}
    <div className="compose-page">
      <div className="compose-mount" ref={mount} />
      {signature && <p className="compose-signature">{signature}</p>}
    </div>
  </div>;
}
