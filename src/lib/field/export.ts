import { jsPDF } from 'jspdf';
import type JSZip from 'jszip';
import type {
  BackupManifest,
  BackupManifestFile,
  ChecklistItem,
  FieldEvidenceItem,
  FieldRecord,
  GeoLocationData,
  LegacyFieldAppSettings,
  RestorePreview,
  ShiftRecordDatabase,
} from '../../types/shift.ts';
import { A4_GEOMETRY, computeA4Layout } from './a4.ts';
import {
  ALLOWED_IMAGE_MIME_TYPES,
  blobToDataUrl,
  MAX_IMAGE_SIZE_BYTES,
  sha256Hex,
  shortHash,
  stripImageMetadata,
} from './crypto.ts';
import {
  commitAtomicRestore,
  DEFAULT_FIELD_SETTINGS,
  getAllBlobs,
  getAllDrafts,
  getAllRecords,
  getBlob,
  getSettings,
  saveSettings,
  type StoredBlob,
} from './db.ts';
import { mergeShiftRecordDatabases, migrateDatabaseToCurrent } from '../domain.ts';

export const MAX_BACKUP_FILE_BYTES = 100 * 1024 * 1024; // 100 MB
export const MAX_MANIFEST_JSON_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_BACKUP_UNCOMPRESSED_BYTES = 200 * 1024 * 1024; // 200 MB
export const MAX_BACKUP_RECORDS = 5000;
export const MAX_BACKUP_FILES = 10000;
export const MAX_BACKUP_ZIP_ENTRIES = MAX_BACKUP_FILES + 10;
export const MAX_MANIFEST_JSON_DEPTH = 24;

const SAFE_ID_RE = /^[A-Za-z0-9._-]{1,120}$/;
const SAFE_BLOB_PATH_RE = /^blobs\/([A-Za-z0-9._-]{1,120})$/;
const SAFE_SHA256_RE = /^[0-9a-f]{64}$/i;
const SAFE_DEMO_FALLBACK_RE = /^\/src\/assets\/images\/[a-zA-Z0-9._-]+$/;
const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

async function resolveEvidenceBlob(ev: FieldEvidenceItem): Promise<Blob | null> {
  try {
    const stored = await getBlob(ev.blobId);
    if (stored?.blob) return stored.blob;
  } catch {
    // IndexedDB unavailable
  }
  if (ev.fallbackUrl && SAFE_DEMO_FALLBACK_RE.test(ev.fallbackUrl)) {
    try {
      const res = await fetch(ev.fallbackUrl);
      const ct = res.headers.get('content-type') || '';
      if (res.ok && ct.toLowerCase().startsWith('image/')) {
        return await res.blob();
      }
    } catch {
      return null;
    }
  }
  return null;
}

export async function prepareExportImage(
  ev: FieldEvidenceItem,
  stripExif: boolean,
): Promise<{ blob: Blob; dataUrl: string; width: number; height: number } | null> {
  const raw = await resolveEvidenceBlob(ev);
  if (!raw) return null;
  if (stripExif) {
    try {
      return await stripImageMetadata(raw, { maxDimension: 1400, quality: 0.88 });
    } catch {
      throw new Error(
        `Não foi possível processar a imagem "${ev.originalFileName || ev.id}" para remover EXIF/GPS.`,
      );
    }
  }
  const dataUrl = await blobToDataUrl(raw);
  return {
    blob: raw,
    dataUrl,
    width: ev.width || 1280,
    height: ev.height || 960,
  };
}

/**
 * Generates a strict 1-page A4 PDF (210mm x 297mm) using jsPDF and the exact same
 * A4LayoutPlan used by the Editor and Record List.
 * Throws if content is empty or overflows 1 page so text is never truncated silently.
 */
export async function generateOnePagePdfBlob(
  record: FieldRecord,
  stripExif: boolean,
): Promise<Blob> {
  if (!record.id || !record.id.trim()) {
    throw new Error('Relatório inválido: identificador do registro ausente.');
  }
  const hasAnyContent = Boolean(
    record.equipment.trim() ||
      record.observations.trim() ||
      record.actionsExecuted.trim() ||
      record.recommendations.trim() ||
      record.evidences.length > 0,
  );
  if (!hasAnyContent) {
    throw new Error(
      'Exportação bloqueada: relatório vazio. Preencha ao menos equipamento e observações antes de exportar.',
    );
  }

  const plan = computeA4Layout(record);
  if (!plan.metrics.fits) {
    throw new Error(
      `Exportação bloqueada: excesso de +${plan.metrics.estimatedLinesDelta} linha(s) (${plan.metrics.overflowMm} mm) além de 1 página A4. Resuma o texto ou mova o excedente para o Anexo PDF/ZIP.`,
    );
  }

  const G = A4_GEOMETRY;
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
    compress: true,
  });

  const pageW = G.PAGE_WIDTH_MM;
  const margin = G.MARGIN_MM;
  const contentW = G.CONTENT_WIDTH_MM;
  const yHeader = plan.headerY;

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.setTextColor(15, 23, 42);
  doc.text('Shift Report Desk', margin, yHeader + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(71, 85, 105);
  const subtitleParts = ['Relatório Técnico de Campo (1 Página A4)'];
  if (record.shiftCode) subtitleParts.push(record.shiftCode);
  if (record.linkedPendingId) subtitleParts.push(record.linkedPendingId);
  doc.text(subtitleParts.join(' · '), margin, yHeader + 9.5);

  doc.setFont('courier', 'bold');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(`ID: ${record.id}`, pageW - margin, yHeader + 4.5, { align: 'right' });
  if (record.isDemo) {
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(8);
    doc.setTextColor(180, 83, 9);
    doc.text('Dados fictícios de demonstração', pageW - margin, yHeader + 9, {
      align: 'right',
    });
  }

  // Royal Blue divider rule matching Shift Report Desk accent
  doc.setDrawColor(65, 105, 225);
  doc.setLineWidth(0.7);
  doc.line(margin, yHeader + G.HEADER_HEIGHT_MM, pageW - margin, yHeader + G.HEADER_HEIGHT_MM);
  doc.setLineWidth(0.2);

  // Context grid box (Crisp light paper tint)
  doc.setFillColor(248, 250, 252);
  doc.setDrawColor(203, 213, 225);
  doc.roundedRect(margin, plan.contextY, contentW, plan.contextHeightMm, 1.5, 1.5, 'FD');

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Equipamento / Local', margin + 3.5, plan.contextY + 5.5);
  doc.text('Data / Origem', margin + contentW * 0.56, plan.contextY + 5.5);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(15, 23, 42);
  doc.text(plan.equipLines, margin + 3.5, plan.contextY + 10.5);

  doc.setFont('courier', 'normal');
  doc.setFontSize(9);
  doc.text(plan.dateOriginText, margin + contentW * 0.56, plan.contextY + 10.5);

  if (record.geoLocation?.consentGranted && !stripExif) {
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      `GPS (consentido): ${record.geoLocation.latitude.toFixed(5)}, ${record.geoLocation.longitude.toFixed(5)}`,
      margin + contentW * 0.56,
      plan.contextY + plan.contextHeightMm - 3,
    );
  } else {
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      stripExif ? 'EXIF/GPS removidos na exportação' : 'Originais preservados localmente',
      margin + contentW * 0.56,
      plan.contextY + plan.contextHeightMm - 3,
    );
  }

  // Section 1: Observations
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(G.SECTION_TITLE_FONT_PT);
  doc.setTextColor(15, 23, 42);
  doc.text('1. Observações essenciais', margin, plan.obsHeadingY);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, plan.obsHeadingY + 1.8, pageW - margin, plan.obsHeadingY + 1.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(G.BODY_FONT_PT);
  doc.setTextColor(15, 23, 42);
  doc.text(plan.obsLines, margin, plan.obsBodyY + 3.4, {
    lineHeightFactor: G.BODY_LINE_HEIGHT_MM / (G.BODY_FONT_PT * 0.352778),
  });

  // Section 2: Actions & Recommendations
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(G.SECTION_TITLE_FONT_PT);
  doc.setTextColor(15, 23, 42);
  doc.text('2. Ações executadas e recomendações', margin, plan.actHeadingY);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, plan.actHeadingY + 1.8, pageW - margin, plan.actHeadingY + 1.8);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(G.BODY_FONT_PT);
  doc.setTextColor(15, 23, 42);
  doc.text(plan.actLines, margin, plan.actBodyY + 3.4, {
    lineHeightFactor: G.BODY_LINE_HEIGHT_MM / (G.BODY_FONT_PT * 0.352778),
  });

  // Section 3: Representative Photos (max 2)
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(G.SECTION_TITLE_FONT_PT);
  doc.setTextColor(15, 23, 42);
  doc.text('3. Evidências representativas (Antes / Depois)', margin, plan.photosHeadingY);
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, plan.photosHeadingY + 1.8, pageW - margin, plan.photosHeadingY + 1.8);

  const boxW = (contentW - G.PHOTO_COL_GAP_MM) / 2;

  if (plan.photoItems.length === 0) {
    doc.setDrawColor(203, 213, 225);
    doc.setFillColor(248, 250, 252);
    doc.roundedRect(margin, plan.photosBoxY, contentW, G.PHOTO_EMPTY_BOX_MM, 1.5, 1.5, 'FD');
    doc.setFont('helvetica', 'normal');
    doc.setFontSize(9.5);
    doc.setTextColor(71, 85, 105);
    doc.text(
      'Nenhuma foto selecionada para o relatório principal A4.',
      margin + 4,
      plan.photosBoxY + 12.5,
    );
  } else {
    for (let i = 0; i < plan.photoItems.length; i++) {
      const item = plan.photoItems[i];
      const ev = item.evidence;
      const x = margin + i * (boxW + G.PHOTO_COL_GAP_MM);

      doc.setDrawColor(203, 213, 225);
      doc.setFillColor(248, 250, 252);
      doc.rect(x, plan.photosBoxY, boxW, plan.photoCardHeightMm, 'FD');

      const prepared = await prepareExportImage(ev, stripExif);
      if (prepared) {
        const format = prepared.blob.type.includes('png') ? 'PNG' : 'JPEG';
        doc.addImage(
          prepared.dataUrl,
          format,
          x + 0.5,
          plan.photosBoxY + 0.5,
          boxW - 1,
          plan.photoImgHeightMm - 1,
          undefined,
          'FAST',
        );
      } else {
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(8.5);
        doc.setTextColor(100, 116, 139);
        doc.text(
          'Imagem indisponível offline',
          x + boxW / 2,
          plan.photosBoxY + plan.photoImgHeightMm / 2,
          { align: 'center' },
        );
      }

      doc.setFont('helvetica', 'normal');
      doc.setFontSize(G.PHOTO_CAPTION_FONT_PT);
      doc.setTextColor(15, 23, 42);
      doc.text(item.captionLines, x + 2.5, plan.photosBoxY + plan.photoImgHeightMm + 4.8, {
        lineHeightFactor: G.PHOTO_CAPTION_LINE_MM / (G.PHOTO_CAPTION_FONT_PT * 0.352778),
      });
    }
  }

  // Footer locked to bottom of page 1
  const footerY = plan.footerY;
  doc.setDrawColor(203, 213, 225);
  doc.line(margin, footerY, pageW - margin, footerY);

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text('Responsável declarado', margin, footerY + 5);
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9);
  doc.setTextColor(15, 23, 42);
  doc.text(
    `${record.responsibleName}${record.responsibleRole ? ` · ${record.responsibleRole}` : ''}`,
    margin,
    footerY + 10,
  );

  doc.setFont('courier', 'normal');
  doc.setFontSize(8);
  doc.setTextColor(71, 85, 105);
  doc.text(shortHash(record.packageHash), pageW - margin, footerY + 5, {
    align: 'right',
  });
  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.5);
  doc.text('Página 1 de 1 · Shift Report Desk', pageW - margin, footerY + 10, {
    align: 'right',
  });

  if (doc.getNumberOfPages() !== 1) {
    throw new Error('Violação da regra de 1 página A4: mais de uma página gerada.');
  }

  return doc.output('blob');
}

