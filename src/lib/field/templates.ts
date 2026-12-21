import type { TemplateDef } from '../../types/shift.ts';

export const DEMO_IMAGES = {
  motorAntes: '/src/assets/images/motor_antes_1797749728122.jpg',
  motorDepois: '/src/assets/images/motor_depois_1797749728130.jpg',
  qgbtAntes: '/src/assets/images/qgbt_antes_1797749730408.jpg',
  compressorFiltro: '/src/assets/images/compressor_filtro_1797749728874.jpg',
} as const;

export const MVP_TEMPLATES: TemplateDef[] = [
  {
    id: 'tpl-motor-preventiva',
    category: 'Padrão · Mecânica',
    title: 'Inspeção Preventiva de Motor',
    titleEn: 'Preventive Motor Inspection',
    description:
      'Contexto, observações, 2 fotos (Antes/Depois), ações, recomendações e responsável.',
    descriptionEn:
      'Context, observations, 2 photos (Before/After), actions, recommendations, and assignee.',
    defaultEquipment: 'Motor Trifásico Bomba B-02 (15 CV)',
    defaultLocation: 'Casa de Bombas',
    defaultObservations:
      'Descreva estado visual da carcaça, vedação do mancal, ruído e temperatura observados.',
    defaultActions:
      'Registre limpeza, ajustes mecânicos, substituição de componentes e testes realizados.',
    defaultRecommendations:
      'Informe prazo de reinspeção e cuidados operacionais recomendados.',
    featured: true,
  },
  {
    id: 'tpl-qgbt-termografia',
    category: 'Elétrica',
    title: 'Termografia de Quadro (QGBT)',
    titleEn: 'Switchgear Thermography (LVDB)',
    description:
      'Leitura térmica resumida, 2 termogramas no A4 e anexos complementares no ZIP.',
    descriptionEn:
      'Summary thermal readings, 2 images on A4, and supplementary annexes inside ZIP.',
    defaultEquipment: 'Quadro Geral QGBT-03 (415V)',
    defaultLocation: 'Subestação Auxiliar',
    defaultObservations:
      'Registre temperatura máxima medida nos barramentos, disjuntores e conexões principais.',
    defaultActions:
      'Informe reaperto controlado, limpeza interna e inspeção de terminais.',
    defaultRecommendations:
      'Agendar acompanhamento térmico no próximo ciclo de carga máxima.',
    featured: false,
  },
  {
    id: 'tpl-atendimento-geral',
    category: 'Corretiva',
    title: 'Atendimento Técnico Geral',
    titleEn: 'General Field Service Call',
    description:
      'Registro rápido de visita em campo com checklist de completude e 1 página A4.',
    descriptionEn:
      'Fast field visit record with completeness checklist and strict 1-page A4 output.',
    defaultEquipment: 'Equipamento / Ativo em campo',
    defaultLocation: 'Unidade operacional',
    defaultObservations:
      'Sintoma reportado e condição encontrada na chegada ao local.',
    defaultActions: 'Intervenção executada e verificação funcional pós-serviço.',
    defaultRecommendations:
      'Orientações de operação ou necessidade de peça sobressalente.',
    featured: false,
  },
];

export const ROADMAP_ITEMS = [
  'OCR automático em placas de identificação e etiquetas',
  'Sugestão de redação técnica via modelo local/opt-in (sem preenchimento automático sem revisão)',
  'Templates avançados personalizáveis e compartilhamento controlado',
  'Integração direta com registros de turno, ocorrências e pendências unificadas',
] as const;

export const ROADMAP_ITEMS_EN = [
  'Automatic OCR on equipment nameplates and labels',
  'Optional technical drafting suggestions (opt-in)',
  'Advanced customizable templates and controlled sharing',
  'Direct integration with unified shifts, occurrences, and pending items',
] as const;
