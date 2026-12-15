import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ResourceGraph, ResourceNode } from '@orrery/shared';
import { Security, WafPolicyDialog } from './Security';
import { PathMap } from '../canvas/PathMap';
import { useStore } from '../model/store';
import { setLanguage } from '../i18n';
import { securityRows } from '../model/security';
import { SecurityEvidence } from '../components/SecurityEvidence';

const acl: ResourceNode = {
  id:'waf-acl:demo', type:'waf-acl', category:'security', region:'global', status:'unknown', name:'edge-demo', nativeId:'demo',
  props:{'범위':'CLOUDFRONT','기본 동작':'ALLOW','규칙 수':1},
  wafRules:[{name:'demo-rule',priority:0,condition:'AWS · demo-group',action:'GROUP',overrides:[{name:'example',action:'COUNT'}]}]
};
const graph: ResourceGraph = {
  source:'test',account:'000000000000',region:'ap-northeast-2',collectedAt:'2026-12-15T00:00:00Z',
  nodes:[acl,{id:'cdn',type:'cloudfront',name:'shop.example.com',nativeId:'cdn',category:'network',
    status:'healthy',region:'global',props:{활성화:true,WAF:false}}],
  edges:[],reports:[{collector:'waf',ok:false,nodes:0,edges:0,durationMs:10}]
};