export function triggerDownload(blob: Blob, fileName: string): void {
  if (
    typeof document === 'undefined' ||
    typeof URL === 'undefined' ||
    typeof URL.createObjectURL !== 'function'
  ) {
    throw new Error('Download de arquivo indisponível neste navegador.');
  }
  let url: string | null = null;
  let link: HTMLAnchorElement | null = null;
  try {
    url = URL.createObjectURL(blob);
    link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `Falha ao iniciar o download: ${err.message}`
        : 'Falha ao iniciar o download do arquivo.',
    );
  } finally {
    if (link && link.parentNode) {
      link.parentNode.removeChild(link);
    }
    if (url) {
      const targetUrl = url;
      setTimeout(() => URL.revokeObjectURL(targetUrl), 1500);
    }
  }
}

/**
 * Generates a downloadable ZIP package containing:
 * - Strict 1-page A4 PDF
 * - Structured JSON metadata
 * - Optional annex notes text file
 * - Sanitized exported evidence copies (EXIF/GPS stripped if enabled)
 * - SHA256SUMS.txt covering every file in the ZIP
 */
export async function generateRecordZipBlob(
  record: FieldRecord,
  stripExif: boolean,
  includeOriginals = false,
): Promise<{ blob: Blob; sha256: string; fileCount: number }> {
  const { default: JSZipCtor } = await import('jszip');
  const zip = new JSZipCtor();
  const sums: string[] = [];

  const addFileWithHash = async (path: string, data: Blob | string) => {
    zip.file(path, data);
    const hash = await sha256Hex(data);
    sums.push(`${hash}  ${path}`);
  };

  const pdfBlob = await generateOnePagePdfBlob(record, stripExif);
  await addFileWithHash(`relatorio-${record.id}.pdf`, pdfBlob);

  const sanitizedRecord = {
    ...record,
    geoLocation:
      stripExif && record.geoLocation
        ? { omittedForPrivacy: true, consentGranted: record.geoLocation.consentGranted }
        : record.geoLocation,
    exportedAt: new Date().toISOString(),
    exifStrippedOnExport: stripExif,
  };
  await addFileWithHash(
    `relatorio-${record.id}.json`,
    JSON.stringify(sanitizedRecord, null, 2),
  );

  if (record.annexNotes.trim()) {
    await addFileWithHash(
      `anexos/notas-complementares-${record.id}.txt`,
      `Shift Report Desk — Anexo Complementar\nID: ${record.id}\n\n${record.annexNotes}\n`,
    );
  }

  for (const ev of record.evidences) {
    const safeName = ev.originalFileName.replace(/[^a-zA-Z0-9._-]/g, '_');
    const prepared = await prepareExportImage(ev, stripExif);
    if (prepared) {
      await addFileWithHash(`evidencias-exportadas/${ev.role}-${safeName}`, prepared.blob);
    }
    if (includeOriginals) {
      const raw = await resolveEvidenceBlob(ev);
      if (raw) {
        await addFileWithHash(`evidencias-originais/${safeName}`, raw);
      }
    }
  }

  zip.file('SHA256SUMS.txt', `${sums.join('\n')}\n`);

  const blob = await zip.generateAsync({ type: 'blob' });
  const zipSha = await sha256Hex(blob);
  return {
    blob,
    sha256: zipSha,
    fileCount: sums.length + 1,
  };
}

function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (typeof val !== 'object' || val === null || Array.isArray(val)) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

function stripDangerousKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripDangerousKeys(item));
  }
  if (isPlainObject(value)) {
    const out: Record<string, unknown> = Object.create(null);
    for (const key of Object.keys(value)) {
      if (DANGEROUS_KEYS.has(key)) continue;
      out[key] = stripDangerousKeys(value[key]);
    }
    return { ...out };
  }
  return value;
}

function assertSafeJsonDepth(value: unknown, depth = 0): void {
  if (depth > MAX_MANIFEST_JSON_DEPTH) {
    throw new Error(
      `Manifesto JSON excede a profundidade máxima permitida (${MAX_MANIFEST_JSON_DEPTH}).`,
    );
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      assertSafeJsonDepth(item, depth + 1);
    }
    return;
  }
  if (isPlainObject(value)) {
    for (const key of Object.keys(value)) {
      assertSafeJsonDepth(value[key], depth + 1);
    }
  }
}

function isSafeZipEntryPath(entryPath: string): boolean {
  if (!entryPath || entryPath.length > 260) return false;
  if (entryPath.startsWith('/') || entryPath.startsWith('\\')) return false;
  if (entryPath.includes('\\') || entryPath.includes('\0') || entryPath.includes('//')) {
    return false;
  }
  if (/^[A-Za-z]:/.test(entryPath)) return false;
  if (/[\x00-\x1f\x7f]/.test(entryPath)) return false;
  const trimmed = entryPath.endsWith('/') ? entryPath.slice(0, -1) : entryPath;
  if (!trimmed) return false;
  const segments = trimmed.split('/');
  return segments.every((seg) => seg.length > 0 && seg !== '..' && seg !== '.');
}

