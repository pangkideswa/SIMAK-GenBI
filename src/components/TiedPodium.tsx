import { podiumGroups } from '../lib/evaluationRules';
import type { MemberEvaluation } from '../types/database';

export function TiedPodium({members, onReport}: {
  members: MemberEvaluation[];
  onReport?: (member: MemberEvaluation) => void;
}) {
  return (
    <section className="space-y-3 rounded-3xl border border-amber-200 bg-amber-50 p-4 text-slate-900">
      <h3 className="font-bold">Peringkat teratas · Poin sama berbagi peringkat</h3>
      {podiumGroups(members).map(group => (
        <div key={group.rank}>
          <h4 className="mb-2 font-bold text-amber-900">
            #{group.rank} · {group.points} poin · {group.members.length} orang
          </h4>
          <div className="grid max-h-72 gap-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
            {group.members.map((m,i) => (
              <div key={m.user_id || m.npm || i} className="rounded-xl border bg-white p-3 text-sm">
                <strong>{m.full_name}</strong>
                <p>{m.division} · Kehadiran {m.attendance_percentage}%</p>
                {onReport && <button type="button" className="mt-2 font-semibold text-indigo-700" onClick={()=>onReport(m)}>Cetak rapor PDF</button>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
