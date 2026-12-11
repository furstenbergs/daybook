import { CalendarDays, CornerDownRight, Inbox, Pencil, Star, Trash2, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDetailDto, EntryDto, EventDto, Me, SpaceDto } from '../../shared/api';
import { MAX_TASK_DEPTH, STATUSES, type Status } from '../../shared/constants';
import { addDays, daysBetween, formatDay } from '../../shared/date';
import { extractTags } from '../../shared/parse';
import { formatTime, useRelativeDay } from '../lib/format';
import {
  useCreateEntry,
  useDeleteEntry,
  useEntry,
  useFollowUp,
  useMoveEntry,
  usePatchEntry,
} from '../lib/queries';
import { navigate } from '../lib/router';
import { Checkbox } from './Checkbox';
import { EntryBody } from './EntryBody';

type Props = { id: string; me: Me; day: string; spaces: SpaceDto[] };

/** Task/note/log details: desktop side panel, phone bottom sheet (SPEC §6, §8). */
export function DetailPanel({ id, me, day, spaces }: Props) {
  const { t } = useTranslation();
  const detail = useEntry(id);
  const close = () => navigate({ entry: null });
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    panelRef.current?.focus();
  }, []);

  const entry = detail.data?.entry;
  const space = spaces.find((s) => s.id === entry?.spaceId);
  const canEdit = detail.data ? detail.data.role !== 'viewer' : false;

  return (
    <>
      <button
        type="button"
        className="sheet-backdrop"
        aria-label={t('detail.close')}
        onClick={close}
        tabIndex={-1}
      />
      <aside className="detail" ref={panelRef} tabIndex={-1} aria-label={entry?.body ?? ''}>
        <header className="detail__head">
          <span className="detail__kind">
            {space && <span className={`dot dot--${space.colour}`} aria-hidden="true" />}
            {space?.name}
            {entry && ` · ${t(`input.type.${entry.type}`)}`}
          </span>
          <button
            type="button"
            className="icon-button"
            onClick={close}
            aria-label={t('detail.close')}
          >
            <X size={18} aria-hidden="true" />
          </button>
        </header>

        {detail.isPending && <p className="muted">{t('app.loading')}</p>}
        {detail.isError && <p className="muted">{t('app.error')}</p>}
        {entry && detail.data && (
          <PanelBody
            entry={entry}
            events={detail.data.events}
            links={detail.data}
            me={me}
            day={day}
            spaces={spaces}
            canEdit={canEdit}
            depth={detail.data.depth}
          />
        )}
      </aside>
    </>
  );
}

