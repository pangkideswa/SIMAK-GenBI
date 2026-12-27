import { inPeriod } from './activeMemberMetrics.ts';
// Deliberately has no network or production data dependencies.
export function practiceRpc(
  store: Pick<Storage, 'getItem' | 'setItem'>,
  sim: { role: string; division: string },
  category: string,
  season: string,
  action: string,
  data: any,
) {
  const kadiv = category === 'kadiv_award',
    admin = sim.role === 'admin',
    other = kadiv ? 'member' : 'kadiv';
  const sharedKey =
    'simak:award:practice:' + JSON.stringify([sim.division, 'agenda', season]);
  const yr = season.slice(0, 4);
  const common = JSON.parse(store.getItem(sharedKey) || 'null') ?? {
    version: 0,
    locked: false,
    events: [],
    hits: {},
    start: yr + '-07-01',
    end: season.slice(-4) + '-06-30',
    items: ['Wajib', 'Proker', 'Rutin', 'Wajib', 'Wajib'].map(
      (category, i) => ({
        category,
        id: i ? 'sample-' + i : 'training',
        title: [
          'Rapat latihan',
          'Program latihan',
          'Pertemuan rutin',
          'Sesi latihan',
          'Delegasi latihan',
        ][i],
        date: yr + '-09-0' + (i + 1),
        reason: [null, null, null, 'Sesi terbuka', 'Delegasi terpisah'][i],
      }),
    ),
  };
  if (category === 'award_agenda') {
    if (!admin) throw Error('Hanya BPH latihan.');
    if (action === 'save') {
      if (
        common.locked ||
        data.version !== common.version ||
        data.events.some(
          (id: string) =>
            !common.items.some(
              (e: any) =>
                e.id === id &&
                !e.reason &&
                inPeriod(e.date, data.start, data.end),
            ),
        )
      )
        throw Error('Periksa pilihan agenda latihan.');
      Object.assign(common, {
        start: data.start,
        end: data.end,
        events: data.events,
        hits: { member: data.events.length },
        version: common.version + 1,
        editor: 'BPH latihan',
        updated: new Date().toISOString(),
      });
      store.setItem(sharedKey, JSON.stringify(common));
    }
    return { error: null, data: common };
  }
  const key =
    'simak:award:practice:' + JSON.stringify([sim.division, category, season]);
  const state = JSON.parse(store.getItem(key) || 'null') || {
    stage: 'draft',
    history: [],
    revision: 0,
    votes: {},
  };
  const person = kadiv ? 'head' : 'member',
    name = kadiv ? 'Kadiv Latihan' : 'Anggota Latihan';
  if (action === 'fill' && admin && state.stage === 'open') {
    state.votes.admin ??= Array(6).fill(4);
    state.votes[other] ??= Array(kadiv ? 5 : 6).fill(4);
  } else if (action === 'submit') {
    if (
      state.stage !== 'open' ||
      data.candidate !== person ||
      (!admin && sim.role !== other) ||
      state.votes[sim.role]
    )
      throw Error('Penilaian tidak tersedia.');
    state.votes[sim.role] = data.scores;
  } else if (action !== 'read') {
    if (!admin || data.revision !== state.revision)
      throw Error('Muat ulang latihan.');
    if (action === 'save' && state.stage === 'draft')
      state.draftData = data.draft;
    else if (action === 'open' && state.stage === 'draft') {
      if (kadiv) {
        const [t, a, b, c] = data.work.head;
        if (t < 1 || a > t || b > a || c > a)
          throw Error('Periksa capaian proker.');
      }
      const ids = kadiv ? data.agenda : data.settings.events;
      if (
        !common.events.length ||
        common.version !== data.agendaVersion ||
        JSON.stringify(ids) !== JSON.stringify(common.events)
      )
        throw Error('Simpan agenda latihan bersama terlebih dahulu.');
      store.setItem(sharedKey, JSON.stringify({ ...common, locked: true }));
      state.config = data;
      state.stage = 'open';
    } else if (
      action === 'close' &&
      state.stage === 'open' &&
      state.votes.admin &&
      state.votes[other]
    )
      state.stage = 'closed';
    else if (
      action === 'publish' &&
      state.stage === 'closed' &&
      data.candidate === person
    )
      state.stage = 'published';
    else throw Error('Lengkapi tahap sebelumnya.');
    state.revision++;
    state.history.unshift({
      action,
      name: 'BPH Latihan',
      time: new Date().toISOString(),
    });
  }
  if (action !== 'read') store.setItem(key, JSON.stringify(state));
  const cfg = state.config,
    v = state.votes;
  const item: any = {
    person,
    name,
    division: sim.division,
    npm: '1234567890',
    members: 1,
    minimum: 1,
    admins: 1,
    submitted: !!v[sim.role],
    bphReceived: +!!v.admin,
    received: kadiv ? +!!v.member : Object.keys(v).length,
    expected: 2,
    ready: !!(v.admin && v[other]),
  };
  const sum = (a: number[]) => a.reduce((s, n) => s + n, 0);
  if (admin && ['closed', 'published'].includes(state.stage)) {
    if (kadiv) {
      const [t, a, b, c] = cfg.work.head,
        w = cfg.rubric.map((r: { weight: number }) => r.weight);
      const score = (arr: number[], offset: number) =>
        sum(arr.map((n, i) => (n * w[i + offset]) / 5));
      item.parts = [
        (a * w[0] + b * w[2] + c * w[3]) / t + w[1],
        score(v.admin, 4),
        score(v.member, 10),
        w[15],
      ];
    } else {
      const [h, a, d, f] = cfg.metrics.member,
        s = cfg.settings;
      item.parts = [
        (30 * h) / s.events.length,
        25 * Math.min(1, a / s.activityTarget),
        15 * Math.min(1, d / s.delegationTarget),
        (sum(v.admin) + sum(v.kadiv)) / 2,
      ];
      item.alfa = f;
    }
    item.total = sum(item.parts);
    item.rank = 1;
  }
  return {
    error: null,
    data: {
      stage: state.stage,
      root: admin,
      organizer: admin,
      kind: sim.role,
      admins: 1,
      history: state.history,
      revision: state.revision,
      draftData: state.draftData,
      rubric: cfg?.rubric,
      ...cfg?.settings,
      sessions: common.events.length,
      [kadiv ? 'heads' : 'members']:
        admin || (state.stage === 'open' && sim.role === other) ? [item] : [],
      winner: state.stage === 'published' ? name : undefined,
    },
  };
}
