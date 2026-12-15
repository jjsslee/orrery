/**
 * CloudWatch alarms. Emits no nodes; the assembler attaches alarms to nodes
 * by metric dimensions and lifts the status of nodes in ALARM.
 */
import { CloudWatchClient, paginateDescribeAlarms } from '@aws-sdk/client-cloudwatch';
import { alarmRecord, graphAlarmInfos } from '../monitoring/alarms.ts';
import type { AlarmInfo } from '@orrery/shared';
import type { Collector, CollectorContext } from './types.ts';

async function run(ctx: CollectorContext) {
  const cw = ctx.clients.get(CloudWatchClient);
  const alarms: AlarmInfo[] = [];
  for await (const page of paginateDescribeAlarms({ client: cw }, { AlarmTypes: ['MetricAlarm', 'CompositeAlarm'] })) {
    for (const alarm of [...page.MetricAlarms ?? [], ...page.CompositeAlarms ?? []]) {
      const record = alarmRecord(alarm, ctx.region);
      if (!record) continue;
      if (record.metrics.length) alarms.push(...graphAlarmInfos([record]));
      else alarms.push({ name: record.name, region: ctx.region, state: record.state, dimensions: {} });
    }
  }
  return { nodes: [], edges: [], alarms };
}

export const alarmsCollector: Collector = { name: 'alarms', label: 'CloudWatch 경보', run };
