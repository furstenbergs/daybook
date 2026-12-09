import type { SpaceDto } from '../../shared/api';

export function SpaceTag({ space }: { space: SpaceDto | undefined }) {
  if (!space) return null;
  return (
    <span className="space-tag">
      <span className={`dot dot--${space.colour}`} aria-hidden="true" />
      <span className="space-tag__name">{space.name}</span>
    </span>
  );
}
