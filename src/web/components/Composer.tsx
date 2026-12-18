import { CalendarDays, Clock, Inbox, Star, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { SpaceDto } from '../../shared/api';
import type { EntryType } from '../../shared/constants';
import { addDays, type Day, timeIn } from '../../shared/date';
import { parseInputLine } from '../../shared/parse';
import { useRelativeDay } from '../lib/format';
import { useCreateEntry } from '../lib/queries';

const SPACE_KEY = 'daybook.space';

/** A day, or no day (the Someday list). */
const SOMEDAY = 'someday';
type Plan = Day | typeof SOMEDAY;

type Props = {
  kind: EntryType;
  /** The day page this is written on. */
  day: Day;
  today: Day;
  timezone: string;
  spaces: SpaceDto[];
  /** Space filter in effect; with exactly one space, new entries go there. */
  filter: string[];
  /** Tasks go to Someday unless another day is picked (the Someday page). */
  someday?: boolean;
  onClose: () => void;
};

/**
 * In-place editor behind the Task / Note / Log add buttons (DECISIONS.md, post-MVP UX).
 * Tasks: Enter saves and keeps the editor open for the next one.
 * Notes and logs: Enter is a new line; Cmd/Ctrl+Enter saves. Esc cancels.
 * The optional syntax (#tag, >date, trailing !, leading HH:MM for logs) still
 * works and shows as chips.
 */
export function Composer({ kind, day, today, timezone, spaces, filter, someday, onClose }: Props) {
  const { t } = useTranslation();
  const relDay = useRelativeDay(today);
  const create = useCreateEntry();
  const textRef = useRef<HTMLTextAreaElement>(null);
  const dateRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [time, setTime] = useState(() => timeIn(timezone));
  const [planned, setPlanned] = useState<Plan | null>(null);

  const active = spaces.filter((s) => !s.archivedAt && s.role !== 'viewer');
  const [spaceId, setSpaceId] = useState<string>(() => {
    const only = filter.length === 1 ? filter[0] : null;
    const stored = localStorage.getItem(SPACE_KEY);
    return (
      [only, stored].find((id) => id && active.some((s) => s.id === id)) ?? active[0]?.id ?? ''
    );
  });

  const parsed = useMemo(() => parseInputLine(text, kind, today), [text, kind, today]);
  const defaultPlan: Plan = someday ? SOMEDAY : day;
  const plan: Plan = parsed.someday ? SOMEDAY : (parsed.plannedDay ?? planned ?? defaultPlan);
  const tomorrow = addDays(day < today ? today : day, 1);
  const choices: Plan[] = [day, tomorrow, SOMEDAY];
  const planLabel = (p: Plan) => (p === SOMEDAY ? t('someday.title') : relDay(p));

  useEffect(() => {
    textRef.current?.focus();
  }, []);

  // Grow with the text.
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-measure when the text changes
  useEffect(() => {
    const el = textRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${el.scrollHeight}px`;
  }, [text]);

  const save = () => {
    if (!parsed.body || !spaceId) return;
    localStorage.setItem(SPACE_KEY, spaceId);
    create.create({
      type: kind,
      spaceId,
      parentId: null,
      body: parsed.body,
      day,
      plannedDay: kind === 'task' && plan !== SOMEDAY ? plan : null,
      someday: kind === 'task' && plan === SOMEDAY,
      time: kind === 'log' ? (parsed.time ?? time) : null,
      important: parsed.important,
    });
    if (kind === 'task') {
      setText('');
      // The day goes back to this page's day; the space choice stays.
      setPlanned(null);
      textRef.current?.focus();
    } else {
      onClose();
    }
  };

  const removeToken = (token: string) => {
    setText((v) =>
      v
        .replace(token, '')
        .replace(/[ \t]{2,}/g, ' ')
        .trim(),
    );
    textRef.current?.focus();
  };

  const placeholder = t(`composer.placeholder.${kind}`);
  const saveLabel = t(`composer.save.${kind}`);

  return (
    <form
      className={`composer composer--${kind}`}
      onSubmit={(e) => {
        e.preventDefault();
        save();
      }}
    >
      <div className="composer__line">
        {kind === 'log' && (
          <label className="composer__time">
            <Clock size={16} aria-hidden="true" />
            <span className="visually-hidden">{t('detail.time')}</span>
            <input
              type="time"
              value={parsed.time ?? time}
              disabled={Boolean(parsed.time)}
              onChange={(e) => e.target.value && setTime(e.target.value)}
            />
          </label>
        )}
        <textarea
          ref={textRef}
          className="composer__text"
          rows={1}
          value={text}
          placeholder={placeholder}
          aria-label={placeholder}
          enterKeyHint={kind === 'task' ? 'done' : 'enter'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.stopPropagation();
              onClose();
            } else if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
              e.preventDefault();
              save();
            } else if (e.key === 'Enter' && kind === 'task' && !e.shiftKey) {
              e.preventDefault();
              save();
            }
          }}
        />
      </div>

      {(parsed.important || parsed.plannedRaw) && (
        <div className="composer__parsed" aria-live="polite">
          {parsed.plannedRaw && (
            <button
              type="button"
              className="chip chip--small"
              onClick={() => removeToken(parsed.plannedRaw as string)}
              aria-label={t('input.remove', {
                what: parsed.someday
                  ? t('someday.title')
                  : t('input.plannedFor', { day: relDay(parsed.plannedDay) }),
              })}
            >
              {parsed.someday ? (
                <Inbox size={14} aria-hidden="true" />
              ) : (
                <CalendarDays size={14} aria-hidden="true" />
              )}
              {parsed.someday
                ? t('someday.title')
                : t('input.plannedFor', { day: relDay(parsed.plannedDay) })}
              <X size={12} aria-hidden="true" />
            </button>
          )}
          {parsed.important && (
            <button
              type="button"
              className="chip chip--small"
              onClick={() => setText((v) => v.replace(/\s*!\s*$/, ''))}
              aria-label={t('input.remove', { what: t('input.important') })}
            >
              <Star size={14} aria-hidden="true" />
              {t('input.important')}
              <X size={12} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      <div className="composer__options">
        <fieldset className="composer__spaces">
          <legend className="visually-hidden">{t('input.space')}</legend>
          {active.map((s) => (
            <button
              key={s.id}
              type="button"
              className={s.id === spaceId ? 'chip chip--small is-active' : 'chip chip--small'}
              aria-pressed={s.id === spaceId}
              onClick={() => {
                setSpaceId(s.id);
                textRef.current?.focus();
              }}
            >
              <span className={`dot dot--${s.colour}`} aria-hidden="true" />
              {s.name}
            </button>
          ))}
        </fieldset>

        {kind === 'task' && !parsed.plannedRaw && (
          <fieldset className="composer__day">
            <legend className="visually-hidden">{t('detail.plannedLabel')}</legend>
            {choices.map((d) => (
              <button
                key={d}
                type="button"
                className={plan === d ? 'chip chip--small is-active' : 'chip chip--small'}
                aria-pressed={plan === d}
                onClick={() => setPlanned(d === defaultPlan ? null : d)}
              >
                {d === SOMEDAY && <Inbox size={14} aria-hidden="true" />}
                {planLabel(d)}
              </button>
            ))}
            {!choices.includes(plan) && (
              <span className="chip chip--small is-active">{planLabel(plan)}</span>
            )}
            <button
              type="button"
              className="chip chip--small"
              onClick={() => dateRef.current?.showPicker?.()}
            >
              <CalendarDays size={14} aria-hidden="true" />
              {t('task.pickDay')}
            </button>
            <input
              ref={dateRef}
              type="date"
              className="visually-hidden"
              tabIndex={-1}
              aria-label={t('detail.plannedLabel')}
              value={plan === SOMEDAY ? '' : plan}
              onChange={(e) => {
                e.currentTarget.blur(); // Safari keeps its date popup open until blur
                if (e.target.value) setPlanned(e.target.value);
              }}
            />
          </fieldset>
        )}

        <div className="composer__actions">
          <button type="button" className="button" onClick={onClose}>
            {t('detail.cancel')}
          </button>
          <button
            type="submit"
            className="button button--primary"
            disabled={!parsed.body || !spaceId}
          >
            {saveLabel}
          </button>
        </div>
      </div>
      <p className="composer__hint muted only-wide">
        {kind === 'task' ? t('composer.hint.task') : t('composer.hint.note')}
      </p>
    </form>
  );
}
