import {spawn} from 'node:child_process';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createServer} from 'node:net';
import assert from 'node:assert/strict';
import {coverRailCalibration} from '../scripts/lib/fien-cover-rail-rig.mjs';

const profile=await mkdtemp(path.join(tmpdir(),'fien-rail-browser-'));
const portProbe=createServer();
await new Promise(resolve=>portProbe.listen(0,'127.0.0.1',resolve));
const debugPort=portProbe.address().port;
await new Promise(resolve=>portProbe.close(resolve));
const browser=spawn('/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',['--headless','--disable-gpu','--no-first-run',`--user-data-dir=${profile}`,`--remote-debugging-port=${debugPort}`,'about:blank'],{stdio:'ignore'});
let ws;
try{
  let version;
  for(let i=0;i<100;i++){
    try{version=await fetch(`http://127.0.0.1:${debugPort}/json/version`).then(r=>r.json());break;}catch{await new Promise(r=>setTimeout(r,100));}
  }
  assert.ok(version,'Chrome debugging endpoint ready');
  const target=await fetch(`http://127.0.0.1:${debugPort}/json/new?about:blank`,{method:'PUT'}).then(r=>r.json());
  ws=new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{ws.addEventListener('open',resolve,{once:true});ws.addEventListener('error',reject,{once:true});});
  let id=0;const pending=new Map(),errors=[];
  ws.addEventListener('message',({data})=>{const m=JSON.parse(data);if(m.method==='Runtime.exceptionThrown')errors.push(m.params.exceptionDetails.text);if(m.id){const p=pending.get(m.id);pending.delete(m.id);if(m.error)p.reject(new Error(JSON.stringify(m.error)));else p.resolve(m.result);}});
  const send=(method,params={})=>new Promise((resolve,reject)=>{const n=++id;pending.set(n,{resolve,reject});ws.send(JSON.stringify({id:n,method,params}));});
  const evaluate=async(expression)=>{const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true});if(r.exceptionDetails)throw new Error(JSON.stringify(r.exceptionDetails));return r.result.value;};
  await send('Runtime.enable');await send('Page.enable');
  await send('Emulation.setDeviceMetricsOverride',{width:1600,height:1400,deviceScaleFactor:1,mobile:false});
  await send('Page.navigate',{url:process.env.FIEN_LAYER_PREVIEW_URL||'http://127.0.0.1:4179/output/fien-cover-layers/preview.html'});
  for(let i=0;i<100;i++){
    if(await evaluate(`document.readyState==='complete'&&typeof setTravel==='function'`))break;
    await new Promise(r=>setTimeout(r,100));
  }
  const result=await evaluate(`(()=>{
    const cars=${JSON.stringify(coverRailCalibration.cars)};
    let maxError=0;
    const point=(matrix,x,y)=>new DOMPoint(x,y).matrixTransform(matrix);
    for(let frame=0;frame<=140;frame++){
      const slider=document.getElementById('travel');slider.value=-35+frame*.5;slider.dispatchEvent(new Event('input'));
      for(const car of cars){
        const layer=layerData.find(l=>l.id===car.id),image=document.querySelector('[data-layer="'+car.id+'"] image');
        car.wheels.forEach((wheel,i)=>{
          const a=point(image.getScreenCTM(),wheel[0]/layer.sourceSize[0]*layer.placement.width,wheel[1]/layer.sourceSize[1]*layer.placement.height);
          const circle=document.querySelector('[data-contact-car="'+car.id+'"][data-wheel="'+i+'"]');
          const b=point(circle.getScreenCTM(),Number(circle.getAttribute('cx')),Number(circle.getAttribute('cy')));
          maxError=Math.max(maxError,Math.hypot(a.x-b.x,a.y-b.y));
        });
      }
    }
    document.getElementById('reset').click();
    return {maxError,travel:Number(document.getElementById('travel').value),layers:layerData.length};
  })()`);
  assert.ok(result.maxError<.001,`Browser wheel contact error: ${result.maxError}`);
  assert.equal(result.travel,0);assert.equal(result.layers,13);
  for(const value of [-35,0,35]){
    await evaluate(`setTravel(${value});document.getElementById('show-contacts').checked=true;document.getElementById('show-contacts').dispatchEvent(new Event('change'))`);
    await new Promise(r=>setTimeout(r,100));
    const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
    await writeFile(`output/fien-cover-layers/qa/rail-${value}.png`,Buffer.from(shot.data,'base64'));
  }
  await evaluate(`document.getElementById('reset').click();document.getElementById('ride').click()`);
  await new Promise(r=>setTimeout(r,4700));
  assert.equal(await evaluate(`Number(document.getElementById('travel').value)`),-35,'ride button reaches endpoint');
  await evaluate(`document.getElementById('reset').click();document.getElementById('show-contacts').checked=false;document.getElementById('show-contacts').dispatchEvent(new Event('change'))`);
  const shot=await send('Page.captureScreenshot',{format:'png',captureBeyondViewport:true});
  await writeFile('output/fien-cover-layers/browser-preview.png',Buffer.from(shot.data,'base64'));
  assert.deepEqual(errors,[]);
  await writeFile('output/fien-cover-layers/qa/browser-check.json',JSON.stringify(result,null,2)+'\n');
  console.log('Browsercontrole geslaagd:',JSON.stringify(result));
}finally{
  ws?.close();
  if(browser.exitCode===null){const exited=new Promise(r=>browser.once('exit',r));browser.kill('SIGTERM');await exited;}
  await rm(profile,{recursive:true,force:true});
}
