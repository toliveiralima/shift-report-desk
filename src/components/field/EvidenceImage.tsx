import { useEffect, useRef, useState } from 'react';
import { ImageOff } from 'lucide-react';
import { getBlob } from '../../lib/field/db.ts';
import type { FieldEvidenceItem } from '../../types/shift.ts';

interface EvidenceImageProps {
  evidence: FieldEvidenceItem;
  alt: string;
  className?: string;
  forceError?: boolean;
  eager?: boolean;
}

export function EvidenceImage({
  evidence,
  alt,
  className = 'w-full h-44 object-cover',
  forceError = false,
  eager = false,
}: EvidenceImageProps) {
  const [src, setSrc] = useState<string | null>(evidence.fallbackUrl ?? null);
  const [failed, setFailed] = useState(false);
  const activeObjectUrlRef = useRef<string | null>(null);
  const triedFallbackRef = useRef(false);

  const revokeActiveObjectUrl = () => {
    if (activeObjectUrlRef.current) {
      URL.revokeObjectURL(activeObjectUrlRef.current);
      activeObjectUrlRef.current = null;
    }
  };

  useEffect(() => {
    let active = true;
    triedFallbackRef.current = false;
    revokeActiveObjectUrl();
    setSrc(evidence.fallbackUrl ?? null);
    setFailed(false);

    if (forceError) {
      setFailed(true);
      return;
    }

    getBlob(evidence.blobId)
      .then((entry) => {
        if (!active) return;
        if (entry?.blob) {
          const objectUrl = URL.createObjectURL(entry.blob);
          activeObjectUrlRef.current = objectUrl;
          setSrc(objectUrl);
        } else if (evidence.fallbackUrl) {
          triedFallbackRef.current = true;
          setSrc(evidence.fallbackUrl);
        } else {
          setSrc(null);
          setFailed(true);
        }
      })
      .catch(() => {
        if (!active) return;
        if (evidence.fallbackUrl) {
          triedFallbackRef.current = true;
          setSrc(evidence.fallbackUrl);
        } else {
          setSrc(null);
          setFailed(true);
        }
      });

    return () => {
      active = false;
      revokeActiveObjectUrl();
    };
  }, [evidence.blobId, evidence.fallbackUrl, forceError]);

  const handleImageError = () => {
    if (activeObjectUrlRef.current && src === activeObjectUrlRef.current) {
      revokeActiveObjectUrl();
      if (evidence.fallbackUrl && !triedFallbackRef.current) {
        triedFallbackRef.current = true;
        setSrc(evidence.fallbackUrl);
        return;
      }
    }
    setFailed(true);
  };

  if (failed || !src) {
    return (
      <div
        role="img"
        aria-label={`${alt} — imagem indisponível localmente`}
        className={`${className} flex flex-col items-center justify-center gap-1.5 bg-sr-surface-subtle text-sr-muted px-3 text-center`}
      >
        <ImageOff className="w-6 h-6 shrink-0" aria-hidden="true" />
        <span className="text-[11px] font-medium truncate max-w-full">
          {evidence.originalFileName || 'Evidência indisponível'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading={eager ? 'eager' : 'lazy'}
      decoding="async"
      referrerPolicy="no-referrer"
      onError={handleImageError}
      className={`evidence-photo ${className}`}
    />
  );
}
