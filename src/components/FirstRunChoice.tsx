import { FlaskConical, FolderPlus, ShieldCheck } from 'lucide-react';
import type { LanguageId } from '../types/shift.ts';

interface FirstRunChoiceProps {
  language: LanguageId;
  isBusy: boolean;
  onChooseEmpty: () => void;
  onChooseDemo: () => void;
}

export function FirstRunChoice({
  language,
  isBusy,
  onChooseEmpty,
  onChooseDemo,
}: FirstRunChoiceProps) {
  const isEn = language === 'en';

  return (
    <div className="min-h-screen bg-sr-bg text-sr-text flex items-center justify-center p-4 sm:p-6">
      <main
        className="w-full max-w-2xl sr-card p-6 sm:p-8 flex flex-col gap-6"
        aria-labelledby="sr-onboarding-title"
      >
        <div className="flex items-center gap-3">
          <img
            src="/brand/simbolo-color.svg"
            alt=""
            width={40}
            height={40}
            className="w-10 h-10 shrink-0 rounded-lg"
            aria-hidden="true"
          />
          <div className="min-w-0">
            <h1
              id="sr-onboarding-title"
              className="font-headline text-[22px] sm:text-[26px] font-bold tracking-tight text-sr-text"
            >
              Shift Report Desk
            </h1>
            <p className="text-[13px] text-sr-muted">
              {isEn
                ? 'Local-first shift logs, handovers, and 1-page A4 field reports.'
                : 'Turnos, ocorrências, passagens e relatórios técnicos A4 no seu dispositivo.'}
            </p>
          </div>
        </div>

        <p className="text-[14px] leading-relaxed text-sr-muted">
          {isEn
            ? 'Choose how to initialize your local workspace. No fictional records will be added silently to an operational base.'
            : 'Escolha como deseja iniciar este ambiente local. Nenhum registro fictício será inserido automaticamente em uma base operacional.'}
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <section className="rounded-xl border border-sr-border bg-sr-surface-subtle p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-sr-link">
                <FolderPlus className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold text-sr-text">
                  {isEn ? 'Start empty' : 'Começar com ambiente vazio'}
                </h2>
              </div>
              <p className="text-[13px] leading-relaxed text-sr-muted">
                {isEn
                  ? 'Clean operational database ready to open your first shift and real field reports.'
                  : 'Base operacional limpa, pronta para abrir seu primeiro turno e registrar ocorrências e relatórios reais.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={onChooseEmpty}
              className="sr-btn-primary text-[13px] w-full justify-center"
            >
              {isEn ? 'Start empty workspace' : 'Começar com ambiente vazio'}
            </button>
          </section>

          <section className="rounded-xl border border-sr-border bg-sr-surface-subtle p-5 flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-2">
              <div className="flex items-center gap-2 text-sr-text">
                <FlaskConical className="w-5 h-5 shrink-0" aria-hidden="true" />
                <h2 className="text-[15px] font-semibold text-sr-text">
                  {isEn ? 'Explore demo' : 'Explorar demonstração'}
                </h2>
              </div>
              <p className="text-[13px] leading-relaxed text-sr-muted">
                {isEn
                  ? 'Loads labeled fictional shifts, pending items, and 3 A4 reports. You can remove only demo data anytime in Settings.'
                  : 'Carrega turnos, pendências e 3 relatórios A4 fictícios claramente rotulados. Você pode remover apenas os dados demo depois em Configurações.'}
              </p>
            </div>
            <button
              type="button"
              disabled={isBusy}
              onClick={onChooseDemo}
              className="sr-btn-secondary text-[13px] w-full justify-center"
            >
              {isBusy
                ? isEn
                  ? 'Loading...'
                  : 'Preparando...'
                : isEn
                  ? 'Explore demo data'
                  : 'Explorar demonstração'}
            </button>
          </section>
        </div>

        <div className="flex items-start gap-2 text-[12px] text-sr-muted pt-2 border-t border-sr-border-subtle">
          <ShieldCheck className="w-4 h-4 shrink-0 text-sr-link mt-0.5" aria-hidden="true" />
          <span>
            {isEn
              ? 'All data remains stored exclusively in this browser (IndexedDB), with offline support and no external servers.'
              : 'Todos os dados ficam armazenados exclusivamente neste navegador (IndexedDB), com suporte offline e sem envio a servidores externos.'}
          </span>
        </div>
      </main>
    </div>
  );
}
