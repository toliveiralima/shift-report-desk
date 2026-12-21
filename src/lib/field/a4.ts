import { jsPDF } from 'jspdf';
import type {
  A4FitMetrics,
  FieldEvidenceItem,
  FieldRecord,
  FieldRecordStatus,
} from '../../types/shift.ts';
import { formatDateTimePtBR } from './crypto.ts';

/**
 * Single source of truth for strict 1-page A4 geometry (210mm x 297mm).
 * Used identically by:
 *   1. List / Overview status derivation (deriveRecordStatus)
 *   2. Editor live validation banner & PDF/ZIP blocker
 *   3. Scaled A4 preview sheet rendering
 *   4. Real jsPDF 1-page export (generateOnePagePdfBlob)
 */
export const A4_GEOMETRY = {
  PAGE_WIDTH_MM: 210,
  PAGE_HEIGHT_MM: 297,
  MARGIN_MM: 16,
  CONTENT_WIDTH_MM: 178, // 210 - 16 * 2
  HEADER_HEIGHT_MM: 14,
  CONTEXT_GAP_TOP_MM: 6,
  CONTEXT_MIN_HEIGHT_MM: 18,
  CONTEXT_PAD_Y_MM: 4.5,
  CONTEXT_GAP_BOTTOM_MM: 6,
  SECTION_TITLE_FONT_PT: 10,
  SECTION_HEADING_HEIGHT_MM: 6.8,
  BODY_FONT_PT: 10,
  BODY_LINE_HEIGHT_MM: 4.8,
  SECTION_GAP_BOTTOM_MM: 5,
  PHOTO_COL_GAP_MM: 6,
  PHOTO_MIN_IMG_MM: 48,
  PHOTO_MAX_IMG_MM: 72,
  PHOTO_CAPTION_FONT_PT: 8,
  PHOTO_CAPTION_LINE_MM: 3.6,
  PHOTO_CAPTION_PAD_MM: 6.4,
  PHOTO_EMPTY_BOX_MM: 22,
  FOOTER_RESERVED_MM: 22, // y = 275mm starts footer divider
  SAFE_BOTTOM_GAP_MM: 4, // safe breathing space above footer line (y <= 271mm)
  SAFETY_TOLERANCE_MM: 0, // zero false-positive tolerance
} as const;

export const A4_SAFE_BOTTOM_MM =
  A4_GEOMETRY.PAGE_HEIGHT_MM -
  A4_GEOMETRY.FOOTER_RESERVED_MM -
  A4_GEOMETRY.SAFE_BOTTOM_GAP_MM; // 271mm

export const A4_AVAILABLE_HEIGHT_MM =
  A4_SAFE_BOTTOM_MM - A4_GEOMETRY.MARGIN_MM; // 255mm

export interface A4PhotoLayout {
  evidence: FieldEvidenceItem;
  captionLines: string[];
  captionHeightMm: number;
}

export interface A4SectionUsage {
  key: 'context' | 'observations' | 'actions' | 'photos';
  label: string;
  mm: number;
  percentOfPage: number;
  lines?: number;
}

export interface A4LayoutPlan {
  headerY: number;
  contextY: number;
  contextHeightMm: number;
  equipLines: string[];
  dateOriginText: string;
  obsHeadingY: number;
  obsBodyY: number;
  obsLines: string[];
  obsHeightMm: number;
  actHeadingY: number;
  actBodyY: number;
  actLines: string[];
  actHeightMm: number;
  combinedActionsText: string;
  photosHeadingY: number;
  photosBoxY: number;
  photoImgHeightMm: number;
  photoCardHeightMm: number;
  photoItems: A4PhotoLayout[];
  footerY: number;
  safeBottomMm: number;
  requiredBottomMm: number;
  sectionBreakdown: A4SectionUsage[];
  metrics: A4FitMetrics;
}

let cachedMeasureDoc: jsPDF | null = null;

