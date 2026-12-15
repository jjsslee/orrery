import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { useStore, type AppState } from '../model/store';
import { createBoardPoll, Pipelines } from './Pipelines';
import { api } from '../api/client';

function render(patch: Partial<AppState>) {
  const app = useStore.getInitialState(), previous = { ...app };
  Object.assign(app, { setup: 'done', profile: 'fixture', region: 'ap-northeast-2' }, patch);
  try { return renderToStaticMarkup(createElement(Pipelines)); }
  finally { Object.assign(app, previous); }
}

test('CodePipeline offers setup and region selection before starting the board', () => {
  assert.match(render({ setup: 'needed' }), /AWS 프로필이 필요합니다/);
  assert.match(render({ region: '' }), /리전을 고르세요/);
});

test('CodePipeline replaces the pending label with a retry action after identity fails', () => {
  const html = render({ loading: { active: false, reports: {}, order: [], error: 'expired login' } });
  assert.match(html, /expired login/);
  assert.match(html, /다시 연결/);
  assert.doesNotMatch(html, /계정 확인 중/);
});

test('expired console login and SSO explain the matching recovery action', () => {
  const expired = (method: string) => render({
    profiles: [{ name: 'fixture', method, isDefault: false }],
    loading: { active: false, reports: {}, order: [], error: 'expired', authRequired: true },
  });
  assert.match(expired('login'), /aws login --profile fixture/);
  assert.match(expired('sso'), /SSO 로그인/);
  assert.doesNotMatch(expired('sso'), /aws login --profile/);
});

test('automatic board polls always read history and only reuse unchanged, completed details', async () => {
  const previous = useStore.getState().identity;
  const original = { ...api };
  let scope = { account: '000000000000', source: 'profile:demo', region: 'us-east-1' };
  let historyCalls = 0, detailCalls = 0, fail = '', status = 'Succeeded', id = 'test-run';
  let updatedAt: string | undefined = '2026-12-01T12:00:00Z';
  let actionStatus = 'Succeeded';
  const newBoard = () => createBoardPoll('demo', scope.region, new AbortController().signal);
  api.pipelineHistory = async () => {
    historyCalls++;
    if (fail === 'history') throw new Error('history denied');
    return { scope, executions: [{ id, updatedAt, status }] };
  };
  api.pipelineDetail = async () => {
    detailCalls++;
    if (fail === 'detail') throw new Error('detail denied');
    return { scope, status, checkedAt: String(detailCalls), stages: ['Review'], stageActions: { Review: ['Approve'] },
      actions: [{ name:'Approve', stage:'Review', category:'Approval', status:actionStatus }] };
  };
  try {
    useStore.setState({ identity: { ...scope, arn: 'demo' } });
    const poll = newBoard();
    const initial = await poll('orders');
    assert.ok(initial.detail);
    assert.equal((await poll('orders')).detail, initial.detail);
    assert.equal(historyCalls, 2);
    assert.equal(detailCalls, 1);
    await poll('another');
    await newBoard()('orders'); // The manual refresh revision starts a new poll.
    assert.equal(detailCalls, 3);
    for (const change of [{ source:'profile:other' }, { account:'111111111111' }, { region:'eu-west-1' }]) {
      scope = { ...scope, ...change };
      useStore.setState({ identity: { ...scope, arn: 'demo' } });
      await poll('orders');
    }
    assert.equal(detailCalls, 6);
    updatedAt = '2026-12-01T12:02:00Z'; await poll('orders');
    id = 'new-run'; await poll('orders');
    status = 'InProgress'; actionStatus = 'InProgress'; await poll('orders'); await poll('orders');
    status = 'Succeeded'; await poll('orders'); await poll('orders'); // Approval still pending in the action response.
    actionStatus = 'Succeeded'; await poll('orders'); await poll('orders');
    assert.equal(detailCalls, 13);
    fail = 'history'; assert.match((await poll('orders')).error!, /history denied/);
    fail = 'detail'; assert.match((await poll('orders')).error!, /detail denied/);
    fail = ''; await poll('orders'); await poll('orders');
    assert.equal(detailCalls, 15);
    updatedAt = undefined; await poll('orders'); await poll('orders');
    assert.equal(detailCalls, 17);
  } finally {
    Object.assign(api, original);
    useStore.setState({ identity: previous });
  }
});