function isAllowedBackupZipEntry(entryPath: string, isDir: boolean): boolean {
  if (isDir) {
    return entryPath === 'blobs/';
  }
  if (entryPath === 'manifest.json') return true;
  return SAFE_BLOB_PATH_RE.test(entryPath);
}

interface RawZipEntryInfo {
  name: string;
  isDir: boolean;
  compressionMethod: number;
  compressedSize: number;
  uncompressedSize: number;
  crc32: number;
  localHeaderOffset: number;
  dataOffset: number;
  usesDataDescriptor: boolean;
}

const ZIP_EOCD_SIG = 0x06054b50;
const ZIP_CDH_SIG = 0x02014b50;
const ZIP_LFH_SIG = 0x04034b50;
const ZIP_ZIP64_SENTINEL_32 = 0xffffffff;
const ZIP_ZIP64_SENTINEL_16 = 0xffff;
const ZIP_METHOD_STORE = 0;
const ZIP_METHOD_DEFLATE = 8;

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[i] = c >>> 0;
  }
  return table;
})();

function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.byteLength; i += 1) {
    crc = CRC32_TABLE[(crc ^ bytes[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Inspects the standard PKZIP Central Directory and Local File Headers directly
 * from the raw ArrayBuffer BEFORE passing the archive to JSZip, validating entry
 * paths, compression methods, encryption flags, byte ranges (no overlap), and
 * header consistency without relying on JSZip's undocumented `_data` fields.
 */
export function inspectRawZipEntries(buffer: ArrayBuffer): RawZipEntryInfo[] {
  if (buffer.byteLength < 22) {
    throw new Error('Arquivo ZIP de backup inválido ou truncado.');
  }

  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);
  const decoder = new TextDecoder('utf-8', { fatal: false });

  // Locate End of Central Directory (max 65,535-byte comment per PKZIP spec)
  const minOffset = Math.max(0, buffer.byteLength - 65557);
  let eocdOffset = -1;
  for (let i = buffer.byteLength - 22; i >= minOffset; i -= 1) {
    if (view.getUint32(i, true) === ZIP_EOCD_SIG) {
      const commentLen = view.getUint16(i + 20, true);
      if (i + 22 + commentLen === buffer.byteLength) {
        eocdOffset = i;
        break;
      }
    }
  }
  if (eocdOffset === -1) {
    throw new Error('Arquivo ZIP inválido ou corrompido (diretório central ausente).');
  }

  const totalEntriesDisk = view.getUint16(eocdOffset + 8, true);
  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (
    totalEntries === ZIP_ZIP64_SENTINEL_16 ||
    totalEntriesDisk === ZIP_ZIP64_SENTINEL_16 ||
    cdSize === ZIP_ZIP64_SENTINEL_32 ||
    cdOffset === ZIP_ZIP64_SENTINEL_32
  ) {
    throw new Error('Arquivo ZIP64 não suportado para restauração local.');
  }
  if (totalEntriesDisk !== totalEntries) {
    throw new Error('Arquivo ZIP dividido em múltiplos volumes não é suportado.');
  }
  if (totalEntries > MAX_BACKUP_ZIP_ENTRIES) {
    throw new Error(
      `Arquivo ZIP excede o limite de segurança de ${MAX_BACKUP_ZIP_ENTRIES} entradas.`,
    );
  }
  if (cdOffset + cdSize > eocdOffset) {
    throw new Error('Arquivo ZIP corrompido (limites do diretório central inválidos).');
  }

  const entries: RawZipEntryInfo[] = [];
  const ranges: { start: number; end: number; name: string }[] = [];
  const seenRawNames = new Set<string>();
  const seenLowerNames = new Set<string>();
  let declaredTotalUncompressed = 0;
  let cursor = cdOffset;

  for (let i = 0; i < totalEntries; i += 1) {
    if (cursor + 46 > cdOffset + cdSize) {
      throw new Error('Arquivo ZIP corrompido (cabeçalho central truncado).');
    }
    if (view.getUint32(cursor, true) !== ZIP_CDH_SIG) {
      throw new Error('Arquivo ZIP corrompido (assinatura de entrada central inválida).');
    }

    const flags = view.getUint16(cursor + 8, true);
    const compressionMethod = view.getUint16(cursor + 10, true);
    const crc32 = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLen = view.getUint16(cursor + 28, true);
    const extraLen = view.getUint16(cursor + 30, true);
    const commentLen = view.getUint16(cursor + 32, true);
    const externalAttrs = view.getUint32(cursor + 38, true);
    const localHeaderOffset = view.getUint32(cursor + 42, true);

    if (cursor + 46 + nameLen + extraLen + commentLen > cdOffset + cdSize) {
      throw new Error('Arquivo ZIP corrompido (metadados de entrada truncados).');
    }

    if (
      compressedSize === ZIP_ZIP64_SENTINEL_32 ||
      uncompressedSize === ZIP_ZIP64_SENTINEL_32 ||
      localHeaderOffset === ZIP_ZIP64_SENTINEL_32
    ) {
      throw new Error('Arquivo ZIP com entradas ZIP64 não é suportado.');
    }

    if ((flags & 0x01) !== 0 || (flags & 0x40) !== 0) {
      throw new Error('Arquivo ZIP criptografado não é suportado para restauração local.');
    }

    if (compressionMethod !== ZIP_METHOD_STORE && compressionMethod !== ZIP_METHOD_DEFLATE) {
      throw new Error(
        `Arquivo ZIP utiliza método de compactação não suportado (${compressionMethod}).`,
      );
    }

    const nameBytes = bytes.subarray(cursor + 46, cursor + 46 + nameLen);
    const rawName = decoder.decode(nameBytes);
    const isDir = rawName.endsWith('/');

    if (!isSafeZipEntryPath(rawName)) {
      throw new Error(
        `Arquivo ZIP contém caminho inseguro ou não permitido (${rawName}).`,
      );
    }
    if (!isAllowedBackupZipEntry(rawName, isDir)) {
      throw new Error(
        `Arquivo ZIP contém entrada fora do formato de backup permitido (${rawName}).`,
      );
    }
    if (seenRawNames.has(rawName) || seenLowerNames.has(rawName.toLowerCase())) {
      throw new Error(
        `Arquivo ZIP contém entradas duplicadas ou conflitantes (${rawName}).`,
      );
    }
    seenRawNames.add(rawName);
    seenLowerNames.add(rawName.toLowerCase());

    // Reject Unix symbolic links (mode S_IFLNK = 0o120000)
    const unixMode = (externalAttrs >>> 16) & 0o170000;
    if (unixMode === 0o120000) {
      throw new Error(`Arquivo ZIP contém link simbólico não permitido (${rawName}).`);
    }

    if (localHeaderOffset + 30 > cdOffset) {
      throw new Error(`Arquivo ZIP corrompido (cabeçalho local ausente ou inválido em ${rawName}).`);
    }
    if (view.getUint32(localHeaderOffset, true) !== ZIP_LFH_SIG) {
      throw new Error(`Arquivo ZIP corrompido (assinatura local inválida para ${rawName}).`);
    }

    const lfhFlags = view.getUint16(localHeaderOffset + 6, true);
    const lfhMethod = view.getUint16(localHeaderOffset + 8, true);
    const lfhCrc32 = view.getUint32(localHeaderOffset + 14, true);
    const lfhCompressedSize = view.getUint32(localHeaderOffset + 18, true);
    const lfhUncompressedSize = view.getUint32(localHeaderOffset + 22, true);
    const lfhNameLen = view.getUint16(localHeaderOffset + 26, true);
    const lfhExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataOffset = localHeaderOffset + 30 + lfhNameLen + lfhExtraLen;

    if (dataOffset > cdOffset) {
      throw new Error(`Arquivo ZIP corrompido (dados locais truncados para ${rawName}).`);
    }
    if (lfhMethod !== compressionMethod) {
      throw new Error(
        `Arquivo ZIP inconsistente: método de compactação divergente (${rawName}).`,
      );
    }
    if ((lfhFlags & 0x01) !== 0 || (lfhFlags & 0x40) !== 0) {
      throw new Error(`Arquivo ZIP criptografado não é suportado (${rawName}).`);
    }

    const lfhRawName = decoder.decode(
      bytes.subarray(localHeaderOffset + 30, localHeaderOffset + 30 + lfhNameLen),
    );
    if (lfhRawName !== rawName) {
      throw new Error(
        `Arquivo ZIP inconsistente: nome divergente entre cabeçalhos (${rawName}).`,
      );
    }

    const usesDataDescriptor = (flags & 0x08) !== 0;
    if (!usesDataDescriptor) {
      if (lfhUncompressedSize !== uncompressedSize) {
        throw new Error(
          `Arquivo ZIP inconsistente: tamanho declarado divergente no cabeçalho (${rawName}).`,
        );
      }
      if (lfhCompressedSize !== compressedSize) {
        throw new Error(
          `Arquivo ZIP inconsistente: tamanho compactado divergente no cabeçalho (${rawName}).`,
        );
      }
      if (lfhCrc32 !== crc32) {
        throw new Error(
          `Arquivo ZIP inconsistente: CRC-32 divergente no cabeçalho (${rawName}).`,
        );
      }
    }

    if (compressionMethod === ZIP_METHOD_STORE && compressedSize !== uncompressedSize) {
      throw new Error(
        `Arquivo ZIP inconsistente: entrada sem compactação com tamanhos divergentes (${rawName}).`,
      );
    }

    const dataEnd = dataOffset + compressedSize;
    if (compressedSize > buffer.byteLength || dataEnd > cdOffset) {
      throw new Error(`Arquivo ZIP corrompido (limites de dados inválidos em ${rawName}).`);
    }

    ranges.push({ start: localHeaderOffset, end: dataEnd, name: rawName });

    if (!isDir) {
      const entryCap =
        rawName === 'manifest.json'
          ? MAX_MANIFEST_JSON_BYTES
          : MAX_IMAGE_SIZE_BYTES;
      if (uncompressedSize > entryCap) {
        throw new Error(
          rawName === 'manifest.json'
            ? `Manifesto JSON excede o limite de segurança (${Math.round(MAX_MANIFEST_JSON_BYTES / (1024 * 1024))} MB).`
            : `Arquivo "${rawName}" excede o limite individual de 15 MB declarado no ZIP.`,
        );
      }
      declaredTotalUncompressed += uncompressedSize;
      if (declaredTotalUncompressed > MAX_BACKUP_UNCOMPRESSED_BYTES) {
        throw new Error(
          'O conteúdo descompactado do ZIP excede o limite de segurança de 200 MB.',
        );
      }
    }

    entries.push({
      name: rawName,
      isDir,
      compressionMethod,
      compressedSize,
      uncompressedSize,
      crc32,
      localHeaderOffset,
      dataOffset,
      usesDataDescriptor,
    });
    cursor += 46 + nameLen + extraLen + commentLen;
  }

  // Reject overlapping local file header / compressed payload ranges
  ranges.sort((a, b) => a.start - b.start);
  for (let i = 1; i < ranges.length; i += 1) {
    if (ranges[i].start < ranges[i - 1].end) {
      throw new Error(
        `Arquivo ZIP inseguro: entradas com intervalos de bytes sobrepostos (${ranges[i - 1].name} / ${ranges[i].name}).`,
      );
    }
  }

  return entries;
}

class ZipLimitExceededError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ZipLimitExceededError';
  }
}

/**
 * Extracts a single validated PKZIP entry directly from the raw ArrayBuffer
 * with strict streaming byte limits so spoofed `uncompressedSize` headers can
 * never trigger unbounded memory inflation during DEFLATE decompression.
 */
export async function extractBoundedRawZipEntry(
  buffer: ArrayBuffer,
  entry: RawZipEntryInfo,
  maxBytes: number,
  options?: { limitErrorMessage?: string },
): Promise<Uint8Array> {
  if (entry.isDir) {
    return new Uint8Array(0);
  }
  const limitMsg =
    options?.limitErrorMessage ??
    `Arquivo "${entry.name}" excede o limite de segurança durante descompactação.`;
  const compressedSlice = new Uint8Array(buffer, entry.dataOffset, entry.compressedSize);

  let output: Uint8Array;
  if (entry.compressionMethod === ZIP_METHOD_STORE) {
    if (compressedSlice.byteLength > maxBytes) {
      throw new ZipLimitExceededError(limitMsg);
    }
    output = compressedSlice.slice();
  } else if (entry.compressionMethod === ZIP_METHOD_DEFLATE) {
    if (typeof DecompressionStream !== 'function') {
      throw new Error(
        'Navegador sem suporte a descompactação segura por streaming (DecompressionStream). Atualize o navegador para importar arquivos .ZIP.',
      );
    }
    const stream = new Blob([compressedSlice])
      .stream()
      .pipeThrough(new DecompressionStream('deflate-raw'));
    const reader = stream.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.byteLength === 0) continue;
        total += value.byteLength;
        if (total > maxBytes) {
          await reader.cancel('decompression-limit-exceeded').catch(() => undefined);
          throw new ZipLimitExceededError(limitMsg);
        }
        chunks.push(value);
      }
    } catch (err) {
      if (err instanceof ZipLimitExceededError) throw err;
      await reader.cancel('decompression-error').catch(() => undefined);
      throw new Error(`Falha ao descompactar "${entry.name}": dados corrompidos no ZIP.`);
    }

    output = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      output.set(chunk, offset);
      offset += chunk.byteLength;
    }
  } else {
    throw new Error(
      `Método de compactação não suportado em "${entry.name}" (${entry.compressionMethod}).`,
    );
  }

  const actualCrc = computeCrc32(output);
  if (actualCrc !== (entry.crc32 >>> 0)) {
    throw new Error(`Integridade CRC-32 inválida para "${entry.name}" no arquivo ZIP.`);
  }
  if (!entry.usesDataDescriptor && output.byteLength !== entry.uncompressedSize) {
    throw new Error(
      `Tamanho descompactado divergente do cabeçalho para "${entry.name}" no arquivo ZIP.`,
    );
  }

  return output;
}

