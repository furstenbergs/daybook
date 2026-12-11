import { ArrowRight, ChevronRight, CornerDownRight, GripVertical, Star } from 'lucide-react';
import { useRef } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDto, SpaceDto } from '../../shared/api';
import { addDays, daysBetween } from '../../shared/date';
import { compareTasks } from '../../shared/order';
import { formatTime, useRelativeDay } from '../lib/format';
import { clickSuppressed, useSortable, useSwipe } from '../lib/gestures';
import { usePatchEntry } from '../lib/queries';
import { navigate } from '../lib/router';
import { subtaskStats } from '../lib/tree';
import { Checkbox } from './Checkbox';
import { EntryBody } from './EntryBody';
import { SpaceTag } from './SpaceTag';

type Ctx = {
  spaces: Map<string, SpaceDto>;
  /** The page's day (Upcoming: the task's own planned day; Someday: today). */
  day: string;
  /** The Someday list: swipe offers Today instead of Tomorrow/Someday. */
  someday?: boolean;
  today: string;
  timezone: string;
  selectedId: string | null;
  onReorder: (id: string, afterId: string | null, beforeId: string | null) => void;
};

const toggled = (e: EntryDto) => (e.status === 'done' || e.status === 'dropped' ? 'open' : 'done');

type Handlers = Record<string, (e: never) => void>;

/** Combines two sets of event handlers; both run, `a` first. */
function merge<T extends Handlers>(a: T, b: Partial<T>): T {
  const out: Handlers = { ...a };
  for (const [k, fn] of Object.entries(b)) {
    const prev = out[k];
    out[k] = (e: never) => {
      prev?.(e);
      fn?.(e);
    };
  }
  return out as T;
}

/** A sortable list of sibling tasks (top level or sub-tasks of one parent). */
export function TaskList({
  tasks,
  ctx,
  nested,
}: {
  tasks: EntryDto[];
  ctx: Ctx;
  nested?: boolean;
}) {
  const { listRef, handlers, dropIndex, dragId } = useSortable((d) =>
    ctx.onReorder(d.id, d.afterId, d.beforeId),
  );
  // Re-sort here too, so a tick or star moves the row before the server answers.
  const sorted = [...tasks].sort(compareTasks);
  return (
    <div ref={listRef} className={nested ? 'subtask-list' : 'task-list'}>
      {sorted.map((task, i) => (
        <TaskRow
          key={task.id}
          task={task}
          ctx={ctx}
          nested={nested}
          sortHandlers={handlers(task.id)}
          dropBefore={
            dragId !== null && dragId !== task.id && dropIndex === indexWithout(sorted, dragId, i)
          }
        />
      ))}
      {dragId !== null && dropIndex === tasks.length - 1 && <div className="drop-line" />}
    </div>
  );
}

/** Index of item i in the list with the dragged item removed. */
const indexWithout = (list: EntryDto[], dragId: string, i: number) =>
  i - (list.findIndex((t) => t.id === dragId) < i ? 1 : 0);