function getMeasureDoc(): jsPDF {
  if (!cachedMeasureDoc) {
    cachedMeasureDoc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
    });
  }
  return cachedMeasureDoc;
}

export function getOriginLabelPtBR(origin: FieldRecord['timestampOrigin']): string {
  if (origin === 'device') return 'Dispositivo';
  if (origin === 'exif') return 'EXIF';
  return 'Informado';
}

export function buildCombinedActionsText(record: FieldRecord): string {
  return [
    record.actionsExecuted.trim(),
    record.recommendations.trim()
      ? `Recomendações: ${record.recommendations.trim()}`
      : '',
    record.annexNotes.trim()
      ? '(Há conteúdo complementar no Anexo PDF/ZIP deste pacote.)'
      : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

function wrapLines(
  doc: jsPDF,
  text: string,
  widthMm: number,
  font: 'helvetica' | 'courier',
  style: 'normal' | 'bold',
  fontSizePt: number,
): string[] {
  doc.setFont(font, style);
  doc.setFontSize(fontSizePt);
  const raw = text.trim() || '';
  if (!raw) return [];
  return doc.splitTextToSize(raw, widthMm) as string[];
}

export function computeA4Layout(
  record: FieldRecord,
  options?: { simulateOverflow?: boolean },
): A4LayoutPlan {
  const doc = getMeasureDoc();
  const G = A4_GEOMETRY;

  const headerY = G.MARGIN_MM;
  const contextY = headerY + G.HEADER_HEIGHT_MM + G.CONTEXT_GAP_TOP_MM;

  const equipLine = `${record.equipment} · ${record.locationLabel}`;
  const equipLines = wrapLines(
    doc,
    equipLine,
    G.CONTENT_WIDTH_MM * 0.52,
    'helvetica',
    'normal',
    9.5,
  );
  const dateOriginText = `${formatDateTimePtBR(record.occurredAt)} (${getOriginLabelPtBR(
    record.timestampOrigin,
  )})`;
  const contextHeightMm = Math.max(
    G.CONTEXT_MIN_HEIGHT_MM,
    G.CONTEXT_PAD_Y_MM * 2 + Math.max(2, equipLines.length) * 4.2 + 1.5,
  );

  // Section 1: Observations
  const obsHeadingY = contextY + contextHeightMm + G.CONTEXT_GAP_BOTTOM_MM;
  const obsBodyY = obsHeadingY + G.SECTION_HEADING_HEIGHT_MM;
  const obsText = record.observations.trim() || 'Sem registro informado.';
  const obsLines = wrapLines(
    doc,
    obsText,
    G.CONTENT_WIDTH_MM,
    'helvetica',
    'normal',
    G.BODY_FONT_PT,
  );
  const obsHeightMm = Math.max(1, obsLines.length) * G.BODY_LINE_HEIGHT_MM;

  // Section 2: Actions + Recommendations (+ annex note)
  const combinedActionsText = buildCombinedActionsText(record) || 'Sem ações registradas.';
  const actHeadingY = obsBodyY + obsHeightMm + G.SECTION_GAP_BOTTOM_MM;
  const actBodyY = actHeadingY + G.SECTION_HEADING_HEIGHT_MM;
  const actLines = wrapLines(
    doc,
    combinedActionsText,
    G.CONTENT_WIDTH_MM,
    'helvetica',
    'normal',
    G.BODY_FONT_PT,
  );
  const actHeightMm = Math.max(1, actLines.length) * G.BODY_LINE_HEIGHT_MM;

  // Section 3: Representative Photos (max 2)
  const a4Photos = record.evidences.filter((e) => e.includeInA4).slice(0, 2);
  const photosHeadingY = actBodyY + actHeightMm + G.SECTION_GAP_BOTTOM_MM;
  const photosBoxY = photosHeadingY + G.SECTION_HEADING_HEIGHT_MM;
  const boxW = (G.CONTENT_WIDTH_MM - G.PHOTO_COL_GAP_MM) / 2;

  const photoItems: A4PhotoLayout[] = a4Photos.map((ev) => {
    const roleLabel =
      ev.role === 'before' ? 'Antes' : ev.role === 'after' ? 'Depois' : 'Anexo';
    const fullCaption = `${roleLabel}: ${ev.caption || ev.originalFileName}`;
    const captionLines = wrapLines(
      doc,
      fullCaption,
      boxW - 5,
      'helvetica',
      'normal',
      G.PHOTO_CAPTION_FONT_PT,
    );
    const captionHeightMm = Math.max(
      14,
      Math.max(1, captionLines.length) * G.PHOTO_CAPTION_LINE_MM + G.PHOTO_CAPTION_PAD_MM,
    );
    return {
      evidence: ev,
      captionLines,
      captionHeightMm,
    };
  });

  const maxCaptionHeightMm =
    photoItems.length > 0
      ? Math.max(...photoItems.map((p) => p.captionHeightMm))
      : 0;

  let requiredBottomMm: number;
  let photoImgHeightMm: number;
  let photoCardHeightMm: number;

  if (photoItems.length === 0) {
    photoImgHeightMm = 0;
    photoCardHeightMm = G.PHOTO_EMPTY_BOX_MM;
    requiredBottomMm = photosBoxY + G.PHOTO_EMPTY_BOX_MM;
  } else {
    requiredBottomMm = photosBoxY + G.PHOTO_MIN_IMG_MM + maxCaptionHeightMm;
    const roomForImg = A4_SAFE_BOTTOM_MM - photosBoxY - maxCaptionHeightMm;
    photoImgHeightMm = Math.min(
      G.PHOTO_MAX_IMG_MM,
      Math.max(G.PHOTO_MIN_IMG_MM, roomForImg),
    );
    photoCardHeightMm = photoImgHeightMm + maxCaptionHeightMm;
  }

  const effectiveRequiredBottomMm = options?.simulateOverflow
    ? A4_SAFE_BOTTOM_MM + 6 * G.BODY_LINE_HEIGHT_MM
    : requiredBottomMm;

  const overflowMm = Math.max(0, effectiveRequiredBottomMm - A4_SAFE_BOTTOM_MM);
  const remainingMm = Math.max(0, A4_SAFE_BOTTOM_MM - effectiveRequiredBottomMm);
  const fits = overflowMm <= G.SAFETY_TOLERANCE_MM;

  const usedHeightMm = effectiveRequiredBottomMm - G.MARGIN_MM;
  const usedPercentExact = (usedHeightMm / A4_AVAILABLE_HEIGHT_MM) * 100;
  const remainingPercentExact = (remainingMm / A4_AVAILABLE_HEIGHT_MM) * 100;

  const usedPercent = fits
    ? Math.min(100, Math.round(usedPercentExact * 10) / 10)
    : Math.max(101, Math.round(usedPercentExact));
  const remainingPercent = fits
    ? Math.max(0, Math.round(remainingPercentExact * 10) / 10)
    : 0;

  const roundedOverflowMm = Math.round(overflowMm * 100) / 100;
  const roundedRemainingMm = Math.round(remainingMm * 100) / 100;

  const estimatedLinesDelta = fits
    ? Math.max(0, Math.floor((roundedRemainingMm + 1e-6) / G.BODY_LINE_HEIGHT_MM))
    : Math.max(1, Math.ceil((roundedOverflowMm - 1e-6) / G.BODY_LINE_HEIGHT_MM));

  const metrics: A4FitMetrics = {
    fits,
    overflowPx: Math.round(overflowMm * 3.7795275591),
    overflowMm: Math.round(overflowMm * 10) / 10,
    remainingMm: Math.round(remainingMm * 10) / 10,
    remainingPercent,
    estimatedLinesDelta,
    usedPercent,
    requiredBottomMm: Math.round(effectiveRequiredBottomMm * 10) / 10,
    safeBottomMm: A4_SAFE_BOTTOM_MM,
  };

  const contextBlockMm =
    G.HEADER_HEIGHT_MM + G.CONTEXT_GAP_TOP_MM + contextHeightMm + G.CONTEXT_GAP_BOTTOM_MM;
  const obsBlockMm = G.SECTION_HEADING_HEIGHT_MM + obsHeightMm + G.SECTION_GAP_BOTTOM_MM;
  const actBlockMm = G.SECTION_HEADING_HEIGHT_MM + actHeightMm + G.SECTION_GAP_BOTTOM_MM;
  const photosBlockMm =
    photoItems.length === 0
      ? G.SECTION_HEADING_HEIGHT_MM + G.PHOTO_EMPTY_BOX_MM
      : G.SECTION_HEADING_HEIGHT_MM + G.PHOTO_MIN_IMG_MM + maxCaptionHeightMm;

  const round1 = (n: number) => Math.round(n * 10) / 10;
  const sectionBreakdown: A4SectionUsage[] = [
    {
      key: 'context',
      label: 'Cabeçalho e contexto',
      mm: round1(contextBlockMm),
      percentOfPage: round1((contextBlockMm / A4_AVAILABLE_HEIGHT_MM) * 100),
    },
    {
      key: 'observations',
      label: 'Observações',
      mm: round1(obsBlockMm),
      percentOfPage: round1((obsBlockMm / A4_AVAILABLE_HEIGHT_MM) * 100),
      lines: Math.max(1, obsLines.length),
    },
    {
      key: 'actions',
      label: 'Ações e recomendações',
      mm: round1(actBlockMm),
      percentOfPage: round1((actBlockMm / A4_AVAILABLE_HEIGHT_MM) * 100),
      lines: Math.max(1, actLines.length),
    },
    {
      key: 'photos',
      label: 'Evidências A4',
      mm: round1(photosBlockMm),
      percentOfPage: round1((photosBlockMm / A4_AVAILABLE_HEIGHT_MM) * 100),
    },
  ];

  return {
    headerY,
    contextY,
    contextHeightMm,
    equipLines,
    dateOriginText,
    obsHeadingY,
    obsBodyY,
    obsLines,
    obsHeightMm,
    actHeadingY,
    actBodyY,
    actLines,
    actHeightMm,
    combinedActionsText,
    photosHeadingY,
    photosBoxY,
    photoImgHeightMm,
    photoCardHeightMm,
    photoItems,
    footerY: G.PAGE_HEIGHT_MM - G.FOOTER_RESERVED_MM,
    safeBottomMm: A4_SAFE_BOTTOM_MM,
    requiredBottomMm: effectiveRequiredBottomMm,
    sectionBreakdown,
    metrics,
  };
}

export function deriveRecordStatus(record: FieldRecord): FieldRecordStatus {
  if (record.status === 'draft') {
    return 'draft';
  }
  const plan = computeA4Layout(record);
  if (!plan.metrics.fits) {
    return 'overflow';
  }
  if (record.lastExportedAt) {
    return 'exported';
  }
  return 'a4-ok';
}

export function formatRemainingPercent(metrics: A4FitMetrics): string {
  if (!metrics.fits) return '0%';
  if (metrics.remainingMm > 0 && metrics.remainingPercent < 1) {
    return '<1%';
  }
  return `${Math.round(metrics.remainingPercent)}%`;
}

function splitAtSentenceBoundary(
  text: string,
  targetChars: number,
): { keep: string; overflow: string } {
  const clean = text.trim();
  if (clean.length <= targetChars) return { keep: clean, overflow: '' };

  const slice = clean.slice(0, targetChars);
  const lastPeriod = Math.max(
    slice.lastIndexOf('. '),
    slice.lastIndexOf('! '),
    slice.lastIndexOf('? '),
  );
  const splitIndex =
    lastPeriod > targetChars * 0.35 ? lastPeriod + 1 : slice.lastIndexOf(' ');
  const safeIndex = splitIndex > 0 ? splitIndex : targetChars;

  return {
    keep: clean.slice(0, safeIndex).trim(),
    overflow: clean.slice(safeIndex).trim(),
  };
}

/**
 * Deterministically moves excess text into annexNotes (preserved in ZIP) until
 * computeA4Layout(record).metrics.fits is strictly true with breathing room.
 * Never silently deletes or truncates any character.
 */
export function moveExcessToAnnex(record: FieldRecord): FieldRecord {
  const initialPlan = computeA4Layout(record);
  if (initialPlan.metrics.fits) {
    return {
      ...record,
      status: deriveRecordStatus({ ...record, status: 'a4-ok' }),
    };
  }

  let obsKeep = record.observations.trim();
  let actKeep = record.actionsExecuted.trim();
  let recKeep = record.recommendations.trim();
  const obsOverflowParts: string[] = [];
  const actOverflowParts: string[] = [];
  const recOverflowParts: string[] = [];

  const targetSafeBottom = A4_SAFE_BOTTOM_MM - A4_GEOMETRY.BODY_LINE_HEIGHT_MM;
  for (let attempt = 0; attempt < 18; attempt++) {
    const candidate: FieldRecord = {
      ...record,
      observations: obsKeep,
      actionsExecuted: actKeep,
      recommendations: recKeep,
      annexNotes: [
        record.annexNotes.trim(),
        obsOverflowParts.length ? '[Observações — continuação]' : '',
      ]
        .filter(Boolean)
        .join('\n'),
    };
    const plan = computeA4Layout(candidate);
    if (plan.metrics.fits && plan.requiredBottomMm <= targetSafeBottom) {
      break;
    }

    const lengths = [
      { key: 'obs' as const, len: obsKeep.length },
      { key: 'act' as const, len: actKeep.length },
      { key: 'rec' as const, len: recKeep.length },
    ].sort((a, b) => b.len - a.len);

    const longest = lengths[0];
    if (longest.len <= 80) break;

    const cutAt = Math.max(80, Math.floor(longest.len * 0.72));
    if (longest.key === 'obs') {
      const split = splitAtSentenceBoundary(obsKeep, cutAt);
      if (!split.overflow) break;
      obsKeep = split.keep;
      obsOverflowParts.unshift(split.overflow);
    } else if (longest.key === 'act') {
      const split = splitAtSentenceBoundary(actKeep, cutAt);
      if (!split.overflow) break;
      actKeep = split.keep;
      actOverflowParts.unshift(split.overflow);
    } else {
      const split = splitAtSentenceBoundary(recKeep, cutAt);
      if (!split.overflow) break;
      recKeep = split.keep;
      recOverflowParts.unshift(split.overflow);
    }
  }

  const annexBlocks: string[] = [];
  if (record.annexNotes.trim()) annexBlocks.push(record.annexNotes.trim());
  if (obsOverflowParts.length) {
    annexBlocks.push(`[Observações — continuação]\n${obsOverflowParts.join(' ')}`);
  }
  if (actOverflowParts.length) {
    annexBlocks.push(`[Ações executadas — continuação]\n${actOverflowParts.join(' ')}`);
  }
  if (recOverflowParts.length) {
    annexBlocks.push(`[Recomendações — continuação]\n${recOverflowParts.join(' ')}`);
  }

  const updated: FieldRecord = {
    ...record,
    observations: obsKeep,
    actionsExecuted: actKeep,
    recommendations: recKeep,
    annexNotes: annexBlocks.join('\n\n'),
  };

  return {
    ...updated,
    status: computeA4Layout(updated).metrics.fits ? 'a4-ok' : 'overflow',
  };
}
