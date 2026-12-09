import type { EntryDto, SpaceDto } from '../../shared/api';
import { navigate } from '../lib/router';
import { EntryBody } from './EntryBody';
import { SpaceTag } from './SpaceTag';
import { OpenButton } from './TaskRow';

export function NoteRow({
  entry,
  space,
  selected,
}: {
  entry: EntryDto;
  space: SpaceDto | undefined;
  selected: boolean;
}) {
  const open = () => navigate({ entry: entry.id });
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: pointer shortcut; keyboard users use the details button
    // biome-ignore lint/a11y/useKeyWithClickEvents: keyboard users use the details button
    <div
      data-entry-id={entry.id}
      className={`row row--note ${selected ? 'is-selected' : ''}`}
      onClick={(e) => {
        if (!(e.target as HTMLElement).closest('a, button')) open();
      }}
    >
      {entry.type === 'log' && <span className="row__time">{entry.time}</span>}
      <div className="row__main">
        <EntryBody body={entry.body} />
      </div>
      <SpaceTag space={space} />
      <OpenButton label={entry.body} onOpen={open} />
    </div>
  );
}
