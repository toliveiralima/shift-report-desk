import {
  AlertCircle,
  Archive,
  ArrowDown,
  CheckCircle2,
  Minus,
  Repeat,
} from 'lucide-react';
import type { PendingImpact, PendingStatus } from '../types/shift.ts';

export function ImpactBadge({
  impact,
  compact = false,
}: {
  impact: PendingImpact;
  compact?: boolean;
}) {
  if (impact === 'alto') {
    return (
      <span className="inline-flex items-center gap-1 text-sr-danger text-[12px] font-semibold whitespace-nowrap shrink-0">
        <AlertCircle className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Alto' : 'Impacto Alto'}</span>
      </span>
    );
  }
  if (impact === 'medio') {
    return (
      <span className="inline-flex items-center gap-1 text-sr-warning text-[12px] font-semibold whitespace-nowrap shrink-0">
        <Minus className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>{compact ? 'Médio' : 'Impacto Médio'}</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 text-sr-muted text-[12px] font-semibold whitespace-nowrap shrink-0">
      <ArrowDown className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
      <span>{compact ? 'Baixo' : 'Impacto Baixo'}</span>
    </span>
  );
}

export function PendingStatusBadge({
  status,
  transferredFromCode,
  concludedInShiftCode,
}: {
  status: PendingStatus;
  transferredFromCode?: string | null;
  concludedInShiftCode?: string | null;
}) {
  if (status === 'transferred') {
    return (
      <span className="inline-flex items-center gap-1 text-sr-warning text-[12px] font-semibold whitespace-nowrap shrink-0">
        <Repeat className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>
          {transferredFromCode
            ? `Transferida do ${transferredFromCode}`
            : 'Transferida'}
        </span>
      </span>
    );
  }
  if (status === 'done') {
    return (
      <span className="inline-flex items-center gap-1 text-sr-success text-[12px] font-semibold whitespace-nowrap shrink-0">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>
          {concludedInShiftCode
            ? `Concluída no ${concludedInShiftCode}`
            : 'Concluída'}
        </span>
      </span>
    );
  }
  if (status === 'archived') {
    return (
      <span className="inline-flex items-center gap-1 text-sr-danger text-[12px] font-semibold whitespace-nowrap shrink-0">
        <Archive className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />
        <span>Arquivada</span>
      </span>
    );
  }
  return (
    <span className="text-[12px] font-semibold text-sr-muted whitespace-nowrap">
      Criada neste turno
    </span>
  );
}
