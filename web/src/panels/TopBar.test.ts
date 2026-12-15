import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useStore } from '../model/store';
import { TopBar } from './TopBar';

test('navigation exposes topology, types, monitoring, pipelines, security and cleanup', () => {
  const html = renderToStaticMarkup(createElement(TopBar));
  const tabs = [...html.matchAll(/role="tab"[^>]*>(.*?)<\/button>/g)].map((m) => m[1]);
  assert.deepEqual(tabs, ['토폴로지', '유형별', '모니터링', 'CodePipeline', '보안', '정리 후보']);
});

test('the current view tour becomes available after setup, without requiring a graph for monitoring or pipelines', () => {
  const initial = useStore.getInitialState(), previous = {...initial};
  const tour = () => renderToStaticMarkup(createElement(TopBar)).includes('aria-label="사용법"');
  try {
    assert.equal(tour(), false);
    Object.assign(initial, {setup:'done',profile:'demo',region:'ap-northeast-2',view:'security'});
    assert.equal(tour(), false);
    initial.view = 'monitoring';
    assert.equal(tour(), true);
    initial.view = 'pipelines';
    assert.equal(tour(), false);
    initial.identity = {account:'000000000000',arn:'demo'};
    assert.equal(tour(), true);
    initial.graph = { ...initial.identity, source:'demo', region:initial.region, collectedAt:'2026-12-15T00:00:00Z', nodes:[], edges:[], reports:[] };
    for (const view of ['topology','types','security','cleanup'] as const) {
      initial.view = view;
      assert.equal(tour(), true);
    }
    initial.loading = {...initial.loading,active:true};
    assert.equal(tour(), false);
    initial.loading = {...initial.loading,active:false,error:'demo'};
    assert.equal(tour(), false);
  } finally { Object.assign(initial, {graph:undefined,identity:undefined}, previous); }
});
