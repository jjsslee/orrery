import { EndpointLinks } from './EndpointLinks';
import type { SecurityRow } from '../model/security';
import { uiText } from '../i18n';

const PREVIEW_COUNT = 2;

export function SecurityEvidence({ row }: { row: SecurityRow }) {
  const principals = row.node.type === 'iam-role' ? row.node.trustPrincipals : undefined;
  const more = principals && principals.length > PREVIEW_COUNT ? principals.slice(PREVIEW_COUNT) : undefined;
  const preview = more ? principals?.slice(0, PREVIEW_COUNT) : row.details;
  return <div className="sec-reason">
    {row.reason}
    {!!principals?.length && <strong className="sec-trust-count">{uiText`총 ${principals.length}개`}</strong>}
    {preview?.map((detail, i) => <small key={i}>{detail}</small>)}
    {more && <details className="sec-trust-more" key={row.node.id}>
      <summary><span>{uiText`${more.length}개 더 보기`}</span><span>{uiText('접기')}</span></summary>
      {more.map(principal => <small key={principal}>{principal}</small>)}
    </details>}
    <EndpointLinks row={row}/>
  </div>;
}