function PanelBody({
  entry,
  events,
  links,
  me,
  day,
  spaces,
  canEdit,
  depth,
}: {
  entry: EntryDto;
  events: EventDto[];
  links: Pick<EntryDetailDto, 'followsUp' | 'followUps'>;
  me: Me;
  day: string;
  spaces: SpaceDto[];
  canEdit: boolean;
  depth: number;
}) {
  const { t, i18n } = useTranslation();
  const relDay = useRelativeDay(me.today);
  const patch = usePatchEntry();
  const create = useCreateEntry();
  const remove = useDeleteEntry();
  const move = useMoveEntry();
  const dateRef = useRef<HTMLInputElement>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const isTask = entry.type === 'task';
  const tags = extractTags(entry.body);
  const subtasks = entry.children.filter((c) => c.type === 'task');
  const notes = entry.children.filter((c) => c.type === 'note');
  const set = (p: Parameters<typeof patch.mutate>[0]['patch']) =>
    patch.mutate({ id: entry.id, patch: p });

  return (
    <div className="detail__body">
      <EditableText
        value={entry.body}
        label={t('detail.edit')}
        disabled={!canEdit}
        onSave={(body) => set({ body })}
        className="detail__title"
      />
      {!canEdit && <p className="muted small">{t('detail.readOnly')}</p>}

      <div className="detail__chips">
        {isTask && (
          <label className="chip select-chip">
            <span className="visually-hidden">{t('detail.status')}</span>
            <select
              value={entry.status ?? 'open'}
              disabled={!canEdit}
              onChange={(e) => set({ status: e.target.value as Status, onDay: day })}
            >
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {t(`status.${s}`)}
                </option>
              ))}
            </select>
          </label>
        )}
        {isTask && !entry.parentId && (
          <>
            <button
              type="button"
              className="chip"
              disabled={!canEdit}
              onClick={() => dateRef.current?.showPicker?.()}
            >
              <CalendarDays size={14} aria-hidden="true" />
              {entry.plannedDay
                ? t('detail.planned', { day: relDay(entry.plannedDay) })
                : t('detail.pickDay')}
            </button>
            <input
              ref={dateRef}
              type="date"
              className="visually-hidden"
              tabIndex={-1}
              aria-label={t('detail.plannedLabel')}
              value={entry.plannedDay ?? ''}
              onChange={(e) => {
                e.currentTarget.blur(); // Safari keeps its date popup open until blur
                if (e.target.value) set({ plannedDay: e.target.value });
              }}
            />
            {entry.plannedDay ? (
              <button
                type="button"
                className="chip"
                disabled={!canEdit}
                onClick={() => set({ plannedDay: null })}
              >
                <Inbox size={14} aria-hidden="true" />
                {t('detail.toSomeday')}
              </button>
            ) : (
              <button
                type="button"
                className="chip"
                disabled={!canEdit}
                onClick={() => set({ plannedDay: me.today })}
              >
                {t('detail.doToday')}
              </button>
            )}
          </>
        )}
        {isTask && (
          <button
            type="button"
            className={entry.important ? 'chip is-active' : 'chip'}
            aria-pressed={entry.important}
            disabled={!canEdit}
            onClick={() => set({ important: !entry.important })}
          >
            <Star size={14} aria-hidden="true" />
            {t('detail.important')}
          </button>
        )}
        {entry.type === 'log' && (
          <label className="chip select-chip">
            <span className="visually-hidden">{t('detail.time')}</span>
            <input
              type="time"
              value={entry.time ?? ''}
              disabled={!canEdit}
              onChange={(e) => e.target.value && set({ time: e.target.value })}
            />
          </label>
        )}
        {!entry.parentId && (
          <label className="chip select-chip">
            <span className="visually-hidden">{t('detail.space')}</span>
            <select
              value={entry.spaceId}
              disabled={!canEdit}
              onChange={(e) => set({ spaceId: e.target.value })}
            >
              {spaces
                .filter((s) => !s.archivedAt || s.id === entry.spaceId)
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </select>
          </label>
        )}
      </div>

      {entry.somedaySince && (
        <p className="muted small">
          <Inbox size={14} aria-hidden="true" className="row__meta-icon" />{' '}
          {t('detail.somedaySince', {
            day: relDay(entry.somedaySince),
            count: daysBetween(entry.somedaySince, me.today),
          })}
        </p>
      )}

      {tags.length > 0 && (
        <div className="detail__tags">
          {tags.map((tag) => (
            <span key={tag} className="tag-chip">
              #{tag}
            </span>
          ))}
        </div>
      )}

      {isTask && (
        <section className="detail__section">
          <h3 className="section-title">{t('detail.subtasks')}</h3>
          <ul className="detail__subtasks">
            {subtasks.map((s) => (
              <li
                key={s.id}
                className={s.status === 'done' || s.status === 'dropped' ? 'is-done' : ''}
              >
                <Checkbox
                  status={s.status}
                  label={s.body}
                  disabled={!canEdit}
                  onToggle={() =>
                    patch.mutate({
                      id: s.id,
                      patch: {
                        status: s.status === 'done' || s.status === 'dropped' ? 'open' : 'done',
                      },
                    })
                  }
                />
                <button
                  type="button"
                  className="link-button"
                  onClick={() => navigate({ entry: s.id })}
                >
                  <EntryBody body={s.body} />
                </button>
              </li>
            ))}
          </ul>
          {canEdit &&
            (depth < MAX_TASK_DEPTH ? (
              <AddLine
                placeholder={t('detail.addSubtask')}
                onAdd={(body) =>
                  create.create({
                    type: 'task',
                    spaceId: entry.spaceId,
                    parentId: entry.id,
                    body,
                    day,
                  })
                }
              />
            ) : (
              <p className="muted small">{t('detail.maxDepth')}</p>
            ))}
        </section>
      )}

      {isTask && (
        <section className="detail__section">
          <h3 className="section-title">{t('detail.notes')}</h3>
          {notes.map((n) => (
            <article key={n.id} className="detail__note">
              <div className="detail__note-date">{relDay(n.originDay)}</div>
              <EditableText
                value={n.body}
                label={t('detail.edit')}
                disabled={!canEdit}
                onSave={(body) => patch.mutate({ id: n.id, patch: { body } })}
              />
            </article>
          ))}
          {canEdit && (
            <AddLine
              placeholder={t('detail.addNote')}
              multiline
              onAdd={(body) =>
                create.create({
                  type: 'note',
                  spaceId: entry.spaceId,
                  parentId: entry.id,
                  body,
                  day,
                })
              }
            />
          )}
        </section>
      )}

      {(entry.type !== 'log' || links.followsUp) && (
        <section className="detail__section">
          <h3 className="section-title">{t('followUp.title')}</h3>
          {links.followsUp && (
            <p className="follow-link">
              <span className="muted">{t('followUp.followsUp')}</span>{' '}
              <button
                type="button"
                className="link-button"
                onClick={() => navigate({ entry: links.followsUp?.id ?? null })}
              >
                <EntryBody body={links.followsUp.body} />
              </button>{' '}
              <span className="muted">· {relDay(links.followsUp.originDay)}</span>
            </p>
          )}
          {links.followUps.map((f) => (
            <p key={f.id} className="follow-link">
              <CornerDownRight size={14} aria-hidden="true" />
              <button
                type="button"
                className="link-button"
                onClick={() => navigate({ entry: f.id })}
              >
                <EntryBody body={f.body} />
              </button>{' '}
              <span className="muted">
                · {f.plannedDay ? relDay(f.plannedDay) : relDay(f.originDay)}
                {f.status === 'done' ? ` · ${t('status.done')}` : ''}
              </span>
            </p>
          ))}
          {canEdit && entry.type !== 'log' && <FollowUpForm entry={entry} today={me.today} />}
        </section>
      )}

      <section className="detail__section">
        <h3 className="section-title">{t('detail.history')}</h3>
        <ul className="detail__history">
          {groupEvents(events).map((g) =>
            g.kind === 'carried' && g.events.length > 1 ? (
              <li key={g.events[0]?.id}>
                <strong>{t('event.carriedTimes', { count: g.events.length })}</strong>
                {' · '}
                {g.events
                  .map((ev) => formatDay(ev.toValue ?? ev.day, i18n.language, { day: 'numeric' }))
                  .join(', ')}{' '}
                {formatDay(g.events.at(-1)?.toValue ?? '', i18n.language, { month: 'short' })}
              </li>
            ) : (
              g.events.map((ev) => (
                <li key={ev.id}>
                  <strong>
                    {t(`event.${ev.kind}`, {
                      to:
                        ev.kind === 'status'
                          ? t(`status.${ev.toValue}`)
                          : ev.kind === 'rescheduled'
                            ? relDay(ev.toValue) // null = Someday
                            : ev.toValue,
                    })}
                  </strong>
                  {' · '}
                  {relDay(ev.day)}, {formatTime(ev.at, me.timezone, i18n.language)}
                </li>
              ))
            ),
          )}
        </ul>
      </section>

      {canEdit && (
        <div className="detail__danger">
          {entry.parentId && isTask && (
            <button
              type="button"
              className="button"
              onClick={() => move.mutate({ id: entry.id, move: { parentId: null } })}
            >
              ← {t('input.removeUnder')}
            </button>
          )}
          {confirmDelete ? (
            <div className="confirm" role="alert">
              <span>{t('detail.confirmDelete')}</span>
              <button
                type="button"
                className="button button--danger"
                onClick={() => {
                  remove.mutate(entry.id);
                  navigate({ entry: entry.parentId });
                }}
              >
                {t('detail.confirmDeleteYes')}
              </button>
              <button type="button" className="button" onClick={() => setConfirmDelete(false)}>
                {t('detail.cancel')}
              </button>
            </div>
          ) : (
            <button type="button" className="button" onClick={() => setConfirmDelete(true)}>
              <Trash2 size={16} aria-hidden="true" /> {t('detail.delete')}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Rendered Markdown that turns into a textarea on click. Cmd/Ctrl+Enter or blur saves; Esc cancels. */
function EditableText({
  value,
  onSave,
  label,
  disabled,
  className,
}: {
  value: string;
  onSave: (v: string) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const v = draft?.trim();
    if (v && v !== value) onSave(v);
    setDraft(null);
  };

  if (draft !== null) {
    return (
      <textarea
        className={`editable ${className ?? ''}`}
        // biome-ignore lint/a11y/noAutofocus: opened by an explicit edit action
        autoFocus
        aria-label={label}
        value={draft}
        rows={Math.min(12, Math.max(2, draft.split('\n').length + 1))}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === 'Escape') {
            e.stopPropagation();
            setDraft(null);
          } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
            e.preventDefault();
            commit();
          }
        }}
      />
    );
  }
  return (
    <div className={`editable-view ${className ?? ''}`}>
      <EntryBody body={value} />
      {!disabled && (
        <button
          type="button"
          className="icon-button icon-button--small"
          aria-label={t('detail.edit')}
          onClick={() => setDraft(value)}
        >
          <Pencil size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** Small input that adds a line on Enter (Shift+Enter = new line when multiline). */
function AddLine({
  placeholder,
  onAdd,
  multiline,
}: {
  placeholder: string;
  onAdd: (body: string) => void;
  multiline?: boolean;
}) {
  const [v, setV] = useState('');
  const submit = () => {
    if (v.trim()) onAdd(v.trim());
    setV('');
  };
  const common = {
    className: 'add-line',
    placeholder,
    'aria-label': placeholder,
    value: v,
  };
  return multiline ? (
    <textarea
      {...common}
      rows={2}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          submit();
        }
      }}
    />
  ) : (
    <input
      {...common}
      onChange={(e) => setV(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          submit();
        }
      }}
    />
  );
}

/** "Follow up": a linked task on a later day (SPEC T-12). */
function FollowUpForm({ entry, today }: { entry: EntryDto; today: string }) {
  const { t } = useTranslation();
  const relDay = useRelativeDay(today);
  const followUp = useFollowUp();
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(entry.body);
  const [day, setDay] = useState(addDays(today, 1));

  if (!open) {
    return (
      <button type="button" className="button" onClick={() => setOpen(true)}>
        <CornerDownRight size={16} aria-hidden="true" /> {t('followUp.create')}
      </button>
    );
  }
  const quick = [addDays(today, 1), addDays(today, 7)];
  return (
    <form
      className="follow-form"
      onSubmit={(e) => {
        e.preventDefault();
        if (!body.trim()) return;
        followUp.mutate({ id: entry.id, input: { body: body.trim(), plannedDay: day } });
        setOpen(false);
        setBody(entry.body);
      }}
    >
      <input
        className="add-line"
        aria-label={t('followUp.text')}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      <div className="detail__chips">
        {quick.map((d) => (
          <button
            key={d}
            type="button"
            className={day === d ? 'chip is-active' : 'chip'}
            aria-pressed={day === d}
            onClick={() => setDay(d)}
          >
            {relDay(d)}
          </button>
        ))}
        <label className="chip select-chip">
          <span className="visually-hidden">{t('detail.plannedLabel')}</span>
          <input
            type="date"
            min={addDays(today, 1)}
            value={day}
            onChange={(e) => e.target.value && setDay(e.target.value)}
          />
        </label>
      </div>
      <div className="detail__chips">
        <button type="submit" className="button button--primary">
          {t('followUp.submit', { day: relDay(day) })}
        </button>
        <button type="button" className="button" onClick={() => setOpen(false)}>
          {t('detail.cancel')}
        </button>
      </div>
    </form>
  );
}

/** Consecutive carry-overs collapse into one history line ("Carried over 4× · 4, 5, 6, 7 Dec"). */
function groupEvents(events: EventDto[]) {
  const groups: { kind: EventDto['kind']; events: EventDto[] }[] = [];
  for (const ev of events) {
    const last = groups.at(-1);
    if (last && last.kind === 'carried' && ev.kind === 'carried') last.events.push(ev);
    else groups.push({ kind: ev.kind, events: [ev] });
  }
  return groups;
}