function TaskRow({
  task,
  ctx,
  nested,
  sortHandlers,
  dropBefore,
}: {
  task: EntryDto;
  ctx: Ctx;
  nested?: boolean;
  sortHandlers: ReturnType<ReturnType<typeof useSortable>['handlers']>;
  dropBefore: boolean;
}) {
  const { t, i18n } = useTranslation();
  const patch = usePatchEntry();
  const dateInput = useRef<HTMLInputElement>(null);
  const done = task.status === 'done' || task.status === 'dropped';
  const swipe = useSwipe({
    actionsWidth: ctx.someday ? 192 : 288,
    onSwipeRight: () => patch.mutate({ id: task.id, patch: { status: 'done', onDay: ctx.day } }),
  });
  const stats = subtaskStats(task);
  const subtasks = task.children.filter((c) => c.type === 'task');
  const space = ctx.spaces.get(task.spaceId);

  const relDay = useRelativeDay(ctx.today);
  const meta: string[] = [];
  if (task.followsUpId && !nested) meta.push(t('task.followUp'));
  if (task.status === 'doing' && task.doingSince) {
    meta.push(
      t('task.doingSince', { time: formatTime(task.doingSince, ctx.timezone, i18n.language) }),
    );
  } else if (task.status === 'dropped') {
    meta.push(t('status.dropped'));
  }
  if (stats.total && !nested)
    meta.push(t('task.subtasks', { done: stats.done, total: stats.total }));
  if (stats.notes) meta.push(t('task.notes', { count: stats.notes }));
  if (!nested && task.somedaySince) {
    meta.push(t('task.somedayAge', { count: daysBetween(task.somedaySince, ctx.today) }));
  }

  /** A day, or null for Someday. */
  const reschedule = (day: string | null) => {
    swipe.close();
    if (day !== '') patch.mutate({ id: task.id, patch: { plannedDay: day } });
  };

  const rowHandlers = merge(sortHandlers, nested ? {} : swipe.handlers);

  return (
    <div
      data-sort-id={task.id}
      className={[
        nested ? 'subtask' : 'row-wrap',
        swipe.offset || swipe.open ? 'is-swiping' : '',
        dropBefore ? 'drop-before' : '',
        ctx.selectedId === task.id ? 'is-selected' : '',
      ].join(' ')}
    >
      {!nested && (
        <div
          className="swipe-actions"
          style={{ width: ctx.someday ? 192 : 288 }}
          aria-hidden={!swipe.open}
        >
          {ctx.someday ? (
            <button
              type="button"
              className="swipe-actions__tomorrow"
              tabIndex={swipe.open ? 0 : -1}
              onClick={() => reschedule(ctx.today)}
            >
              {t('task.today')}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="swipe-actions__tomorrow"
                tabIndex={swipe.open ? 0 : -1}
                onClick={() => reschedule(addDays(ctx.today, 1))}
              >
                {t('task.tomorrow')}
              </button>
              <button
                type="button"
                className="swipe-actions__someday"
                tabIndex={swipe.open ? 0 : -1}
                onClick={() => reschedule(null)}
              >
                {t('someday.title')}
              </button>
            </>
          )}
          <button
            type="button"
            className="swipe-actions__pick"
            tabIndex={swipe.open ? 0 : -1}
            onClick={() => dateInput.current?.showPicker?.()}
          >
            {t('task.pickDay')}
          </button>
          <input
            ref={dateInput}
            type="date"
            className="visually-hidden"
            tabIndex={-1}
            aria-label={t('task.pickDay')}
            onChange={(e) => {
              e.currentTarget.blur(); // Safari keeps its date popup open until blur
              reschedule(e.target.value);
            }}
          />
        </div>
      )}
      {/* biome-ignore lint/a11y/noStaticElementInteractions: pointer shortcut; keyboard users use the details button */}
      {/* biome-ignore lint/a11y/useKeyWithClickEvents: keyboard users use the details button */}
      <div
        className={`row ${nested ? 'row--sub' : ''} ${done ? 'is-done' : ''} ${task.departed ? 'is-departed' : ''}`}
        style={swipe.offset ? { transform: `translateX(${swipe.offset}px)` } : undefined}
        {...rowHandlers}
        onClick={(e) => {
          e.stopPropagation();
          if (clickSuppressed() || (e.target as HTMLElement).closest('a, button, input, label'))
            return;
          if (swipe.open) return swipe.close();
          navigate({ entry: task.id });
        }}
      >
        {!nested && <GripVertical className="row__grip" size={16} aria-hidden="true" />}
        <Checkbox
          status={task.status}
          label={task.body}
          onToggle={() =>
            patch.mutate({ id: task.id, patch: { status: toggled(task), onDay: ctx.day } })
          }
        />
        <div className="row__main">
          <div className="row__title">
            {task.important && (
              <Star className="row__important" size={14} aria-label={t('task.important')} />
            )}
            <EntryBody body={task.body} />
          </div>
          {(meta.length > 0 || task.carried || task.departed) && (
            <div className="row__meta">
              {task.carried && (
                <span className="badge badge--carried">
                  {t('task.carriedFrom', {
                    day: relDay(task.originDay),
                    count: daysBetween(task.originDay, ctx.day),
                  })}
                </span>
              )}
              {task.departed && (
                <span className="badge badge--departed">
                  <ArrowRight size={12} aria-hidden="true" />
                  {t(`task.departed.${task.departed.kind}`, { day: relDay(task.departed.to) })}
                </span>
              )}
              {task.followsUpId && !nested && (
                <CornerDownRight size={13} className="row__meta-icon" aria-hidden="true" />
              )}
              {meta.join(' · ')}
            </div>
          )}
          {!nested && subtasks.length > 0 && <TaskList tasks={subtasks} ctx={ctx} nested />}
        </div>
        {!nested && <SpaceTag space={space} />}
        <OpenButton label={task.body} onOpen={() => navigate({ entry: task.id })} />
      </div>
      {nested && subtasks.length > 0 && <TaskList tasks={subtasks} ctx={ctx} nested />}
    </div>
  );
}

export type TaskCtx = Ctx;

/** Keyboard path to the detail panel; visible on focus/hover only. */
export function OpenButton({ label, onOpen }: { label: string; onOpen: () => void }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="row__open"
      aria-label={`${t('detail.open')}: ${label}`}
      onClick={(e) => {
        e.stopPropagation();
        onOpen();
      }}
    >
      <ChevronRight size={16} aria-hidden="true" />
    </button>
  );
}
