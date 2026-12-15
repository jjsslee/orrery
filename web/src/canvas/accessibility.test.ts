import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const css = (name: string) => readFileSync(new URL(`../styles/${name}.css`, import.meta.url), 'utf8');
const luminance = (hex: string) => hex.slice(1).match(/../g)!.reduce((value, part, i) => {
  const channel = parseInt(part, 16) / 255;
  return value + [0.2126,0.7152,0.0722][i] * (channel <= 0.04045 ? channel/12.92 : ((channel+0.055)/1.055)**2.4);
}, 0);

test('map credit and review text contrast stays above 4.5 on both themes', () => {
  const themes = css('tokens').split(":root[data-theme='light']");
  const credit = css('app').match(/\.react-flow__attribution a\s*\{[^}]*color:\s*var\((--[\w-]+)\)/)![1];
  const review = css('security').match(/\.security-view \.review\s*\{\s*--tone:\s*var\((--[\w-]+)\)/)![1];
  for (const theme of themes) {
    const value = (key:string) => luminance(theme.match(new RegExp(key + ':\\s*(#[\\da-f]{6})','i'))![1]);
    for (const [text,bg] of [[credit,'--panel'],[review,'--panel'],[review,'--panel-2']]) {
      const a = value(text), b = value(bg);
      assert.ok((Math.max(a,b)+.05)/(Math.min(a,b)+.05) >= 4.5, text + ' on ' + bg);
    }
  }
});

test('Enter and Space activate a map node once and leave navigation keys alone', async () => {
  const { activateFlowNode } = await import('./nodeKeyboard');
  const clicks:string[] = [], prevented:string[] = [];
  for (const key of ['Enter',' ','Tab','Escape','ArrowLeft']) {
    for (const repeat of [false,true]) {
      const event = { key, repeat, preventDefault:()=>prevented.push(key), stopPropagation:()=>{} };
      activateFlowNode(event, { matches:()=>true, click:()=>clicks.push(key) });
      activateFlowNode(event, { matches:()=>false, click:()=>clicks.push('unrelated') });
    }
  }
  assert.deepEqual(clicks,['Enter',' ']);
  assert.deepEqual(prevented,['Enter','Enter',' ',' ']);
});
