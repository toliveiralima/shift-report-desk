import { MVP_TEMPLATES } from '../../lib/field/templates.ts';
import type { LanguageId, TemplateDef } from '../../types/shift.ts';

interface FieldTemplatesViewProps {
  locale: LanguageId;
  onUseTemplate: (template: TemplateDef) => void;
}

export function FieldTemplatesView({ locale, onUseTemplate }: FieldTemplatesViewProps) {
  return (
    <div className="flex flex-col gap-5">
      <section
        aria-label="Modelos operacionais para captura A4"
        className="grid grid-cols-1 md:grid-cols-3 gap-4"
      >
        {MVP_TEMPLATES.map((tpl) => (
          <article key={tpl.id} className="sr-card p-4 flex flex-col justify-between gap-4">
            <div className="flex flex-col gap-1.5">
              <span className="text-[12px] font-semibold text-sr-link">
                {tpl.category}
              </span>
              <h2 className="font-headline text-[16px] font-semibold text-sr-text">
                {locale === 'en' ? tpl.titleEn : tpl.title}
              </h2>
              <p className="text-[12px] leading-relaxed text-sr-muted">
                {locale === 'en' ? tpl.descriptionEn : tpl.description}
              </p>
            </div>
            <button
              type="button"
              onClick={() => onUseTemplate(tpl)}
              className={tpl.featured ? 'sr-btn-primary text-[13px]' : 'sr-btn-secondary text-[13px]'}
            >
              {locale === 'en' ? 'Use template' : 'Usar modelo'}
            </button>
          </article>
        ))}
      </section>

      <p className="text-[12px] text-sr-muted px-1">
        {locale === 'en'
          ? 'Templates pre-fill a new offline draft linked to the active shift without modifying closed records.'
          : 'Os modelos pré-preenchem um rascunho local vinculado ao turno aberto atual, sem alterar registros existentes.'}
      </p>
    </div>
  );
}
