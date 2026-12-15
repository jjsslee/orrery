import { uiText, useLanguage } from '../i18n';
import { useStore } from '../model/store';
import { RegionPrompt } from './RegionPrompt';
import { SetupGuide } from './SetupGuide';

/** Views without a topology collection still need a verified account before displaying AWS data. */
export function ConnectionPrompt() {
  useLanguage();
  const setup = useStore(s => s.setup);
  const region = useStore(s => s.region);
  const { error, authRequired } = useStore(s => s.loading);
  const profile = useStore(s => s.profiles.find(p => p.name === s.profile));
  const { bootstrap, reconnect } = useStore.getState();
  if (error) return <div className="empty">
    <div className="empty-card" role="alert">
      <div className="empty-title">{uiText('계정에 연결하지 못했습니다')}</div>
      <div className="empty-sub">{uiText(error)}</div>
      {authRequired && profile?.method === 'login' && <p>{uiText`터미널에서 aws login --profile ${profile.name} 실행 후 다시 연결하세요.`}</p>}
      {authRequired && profile?.method === 'sso' && <p>{uiText('상단의 SSO 로그인으로 인증하면 자동으로 다시 연결합니다.')}</p>}
      <button type="button" className="btn primary" onClick={() => void (setup === 'done' ? reconnect() : bootstrap())}>
        {setup === 'done' ? uiText('다시 연결') : uiText('다시 시도')}
      </button>
    </div>
  </div>;
  if (setup === 'needed') return <SetupGuide />;
  if (setup === 'done' && !region) return <RegionPrompt />;
  return <div className="empty" role="status">{uiText('계정 확인 중')}</div>;
}
