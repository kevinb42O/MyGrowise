import {useState} from 'react';
import {Node, type Command, type Editor} from '@tiptap/core';
import {closeHistory} from '@tiptap/pm/history';
import {imageCids, isImageCid, maxImagePixels, unreadableImage} from '../../lib/mailbox/inlineImages';
import {attachmentType, validAttachmentBytes} from '../../lib/recordMail';
import './ComposerImages.css';

// Chrome and Safari can resolve decode() for a partially damaged PNG.
// Verify the CRC-32 stored after each chunk before asking for the pixels.
const crcTable = Uint32Array.from({length:256},(_,value)=>{
  for (let bit=0;bit<8;bit++) value = (value>>>1) ^ (value&1 ? 0xedb88320 : 0);
  return value;
});

function validPngChecksums(bytes:Uint8Array) {
  const view = new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
  let start=8;
  while (start<bytes.length) {
    if (start+12>bytes.length) return false;
    const end = start+8+view.getUint32(start);
    if (end+4>bytes.length) return false;
    let crc = 0xffffffff;
    for (let i=start+4;i<end;i++) crc = crcTable[(crc^bytes[i])&255] ^ (crc>>>8);
    if ((~crc>>>0)!==view.getUint32(end)) return false;
    start=end+4;
  }
  return true;
}

export async function imageError(file:File) {
  const type = attachmentType(file);
  if (type !== 'image/png' && type !== 'image/jpeg') return unreadableImage;
  try {
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (!validAttachmentBytes(type,bytes) || (type==='image/png' && !validPngChecksums(bytes))) return unreadableImage;
    const url = URL.createObjectURL(file);
    try {
      const photo = new Image();
      photo.decoding = 'async';
      await new Promise<void>((resolve,reject)=>{
        photo.onload = ()=>resolve();
        photo.onerror = reject;
        photo.src = url;
      });
      if (!photo.naturalWidth || !photo.naturalHeight) return unreadableImage;
      if (photo.naturalWidth * photo.naturalHeight > maxImagePixels) {
        return 'Deze afbeelding is te groot. Kies een JPG of PNG van maximaal 20 megapixels.';
      }
      await photo.decode();
      return '';
    } finally { URL.revokeObjectURL(url); }
  } catch {
    return unreadableImage;
  }
}

// Keep the bytes local to this composer so Undo can bring an image back.
// Only CIDs in the current document count towards the limit and are submitted.
export class ImageActions {
  private files = new Map<string,File>();
  private listeners = new Set<(cid:string,file:File)=>void>();
  active:string[] = [];
  add?: (file:File,editor:Editor)=>void;

  pick(editor:Editor) {
    if (!editor.isEditable || !this.add) return;
    const picker = document.createElement('input');
    picker.type = 'file';
    picker.accept = '.jpg,.jpeg,.png,image/jpeg,image/png';
    picker.onchange = () => {
      const file = picker.files?.[0];
      if (file && !editor.isDestroyed && editor.isEditable) this.add?.(file,editor);
    };
    picker.click();
  }

  register(cid:string,file:File) {
    this.files.set(cid,file);
    for (const listener of this.listeners) listener(cid,file);
  }
  subscribe(cid:string,show:(file:File)=>void) {
    const existing = this.files.get(cid);
    if (existing) show(existing);
    const listener = (key:string,file:File) => { if (key === cid) show(file); };
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  selected(ids=this.active) {
    return ids.map(id=>this.files.get(id)).filter((file):file is File=>!!file);
  }
}

export function useComposerImages(html:string) {
  const [images] = useState(()=>new ImageActions());
  images.active = imageCids(html);
  return images;
}

// Do not merge a quick image edit into the preceding typing/insert operation.
export const separateImageEdit:Command = ({tr})=>{closeHistory(tr);return true;};

// getHTML() emits only a CID reference. Blob URLs belong exclusively to the
// editor node view and are revoked when the image leaves the document.
export const mailImage = (images:ImageActions) => Node.create({
  name:'mailImage',
  group:'block',
  atom:true,
  // Only getAttrs below may assign this value. Ignore an unrelated "cid"
  // attribute in pasted markup, which would otherwise override the checked src.
  addAttributes:()=>({cid:{default:'',parseHTML:()=>null}}),
  parseHTML:()=>[{
    tag:'img[src^="cid:mg-"]',
    getAttrs:element=>{
      const cid = element.getAttribute('src')?.slice(4) || '';
      return isImageCid(cid) && images.active.includes(cid) ? {cid} : false;
    },
  }],
  renderHTML:({node})=>['img',{src:'cid:'+node.attrs.cid}],
  renderText:()=>'[Afbeelding]',
  addNodeView() {
    return ({editor,node,getPos})=>{
      const dom = document.createElement('div');
      dom.className = 'compose-image';
      const photo = document.createElement('img');
      photo.alt = 'Afbeelding ophalen…';
      photo.draggable = false;
      let url:string|undefined;
      const unsubscribe = images.subscribe(node.attrs.cid,file=>{
        if (url) URL.revokeObjectURL(url);
        url = URL.createObjectURL(file);
        photo.alt = file.name;
        photo.src = url;
      });
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.textContent = 'Afbeelding verwijderen';
      remove.onmousedown = e=>e.preventDefault();
      remove.onclick = ()=>{
        const from = getPos();
        if (editor.isEditable && typeof from === 'number') {
          editor.chain().focus().command(separateImageEdit).deleteRange({from,to:from+node.nodeSize}).run();
        }
      };
      dom.append(photo,remove);
      return {
        dom,
        stopEvent:event=>event.target === remove,
        ignoreMutation:()=>true,
        destroy:()=>{
          unsubscribe();
          if (url) URL.revokeObjectURL(url);
        },
      };
    };
  },
});
