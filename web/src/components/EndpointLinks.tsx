import { ExternalLink } from 'lucide-react';
import { uiText } from '../i18n';
import type { SecurityRow } from '../model/security';

export function EndpointLinks({ row }: { row: SecurityRow }) {
  if (row.stage && row.node.props['기본 엔드포인트 사용'] === false) {
    return <span className="endpoint-note">{uiText('기본 엔드포인트가 꺼져 있습니다. 사용자 지정 도메인을 확인하세요.')}</span>;
  }
  return row.endpoints?.map(url => (
    <a key={url} className="endpoint-link" href={url} target="_blank" rel="noopener noreferrer"
      aria-label={uiText`${url} 브라우저에서 열기`} title={url}>
      <ExternalLink size={13} aria-hidden/><span>{url}</span>
    </a>
  ));
}
