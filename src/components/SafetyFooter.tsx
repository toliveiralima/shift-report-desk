import { getTimezoneDisplayLabel } from '../lib/date.ts';
import { UI_TEXT } from '../lib/i18n.ts';
import type { LanguageId, TimezoneId } from '../types/shift.ts';

interface SafetyFooterProps {
  timezone: TimezoneId;
  language: LanguageId;
  rightLabelOverride?: string;
}

export function SafetyFooter({
  timezone,
  language,
  rightLabelOverride,
}: SafetyFooterProps) {
  const t = UI_TEXT[language];
  return (
    <footer className="mt-auto pt-4 border-t border-sr-border flex flex-wrap items-center justify-between gap-2 text-sr-muted">
      <p className="text-[12px] leading-relaxed max-w-3xl">{t.safetyNotice}</p>
      <span className="font-mono text-[12px] tabular-nums">
        {rightLabelOverride ??
          `${t.timezonePrefix}: ${getTimezoneDisplayLabel(timezone)}`}
      </span>
    </footer>
  );
}
