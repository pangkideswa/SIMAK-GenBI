import { MemberPhoto } from './ProfilePhotos';
import { podiumGroups } from '../lib/evaluationRules';
import type { MemberEvaluation } from '../types/database';

export function TiedPodium({members, onReport}: {
  members: MemberEvaluation[];
  onReport?: (member: MemberEvaluation) => void;
}) {
  return (
    <section className="soft-ties space-y-3 rounded-3xl border border-amber-200 bg-amber-50 p-4 text-slate-900">
      <h3 className="font-bold">Peringkat teratas · Poin sama berbagi peringkat</h3>
      {podiumGroups(members).map(group => (
        <div key={group.rank}>
          <h4 className="mb-2 font-bold text-amber-900">
            #{group.rank} · {group.points} poin · {group.members.length} orang
          </h4>
          <div className="grid max-h-72 gap-3 p-2 overflow-auto sm:grid-cols-2 lg:grid-cols-3">
            {group.members.map((m,i) => (
              <div key={m.user_id || m.npm || i} className="soft-rank min-w-0 break-words rounded-xl border bg-white p-3 text-sm">
                <strong className="flex items-center gap-2"><MemberPhoto member={m} />{m.full_name}</strong>
                <p>{m.division} · Kehadiran {m.attendance_percentage}%</p>
                {onReport && <button type="button" className="soft-secondary mt-2 rounded-xl px-3 py-2 font-semibold" onClick={()=>onReport(m)}>Cetak rapor PDF</button>}
              </div>
            ))}
          </div>
        </div>
      ))}
    </section>
  );
}
