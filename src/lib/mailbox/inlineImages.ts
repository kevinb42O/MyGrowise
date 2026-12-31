export const maxImagePixels = 20_000_000;
export const unreadableImage = 'De afbeelding kan niet worden geopend. Kies een andere JPG of PNG.';

// Only these identifiers can cross the boundary between the editor and MIME.
// The attachment bytes travel separately, in order of appearance in the HTML.
export const isImageCid = (value:string) =>
  /^mg-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}@mygrowise\.be$/.test(value);

export function imageCids(html:string) {
  const cids = new Set<string>();
  for (const [,value] of html.matchAll(/<img src="cid:([^"]+)"/g)) {
    if (isImageCid(value)) cids.add(value);
  }
  return [...cids];
}
