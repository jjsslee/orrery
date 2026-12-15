import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { MetricSeries, ResourceGraph, ResourceNode } from '@orrery/shared';
import { useStore } from '../model/store';
import { setLanguage } from '../i18n';
import { TopBar } from '../panels/TopBar';
import { TypeView } from './TypeView';

const fn: ResourceNode = { id:'fn', type:'lambda', category:'compute', name:'orders', nativeId:'orders', region:'r', status:'healthy',
  props:{}, tags:{Unique:'OnlyInTags'}, arn:'arn:aws:lambda:r:000000000000:function:OnlyInArn' };
const bucket: ResourceNode = { ...fn, id:'bucket', nativeId:'data', name:'data', type:'s3-bucket', category:'storage', tags:{}, arn:undefined };
const graph: ResourceGraph = { account:'000000000000', source:'test', region:'r', collectedAt:'2026-12-01T00:00:00Z',
  nodes:[fn,bucket], edges:[{id:'ref', source:'fn',target:'bucket',kind:'references'}], reports:[] };
const series: MetricSeries = { name:'Invocations',label:'호출 수',unit:'count',stat:'Sum',status:'empty',points:[],latest:null };
const metrics = { region:'r', collectedAt:graph.collectedAt, series:{fn:[series]},traffic:{} };
const initial = useStore.getInitialState();
const before = {...initial};
test.beforeEach(() => { Object.assign(initial,{graph}); });
test.afterEach(() => { setLanguage('ko'); Object.assign(initial, {graph:undefined,metrics:undefined,metricsError:undefined},before); });
const table = () => renderToStaticMarkup(createElement(TypeView));
const header = () => renderToStaticMarkup(createElement(TopBar));
test('type results include tag keys, tag values and separate ARNs, and count links between matching rows', () => {
  for (const q of [' onlyinTAGS ', 'Unique', 'onlyinarn']) {
    initial.query = q;
    const html = table();
    assert.match(html,/class="tv-name-text" title="orders"/);
    assert.doesNotMatch(html,/class="tv-name-text" title="data"/);
    assert.match(html,/tile-value">0<\/div><div class="tile-label">결과 내 관계/);
  }
});
test('type table identifies the primary metric and its window before and after lookup', () => {
  const html = table();
  assert.match(html,/저장 용량 · 3일/);
  assert.match(html,/호출 수 · 3시간/);
  assert.match(html,/미조회/);
  initial.metrics = metrics;
  assert.match(table(),/데이터 없음/);
  initial.metrics = {...metrics,series:{fn:[{...series,name:'Errors',label:'오류'},{...series,status:'error'}]}};
  assert.match(table(),/조회 오류/);
  initial.metrics = {...metrics,series:{fn:[{...series,status:'partial',latest:0,points:[{t:0,v:0}]}]}};
  assert.match(table(),/부분 결과/);
  setLanguage('en');
  assert.doesNotMatch(table(), /[가-힣]/);
});
test('all-metrics notice covers hidden resources and explains cost, API errors and partial results without selection', () => {
  initial.query = 'no-match';
  initial.hiddenTypes = new Set(['lambda']);
  assert.match(header(), /자원 2개 · 지표 5개/);
  assert.match(header(), /필터 미적용/);
  initial.metricsError = '403 AccessDenied';
  assert.match(header(), /403 AccessDenied/);
  initial.metricsError = undefined;
  initial.metrics = {...metrics,series:{fn:[series,{...series,status:'error',awsStatus:'Forbidden'}]}};
  assert.match(header(), /부분 실패/);
  assert.match(header(), /Forbidden/);
  initial.metrics = {...metrics,series:{fn:[{...series,status:'error',messages:['Denied']}]}};
  assert.match(header(), /조회 실패/);
  setLanguage('en');
  assert.match(header(), /Query failed · Denied/);
  assert.doesNotMatch(header().split('class="graph-metrics"')[1], /[가-힣]/);
});
