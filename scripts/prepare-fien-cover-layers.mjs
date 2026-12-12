import fs from 'node:fs/promises';
import path from 'node:path';
import sharp from 'sharp';
import { coverRailCalibration, createCoverRailRig, carForLayer } from './lib/fien-cover-rail-rig.mjs';

// Local asset preparation and visual QA only. Does not change the live reader.
const root = path.resolve('public/images/books/animation/cover-v1');
const output = path.resolve('output/fien-cover-layers');
await fs.mkdir(output, { recursive: true });
const scene = { width: 1492, height: 1054 };
const definitions = [
  ['background-clean', 'Landschap met vaste rails', 0, 0, 1492, 1054],
  ['car-04-tail-clean', 'Achterste gesloten voertuig', 815, 260, 780, 520],
  ['car-03-fien-empty', 'Fiens lege karretje', 704, 560, 478, 420],
  ['fien-torso-seated', 'Fiens romp, benen en rustende arm', 720, 455, 470, 429],
  ['fien-head-hair', 'Hoofd en haar', 748, 455, 306, 279],
  ['fien-wave-forearm-hand', 'Onderarm met zwaaiende hand', 720, 455, 470, 429],
  ['fien-wave-upper-arm', 'Bovenarm met mouw en manchet', 720, 455, 470, 429],
  ['car-03-front-overlay', 'Voorwand voor overlap met Fien', 704, 560, 478, 420],
  ['car-02-empty', 'Leeg middenkarretje', 326, 624, 508, 407],
  ['car-01-nose', 'Voorste platform', 150, 785, 280, 198],
  ['prop-jar-v2', 'Glazen pot met kurk', 180, 650, 220, 235],
  ['title-splashes', 'Titel met verfspatten', 0, 0, 1054, 527],
  ['foreground-magic-streaks', 'Gouden strepen en verfspatten', 0, 0, 1492, 1054],
];
const rig = createCoverRailRig(coverRailCalibration);
const restingPose = rig.pose(0);
const layers = [];
for (const [id, label, x, y, width, height] of definitions) {
  const file = path.join(root, `${id}.png`);
  try { await fs.access(file); } catch { console.warn(`Nog niet beschikbaar: ${id}`); continue; }
  const { data, info } = await sharp(file).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  let minX = info.width, minY = info.height, maxX = -1, maxY = -1, transparent = 0;
  for (let py = 0; py < info.height; py++) {
    for (let px = 0; px < info.width; px++) {
      const alpha = data[(py * info.width + px) * 4 + 3];
      if (!alpha) transparent++;
      if (alpha > 32) { minX = Math.min(minX, px); minY = Math.min(minY, py); maxX = Math.max(maxX, px); maxY = Math.max(maxY, py); }
    }
  }
  if (id !== 'background-clean' && !transparent) throw new Error(`${id}: transparantie ontbreekt`);
  // Encoding only; keep full-resolution PNG masters and their alpha intact.
  const webpFile = path.join(root, `${id}.webp`);
  const sourceStat = await fs.stat(file);
  const webpStat = await fs.stat(webpFile).catch(() => null);
  if (!webpStat || webpStat.mtimeMs < sourceStat.mtimeMs) {
    await sharp(file).webp({ quality: 92, alphaQuality: 100, effort: 6 }).toFile(webpFile);
  }
  // Shorten the reconstructed arm segments along their length while preserving
  // their thickness. These are rig transforms; the PNG masters remain untouched.
  const transforms = {
    'fien-wave-upper-arm': [0.596, 0.197, 0.197, 0.904, 106.2, -51.8],
    'fien-wave-forearm-hand': [0.908, 0.138, 0.138, 0.792, 23.9, -35.8],
  };
  const car = carForLayer(id);
  let sceneTransform = car ? restingPose.cars[car].sceneTransform : [1,0,0,1,0,0];
  if (id === 'prop-jar-v2') sceneTransform = rig.multiply(restingPose.jarMatrix, [info.width/width,0,0,info.height/height,-x*info.width/width,-y*info.height/height]);
  layers.push({ car, sceneTransform, id, label, png: `${id}.png`, webp: `${id}.webp`, sourceSize: [info.width, info.height], alphaBounds: [minX, minY, maxX, maxY], fullyTransparentFraction: transparent / (info.width * info.height), placement: { x, y, width, height }, ...(transforms[id] ? { restTransform: transforms[id] } : {}) });
}
const manifest = {
  version: 2, status: 'wheel-contact-constrained-composition', scene,
  railRig: coverRailCalibration,
  source: '/images/books/jij-fien-omslag.webp',
  generator: 'built-in image_gen',
  notes: ['Gereconstrueerde lagen, geen pixelidentieke uitsneden.', 'Wielcontacten volgen de ingetekende rail binnen de gevalideerde korte rit van -35 tot +35 pixels.', 'PNG is het masterbestand; WebP is de compacte afgeleide.', 'Rails zitten in de vaste achtergrond. Wielen zitten nog in de voertuigen.', 'Lange ritten met veranderend perspectief vereisen extra aanzichten.'],
  puppetPivots: { coordinateSpace: 'fien-complete.png pixels (1313 × 1198)', shoulder: [700, 585], elbow: [957, 457], neck: [639, 509], note: 'Startpunten voor rigging; bij grotere rotaties visueel opnieuw controleren.' },
  layers,
};
await fs.writeFile(path.join(root, 'layers.json'), JSON.stringify(manifest, null, 2) + '\n');
function svgLayer(layer, src) {
  const {x,y,width,height}=layer.placement;
  const pivot = layer.id === 'fien-wave-forearm-hand' ? [1063,619] : [944,636];
  const worldPivot=rig.apply(layer.sceneTransform,pivot);
  const style=`--pivot-x:${worldPivot[0]/scene.width*100}%;--pivot-y:${worldPivot[1]/scene.height*100}%`;
  return `<svg data-layer="${layer.id}" data-car="${layer.car||''}" viewBox="0 0 ${scene.width} ${scene.height}" style="inset:0;width:100%;height:100%;${style}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g data-pose="" transform="matrix(${layer.sceneTransform.join(' ')})"><g transform="translate(${x} ${y})"><image width="${width}" height="${height}" href="${src}" ${layer.restTransform ? `transform="matrix(${layer.restTransform.join(' ')})"` : ''}/></g></g></svg>`;
}
function platformShadow(pose) {
  return `<svg data-shadow-layer="" viewBox="0 0 ${scene.width} ${scene.height}" style="inset:0;width:100%;height:100%" xmlns="http://www.w3.org/2000/svg" aria-hidden="true"><g data-platform-shadow="" transform="matrix(${pose.cars['car-01-nose'].matrix.join(' ')})"><ellipse cx="660" cy="555" rx="230" ry="45" transform="rotate(-8 660 555)" fill="#371c36" opacity=".24"/></g></svg>`;
}
let svgParts=[];
for(const layer of layers){
  if(layer.id==='prop-jar-v2')svgParts.push(platformShadow(restingPose));
  const data=await fs.readFile(path.join(root,layer.png));
  svgParts.push(svgLayer(layer,`data:image/png;base64,${data.toString('base64')}`));
}
const sceneSvg=`<svg width="${scene.width}" height="${scene.height}" xmlns="http://www.w3.org/2000/svg">${svgParts.join('')}</svg>`;
await sharp(Buffer.from(sceneSvg)).png().toFile(path.join(output,'composition-study.png'));
const cellW = 440, cellH = 350, columns = 3;
const tiles = [];
for (let i = 0; i < layers.length; i++) {
  const layer = layers[i], left = i % columns * cellW, top = Math.floor(i / columns) * cellH;
  const thumb = await sharp(path.join(root, layer.png)).resize(400, 290, { fit: 'contain', background: '#e7e3d9' }).flatten({ background: '#e7e3d9' }).png().toBuffer();
  tiles.push({ input: thumb, left: left + 20, top: top + 40 });
  const label = `<svg width="440" height="36"><text x="20" y="25" fill="#17392e" font-family="sans-serif" font-size="16">${i + 1}. ${layer.label}</text></svg>`;
  tiles.push({ input: Buffer.from(label), left, top });
}
await sharp({ create: { width: cellW * columns, height: cellH * Math.ceil(layers.length / columns), channels: 3, background: '#f7f4eb' } }).composite(tiles).png().toFile(path.join(output, 'layers-contact-sheet.png'));
const preview = `<!doctype html>
<html lang="nl"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>Fien — beeldlagen omslag</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#f3efe4;color:#193d31;font:16px/1.5 system-ui,sans-serif}header{padding:24px 28px;border-bottom:1px solid #c9cfbf}h1{font-size:24px;margin:0}p{margin:6px 0 0;max-width:78ch}main{display:grid;grid-template-columns:minmax(0,1fr) 300px;gap:24px;padding:24px}.stage{position:relative;aspect-ratio:1492/1054;overflow:hidden;background:#e7e3d9;align-self:start}.stage img,.stage svg{position:absolute;display:block;pointer-events:none}.original{inset:0;width:100%;height:100%;object-fit:fill;z-index:50}.stage:not(.compare) .original{display:none}aside{max-height:80vh;overflow:auto}button{font:inherit;color:inherit;background:#fffaf0;border:1px solid #a4b4a6;border-radius:8px;padding:9px 14px;cursor:pointer}button:focus-visible,a:focus-visible,input:focus-visible{outline:3px solid #b15615;outline-offset:3px}.buttons{display:flex;gap:10px;margin-bottom:18px;flex-wrap:wrap}label{display:flex;gap:8px;align-items:center;padding:9px 0;border-bottom:1px solid #d9ddcf}label a{margin-left:auto;color:inherit;font-size:13px}input{width:18px;height:18px;accent-color:#275c46}.wave [data-layer="fien-wave-forearm-hand"]{transform-origin:var(--pivot-x) var(--pivot-y);animation:wave 1.25s ease-in-out 4}.wave [data-layer="fien-head-hair"]{transform-origin:var(--pivot-x) var(--pivot-y);animation:nod 2.5s ease-in-out 2}@keyframes wave{0%,100%{transform:rotate(0deg)}25%{transform:rotate(-11deg)}75%{transform:rotate(8deg)}}@keyframes nod{0%,100%{transform:rotate(0deg)}50%{transform:rotate(1.5deg)}}small{display:block;margin-top:18px}@media(max-width:900px){main{grid-template-columns:1fr}aside{max-height:none}}@media(prefers-reduced-motion:reduce){.wave [data-layer]{animation:none}}
</style>
<header><h1>Fien — losse beeldlagen</h1><p>Gereconstrueerde omslag voor animatie. Deze proef toont de laagopbouw en een korte zwaai. De karretjes volgen nu acht vaste wielcontactpunten op de spoorlijn. De korte rijproef controleert die aansluiting; integratie in het e-book volgt apart.</p></header>
<main><div><div class="buttons"><button id="ride">Korte rijproef</button><button id="wave">Proefzwaai</button><button id="compare" aria-pressed="false">Vergelijk met origineel</button><button id="reset">Alle lagen tonen</button></div><label>Positie op de rail <input id="travel" type="range" min="-35" max="35" step=".1" value="0" style="width:220px"><output id="travel-value">0 px</output></label><label><input type="checkbox" id="show-contacts">Toon spoorlijn en wielcontactpunten</label><div class="stage" id="stage">
${layers.map(layer => `${layer.id==='prop-jar-v2'?platformShadow(restingPose):''}${svgLayer(layer,`../../public/images/books/animation/cover-v1/${layer.webp}`)}`).join('\n')}
<svg id="rail-debug" viewBox="0 0 1492 1054" style="inset:0;width:100%;height:100%;z-index:40;visibility:hidden" aria-hidden="true"><path d="${Array.from({length:Math.ceil(rig.length/3)},(_,i)=>`${i?'L':'M'}${rig.at(Math.min(rig.length,i*3)).join(' ')}`).join(' ')}" fill="none" stroke="#fff5a4" stroke-width="3"/>${coverRailCalibration.cars.map(car=>restingPose.cars[car.id].contacts.map((point,i)=>`<circle data-contact-car="${car.id}" data-wheel="${i}" cx="${point[0]}" cy="${point[1]}" r="5" fill="#fff5a4" stroke="#17392e" stroke-width="2"/>`).join('')).join('')}</svg>
<img class="original" src="../../public/images/books/jij-fien-omslag.webp" alt="Oorspronkelijke omslag"></div><small>De achtergrond, de verborgen stukken en de figuur zijn opnieuw ingevuld met ImageGen. Dit is geen pixelidentieke reconstructie. Controleer de gelijkenis met het origineel vóór gebruik.</small></div><aside aria-label="Beeldlagen">
${layers.map(layer => `<label><input type="checkbox" checked data-toggle="${layer.id}">${layer.label}<a href="../../public/images/books/animation/cover-v1/${layer.png}" target="_blank" rel="noopener">PNG</a></label>`).join('\n')}
</aside></main>
<script>
const stage=document.getElementById('stage');
const createCoverRailRig=${createCoverRailRig.toString()};
const calibration=${JSON.stringify(coverRailCalibration)};
const layerData=${JSON.stringify(layers)};
const railRig=createCoverRailRig(calibration);
let rideFrame=0;
function setTravel(value){
  const pose=railRig.pose(value);
  for(const layer of layerData){
    let matrix=layer.car?pose.cars[layer.car].sceneTransform:layer.sceneTransform;
    if(layer.id==='prop-jar-v2'){
      const p=layer.placement;
      matrix=railRig.multiply(pose.jarMatrix,[layer.sourceSize[0]/p.width,0,0,layer.sourceSize[1]/p.height,-p.x*layer.sourceSize[0]/p.width,-p.y*layer.sourceSize[1]/p.height]);
    }
    const svg=stage.querySelector('[data-layer="'+layer.id+'"]');
    svg.querySelector('[data-pose]').setAttribute('transform','matrix('+matrix.join(' ')+')');
    const pivot=railRig.apply(matrix,layer.id==='fien-wave-forearm-hand'?[1063,619]:[944,636]);
    svg.style.setProperty('--pivot-x',pivot[0]/1492*100+'%');svg.style.setProperty('--pivot-y',pivot[1]/1054*100+'%');
  }
  stage.querySelector('[data-platform-shadow]').setAttribute('transform','matrix('+pose.cars['car-01-nose'].matrix.join(' ')+')');
  stage.querySelectorAll('[data-contact-car]').forEach(circle=>{const p=pose.cars[circle.dataset.contactCar].contacts[Number(circle.dataset.wheel)];circle.setAttribute('cx',p[0]);circle.setAttribute('cy',p[1]);});
  document.getElementById('travel').value=value;
  document.getElementById('travel-value').textContent=value.toFixed(1)+' px';
}
document.getElementById('travel').addEventListener('input',event=>{cancelAnimationFrame(rideFrame);setTravel(Number(event.target.value))});
document.getElementById('show-contacts').addEventListener('change',event=>{document.getElementById('rail-debug').style.visibility=event.target.checked?'visible':'hidden'});
document.getElementById('ride').addEventListener('click',()=>{
  cancelAnimationFrame(rideFrame);stage.classList.remove('wave');
  const from=Number(document.getElementById('travel').value),to=from<=-34.9?35:-35,start=performance.now();
  const reduced=window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  function frame(now){const t=reduced?1:Math.min(1,(now-start)/4500),e=t*t*(3-2*t);setTravel(from+(to-from)*e);if(t<1)rideFrame=requestAnimationFrame(frame)}
  rideFrame=requestAnimationFrame(frame);
});
document.querySelectorAll('[data-toggle]').forEach(input=>input.addEventListener('change',()=>{stage.querySelector('[data-layer="'+input.dataset.toggle+'"]').style.visibility=input.checked?'visible':'hidden'}));
document.getElementById('compare').addEventListener('click',function(){this.setAttribute('aria-pressed',String(stage.classList.toggle('compare')))});
document.getElementById('reset').addEventListener('click',()=>{cancelAnimationFrame(rideFrame);setTravel(0);document.querySelectorAll('[data-toggle]').forEach(input=>{input.checked=true;input.dispatchEvent(new Event('change'))})});
document.getElementById('wave').addEventListener('click',()=>{stage.classList.remove('wave');void stage.offsetWidth;stage.classList.add('wave')});
</script></html>`;
await fs.writeFile(path.join(output, 'preview.html'), preview);
console.log(`${layers.length}/${definitions.length} lagen voorbereid; transparantie gecontroleerd; WebP, manifest en visuele proefbestanden gemaakt.`);
