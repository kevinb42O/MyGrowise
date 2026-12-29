import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync } from 'node:fs';

const scene = readFileSync(new URL('../src/scripts/homeExperience.js', import.meta.url), 'utf8');
const markup = readFileSync(new URL('../src/components/astro/HomeExperience.astro', import.meta.url), 'utf8');

test('the opening follows native scroll in either direction and never captures input', () => {
  assert.doesNotMatch(scene, /addEventListener\(['"](?:wheel|touchmove|keydown)['"]/);
  const position = scene.slice(scene.indexOf('  const heroPosition='), scene.indexOf('  const position=enabled?'));
  const progress = new vm.Script(position + '\nheroPosition;');
  for (const [scrollY, expected] of [[100,0],[400,.3],[1300,1.2],[600,.5],[100,0]]) {
    assert.equal(progress.runInNewContext({ scrollY, heroEnabled:true, journeyOrigin:()=>100, stageSize:1000 }),expected);
  }
  assert.equal(progress.runInNewContext({ heroEnabled:false }),0);
});

test('skip still lands after the opening and focuses the first action', () => {
  const block = scene.slice(scene.indexOf(' heroSkip.addEventListener'), scene.indexOf(' portalImage.addEventListener'));
  let click, position, focus;
  vm.runInNewContext(block, {
    heroSkip: { addEventListener(name,fn){assert.equal(name,'click');click=fn;} },
    heroCopy: { querySelector(selector){return {focus(){focus=selector}};} },
    scrollTo: ({top}) => position=top,
    journeyOrigin: () => 100, portalTravel: () => 840,
    schedule(){}, requestAnimationFrame: fn=>fn(),
  });
  click();
  assert.equal(position,940);
  assert.equal(focus,'.actions a');
});

test('both routes precede the featured profile and only available modules get a showcase', () => {
  const sections=['herkenning','routes','inzicht'].map(id=>markup.indexOf('id="'+id+'"'));
  assert.ok(sections[0]>0 && sections[0]<sections[1] && sections[1]<sections[2]);
  assert.match(markup,/moduleProducts\.filter\(product => product\.availability === 'available'\)/);
  assert.match(markup,/!modules\.length && <a[^>]*href="\/modules"/);
});
