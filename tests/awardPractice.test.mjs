import test from 'node:test';
import assert from 'node:assert/strict';
import { practiceRpc } from '../src/lib/awardPractice.ts';
for (const category of ['kadiv_award', 'active_member_award']) {
  test(
    category +
      ' runs entirely in isolated practice storage across role switches',
    () => {
      const values = new Map([['simak_mubes_awards_state', 'untouched']]);
      const store = {
        getItem: (k) => values.get(k),
        setItem: (k, v) => values.set(k, v),
      };
      const kadiv = category === 'kadiv_award',
        other = kadiv ? 'member' : 'kadiv',
        candidate = kadiv ? 'head' : 'member';
      function act(role, action = 'read', data = {}, division = 'A') {
        return practiceRpc(
          store,
          { role, division },
          category,
          '2026/2027',
          action,
          data,
        ).data;
      }
      const agenda = (events, version) =>
        practiceRpc(
          store,
          { role: 'admin', division: 'A' },
          'award_agenda',
          '2026/2027',
          'save',
          { version, events, start: '2026-07-01', end: '2027-06-30' },
        );
      assert.throws(() => agenda(['sample-3'], 0));
      assert.throws(() => agenda(['sample-4'], 0));
      agenda(['training'], 0);
      const config = kadiv
        ? {
            agenda: ['training'],
            agendaVersion: 1,
            rubric: Array(16).fill({ weight: 5 }),
            work: { head: [2, 2, 2, 2] },
          }
        : {
            agendaVersion: 1,
            metrics: { member: [1, 5, 3, 0] },
            settings: {
              events: ['training'],
              activityTarget: 5,
              delegationTarget: 3,
            },
          };
      assert.throws(() => act(other, 'open', { revision: 0, ...config }));
      act('admin', 'save', { draft: config, revision: 0 });
      assert.deepEqual(act('admin').draftData, config);
      act('admin', 'open', { revision: 1, ...config });
      assert.throws(() => agenda([], 1));
      assert.equal(act('admin', 'read', {}, 'B').stage, 'draft');
      const vote = { candidate, scores: Array(6).fill(4) };
      act('admin', 'submit', vote);
      assert.throws(() => act('admin', 'close', { revision: 2 }));
      act(other, 'submit', { candidate, scores: Array(kadiv ? 5 : 6).fill(4) });
      assert.throws(() => act(other, 'submit', vote));
      const result = act('admin', 'close', { revision: 2 });
      assert.equal(
        result[kadiv ? 'heads' : 'members'][0].total,
        kadiv ? 69 : 94,
      );
      act('admin', 'publish', { revision: 3, candidate });
      assert.equal(act(other).stage, 'published');
      assert.equal(values.get('simak_mubes_awards_state'), 'untouched');
      assert.equal(values.size, 3);
    },
  );
}
