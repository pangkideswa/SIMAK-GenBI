import { filterEvaluationEvents } from './evaluationCalc.ts';

// Old API versions expanded lock-only updates into a synthetic event.
export function isCompleteAgenda(ev: any): boolean {
  return Boolean(ev?.id && ev.title?.trim() && ev.event_date &&
    !(ev.title === 'Agenda' && ev.category === 'Rutin' && !ev.qr_token &&
      ev.points === 100 && !ev.location_name));
}

export function mergeAgenda(db: any[], cloud: any[], overrides: Record<string, any>, defaults: any[]) {
  const rows = [...db, ...cloud, ...Object.values(overrides), ...defaults]
    .filter(isCompleteAgenda)
    .map(ev => {
      const local = overrides[ev.id];
      if (isCompleteAgenda(local)) return { ...ev, ...local };
      if (local && !local.title && typeof local.is_active === 'boolean') {
        return { ...ev, is_active: local.is_active };
      }
      return ev;
    });
  return filterEvaluationEvents(rows).sort((a, b) => Date.parse(b.event_date) - Date.parse(a.event_date));
}
