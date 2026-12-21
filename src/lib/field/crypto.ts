import type { FieldRecord } from '../../types/shift.ts';

export const MAX_IMAGE_SIZE_BYTES = 15 * 1024 * 1024; // 15 MB per file
export const ALLOWED_IMAGE_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
]);

export async function sha256Hex(input: Blob | ArrayBuffer | string): Promise<string> {
  let buffer: ArrayBuffer;
  if (typeof input === 'string') {
    buffer = new TextEncoder().encode(input).buffer as ArrayBuffer;
  } else if (input instanceof Blob) {
    buffer = await input.arrayBuffer();
  } else {
    buffer = input;
  }
  const digest = await crypto.subtle.digest('SHA-256', buffer);
  const bytes = new Uint8Array(digest);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export function shortHash(hash: string): string {
  if (!hash) return 'sha256:pendente';
  const clean = hash.replace(/^sha256:/, '');
  if (clean.length <= 12) return `sha256:${clean}`;
  return `sha256:${clean.slice(0, 6)}...${clean.slice(-4)}`;
}

export async function computeRecordPackageHash(
  record: Omit<FieldRecord, 'packageHash'>,
): Promise<string> {
  const canonicalPayload = JSON.stringify({
    id: record.id,
    title: record.title,
    equipment: record.equipment,
    locationLabel: record.locationLabel,
    responsibleName: record.responsibleName,
    occurredAt: record.occurredAt,
    timestampOrigin: record.timestampOrigin,
    observations: record.observations,
    actionsExecuted: record.actionsExecuted,
    recommendations: record.recommendations,
    annexNotes: record.annexNotes,
    shiftId: record.shiftId ?? null,
    sourceOccurrenceId: record.sourceOccurrenceId ?? null,
    linkedPendingId: record.linkedPendingId ?? null,
    evidences: record.evidences.map((e) => ({
      id: e.id,
      role: e.role,
      caption: e.caption,
      includeInA4: e.includeInA4,
      sha256: e.sha256,
    })),
    stripExifOnExport: record.stripExifOnExport,
  });
  return sha256Hex(canonicalPayload);
}

export interface ImageValidationResult {
  ok: boolean;
  error?: string;
}

export function validateImageFile(file: File): ImageValidationResult {
  if (!ALLOWED_IMAGE_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      error: `Formato não suportado (${file.type || 'desconhecido'}). Use JPEG, PNG ou WebP.`,
    };
  }
  if (file.size === 0) {
    return {
      ok: false,
      error: 'O arquivo selecionado está vazio.',
    };
  }
  if (file.size > MAX_IMAGE_SIZE_BYTES) {
    return {
      ok: false,
      error: `Arquivo excede o limite de 15 MB (${formatBytes(file.size)}).`,
    };
  }
  return { ok: true };
}

export async function readImageDimensions(
  blob: Blob,
): Promise<{ width: number; height: number }> {
  const objectUrl = URL.createObjectURL(blob);
  try {
    return await new Promise<{ width: number; height: number }>((resolve, reject) => {
      const img = new Image();
      img.onload = () => {
        resolve({ width: img.naturalWidth, height: img.naturalHeight });
      };
      img.onerror = () => reject(new Error('Falha ao decodificar imagem.'));
      img.src = objectUrl;
    });
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

/**
 * Re-encodes an image blob through an offscreen canvas, stripping EXIF/GPS/IPTC/XMP metadata
 * without modifying the original blob stored in IndexedDB.
 */
export async function stripImageMetadata(
  sourceBlob: Blob,
  options?: { maxDimension?: number; quality?: number },
): Promise<{ blob: Blob; dataUrl: string; width: number; height: number }> {
  const maxDimension = options?.maxDimension ?? 1600;
  const quality = options?.quality ?? 0.88;
  const objectUrl = URL.createObjectURL(sourceBlob);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Falha ao processar imagem para exportação.'));
      el.src = objectUrl;
    });

    let targetW = img.naturalWidth;
    let targetH = img.naturalHeight;
    if (targetW > maxDimension || targetH > maxDimension) {
      const scale = maxDimension / Math.max(targetW, targetH);
      targetW = Math.round(targetW * scale);
      targetH = Math.round(targetH * scale);
    }

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, targetW);
    canvas.height = Math.max(1, targetH);
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Contexto Canvas 2D indisponível neste navegador.');
    }
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

    const dataUrl = canvas.toDataURL('image/jpeg', quality);
    const strippedBlob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (b) => (b ? resolve(b) : reject(new Error('Falha ao gerar cópia sem EXIF.'))),
        'image/jpeg',
        quality,
      );
    });

    return {
      blob: strippedBlob,
      dataUrl,
      width: canvas.width,
      height: canvas.height,
    };
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error('Falha ao ler arquivo local.'));
    reader.readAsDataURL(blob);
  });
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatDatePtBR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function formatDateTimePtBR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  const d = new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
  return d.replace(',', '');
}

export function formatTimePtBR(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
