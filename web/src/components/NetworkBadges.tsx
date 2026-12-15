import { Globe2, Network, Route } from 'lucide-react';
import { uiText } from '../i18n';
import { ACCESS_LABEL, ZONE_LABEL, type NetworkInfo } from '../model/network';

export function NetworkBadges({ info, zoneOnly = false }: { info: NetworkInfo; zoneOnly?: boolean }) {
  const { zone, access, path } = info;
  const ZoneIcon = zone === 'external' ? Globe2 : Network;
  const zoneLabel = zone === 'unknown' ? uiText('망 미확인') : uiText(ZONE_LABEL[zone]);
  const accessLabel = access === 'unknown' ? uiText('경로 미확인') : uiText(ACCESS_LABEL[access]);
  return <span className="network-badges">
    <span className={`net-zone ${zone}`} title={uiText('망 구분') + ' · ' + zoneLabel + '\n' + uiText(info.zoneReason)}>
      <ZoneIcon size={12} aria-hidden/><span className="sr-only">{uiText('망 구분')} </span>{zoneLabel}
    </span>
    {!zoneOnly && <span className={`net-access ${access}`} title={[uiText('외부 접근 경로') + ' · ' + accessLabel,
      access !== 'indirect' && uiText(info.accessReason), path?.join(' → ')].filter(Boolean).join('\n')}>
      <Route size={12} aria-hidden/><span className="sr-only">{uiText('외부 접근 경로')} </span>{accessLabel}
    </span>}
  </span>;
}
