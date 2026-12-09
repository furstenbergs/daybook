import { CalendarDays, Clock, CornerDownRight, Plus, Star, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { EntryDto, EntryType, SpaceDto } from '../../shared/api';
import type { Day } from '../../shared/date';
import { parseInputLine } from '../../shared/parse';
import { useRelativeDay } from '../lib/format';
import { useCreateEntry } from '../lib/queries';

const TYPES: EntryType[] = ['task', 'note', 'log'];
const SPACE_KEY = 'daybook.space';

type Props = {
  day: Day;
  today: Day;
  spaces: SpaceDto[];
  /** Space filter in effect; with exactly one space, new entries go there. */
  filter: string[];
  /** Tab nests under this task: the selected task, else the last one added. */
  nestCandidate: (lastAddedId: string | null) => EntryDto | null;
};

/** The one input box (SPEC §1): tasks, notes and logs, with optional inline syntax. */
export function InputBar({ day, today, spaces, filter, nestCandidate }: Props) {
  const { t } = useTranslation();
  const relDay = useRelativeDay(today);
  const create = useCreateEntry();
  const inputRef = useRef<HTMLInputElement>(null);
  const [text, setText] = useState('');
  const [type, setType] = useState<EntryType>('task');
  const [under, setUnder] = useState<EntryDto | null>(null);
  const [lastAdded, setLastAdded] = useState<string | null>(null);
  const [spaceId, setSpaceId] = useState<string>(() => localStorage.getItem(SPACE_KEY) ?? '');

  const active = spaces.filter((s) => !s.archivedAt);
  const effectiveSpace =
    (filter.length === 1 && active.find((s) => s.id === filter[0])) ||
    active.find((s) => s.id === spaceId) ||
    active[0];

  const parsed = useMemo(() => parseInputLine(text, type, today), [text, type, today]);

  // Moving to another day resets nesting (the parent is on the old page).
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset only when the day changes
  useEffect(() => setUnder(null), [day]);

  const submit = () => {
    if (!parsed.body || !effectiveSpace) return;
    const id = create.create({
      type,
      spaceId: under?.spaceId ?? effectiveSpace.id,
      parentId: under?.id ?? null,
      body: parsed.body,
      day,
      plannedDay: parsed.plannedDay,
      time: parsed.time,
      important: parsed.important,
    });
    if (type === 'task' && !under) setLastAdded(id);
    setText('');
  };

  const removeToken = (token: string) => {
    setText((v) =>
      v
        .replace(token, '')
        .replace(/\s{2,}/g, ' ')
        .trim(),
    );
    inputRef.current?.focus();
  };

  const canNest = type !== 'log';

  return (
    <form
      className="input-bar"
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="input-bar__chips">
        <fieldset className="type-chips">
          <legend className="visually-hidden">{t('input.typeLabel')}</legend>
          {TYPES.map((ty) => (
            <button
              key={ty}
              type="button"
              aria-pressed={type === ty}
              className={type === ty ? 'chip is-active' : 'chip'}
              onClick={() => {
                setType(ty);
                if (ty === 'log') setUnder(null);
                inputRef.current?.focus();
              }}
            >
              {t(`input.type.${ty}`)}
            </button>
          ))}
        </fieldset>
        {effectiveSpace && !under && (
          <label className="chip select-chip">
            <span className={`dot dot--${effectiveSpace.colour}`} aria-hidden="true" />
            <span className="visually-hidden">{t('input.space')}</span>
            <select
              value={effectiveSpace.id}
              onChange={(e) => {
                setSpaceId(e.target.value);
                localStorage.setItem(SPACE_KEY, e.target.value);
                inputRef.current?.focus();
              }}
            >
              {active.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      <div className="input-bar__line">
        {under && (
          <button
            type="button"
            className="chip chip--under"
            onClick={() => setUnder(null)}
            aria-label={t('input.removeUnder')}
          >
            <CornerDownRight size={14} aria-hidden="true" />
            <span className="chip__text">{t('input.under', { task: under.body })}</span>
            <X size={14} aria-hidden="true" />
          </button>
        )}
        <input
          ref={inputRef}
          className="input-bar__field"
          // biome-ignore lint/a11y/noAutofocus: SPEC §1 principle 1, the cursor starts in the input box
          autoFocus
          value={text}
          onChange={(e) => setText(e.target.value)}
          aria-label={t(`input.placeholder.${type}`)}
          placeholder={`${t(`input.placeholder.${type}`)}${type === 'task' ? `   ${t('input.hint')}` : ''}`}
          enterKeyHint="done"
          autoComplete="off"
          onKeyDown={(e) => {
            if (e.key === 'Tab' && !e.shiftKey && text.trim() && canNest) {
              const target = nestCandidate(lastAdded);
              if (target) {
                e.preventDefault();
                setUnder(target);
              }
            } else if (e.key === 'Tab' && e.shiftKey && under) {
              e.preventDefault();
              setUnder(null);
            } else if (e.key === 'Escape' && under) {
              e.stopPropagation();
              setUnder(null);
            }
          }}
        />
      </div>

      {(parsed.plannedDay || parsed.important || parsed.time) && (
        <div className="input-bar__parsed" aria-live="polite">
          {parsed.plannedDay && parsed.plannedRaw && (
            <button
              type="button"
              className="chip chip--small"
              onClick={() => removeToken(parsed.plannedRaw as string)}
              aria-label={t('input.remove', {
                what: t('input.plannedFor', { day: relDay(parsed.plannedDay) }),
              })}
            >
              <CalendarDays size={14} aria-hidden="true" />
              {t('input.plannedFor', { day: relDay(parsed.plannedDay) })}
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
          {parsed.time && (
            <span className="chip chip--small">
              <Clock size={14} aria-hidden="true" />
              {t('input.at', { time: parsed.time })}
            </span>
          )}
        </div>
      )}

      <button
        type="submit"
        className="input-bar__add"
        disabled={!parsed.body}
        aria-label={t('input.add')}
      >
        <span className="input-bar__add-label">{t('input.add')}</span>
        <Plus className="input-bar__add-icon" size={22} aria-hidden="true" />
      </button>
    </form>
  );
}
