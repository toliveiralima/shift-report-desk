import { useEffect, useId, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';

export interface FieldErrorItem {
  fieldId: string;
  message: string;
}

interface ErrorSummaryProps {
  title?: string;
  errors: FieldErrorItem[];
  /** Increment or change key when a new submission fails so focus moves to the summary. */
  focusKey?: number;
}

/**
 * GOV.UK-inspired accessible error summary.
 * Links directly to invalid inputs so keyboard and mobile operators can jump to each field.
 */
export function ErrorSummary({
  title = 'Há pendências neste formulário',
  errors,
  focusKey = 0,
}: ErrorSummaryProps) {
  const titleId = useId();
  const containerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (errors.length > 0 && focusKey > 0) {
      containerRef.current?.focus();
    }
  }, [errors.length, focusKey]);

  if (errors.length === 0) return null;

  const focusField = (fieldId: string) => {
    const el = document.getElementById(fieldId);
    if (!el) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'center' });
    el.focus();
  };

  return (
    <div
      ref={containerRef}
      tabIndex={-1}
      role="alert"
      aria-labelledby={titleId}
      className="p-4 rounded-xl sr-badge-danger flex flex-col gap-2 focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-sr-focus"
    >
      <div className="flex items-center gap-2">
        <AlertTriangle className="w-5 h-5 shrink-0" aria-hidden="true" />
        <h2
          id={titleId}
          className="text-[14px] font-bold leading-snug"
        >
          {title}
        </h2>
      </div>
      <ul className="list-disc pl-6 flex flex-col gap-1 text-[13px]">
        {errors.map((err, idx) => (
          <li key={`${err.fieldId}-${idx}`}>
            <button
              type="button"
              onClick={() => focusField(err.fieldId)}
              className="underline font-semibold text-left hover:opacity-85 min-h-[44px] inline-flex items-center py-1 cursor-pointer"
            >
              {err.message}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
