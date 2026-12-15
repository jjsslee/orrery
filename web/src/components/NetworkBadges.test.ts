import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { setLanguage } from '../i18n';
import { NetworkBadges } from './NetworkBadges';
import { ACCESS_LABEL, ZONE_LABEL, type NetworkInfo } from '../model/network';

test('network badges label both axes, preserve example names and localize every classification', () => {
  const info: NetworkInfo = {
    zone:'internal', access:'indirect', zoneReason:'관련 서브넷에 인터넷 게이트웨이로 향하는 활성 경로가 없습니다.',
    accessReason:'수집한 설정만으로 외부 접근 경로를 확인할 수 없습니다.', path:['example-lb','demo & web'],
  };
  const render = (value: NetworkInfo) => renderToStaticMarkup(createElement(NetworkBadges,{info:value}));
  assert.match(render(info), /망 구분.*내부망.*외부 접근 경로.*간접 접근/s);
  try {
    setLanguage('en');
    assert.match(render(info), /example-lb → demo &amp; web/);
    for (const zone of Object.keys(ZONE_LABEL) as NetworkInfo['zone'][]) {
      for (const access of Object.keys(ACCESS_LABEL) as NetworkInfo['access'][]) {
        assert.doesNotMatch(render({...info, zone, access}), /[가-힣]/);
      }
    }
  } finally { setLanguage('ko'); }
});
