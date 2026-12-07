export const NOTION_DIRECT_UPLOAD_MAX_BYTES = 128 * 1024 * 1024; // 128 MiB per file (Notion paid supports up to 5 GiB)
export const NOTION_SINGLE_PART_MAX_BYTES = 6 * 1024 * 1024; // 6 MiB single binary FormData request
export const NOTION_MULTIPART_CHUNK_BYTES = 6 * 1024 * 1024; // 6 MiB per part (Notion requires 5..20 MiB for non-final parts)

export interface NotionDirectUploadResult {
  fileUploadId: string;
  notionReceipt?: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  parts: number;
}

export function normalizeUploadContentType(contentType?: string, filename?: string): string {
  const clean = String(contentType || '').split(';')[0].trim().toLowerCase();
  if (clean && clean !== 'application/octet-stream') return clean;
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.mp4') || lower.endsWith('.m4v')) return 'video/mp4';
  if (lower.endsWith('.mov')) return 'video/quicktime';
  if (lower.endsWith('.webm')) return 'video/webm';
  if (lower.endsWith('.ogg') || lower.endsWith('.oga')) return 'audio/ogg';
  if (lower.endsWith('.mp3')) return 'audio/mpeg';
  if (lower.endsWith('.wav')) return 'audio/wav';
  if (lower.endsWith('.m4a')) return 'audio/mp4';
  if (lower.endsWith('.aac')) return 'audio/aac';
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.pdf')) return 'application/pdf';
  return clean || 'application/octet-stream';
}

export function computeNotionUploadPlan(sizeBytes: number): {
  mode: 'single_part' | 'multi_part';
  chunkBytes: number;
  numberOfParts: number;
} {
  if (!Number.isFinite(sizeBytes) || sizeBytes <= 0) {
    throw new Error('El archivo está vacío o tiene un tamaño inválido.');
  }
  if (sizeBytes > NOTION_DIRECT_UPLOAD_MAX_BYTES) {
    throw new Error(
      `El archivo (${(sizeBytes / (1024 * 1024)).toFixed(1)} MB) supera el máximo de ${Math.round(NOTION_DIRECT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB para envío directo a Notion.`
    );
  }
  if (sizeBytes <= NOTION_SINGLE_PART_MAX_BYTES) {
    return { mode: 'single_part', chunkBytes: sizeBytes, numberOfParts: 1 };
  }
  const numberOfParts = Math.ceil(sizeBytes / NOTION_MULTIPART_CHUNK_BYTES);
  return { mode: 'multi_part', chunkBytes: NOTION_MULTIPART_CHUNK_BYTES, numberOfParts };
}

function getStoredNotionToken(): string {
  if (typeof window === 'undefined') return '';
  try {
    return JSON.parse(localStorage.getItem('anfeta_settings') || '{}').notionToken || '';
  } catch {
    return '';
  }
}

async function parseJsonSafe(res: Response): Promise<any> {
  const text = await res.text();
  try {
    return text ? JSON.parse(text) : {};
  } catch {
    if (res.status === 413) {
      throw new Error('El servidor rechazó el fragmento por tamaño (HTTP 413). Intenta de nuevo.');
    }
    throw new Error(`El servidor respondió HTTP ${res.status} al subir el archivo a Notion.`);
  }
}

