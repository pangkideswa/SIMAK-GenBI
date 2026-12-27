import { resolveAttendance } from './evaluationCalc.ts';

export type AwardEvent = {
  id: string;
  title: string;
  category?: string;
  event_date: string;
};

export function inPeriod(date: string, start: string, end: string) {
  const time = Date.parse(date);
  return (
    time >= Date.parse(start + 'T00:00:00+07:00') &&
    time <= Date.parse(end + 'T23:59:59.999+07:00')
  );
}

export function delegationEvent(e: AwardEvent) {
  return (
    /^delegasi\b/i.test(e.title.trim()) ||
    e.category?.toLowerCase() === 'delegasi' ||
    e.id.startsWith('evt-del-')
  );
}

export function activeMemberMetrics(
  events: AwardEvent[],
  rows: any[],
  selected: Set<string>,
  start: string,
  end: string,
) {
  const { eventMap, uniqueByEvent, uniqueBonus } = resolveAttendance(
    events,
    rows,
  );
  let attended = 0,
    alfa = 0,
    delegation = 0;
  uniqueByEvent.forEach((row, key) => {
    const event = eventMap.get(key);
    if (!inPeriod(event?.event_date || row.scanned_at, start, end)) return;
    if (!event || delegationEvent(event)) {
      if (
        row.verified &&
        (row.status === 'delegasi' || (event && row.status === 'hadir'))
      )
        delegation++;
      return;
    }
    if (!selected.has(key)) return;
    if (row.status === 'alfa') alfa++;
    if (row.verified && ['hadir', 'delegasi'].includes(row.status)) attended++;
  });
  const activity = [...uniqueBonus.values()].filter(
    (row) =>
      row.verified &&
      row.status === 'hadir' &&
      Number(row.event_points ?? 100) > 0 &&
      inPeriod(row.scanned_at, start, end),
  ).length;
  return [attended, activity, delegation, alfa];
}