test('security separates WAF associations and policy inventory, showing partial collection and evidence',()=>{
  const body = renderToStaticMarkup(createElement(Security,{graph,openPolicy:()=>{}}));
  assert.match(body,/WAF 연결</);
  assert.match(body,/WAF 정책</);
  assert.match(body,/적용 누락 후보 1/);
  assert.match(body,/sec-state gap"><svg/);
  assert.match(body,/일부 수집에 실패/);
  assert.match(body,/활성 CloudFront 배포에 Web ACL이 없습니다/);
  assert.match(body,/edge-demo/);
});

test('IAM trust evidence counts principals and exposes the complete searchable list in both languages', () => {
  const trustPrincipals = ['arn:aws:iam::111111111111:role/path/reader', 'arn:aws:iam::222222222222:role/path/reader', 'lambda.amazonaws.com', 'arn:aws:iam::333333333333:root'];
  const role: ResourceNode = { ...acl, type: 'iam-role', id: 'iam-role:demo', props: {}, trustPrincipals };
  const row = () => securityRows({ ...graph, nodes: [role] })[0];
  const render = () => renderToStaticMarkup(createElement(SecurityEvidence, { row: row() }));
  assert.deepEqual(row().details, trustPrincipals);
  assert.equal(row().state, 'observed');
  const html = render();
  assert.match(html, /총 4개/);
  assert.match(html, /<details[^>]*><summary>.*2개 더 보기/);
  assert.ok(html.indexOf(trustPrincipals[0]) < html.indexOf('<details'));
  assert.ok(html.indexOf(trustPrincipals[3]) > html.indexOf('<details'));
  try {
    setLanguage('en');
    const english = render();
    assert.match(english, /4 total/);
    assert.match(english, /Show 2 more/);
    assert.ok(trustPrincipals.every(p => english.includes(p)));
    assert.doesNotMatch(english, /[가-힣]/);
    role.trustPrincipals = trustPrincipals.slice(0, 1);
    assert.doesNotMatch(render(), /<details/);
  } finally { setLanguage('ko'); }
});

test('legacy trust evidence is flagged as an incomplete summary even if the cut-off mark is missing', () => {
  const role: ResourceNode = { ...acl, type: 'iam-role', id: 'iam-role:demo', props: { '신뢰 주체': 'role/reader' } };
  const row = () => securityRows({ ...graph, nodes: [role] })[0];
  assert.equal(row().state, 'unknown');
  assert.match(row().reason, /신뢰 정책.*다시 수집/);
  assert.deepEqual(row().details, ['role/reader']);
  role.props['신뢰 주체'] = 'role/reader, role/long…';
  try {
    setLanguage('en');
    assert.match(row().reason, /Rediscover/);
    assert.doesNotMatch(row().reason, /[가-힣]|total/);
  } finally { setLanguage('ko'); }
});

test('security shows the deployed stage as an external link, separately from the map button', () => {
  const rest: ResourceNode = {id:'api:demo',nativeId:'demo',name:'Demo',region:graph.region,type:'api-gateway',
    category:'network',status:'healthy',props:{유형:'REST','엔드포인트 유형':'EDGE',엔드포인트:'demo.execute-api.ap-northeast-2.amazonaws.com'},wafStages:[{name:'prod'}]};
  const render = () => renderToStaticMarkup(createElement(Security,{graph:{...graph,nodes:[rest]},openPolicy:()=>{}}));
  const body = render();
  assert.match(body, /href="https:\/\/demo\.execute-api\.ap-northeast-2\.amazonaws\.com\/prod"/);
  assert.match(body, /target="_blank" rel="noopener noreferrer"/);
  assert.match(body, /403/);
  assert.match(body, /title="지도에서 보기"/);
  rest.props['기본 엔드포인트 사용']=false;
  assert.doesNotMatch(render(), /href=/);
  assert.match(render(), /기본 엔드포인트가 꺼져 있습니다/);
});

test('policy dialog distinguishes rule overrides, an empty ACL and unavailable details',()=>{
  const render = (wafRules:ResourceNode['wafRules'])=>renderToStaticMarkup(createElement(WafPolicyDialog,{graph,acl:{...acl,wafRules},close:()=>{}}));
  const body = render(acl.wafRules);
  assert.match(body,/demo-rule/);
  assert.match(body,/example → COUNT/);
  assert.match(body,/그룹 규칙 따름/);
  assert.match(render([]),/등록된 규칙이 없습니다/);
  assert.match(render(undefined),/규칙 상세를 확인하지 못했습니다/);
});

test('the security map shortcut opens a pannable viewport in both path projections', () => {
  const previous = useStore.getState();
  // Server rendering reads the initial snapshot instead of the live store.
  const initial = useStore.getInitialState();
  const snapshot = { graph: initial.graph, selectedId: initial.selectedId, locateRequest: initial.locateRequest };
  try {
    for (const mode of ['path', 'space'] as const) {
      useStore.setState({ graph, view: 'security', mapMode: mode });
      useStore.getState().locate('cdn');
      const state = useStore.getState();
      assert.equal(state.view, 'topology');
      assert.equal(state.selectedId, 'cdn');
      assert.equal(state.mapMode, mode);
      assert.equal(state.locateRequest?.id, 'cdn');
      Object.assign(initial, { graph, selectedId: state.selectedId, locateRequest: state.locateRequest });
      const body = renderToStaticMarkup(createElement(PathMap, { space: mode === 'space', modes: null, openPolicy: () => {} }));
      assert.match(body, /react-flow__pane[^"]*draggable/);
      assert.match(body, /title="화면에 맞추기"/);
      assert.match(body, /시작점으로 돌아가기/);
      assert.match(body, /전체 맞춤/);
    }
  } finally {
    Object.assign(initial, snapshot);
    useStore.setState(previous, true);
  }
});

test('topology starts in path mode and changing the projection retains the selection',()=>{
  const {setMapMode,select} = useStore.getState();
  assert.equal(useStore.getState().mapMode,'path');
  select('cdn');
  for (const mode of ['space','full','path'] as const) {
    setMapMode(mode);
    assert.equal(useStore.getState().mapMode,mode);
    assert.equal(useStore.getState().selectedId,'cdn');
  }
  select(undefined);
});

test('the security table explains unencrypted disks before showing their identifying details', () => {
  const instance: ResourceNode = {
    id:'demo', nativeId:'i-demo', name:'demo-app', type:'ec2-instance', category:'compute',
    region:graph.region, status:'healthy', props:{볼륨:'demo','연결 EBS 암호화':false,'미암호화 EBS':'vol-demo'},
    unencryptedVolumes:[{id:'vol-demo',name:'demo-data',sizeGiB:64,device:'/dev/sdf'}],
  };
  const body = renderToStaticMarkup(createElement(Security,{graph:{...graph,nodes:[instance]},openPolicy:()=>{}}));
  assert.match(body,/이 EC2에 연결된 디스크\(EBS\) 1개가 암호화되지 않았습니다\.<small>demo-data · 64 GiB · \/dev\/sdf · vol-demo<\/small>/);
});

test('security counts all checks but bounds rendered rows in each list', () => {
  const nodes = Array.from({length:120},(_,i):ResourceNode=>({...graph.nodes[1],id:'cdn-'+i,name:'entry-'+i}));
  const html = renderToStaticMarkup(createElement(Security,{graph:{...graph,nodes},openPolicy:()=>{}}));
  assert.match(html,/적용 누락 후보 120/);
  assert.equal(html.match(/class="sec-resource"/g)?.length,25);
  assert.equal(html.match(/class="sec-check"/g)?.length,10);
  assert.equal(html.match(/class="sec-link"/g)?.length,10);
  assert.match(html,/1–25 \/ 120/);
});
