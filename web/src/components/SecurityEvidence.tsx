import { EndpointLinks } from './EndpointLinks';
import type { SecurityRow } from '../model/security';

export function SecurityEvidence({ row }: { row: SecurityRow }) {
  return <div className="sec-reason">
    {row.reason}
    {row.details?.map((detail, i) => <small key={i}>{detail}</small>)}
    <EndpointLinks row={row}/>
  </div>;
}
