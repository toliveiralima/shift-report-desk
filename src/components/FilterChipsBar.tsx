import { X } from 'lucide-react';

export interface ActiveFilterChip {
  id: string;
  label: string;
  onRemove: () => void;
}

interface FilterChipsBarProps {
  resultCount: number;
  totalCount: number;
  singularLabel: string;
  pluralLabel: string;
  chips: ActiveFilterChip[];
  onClearAll?: () => void;
}

/**
 * Compact industrial results bar with >=44px interactive filter removal and reset.
 */
export function FilterChipsBar({
  resultCount,
  totalCount,
  singularLabel,
  pluralLabel,
  chips,
  onClearAll,
}: FilterChipsBarProps) {
  const noun = resultCount === 1 ? singularLabel : pluralLabel;
  const hasChips = chips.length > 0;

  return (
    <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
      <div className="flex flex-wrap items-center gap-2 min-w-0">
        <span
          role="status"
          aria-live="polite"
          className="font-mono tabular-nums text-sr-muted min-h-[44px] inline-flex items-center"
        >
          <strong className="font-semibold text-sr-text mr-1">{resultCount}</strong>
          {totalCount !== resultCount ? `de ${totalCount} ` : ''}
          {noun}
        </span>

        {hasChips && (
          <div
            className="flex flex-wrap items-center gap-1.5"
            aria-label="Filtros ativos"
          >
            {chips.map((chip) => (
              <button
                key={chip.id}
                type="button"
                onClick={chip.onRemove}
                aria-label={`Remover filtro ${chip.label}`}
                className="inline-flex items-center gap-1.5 min-h-[44px] px-3 py-1 rounded-md bg-sr-secondary-bg border border-sr-border text-sr-link text-[12px] font-semibold cursor-pointer hover:bg-sr-secondary-hover transition-colors"
              >
                <span className="truncate max-w-[180px]">{chip.label}</span>
                <X className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
              </button>
            ))}
          </div>
        )}
      </div>

      {hasChips && onClearAll && (
        <button
          type="button"
          onClick={onClearAll}
          className="sr-link text-[12px] min-h-[44px] inline-flex items-center px-2 whitespace-nowrap"
        >
          Limpar filtros
        </button>
      )}
    </div>
  );
}
