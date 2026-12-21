import { useEffect, useRef } from 'react';
import { X } from 'lucide-react';
import { formatDateTimePtBR, shortHash } from '../../lib/field/crypto.ts';
import type { FieldEvidenceItem } from '../../types/shift.ts';
import { EvidenceImage } from './EvidenceImage.tsx';

interface EvidenceZoomModalProps {
  evidence: FieldEvidenceItem | null;
  onClose: () => void;
}

export function EvidenceZoomModal({ evidence, onClose }: EvidenceZoomModalProps) {
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!evidence) return;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeButtonRef.current?.focus();
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
        return;
      }
      if (e.key === 'Tab' && dialogRef.current) {
        const focusable = Array.from(
          dialogRef.current.querySelectorAll<HTMLElement>(
            'button:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
          ),
        ).filter((el) => el.getClientRects().length > 0);
        if (focusable.length === 0) {
          e.preventDefault();
          dialogRef.current.focus();
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (!(active instanceof HTMLElement) || !dialogRef.current.contains(active)) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        } else if (e.shiftKey && active === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown, true);
      opener?.focus();
    };
  }, [evidence, onClose]);

  if (!evidence) return null;

  const roleLabel =
    evidence.role === 'before'
      ? 'Antes'
      : evidence.role === 'after'
        ? 'Depois'
        : 'Anexo complementar';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="sr-zoom-dialog-title"
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6 bg-sr-backdrop"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={dialogRef}
        tabIndex={-1}
        className="w-full max-w-3xl max-h-[92vh] rounded-xl bg-sr-surface-elevated border border-sr-border shadow-xl flex flex-col overflow-hidden focus:outline-none"
      >
        <header className="px-4 py-3 border-b border-sr-border flex items-center justify-between gap-3">
          <div className="flex flex-col min-w-0">
            <h2
              id="sr-zoom-dialog-title"
              className="font-headline text-[16px] font-bold text-sr-text truncate"
            >
              {roleLabel} · {evidence.caption || evidence.originalFileName}
            </h2>
            <span className="font-mono text-[11px] text-sr-muted tabular-nums truncate">
              {evidence.originalFileName} · {formatDateTimePtBR(evidence.capturedAt)} · SHA-256{' '}
              {shortHash(evidence.sha256)}
            </span>
          </div>
          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Fechar ampliação da foto"
            className="sr-btn-secondary min-w-[44px] px-3 text-[13px] shrink-0"
          >
            <X className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Fechar</span>
          </button>
        </header>

        <div className="p-3 sm:p-4 overflow-auto bg-sr-bg flex items-center justify-center">
          <EvidenceImage
            evidence={evidence}
            alt={evidence.caption || evidence.originalFileName}
            className="max-w-full max-h-[70vh] w-auto h-auto object-contain rounded-md"
            eager
          />
        </div>
      </div>
    </div>
  );
}