export function safeJsonParse(text: string): unknown {
  const bytes = new TextEncoder().encode(text).byteLength;
  if (bytes === 0) {
    throw new Error('O arquivo JSON de backup está vazio.');
  }
  if (bytes > MAX_MANIFEST_JSON_BYTES) {
    throw new Error(
      `Manifesto JSON excede o limite de segurança (${Math.round(MAX_MANIFEST_JSON_BYTES / (1024 * 1024))} MB).`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(text, (key, val) => (DANGEROUS_KEYS.has(key) ? undefined : val));
  } catch {
    throw new Error('Arquivo JSON inválido ou corrompido.');
  }
  assertSafeJsonDepth(parsed);
  return stripDangerousKeys(parsed);
}

function sanitizeGeoLocation(raw: unknown): GeoLocationData | undefined {
  if (!isPlainObject(raw)) return undefined;
  if (
    typeof raw.latitude !== 'number' ||
    !Number.isFinite(raw.latitude) ||
    raw.latitude < -90 ||
    raw.latitude > 90 ||
    typeof raw.longitude !== 'number' ||
    !Number.isFinite(raw.longitude) ||
    raw.longitude < -180 ||
    raw.longitude > 180
  ) {
    return undefined;
  }
  return {
    latitude: raw.latitude,
    longitude: raw.longitude,
    accuracyMeters:
      typeof raw.accuracyMeters === 'number' && Number.isFinite(raw.accuracyMeters) && raw.accuracyMeters >= 0
        ? raw.accuracyMeters
        : 0,
    capturedAt: typeof raw.capturedAt === 'string' ? raw.capturedAt : new Date().toISOString(),
    consentGranted: Boolean(raw.consentGranted),
  };
}

function sanitizeEvidenceItem(raw: unknown, fallbackRecordId: string): FieldEvidenceItem {
  if (!isPlainObject(raw)) {
    throw new Error('Evidência inválida no manifesto de backup.');
  }
  if (typeof raw.id !== 'string' || !SAFE_ID_RE.test(raw.id)) {
    throw new Error('Evidência com identificador ausente ou inseguro no backup.');
  }
  if (typeof raw.blobId !== 'string' || !SAFE_ID_RE.test(raw.blobId)) {
    throw new Error(`Evidência "${raw.id}" com referência de arquivo inválida.`);
  }
  const mimeType = typeof raw.mimeType === 'string' ? raw.mimeType : '';
  if (!ALLOWED_IMAGE_MIME_TYPES.has(mimeType)) {
    throw new Error(
      `Evidência "${raw.id}" possui tipo de arquivo não permitido (${mimeType || 'desconhecido'}).`,
    );
  }
  const sizeBytes =
    typeof raw.sizeBytes === 'number' && Number.isFinite(raw.sizeBytes) && raw.sizeBytes >= 0
      ? raw.sizeBytes
      : 0;
  if (sizeBytes > MAX_IMAGE_SIZE_BYTES) {
    throw new Error(`Evidência "${raw.id}" excede o limite de 15 MB.`);
  }
  const role =
    raw.role === 'before' || raw.role === 'after' || raw.role === 'annex' ? raw.role : 'annex';
  const origin =
    raw.timestampOrigin === 'device' || raw.timestampOrigin === 'manual' || raw.timestampOrigin === 'exif'
      ? raw.timestampOrigin
      : 'device';
  const rawName = typeof raw.originalFileName === 'string' ? raw.originalFileName : `${raw.id}.jpg`;
  const safeFileName = rawName.replace(/[/\\<>:"|?*\x00-\x1f]/g, '_').slice(0, 180) || `${raw.id}.jpg`;

  const fallbackUrl =
    typeof raw.fallbackUrl === 'string' && SAFE_DEMO_FALLBACK_RE.test(raw.fallbackUrl)
      ? raw.fallbackUrl
      : undefined;

  return {
    id: raw.id,
    recordId:
      typeof raw.recordId === 'string' && SAFE_ID_RE.test(raw.recordId)
        ? raw.recordId
        : fallbackRecordId,
    blobId: raw.blobId,
    originalFileName: safeFileName,
    mimeType,
    sizeBytes,
    width: typeof raw.width === 'number' && Number.isFinite(raw.width) && raw.width > 0 ? raw.width : 1280,
    height:
      typeof raw.height === 'number' && Number.isFinite(raw.height) && raw.height > 0 ? raw.height : 960,
    role,
    caption: typeof raw.caption === 'string' ? raw.caption.slice(0, 1000) : '',
    capturedAt: typeof raw.capturedAt === 'string' ? raw.capturedAt : new Date().toISOString(),
    timestampOrigin: origin,
    includeInA4: Boolean(raw.includeInA4),
    sha256: typeof raw.sha256 === 'string' ? raw.sha256.slice(0, 128) : '',
    ...(fallbackUrl ? { fallbackUrl } : {}),
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
  };
}

function sanitizeChecklist(raw: unknown): ChecklistItem[] {
  if (!Array.isArray(raw)) return [];
  const list: ChecklistItem[] = [];
  for (const item of raw) {
    if (!isPlainObject(item)) continue;
    if (typeof item.id !== 'string' || typeof item.label !== 'string') continue;
    list.push({
      id: item.id.slice(0, 64),
      label: item.label.slice(0, 300),
      checked: Boolean(item.checked),
    });
  }
  return list;
}

export function sanitizeFieldRecord(raw: unknown, forceDraftStatus: boolean): FieldRecord {
  if (!isPlainObject(raw)) {
    throw new Error('Registro inválido encontrado no arquivo de backup.');
  }
  if (typeof raw.id !== 'string' || !SAFE_ID_RE.test(raw.id)) {
    throw new Error('Registro com ID ausente ou com caracteres inválidos no backup.');
  }
  if (
    typeof raw.equipment !== 'string' ||
    typeof raw.responsibleName !== 'string' ||
    typeof raw.observations !== 'string'
  ) {
    throw new Error(`Registro "${raw.id}" possui estrutura incompleta ou inválida.`);
  }
  if (!Array.isArray(raw.evidences)) {
    throw new Error(`Registro "${raw.id}" possui lista de evidências inválida.`);
  }

  const evidences = raw.evidences.map((ev) => sanitizeEvidenceItem(ev, raw.id as string));
  const origin =
    raw.timestampOrigin === 'device' || raw.timestampOrigin === 'manual' || raw.timestampOrigin === 'exif'
      ? raw.timestampOrigin
      : 'device';
  const rawStatus =
    raw.status === 'a4-ok' || raw.status === 'overflow' || raw.status === 'exported' || raw.status === 'draft'
      ? raw.status
      : 'a4-ok';

  return {
    id: raw.id,
    title: typeof raw.title === 'string' ? raw.title.slice(0, 300) : raw.equipment.slice(0, 300),
    equipment: raw.equipment.slice(0, 300),
    locationLabel: typeof raw.locationLabel === 'string' ? raw.locationLabel.slice(0, 300) : '',
    templateId: typeof raw.templateId === 'string' ? raw.templateId.slice(0, 120) : 'tpl-atendimento-geral',
    responsibleName: raw.responsibleName.slice(0, 200),
    responsibleRole: typeof raw.responsibleRole === 'string' ? raw.responsibleRole.slice(0, 200) : '',
    occurredAt: typeof raw.occurredAt === 'string' ? raw.occurredAt : new Date().toISOString(),
    timestampOrigin: origin,
    observations: raw.observations,
    actionsExecuted: typeof raw.actionsExecuted === 'string' ? raw.actionsExecuted : '',
    recommendations: typeof raw.recommendations === 'string' ? raw.recommendations : '',
    annexNotes: typeof raw.annexNotes === 'string' ? raw.annexNotes : '',
    geoLocation: sanitizeGeoLocation(raw.geoLocation),
    evidences,
    checklist: sanitizeChecklist(raw.checklist),
    stripExifOnExport: raw.stripExifOnExport === undefined ? true : Boolean(raw.stripExifOnExport),
    status: forceDraftStatus ? 'draft' : rawStatus,
    isDemo: Boolean(raw.isDemo),
    packageHash: typeof raw.packageHash === 'string' ? raw.packageHash.slice(0, 128) : '',
    lastExportedAt: typeof raw.lastExportedAt === 'string' ? raw.lastExportedAt : undefined,
    lastExportKind:
      raw.lastExportKind === 'PDF' || raw.lastExportKind === 'ZIP' ? raw.lastExportKind : undefined,
    shiftId: typeof raw.shiftId === 'string' && raw.shiftId.trim() ? raw.shiftId.trim() : null,
    shiftCode: typeof raw.shiftCode === 'string' && raw.shiftCode.trim() ? raw.shiftCode.trim() : null,
    sourceOccurrenceId:
      typeof raw.sourceOccurrenceId === 'string' && raw.sourceOccurrenceId.trim()
        ? raw.sourceOccurrenceId.trim()
        : null,
    linkedPendingId:
      typeof raw.linkedPendingId === 'string' && raw.linkedPendingId.trim()
        ? raw.linkedPendingId.trim()
        : null,
    equipmentTag:
      typeof raw.equipmentTag === 'string' && raw.equipmentTag.trim()
        ? raw.equipmentTag.trim().slice(0, 120)
        : undefined,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : new Date().toISOString(),
  };
}

function sanitizeManifestFiles(rawFiles: unknown): BackupManifestFile[] {
  if (rawFiles === undefined) return [];
  if (!Array.isArray(rawFiles)) {
    throw new Error('Lista de arquivos do manifesto de backup é inválida.');
  }
  if (rawFiles.length > MAX_BACKUP_FILES) {
    throw new Error(`Backup excede o limite de ${MAX_BACKUP_FILES} arquivos.`);
  }
  const seenPaths = new Set<string>();
  const files: BackupManifestFile[] = [];
  for (const item of rawFiles) {
    if (!isPlainObject(item)) {
      throw new Error('Entrada de arquivo inválida no manifesto.');
    }
    if (typeof item.path !== 'string' || !SAFE_BLOB_PATH_RE.test(item.path)) {
      throw new Error(
        `Caminho de arquivo não permitido no manifesto (${String(item.path ?? '')}).`,
      );
    }
    if (seenPaths.has(item.path)) {
      throw new Error(`Arquivo duplicado no manifesto do backup (${item.path}).`);
    }
    seenPaths.add(item.path);

    if (typeof item.sha256 !== 'string' || !SAFE_SHA256_RE.test(item.sha256)) {
      throw new Error(`Hash SHA-256 inválido no manifesto para ${item.path}.`);
    }
    if (typeof item.mimeType !== 'string' || !ALLOWED_IMAGE_MIME_TYPES.has(item.mimeType)) {
      throw new Error(`Tipo MIME inválido no manifesto para ${item.path}.`);
    }
    if (
      typeof item.sizeBytes !== 'number' ||
      !Number.isFinite(item.sizeBytes) ||
      item.sizeBytes <= 0 ||
      item.sizeBytes > MAX_IMAGE_SIZE_BYTES
    ) {
      throw new Error(`Tamanho declarado inválido para ${item.path}.`);
    }

    files.push({
      path: item.path,
      sha256: item.sha256.toLowerCase(),
      sizeBytes: item.sizeBytes,
      mimeType: item.mimeType,
    });
  }
  return files;
}

function sanitizeBackupSettings(raw: unknown): LegacyFieldAppSettings {
  if (!isPlainObject(raw)) return { ...DEFAULT_FIELD_SETTINGS };
  return {
    id: 'app-settings',
    locale: raw.locale === 'en' ? 'en' : 'pt-BR',
    theme:
      raw.theme === 'light' || raw.theme === 'dark' || raw.theme === 'system'
        ? raw.theme
        : 'system',
    defaultStripExif: raw.defaultStripExif === undefined ? true : Boolean(raw.defaultStripExif),
    lastBackupAt: typeof raw.lastBackupAt === 'string' ? raw.lastBackupAt : undefined,
    lastBackupHash: typeof raw.lastBackupHash === 'string' ? raw.lastBackupHash.slice(0, 128) : undefined,
    seedVersion:
      typeof raw.seedVersion === 'number' && Number.isInteger(raw.seedVersion) && raw.seedVersion >= 0
        ? raw.seedVersion
        : 1,
  };
}

export function validateAndSanitizeBackupManifest(raw: unknown): BackupManifest {
  if (!isPlainObject(raw)) {
    throw new Error('Estrutura de backup inválida.');
  }
  if (raw.app !== 'Field OnePage Report' && raw.app !== 'Shift Report Desk') {
    throw new Error(
      'Arquivo de backup inválido: origem diferente de Field OnePage Report ou Shift Report Desk.',
    );
  }
  if (typeof raw.schemaVersion !== 'number' || !Number.isInteger(raw.schemaVersion)) {
    throw new Error('Arquivo de backup inválido: versão do esquema ausente.');
  }
  if (raw.schemaVersion !== 1) {
    throw new Error(
      `Versão de backup desconhecida ou incompatível (v${raw.schemaVersion}). Somente v1 é suportada para pacotes ZIP.`,
    );
  }
  if (!Array.isArray(raw.records) || !Array.isArray(raw.drafts)) {
    throw new Error('Manifesto de backup inválido: listas de registros ou rascunhos ausentes.');
  }
  if (raw.records.length > MAX_BACKUP_RECORDS || raw.drafts.length > MAX_BACKUP_RECORDS) {
    throw new Error(`Backup excede o limite máximo de ${MAX_BACKUP_RECORDS} registros.`);
  }

  const records = raw.records.map((r) => sanitizeFieldRecord(r, false));
  const drafts = raw.drafts.map((d) => sanitizeFieldRecord(d, true));

  const seenRecordIds = new Set<string>();
  for (const r of records) {
    if (seenRecordIds.has(r.id)) {
      throw new Error(`Manifesto inválido: ID de registro duplicado dentro do arquivo (${r.id}).`);
    }
    seenRecordIds.add(r.id);
  }

  const seenDraftIds = new Set<string>();
  for (const d of drafts) {
    if (seenDraftIds.has(d.id)) {
      throw new Error(`Manifesto inválido: ID de rascunho duplicado dentro do arquivo (${d.id}).`);
    }
    seenDraftIds.add(d.id);
  }

  const files = sanitizeManifestFiles(raw.files);
  const settings = sanitizeBackupSettings(raw.settings);

  let shiftDatabase: ShiftRecordDatabase | undefined;
  if (raw.shiftDatabase !== undefined) {
    shiftDatabase = migrateDatabaseToCurrent(raw.shiftDatabase);
  }

  return {
    schemaVersion: 1,
    app: raw.app,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    recordCount: records.length,
    blobCount: files.length,
    records,
    drafts,
    settings,
    files,
    ...(shiftDatabase ? { shiftDatabase } : {}),
  };
}

export async function buildBackupArchive(input: {
  records: FieldRecord[];
  drafts: FieldRecord[];
  blobs: StoredBlob[];
  settings: LegacyFieldAppSettings;
  shiftDatabase?: ShiftRecordDatabase;
}): Promise<{
  blob: Blob;
  manifest: BackupManifest;
  zipSha256: string;
}> {
  if (
    input.records.length === 0 &&
    input.drafts.length === 0 &&
    (!input.shiftDatabase || input.shiftDatabase.shifts.length === 0)
  ) {
    throw new Error('Não há registros nem rascunhos salvos para gerar o backup.');
  }

  if (input.records.length > MAX_BACKUP_RECORDS || input.drafts.length > MAX_BACKUP_RECORDS) {
    throw new Error(
      `Não foi possível gerar o backup: excede o limite de ${MAX_BACKUP_RECORDS} registros.`,
    );
  }
  if (input.blobs.length > MAX_BACKUP_FILES) {
    throw new Error(
      `Não foi possível gerar o backup: excede o limite de ${MAX_BACKUP_FILES} arquivos.`,
    );
  }

  const { default: JSZipCtor } = await import('jszip');
  const zip = new JSZipCtor();
  const files: BackupManifestFile[] = [];
  let totalBytes = 0;

  const seenBlobIds = new Set<string>();
  for (const entry of input.blobs) {
    if (!SAFE_ID_RE.test(entry.id)) {
      throw new Error(`Identificador de arquivo inválido para backup (${entry.id}).`);
    }
    if (seenBlobIds.has(entry.id)) {
      throw new Error(`Arquivo de evidência duplicado para backup (${entry.id}).`);
    }
    seenBlobIds.add(entry.id);
    if (entry.blob.size <= 0 || entry.blob.size > MAX_IMAGE_SIZE_BYTES) {
      throw new Error(
        `Arquivo de evidência "${entry.id}" possui tamanho inválido para backup (limite: 15 MB).`,
      );
    }
    totalBytes += entry.blob.size;
    if (totalBytes > MAX_BACKUP_UNCOMPRESSED_BYTES) {
      throw new Error(
        'Backup excede o limite acumulado de 200 MB descompactados.',
      );
    }
    const path = `blobs/${entry.id}`;
    zip.file(path, entry.blob);
    const hash = await sha256Hex(entry.blob);
    files.push({
      path,
      sha256: hash,
      sizeBytes: entry.blob.size,
      mimeType: ALLOWED_IMAGE_MIME_TYPES.has(entry.mimeType) ? entry.mimeType : 'image/jpeg',
    });
  }

  const manifest: BackupManifest = {
    schemaVersion: 1,
    app: input.shiftDatabase ? 'Shift Report Desk' : 'Field OnePage Report',
    createdAt: new Date().toISOString(),
    recordCount: input.records.length,
    blobCount: input.blobs.length,
    records: input.records,
    drafts: input.drafts,
    settings: input.settings,
    files,
    ...(input.shiftDatabase ? { shiftDatabase: input.shiftDatabase } : {}),
  };

  assertSafeJsonDepth(manifest);
  const manifestJson = JSON.stringify(manifest, null, 2);
  const manifestByteLength = new TextEncoder().encode(manifestJson).byteLength;
  if (manifestByteLength > MAX_MANIFEST_JSON_BYTES) {
    throw new Error(
      `Manifesto JSON gerado excede o limite de segurança de ${Math.round(MAX_MANIFEST_JSON_BYTES / (1024 * 1024))} MB e não poderá ser reimportado.`,
    );
  }
  if (totalBytes + manifestByteLength > MAX_BACKUP_UNCOMPRESSED_BYTES) {
    throw new Error(
      'Backup excede o limite acumulado de 200 MB descompactados (incluindo o manifesto).',
    );
  }

  zip.file('manifest.json', manifestJson);
  let zipBlob: Blob;
  try {
    zipBlob = await zip.generateAsync({
      type: 'blob',
      compression: 'DEFLATE',
      compressionOptions: { level: 1 },
    });
  } catch (err) {
    throw new Error(
      err instanceof Error
        ? `Falha ao compactar o backup ZIP (verifique memória disponível): ${err.message}`
        : 'Falha ao compactar o backup ZIP.',
    );
  }
  if (zipBlob.size > MAX_BACKUP_FILE_BYTES) {
    throw new Error(
      `O arquivo ZIP final (${(zipBlob.size / (1024 * 1024)).toFixed(1)} MB) excede o limite máximo de importação de ${Math.round(MAX_BACKUP_FILE_BYTES / (1024 * 1024))} MB. Exporte menos fotos ou use o backup JSON de metadados.`,
    );
  }
  const zipSha256 = await sha256Hex(zipBlob);

  return { blob: zipBlob, manifest, zipSha256 };
}

export async function generateFullBackupZip(
  shiftDatabase?: ShiftRecordDatabase,
): Promise<{
  blob: Blob;
  manifest: BackupManifest;
  zipSha256: string;
}> {
  const [records, drafts, blobs, settings] = await Promise.all([
    getAllRecords(),
    getAllDrafts(),
    getAllBlobs(),
    getSettings(),
  ]);

  const built = await buildBackupArchive({
    records,
    drafts,
    blobs,
    settings,
    shiftDatabase,
  });

  await saveSettings({
    ...settings,
    lastBackupAt: built.manifest.createdAt,
    lastBackupHash: built.zipSha256,
  });

  return built;
}

export interface BackupInputSource {
  fileName: string;
  sizeBytes: number;
  readText: () => Promise<string>;
  readArrayBuffer: () => Promise<ArrayBuffer>;
}

export async function parseAndVerifyBackupSource(
  source: BackupInputSource,
  context: {
    existingRecords: Pick<FieldRecord, 'id'>[];
    existingDrafts: Pick<FieldRecord, 'id'>[];
    existingBlobIds: Set<string>;
  },
): Promise<RestorePreview> {
  if (source.sizeBytes <= 0) {
    throw new Error('O arquivo de backup selecionado está vazio.');
  }
  if (source.sizeBytes > MAX_BACKUP_FILE_BYTES) {
    throw new Error(
      `Arquivo de backup excede o limite de segurança de ${Math.round(MAX_BACKUP_FILE_BYTES / (1024 * 1024))} MB.`,
    );
  }

  const existingRecordIds = new Set(context.existingRecords.map((r) => r.id));
  const existingDraftIds = new Set(context.existingDrafts.map((d) => d.id));
  const lowerName = source.fileName.toLowerCase();

  let manifest: BackupManifest;
  const blobMap = new Map<string, Blob>();
  const failedFiles: string[] = [];
  let verifiedCount = 0;
  let sourceKind: 'zip' | 'json';

  if (lowerName.endsWith('.json')) {
    sourceKind = 'json';
    if (source.sizeBytes > MAX_MANIFEST_JSON_BYTES) {
      throw new Error(
        `Manifesto JSON excede o limite de segurança (${Math.round(MAX_MANIFEST_JSON_BYTES / (1024 * 1024))} MB).`,
      );
    }
    const text = await source.readText();
    const raw = safeJsonParse(text);
    manifest = validateAndSanitizeBackupManifest(raw);
  } else if (lowerName.endsWith('.zip')) {
    sourceKind = 'zip';
    const buffer = await source.readArrayBuffer();
    if (buffer.byteLength === 0) {
      throw new Error('O arquivo ZIP de backup está vazio.');
    }
    if (buffer.byteLength > MAX_BACKUP_FILE_BYTES) {
      throw new Error(
        `Arquivo de backup excede o limite de segurança de ${Math.round(MAX_BACKUP_FILE_BYTES / (1024 * 1024))} MB.`,
      );
    }

    // 1. Validate raw PKZIP headers, byte ranges, and entry names BEFORE JSZip normalization
    const rawEntries = inspectRawZipEntries(buffer);
    const rawEntryByName = new Map(rawEntries.map((entry) => [entry.name, entry]));

    let zip: JSZip;
    try {
      const { default: JSZipCtor } = await import('jszip');
      zip = await JSZipCtor.loadAsync(buffer);
    } catch {
      throw new Error('Arquivo ZIP de backup inválido ou corrompido.');
    }

    // 2. Re-validate normalized entry keys exposed by JSZip
    const zipEntryNames = Object.keys(zip.files);
    if (zipEntryNames.length > MAX_BACKUP_ZIP_ENTRIES) {
      throw new Error(
        `Arquivo ZIP excede o limite de segurança de ${MAX_BACKUP_ZIP_ENTRIES} entradas.`,
      );
    }
    for (const entryName of zipEntryNames) {
      const entryObj = zip.files[entryName];
      if (!isSafeZipEntryPath(entryName)) {
        throw new Error(
          `Arquivo ZIP contém caminho inseguro ou não permitido (${entryName}).`,
        );
      }
      if (!isAllowedBackupZipEntry(entryName, entryObj.dir)) {
        throw new Error(
          `Arquivo ZIP contém entrada fora do formato de backup permitido (${entryName}).`,
        );
      }
      if (!entryObj.dir && !rawEntryByName.has(entryName)) {
        throw new Error(
          `Arquivo ZIP inconsistente após normalização de caminho (${entryName}).`,
        );
      }
    }

    const rawManifestEntry = rawEntryByName.get('manifest.json');
    const manifestEntry = zip.file('manifest.json');
    if (!rawManifestEntry || rawManifestEntry.isDir || !manifestEntry || manifestEntry.dir) {
      throw new Error('O arquivo ZIP não contém manifest.json válido.');
    }

    const manifestBytes = await extractBoundedRawZipEntry(
      buffer,
      rawManifestEntry,
      MAX_MANIFEST_JSON_BYTES,
      {
        limitErrorMessage: `Manifesto JSON excede o limite de segurança (${Math.round(MAX_MANIFEST_JSON_BYTES / (1024 * 1024))} MB).`,
      },
    );
    if (manifestBytes.byteLength === 0) {
      throw new Error('O arquivo manifest.json dentro do ZIP está vazio.');
    }
    const manifestText = new TextDecoder('utf-8').decode(manifestBytes);
    const raw = safeJsonParse(manifestText);
    manifest = validateAndSanitizeBackupManifest(raw);

    let totalUncompressedBytes = manifestBytes.byteLength;
    const manifestDeclaredPaths = new Set<string>();

    for (const f of manifest.files) {
      manifestDeclaredPaths.add(f.path);
      const match = SAFE_BLOB_PATH_RE.exec(f.path);
      if (!match) {
        failedFiles.push(`${f.path} (caminho não permitido)`);
        continue;
      }
      const blobId = match[1];
      const rawEntry = rawEntryByName.get(f.path);
      const zf = zip.file(f.path);
      if (!zf || zf.dir || !rawEntry || rawEntry.isDir) {
        failedFiles.push(`${f.path} (ausente no ZIP)`);
        continue;
      }

      if (rawEntry.uncompressedSize > MAX_IMAGE_SIZE_BYTES) {
        failedFiles.push(`${f.path} (tamanho declarado excede 15 MB)`);
        continue;
      }
      const remainingBudget = MAX_BACKUP_UNCOMPRESSED_BYTES - totalUncompressedBytes;
      if (remainingBudget <= 0 || rawEntry.uncompressedSize > remainingBudget) {
        throw new Error(
          'O conteúdo descompactado do ZIP excede o limite de segurança de 200 MB.',
        );
      }

      let bytes: Uint8Array;
      const entryMaxBytes = Math.min(MAX_IMAGE_SIZE_BYTES, remainingBudget);
      try {
        bytes = await extractBoundedRawZipEntry(buffer, rawEntry, entryMaxBytes);
      } catch (err) {
        if (err instanceof ZipLimitExceededError) {
          throw new Error(
            totalUncompressedBytes + MAX_IMAGE_SIZE_BYTES > MAX_BACKUP_UNCOMPRESSED_BYTES
              ? 'O conteúdo descompactado do ZIP excede o limite de segurança de 200 MB.'
              : `Arquivo "${f.path}" excede o limite real de segurança durante descompactação.`,
          );
        }
        failedFiles.push(
          `${f.path} (${err instanceof Error ? err.message : 'arquivo corrompido no ZIP'})`,
        );
        continue;
      }
      if (bytes.byteLength === 0 || bytes.byteLength > MAX_IMAGE_SIZE_BYTES) {
        failedFiles.push(`${f.path} (tamanho inválido)`);
        continue;
      }
      totalUncompressedBytes += bytes.byteLength;
      if (totalUncompressedBytes > MAX_BACKUP_UNCOMPRESSED_BYTES) {
        throw new Error(
          'O conteúdo descompactado do ZIP excede o limite de segurança de 200 MB.',
        );
      }

      const arrayBuffer = bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer;
      const actualHash = await sha256Hex(arrayBuffer);
      if (actualHash !== f.sha256.toLowerCase()) {
        failedFiles.push(`${f.path} (hash SHA-256 divergente)`);
      } else if (bytes.byteLength !== f.sizeBytes) {
        failedFiles.push(`${f.path} (tamanho divergente do manifesto)`);
      } else {
        verifiedCount += 1;
        blobMap.set(blobId, new Blob([arrayBuffer], { type: f.mimeType }));
      }
    }

    // Track any blob files present in ZIP but omitted from manifest.files
    const orphanZipEntries: string[] = [];
    for (const rawEntry of rawEntries) {
      if (!rawEntry.isDir && rawEntry.name !== 'manifest.json' && !manifestDeclaredPaths.has(rawEntry.name)) {
        const m = SAFE_BLOB_PATH_RE.exec(rawEntry.name);
        orphanZipEntries.push(m ? m[1] : rawEntry.name);
      }
    }
    if (orphanZipEntries.length > 0) {
      // Exposed in orphanFiles below alongside verified unreferenced blobs
      for (const id of orphanZipEntries) {
        if (!blobMap.has(id)) {
          failedFiles.push(`blobs/${id} (presente no ZIP sem registro no manifesto)`);
        }
      }
    }
  } else {
    throw new Error('Formato de backup não suportado. Selecione um arquivo .zip ou .json.');
  }

  const referencedBlobIds = new Set<string>();
  const orphanBlobRefs: string[] = [];
  for (const rec of [...manifest.records, ...manifest.drafts]) {
    for (const ev of rec.evidences) {
      referencedBlobIds.add(ev.blobId);
      const hasInZip = blobMap.has(ev.blobId);
      const hasInLocal = sourceKind === 'json' && context.existingBlobIds.has(ev.blobId);
      const hasSafeDemoFallback = Boolean(ev.fallbackUrl && SAFE_DEMO_FALLBACK_RE.test(ev.fallbackUrl));
      if (!hasInZip && !hasInLocal && !hasSafeDemoFallback) {
        if (!orphanBlobRefs.includes(ev.blobId)) {
          orphanBlobRefs.push(ev.blobId);
        }
      }
    }
  }

  const orphanFiles: string[] = [];
  for (const blobId of blobMap.keys()) {
    if (!referencedBlobIds.has(blobId)) {
      orphanFiles.push(blobId);
    }
  }

  const duplicateIds = manifest.records
    .map((r) => r.id)
    .filter((id) => existingRecordIds.has(id));
  const duplicateDraftIds = manifest.drafts
    .map((d) => d.id)
    .filter((id) => existingDraftIds.has(id) || existingRecordIds.has(id));

  return {
    sourceKind,
    manifest,
    fileHashesVerified: failedFiles.length === 0,
    verifiedCount,
    failedFiles,
    duplicateIds,
    duplicateDraftIds,
    orphanBlobRefs,
    orphanFiles,
    blobMap,
  };
}

export async function parseAndVerifyBackupFile(file: File): Promise<RestorePreview> {
  const [existingRecords, existingDrafts, existingBlobs] = await Promise.all([
    getAllRecords(),
    getAllDrafts(),
    getAllBlobs(),
  ]);
  return parseAndVerifyBackupSource(
    {
      fileName: file.name,
      sizeBytes: file.size,
      readText: () => file.text(),
      readArrayBuffer: () => file.arrayBuffer(),
    },
    {
      existingRecords,
      existingDrafts,
      existingBlobIds: new Set(existingBlobs.map((b) => b.id)),
    },
  );
}

export interface PlannedRestore {
  blobsToPut: StoredBlob[];
  recordsToSave: FieldRecord[];
  draftsToSave: FieldRecord[];
  skippedRecordIds: string[];
  skippedDraftIds: string[];
  settingsToSave?: LegacyFieldAppSettings;
}

export async function planBackupRestore(
  preview: RestorePreview,
  mode: 'merge' | 'replace',
  existing: {
    recordIds: Set<string>;
    draftIds: Set<string>;
    blobIds: Set<string>;
  },
): Promise<PlannedRestore> {
  if (!preview.fileHashesVerified || preview.failedFiles.length > 0) {
    throw new Error(
      'Restauração bloqueada: há arquivos com falha de integridade SHA-256 no backup.',
    );
  }

  const { manifest, blobMap } = preview;

  if (mode === 'replace') {
    if (preview.sourceKind === 'json' && preview.orphanBlobRefs.length > 0) {
      throw new Error(
        'Este arquivo JSON contém apenas metadados e não traz os arquivos de foto. Use o backup .zip completo para "Substituir tudo" ou escolha "Mesclar novos".',
      );
    }

    const blobsToPut: StoredBlob[] = [];
    for (const [blobId, blob] of blobMap.entries()) {
      const fileMeta = manifest.files.find((f) => f.path === `blobs/${blobId}`);
      blobsToPut.push({
        id: blobId,
        blob,
        mimeType: fileMeta?.mimeType || blob.type || 'image/jpeg',
        sizeBytes: blob.size,
        sha256: fileMeta?.sha256 || (await sha256Hex(blob)),
        originalFileName: blobId,
        createdAt: manifest.createdAt,
      });
    }

    return {
      blobsToPut,
      recordsToSave: manifest.records,
      draftsToSave: manifest.drafts,
      skippedRecordIds: [],
      skippedDraftIds: [],
      settingsToSave: {
        ...manifest.settings,
        id: 'app-settings',
        lastBackupAt: manifest.createdAt,
      },
    };
  }

  const recordsToSave: FieldRecord[] = [];
  const skippedRecordIds: string[] = [];
  for (const rec of manifest.records) {
    if (existing.recordIds.has(rec.id)) {
      skippedRecordIds.push(rec.id);
    } else {
      recordsToSave.push(rec);
    }
  }

  const draftsToSave: FieldRecord[] = [];
  const skippedDraftIds: string[] = [];
  for (const draft of manifest.drafts) {
    if (existing.draftIds.has(draft.id) || existing.recordIds.has(draft.id)) {
      skippedDraftIds.push(draft.id);
    } else {
      draftsToSave.push(draft);
    }
  }

  const referencedByImported = new Set<string>();
  for (const item of [...recordsToSave, ...draftsToSave]) {
    for (const ev of item.evidences) {
      referencedByImported.add(ev.blobId);
    }
  }

  const blobsToPut: StoredBlob[] = [];
  for (const [blobId, blob] of blobMap.entries()) {
    if (
      !existing.blobIds.has(blobId) &&
      (referencedByImported.has(blobId) || manifest.records.length === 0)
    ) {
      const fileMeta = manifest.files.find((f) => f.path === `blobs/${blobId}`);
      blobsToPut.push({
        id: blobId,
        blob,
        mimeType: fileMeta?.mimeType || blob.type || 'image/jpeg',
        sizeBytes: blob.size,
        sha256: fileMeta?.sha256 || (await sha256Hex(blob)),
        originalFileName: blobId,
        createdAt: manifest.createdAt,
      });
    }
  }

  return {
    blobsToPut,
    recordsToSave,
    draftsToSave,
    skippedRecordIds,
    skippedDraftIds,
    settingsToSave: undefined,
  };
}

export async function applyRestorePreview(
  preview: RestorePreview,
  mode: 'merge' | 'replace',
  currentShiftDb?: ShiftRecordDatabase,
): Promise<{
  restoredRecords: number;
  restoredDrafts: number;
  restoredBlobs: number;
  skippedRecords: number;
  skippedDrafts: number;
  mergedShiftSummary?: {
    shifts: number;
    occurrences: number;
    pendingItems: number;
    handovers: number;
    conflicts: string[];
  };
}> {
  const [existingRecords, existingDrafts, existingBlobs] = await Promise.all([
    getAllRecords(),
    getAllDrafts(),
    getAllBlobs(),
  ]);

  const plan = await planBackupRestore(preview, mode, {
    recordIds: new Set(existingRecords.map((r) => r.id)),
    draftIds: new Set(existingDrafts.map((d) => d.id)),
    blobIds: new Set(existingBlobs.map((b) => b.id)),
  });

  let targetShiftDb: ShiftRecordDatabase | undefined;
  let mergedShiftSummary:
    | {
        shifts: number;
        occurrences: number;
        pendingItems: number;
        handovers: number;
        conflicts: string[];
      }
    | undefined;

  if (mode === 'replace') {
    targetShiftDb = preview.manifest.shiftDatabase;
  } else if (preview.manifest.shiftDatabase) {
    if (currentShiftDb) {
      const merged = mergeShiftRecordDatabases(currentShiftDb, preview.manifest.shiftDatabase);
      targetShiftDb = merged.db;
      mergedShiftSummary = {
        shifts: merged.addedCounts.shifts,
        occurrences: merged.addedCounts.occurrences,
        pendingItems: merged.addedCounts.pendingItems,
        handovers: merged.addedCounts.handovers,
        conflicts: merged.conflicts,
      };
    } else {
      targetShiftDb = preview.manifest.shiftDatabase;
    }
  }

  await commitAtomicRestore({
    mode,
    blobs: plan.blobsToPut,
    records: plan.recordsToSave,
    drafts: plan.draftsToSave,
    settings: plan.settingsToSave,
    shiftDatabase: targetShiftDb,
  });

  return {
    restoredRecords: plan.recordsToSave.length,
    restoredDrafts: plan.draftsToSave.length,
    restoredBlobs: plan.blobsToPut.length,
    skippedRecords: plan.skippedRecordIds.length,
    skippedDrafts: plan.skippedDraftIds.length,
    ...(mergedShiftSummary ? { mergedShiftSummary } : {}),
  };
}
