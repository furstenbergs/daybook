import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Status } from '../../shared/api';

/** Every task shows a checkbox (SPEC T-1). Tick = done; tick again = open. "Doing" is indeterminate. */
export function Checkbox({
  status,
  label,
  onToggle,
  disabled,
}: {
  status: Status | null;
  label: string;
  onToggle: () => void;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLInputElement>(null);
  // Flip instantly on click; the server state takes over when it arrives.
  const [done, setDone] = useState(status === 'done');
  useEffect(() => setDone(status === 'done'), [status]);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = status === 'doing' && !done;
  }, [status, done]);

  return (
    <label className={`checkbox checkbox--${status ?? 'open'}`}>
      <input
        ref={ref}
        type="checkbox"
        checked={done}
        disabled={disabled}
        aria-label={
          done ? t('task.markOpen', { task: label }) : t('task.markDone', { task: label })
        }
        onClick={(e) => e.stopPropagation()}
        onChange={() => {
          setDone((d) => !d);
          onToggle();
        }}
      />
    </label>
  );
}
