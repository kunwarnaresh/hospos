import type { DietaryType } from '@hospos/shared';
import { cn } from '@/lib/utils';

const MARK: Record<DietaryType, { label: string; color: string; letter: string }> = {
  VEG: { label: 'Vegetarian', color: 'border-ok text-ok', letter: '●' },
  VEGAN: { label: 'Vegan', color: 'border-ok text-ok', letter: 'V' },
  JAIN: { label: 'Jain', color: 'border-ok text-ok', letter: 'J' },
  EGG: { label: 'Contains egg', color: 'border-busy text-busy', letter: '●' },
  NON_VEG: { label: 'Non-vegetarian', color: 'border-dirty text-dirty', letter: '▲' },
};

/** Shape and letter differ as well as colour, for colour-blind staff. */
export function DietMark({ type }: { type: DietaryType }) {
  const mark = MARK[type];
  return (
    <span role="img" aria-label={mark.label} title={mark.label}
      className={cn('inline-grid size-4 shrink-0 place-items-center rounded-sm border-2 text-[8px] font-black leading-none', mark.color)}>
      {mark.letter}
    </span>
  );
}
