import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  FileEdit,
} from 'lucide-react';
import type { FieldRecordStatus, LanguageId } from '../../types/shift.ts';

interface FieldStatusBadgeProps {
  status: FieldRecordStatus;
  locale: LanguageId;
}

const LABELS: Record<LanguageId, Record<FieldRecordStatus, string>> = {
  'pt-BR': {
    'a4-ok': '1 página OK',
    exported: 'Exportado PDF + ZIP',
    overflow: 'Excesso de conteúdo',
    draft: 'Rascunho offline',
  },
  en: {
    'a4-ok': '1 page OK',
    exported: 'Exported PDF + ZIP',
    overflow: 'Content overflow',
    draft: 'Offline draft',
  },
};

export function FieldStatusBadge({ status, locale }: FieldStatusBadgeProps) {
  const label = LABELS[locale]?.[status] ?? LABELS['pt-BR'][status];

  if (status === 'a4-ok') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm sr-badge-success text-[12px] font-semibold whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (status === 'exported') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm sr-badge-info text-[12px] font-semibold whitespace-nowrap shrink-0">
        <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  if (status === 'overflow') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm sr-badge-warning text-[12px] font-semibold whitespace-nowrap shrink-0">
        <AlertTriangle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{label}</span>
      </span>
    );
  }

  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm sr-badge-neutral text-[12px] font-semibold whitespace-nowrap shrink-0">
      <FileEdit className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
