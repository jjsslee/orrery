import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createElement} from 'react';
import {renderToStaticMarkup} from 'react-dom/server';
import type {CleanupHistory,ResourceGraph} from '@orrery/shared';
import {CleanupWorkspace,CleanupHistoryPanel} from './Cleanup';
const scope={source:'profile:test',account:'000000000000',region:'us-east-1'};
const graph:ResourceGraph={...scope,collectedAt:'2026-10-27T00:00:00Z',nodes:[{id:'v',nativeId:'vol-test',name:'archive-volume',type:'ebs-volume',category:'storage',region:scope.region,status:'inactive',props:{}}],edges:[],reports:[],cleanup:{schemaVersion:1,scope,observedAt:'2026-10-27T00:00:00Z',findings:[{id:'f',resourceId:'v',ruleId:'detached-ebs',reviewClass:'connections',observedAt:'2026-10-27T00:00:00Z',fact:{resourceId:'v',ruleId:'detached-ebs',state:'available',attachments:0,sizeGiB:100}}],coverage:[]}};
test('list and selected detail require explicit historical analysis and do not equate current state with cleanup eligibility',()=>{
 const html=renderToStaticMarkup(createElement(CleanupWorkspace,{graph,generation:0}));
 assert.match(html,/archive-volume/);assert.match(html,/aria-label="점검 자원 목록"/);assert.match(html,/aria-controls="cleanup-detail"/);assert.equal((html.match(/<article/g)??[]).length,1);assert.match(html,/이력 분석 전/);assert.match(html,/최근 30일/);assert.match(html,/최대 90일/);assert.match(html,/100 GiB/);assert.doesNotMatch(html,/보관 제외|사유 입력|localStorage/);
});
test('legacy snapshots and query failures remain distinct from zero eligible resources',()=>{
 const legacy=renderToStaticMarkup(createElement(CleanupWorkspace,{graph:{...graph,cleanup:undefined},generation:0}));assert.match(legacy,/점검 근거가 없거나/);
 const partial=renderToStaticMarkup(createElement(CleanupWorkspace,{graph:{...graph,cleanup:{...graph.cleanup!,findings:[],coverage:[{ruleId:'detached-ebs',state:'error',api:'DescribeVolumes',attemptedAt:graph.collectedAt}]}},generation:0}));assert.match(partial,/점검 불가/);assert.match(partial,/목록 전체/);
});
test('a legacy stopped finding with a newer running status cannot be analyzed as stopped',()=>{
 const stale:ResourceGraph={...graph,nodes:[...graph.nodes,{id:'i-demo',nativeId:'i-demo',name:'restarted-instance',type:'ec2-instance',category:'compute',region:scope.region,status:'healthy',statusLabel:'running',props:{상태:'stopped'}}],cleanup:{...graph.cleanup!,findings:[...graph.cleanup!.findings,{id:'old',resourceId:'i-demo',ruleId:'stopped-ec2',reviewClass:'inactive',observedAt:graph.collectedAt,fact:{ruleId:'stopped-ec2',resourceId:'i-demo',state:'stopped'}}]}};
 const html=renderToStaticMarkup(createElement(CleanupWorkspace,{graph:stale,generation:0}));
 assert.match(html,/archive-volume/);
 assert.match(html,/상태가 달라져/);
 assert.match(html,/목록 이력 조회·30일 분석 \(1개\)/);
 assert.doesNotMatch(html,/restarted-instance/);
});
test('selected resource exposes collected tags without inferring an owner or creator',()=>{
 const tagged={...graph,nodes:[{...graph.nodes[0],tags:{Owner:'example-team',Name:'archive <test>','aws:cloudformation:stack-name':'example-stack'}}]};
 const html=renderToStaticMarkup(createElement(CleanupWorkspace,{graph:tagged,generation:0}));
 assert.match(html,/태그/);assert.match(html,/example-team/);assert.match(html,/archive &lt;test&gt;/);assert.match(html,/aws:cloudformation:stack-name/);
 const unknown=renderToStaticMarkup(createElement(CleanupWorkspace,{graph,generation:0}));assert.match(unknown,/수집된 태그 정보가 없습니다/);
});

test('latest history separates metadata, activity and state and labels incomplete evidence',()=>{
 const stop={id:'stop',name:'StopInstances',effect:'idle' as const,time:'2026-09-12T00:00:00Z'};
 const start={id:'start',name:'StartInstances',effect:'active' as const,time:'2026-09-10T00:00:00Z'};
 const tag={id:'tag',name:'CreateTags',effect:'metadata' as const,time:'2026-10-20T00:00:00Z',actor:{type:'AssumedRole',label:'example-deploy-role'}};
 const h:CleanupHistory={scope,findingId:'f',graphCollectedAt:graph.collectedAt,analyzedAt:graph.collectedAt,start:'2026-09-27T00:00:00Z',end:graph.collectedAt,lookbackStart:'2026-07-29T00:00:00Z',region:scope.region,pages:1,coverage:'complete',events:[start,tag,stop],duration:{basis:'event',since:stop.time,seconds:45*86400},verdict:'review',messages:[]};
 const html=renderToStaticMarkup(createElement(CleanupHistoryPanel,{history:h}));
 assert.match(html,/마지막 관리 변경/);assert.match(html,/마지막 사용 관련 변경/);assert.match(html,/현재 상태로 변경한 기록/);assert.match(html,/example-deploy-role/);assert.match(html,/조회된 전체 이력 \(3개\)/);
 const list=html.slice(html.indexOf('<ul>'));assert.ok(list.indexOf('CreateTags')<list.indexOf('StopInstances'));assert.ok(list.indexOf('StopInstances')<list.indexOf('StartInstances'));
 const partial=renderToStaticMarkup(createElement(CleanupHistoryPanel,{history:{...h,coverage:'partial',duration:{basis:'unknown'}}}));assert.match(partial,/조회된 범위의 최신 기록/);assert.match(partial,/전체 범위의 마지막 기록을 확정할 수 없습니다/);
 const empty=renderToStaticMarkup(createElement(CleanupHistoryPanel,{history:{...h,events:[],duration:{basis:'unknown'}}}));assert.match(empty,/최근 90일 내 해당 이력 확인 안 됨/);
});

test('English cleanup keeps resource/tag text and distinguishes absent state history',async()=>{
 const {setLanguage}=await import('../i18n');
 setLanguage('en');
 try{
  const tagged={...graph,nodes:[{...graph.nodes[0],name:'정상',tags:{상태:'정상'},props:{설명:'정상'}}]};
  const html=renderToStaticMarkup(createElement(CleanupWorkspace,{graph:tagged,generation:0}));
  assert.match(html,/<h2>정상<\/h2>/);assert.match(html,/<dt>상태<\/dt><dd>정상<\/dd>/);
  assert.match(html,/<dt>Description<\/dt><dd>정상<\/dd>/);
  assert.match(html,/Detached EBS|Unattached EBS/i);
  const history:CleanupHistory={scope,findingId:'f',graphCollectedAt:graph.collectedAt,analyzedAt:graph.collectedAt,start:'2026-09-27T00:00:00Z',end:graph.collectedAt,lookbackStart:'2026-07-29T00:00:00Z',region:scope.region,pages:1,coverage:'complete',events:[],duration:{basis:'unknown'},verdict:'insufficient',messages:[]};
  const empty=renderToStaticMarkup(createElement(CleanupHistoryPanel,{history}));
  assert.match(empty,/Cannot establish when the current state began/);
  assert.doesNotMatch(empty,/[가-힣]/);
 }finally{setLanguage('ko')}
});
