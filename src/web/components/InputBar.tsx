import { ChevronDown, Plus } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSpaces } from '../lib/queries';

type EntryType = 'task' | 'note' | 'log';
const TYPES: EntryType[] = ['task', 'note', 'log'];

/** The one input box (SPEC.md §1). Saving arrives in M2. */
export function InputBar() {
  const { t } = useTranslation();
  const spaces = useSpaces();
  const [type, setType] = useState<EntryType>('task');
  const space = spaces.data?.find((s) => !s.archivedAt);

  return (
    <form className="input-bar" onSubmit={(e) => e.preventDefault()}>
      <div className="input-bar__chips">
        <div className="type-chips">
          {TYPES.map((ty) => (
            <button
              key={ty}
              type="button"
              aria-pressed={type === ty}
              className={type === ty ? 'chip is-active' : 'chip'}
              onClick={() => setType(ty)}
            >
              {t(`input.type.${ty}`)}
            </button>
          ))}
        </div>
        {space && (
          <button type="button" className="chip space-chip" aria-label={t('input.space')}>
            <span className={`dot dot--${space.colour}`} aria-hidden="true" />
            {space.name}
            <ChevronDown size={14} aria-hidden="true" />
          </button>
        )}
      </div>
      <input
        className="input-bar__field"
        // Principle 1: the cursor starts in the input box.
        // biome-ignore lint/a11y/noAutofocus: core product requirement (SPEC.md §1)
        autoFocus
        aria-label={t(`input.placeholder.${type}`)}
        placeholder={`${t(`input.placeholder.${type}`)}   ${type === 'task' ? t('input.hint') : ''}`}
      />
      <button type="submit" className="input-bar__add">
        <span className="input-bar__add-label">{t('input.add')}</span>
        <Plus className="input-bar__add-icon" size={22} aria-label={t('input.add')} />
      </button>
    </form>
  );
}
