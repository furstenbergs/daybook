import { describe, expect, it } from 'vitest';
import { compareTasks } from '../../src/shared/order';

const t = (id: string, position: string, status = 'open', important = false) => ({
  id,
  position,
  status: status as 'open' | 'doing' | 'done' | 'dropped',
  important,
});

describe('compareTasks', () => {
  it('puts open tasks first, then important, then manual order', () => {
    const list = [
      t('done', 'a0', 'done'),
      t('b', 'a2'),
      t('doing', 'a3', 'doing'),
      t('star', 'a4', 'open', true),
      t('dropped', 'a1', 'dropped'),
      t('doneStar', 'a5', 'done', true),
    ];
    expect(list.sort(compareTasks).map((x) => x.id)).toEqual([
      'star',
      'b',
      'doing',
      'doneStar',
      'done',
      'dropped',
    ]);
  });
});
