import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { ResourceGraph, ResourceNode } from '@orrery/shared';
import { Security, WafPolicyDialog } from './Security';
import { useStore } from '../model/store';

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
  assert.match(body,/일부 수집에 실패/);
  assert.match(body,/활성 CloudFront 배포에 Web ACL이 없습니다/);
  assert.match(body,/edge-demo/);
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
