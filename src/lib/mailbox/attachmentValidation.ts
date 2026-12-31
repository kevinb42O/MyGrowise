import sharp from 'sharp';
import { validAttachmentBytes } from '../recordMail.ts';
import { maxImagePixels } from './inlineImages.ts';

// Server only. Neither a MIME declaration nor valid header/trailer bytes prove
// an image decodes. Read the pixels, discard the preview and send the original.
export async function verifiedExtension(type: string, content: Buffer) {
  const generic = type === 'application/octet-stream';
  if ((generic || type === 'application/pdf') && validAttachmentBytes('application/pdf',content)) return '.pdf';
  const format = (generic || type === 'image/png') && validAttachmentBytes('image/png',content) ? 'png'
    : (generic || type === 'image/jpeg') && validAttachmentBytes('image/jpeg',content) ? 'jpeg' : '';
  if (!format) return '';
  try {
    const image = sharp(content, { limitInputPixels: maxImagePixels, failOn: 'warning' });
    const info = await image.metadata();
    if (info.format !== format || (info.pages || 1) > 1) return '';
    await image.resize(1,1,{fit:'fill'}).raw().toBuffer();
    return format === 'jpeg' ? '.jpg' : '.png';
  } catch {
    return '';
  }
}