export async function uploadFileDirectToNotion(
  blob: Blob,
  filename: string,
  contentType?: string,
  options: {
    onProgress?: (info: { percent: number; part: number; totalParts: number; label: string }) => void;
    signal?: AbortSignal;
    notionToken?: string;
  } = {}
): Promise<NotionDirectUploadResult> {
  const safeName = String(filename || 'archivo.bin').trim() || 'archivo.bin';
  const mime = normalizeUploadContentType(contentType || blob.type, safeName);
  const plan = computeNotionUploadPlan(blob.size);
  const token = (options.notionToken || getStoredNotionToken()).trim();
  const authHeaders: Record<string, string> = token ? { 'x-notion-token': token } : {};

  if (plan.mode === 'single_part') {
    options.onProgress?.({
      percent: 15,
      part: 1,
      totalParts: 1,
      label: `Subiendo ${safeName} directo a Notion…`,
    });
    const form = new FormData();
    form.append('phase', 'single');
    form.append('filename', safeName);
    form.append('contentType', mime);
    form.append('file', blob, safeName);

    const signal = options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(120000)])
      : AbortSignal.timeout(120000);
    const res = await fetch('/api/notion-upload', {
      method: 'POST',
      headers: authHeaders,
      body: form,
      signal,
    });
    const data = await parseJsonSafe(res);
    if (!res.ok || !data.success || !data.fileUploadId) {
      throw new Error(data.error || 'No se pudo subir el archivo directo a Notion.');
    }
    options.onProgress?.({
      percent: 100,
      part: 1,
      totalParts: 1,
      label: `${safeName} subido a Notion (100%)`,
    });
    return {
      fileUploadId: data.fileUploadId,
      notionReceipt: data.notionReceipt,
      filename: safeName,
      contentType: mime,
      sizeBytes: blob.size,
      parts: 1,
    };
  }

  // Multi-part flow (files > 6 MiB, up to 128 MiB)
  options.onProgress?.({
    percent: 2,
    part: 0,
    totalParts: plan.numberOfParts,
    label: `Preparando subida en ${plan.numberOfParts} partes para ${safeName}…`,
  });

  const initRes = await fetch('/api/notion-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({
      phase: 'init',
      filename: safeName,
      contentType: mime,
      sizeBytes: blob.size,
      numberOfParts: plan.numberOfParts,
    }),
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(45000)])
      : AbortSignal.timeout(45000),
  });
  const initData = await parseJsonSafe(initRes);
  if (!initRes.ok || !initData.success || !initData.fileUploadId) {
    throw new Error(initData.error || 'No se pudo iniciar la subida por partes en Notion.');
  }
  const fileUploadId: string = initData.fileUploadId;

  for (let partNumber = 1; partNumber <= plan.numberOfParts; partNumber++) {
    const start = (partNumber - 1) * plan.chunkBytes;
    const end = Math.min(blob.size, start + plan.chunkBytes);
    const slice = blob.slice(start, end, mime);
    const basePct = Math.round(((partNumber - 1) / plan.numberOfParts) * 92);
    options.onProgress?.({
      percent: Math.max(5, basePct),
      part: partNumber,
      totalParts: plan.numberOfParts,
      label: `Subiendo ${safeName} a Notion: ${Math.max(5, basePct)}% (parte ${partNumber}/${plan.numberOfParts})`,
    });

    let lastErr: Error | null = null;
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const form = new FormData();
        form.append('phase', 'part');
        form.append('fileUploadId', fileUploadId);
        form.append('partNumber', String(partNumber));
        form.append('filename', safeName);
        form.append('contentType', mime);
        form.append('file', slice, safeName);

        const partSignal = options.signal
          ? AbortSignal.any([options.signal, AbortSignal.timeout(120000)])
          : AbortSignal.timeout(120000);
        const partRes = await fetch('/api/notion-upload', {
          method: 'POST',
          headers: authHeaders,
          body: form,
          signal: partSignal,
        });
        const partData = await parseJsonSafe(partRes);
        if (!partRes.ok || !partData.success) {
          const msg = partData.error || `Error en la parte ${partNumber}/${plan.numberOfParts}`;
          if (partRes.status >= 400 && partRes.status < 500 && partRes.status !== 429) {
            throw Object.assign(new Error(msg), { noRetry: true });
          }
          throw new Error(msg);
        }
        lastErr = null;
        break;
      } catch (err: any) {
        if (options.signal?.aborted || err?.noRetry) throw err;
        lastErr = err instanceof Error ? err : new Error('Error de red subiendo fragmento.');
        if (attempt < 2) {
          await new Promise((r) => setTimeout(r, 1200 * (attempt + 1)));
        }
      }
    }
    if (lastErr) throw lastErr;
  }

  options.onProgress?.({
    percent: 96,
    part: plan.numberOfParts,
    totalParts: plan.numberOfParts,
    label: `Confirmando ${safeName} en Notion…`,
  });

  const completeRes = await fetch('/api/notion-upload', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...authHeaders },
    body: JSON.stringify({
      phase: 'complete',
      fileUploadId,
      filename: safeName,
      contentType: mime,
      sizeBytes: blob.size,
    }),
    signal: options.signal
      ? AbortSignal.any([options.signal, AbortSignal.timeout(60000)])
      : AbortSignal.timeout(60000),
  });
  const completeData = await parseJsonSafe(completeRes);
  if (!completeRes.ok || !completeData.success) {
    throw new Error(completeData.error || 'Notion no confirmó el cierre del archivo por partes.');
  }

  options.onProgress?.({
    percent: 100,
    part: plan.numberOfParts,
    totalParts: plan.numberOfParts,
    label: `${safeName} subido a Notion (100%)`,
  });

  return {
    fileUploadId,
    notionReceipt: completeData.notionReceipt,
    filename: safeName,
    contentType: mime,
    sizeBytes: blob.size,
    parts: plan.numberOfParts,
  };
}
