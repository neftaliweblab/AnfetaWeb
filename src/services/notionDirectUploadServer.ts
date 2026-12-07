import { createHmac, timingSafeEqual } from 'node:crypto';
import {
  NOTION_DIRECT_UPLOAD_MAX_BYTES,
  normalizeUploadContentType,
} from '@/lib/notionDirectUpload';

const NOTION_API_BASE = 'https://api.notion.com/v1';
const NOTION_UPLOAD_VERSION = '2022-06-28';
const MAX_PART_BYTES = 20 * 1024 * 1024;
const UUID_RE = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;

export interface NotionUploadReceiptPayload {
  actor: string;
  fileUploadId: string;
  filename: string;
  contentType: string;
  sizeBytes: number;
  expires: number;
}

function receiptSecret(): string {
  return process.env.SUPABASE_SECRET_KEY || process.env.ANFETA_UPLOAD_SECRET || '';
}

export function sealNotionUploadReceipt(payload: NotionUploadReceiptPayload): string | undefined {
  const key = receiptSecret();
  if (!key) return undefined;
  const data = Buffer.from(JSON.stringify(payload)).toString('base64url');
  const sig = createHmac('sha256', key).update(data).digest('base64url');
  return `${data}.${sig}`;
}

export function verifyNotionUploadReceipt(
  token: string,
  expected: { actor?: string; fileUploadId: string }
): NotionUploadReceiptPayload {
  const key = receiptSecret();
  if (!key) {
    throw new Error('Falta clave de verificación de recibos en el servidor.');
  }
  const [data, sig, extra] = String(token || '').split('.');
  if (!data || !sig || extra) throw new Error('Recibo de subida a Notion inválido.');
  const expectedSig = createHmac('sha256', key).update(data).digest();
  const actualSig = Buffer.from(sig, 'base64url');
  if (actualSig.length !== expectedSig.length || !timingSafeEqual(actualSig, expectedSig)) {
    throw new Error('Firma de recibo de subida a Notion inválida.');
  }
  const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8')) as NotionUploadReceiptPayload;
  if (parsed.fileUploadId.toLowerCase() !== expected.fileUploadId.toLowerCase()) {
    throw new Error('El recibo de Notion no coincide con el archivo adjunto.');
  }
  if (expected.actor && parsed.actor && parsed.actor !== expected.actor) {
    throw new Error('El recibo de Notion pertenece a otra persona.');
  }
  if (parsed.expires < Date.now()) {
    throw new Error('La subida previa a Notion expiró (límite 1 hora). Vuelve a subir el archivo.');
  }
  return parsed;
}

function formatNotionUploadError(status: number, body: any, fallback: string): string {
  const msg = String(body?.message || body?.error || '').trim();
  if (/file.*too.*large|exceeds.*limit|5\s*mb|5\s*mib|plan/i.test(msg)) {
    return `Notion rechazó el tamaño del archivo: ${msg}`;
  }
  if (status === 401 || /unauthorized|token.*invalid/i.test(msg)) {
    return 'Token de Notion inválido o sin permisos para subir archivos.';
  }
  return msg ? `Notion (${status}): ${msg}` : `${fallback} (HTTP ${status}).`;
}

function assertValidUploadId(id: string): string {
  const clean = String(id || '').trim();
  if (!UUID_RE.test(clean)) throw new Error('Identificador de archivo de Notion inválido.');
  return clean;
}

export async function sendNotionSinglePartUpload(
  notionToken: string,
  params: { filename: string; contentType?: string; bytes: Uint8Array }
): Promise<{ fileUploadId: string; status: string; contentLength: number; contentType: string }> {
  const token = notionToken.trim();
  if (!token) throw new Error('Configura el token de Notion antes de subir.');
  if (!params.bytes.byteLength || params.bytes.byteLength > MAX_PART_BYTES) {
    throw new Error('El archivo en modo directo debe pesar entre 1 byte y 20 MB.');
  }
  const filename = String(params.filename || 'archivo.bin').trim().slice(0, 255) || 'archivo.bin';
  const contentType = normalizeUploadContentType(params.contentType, filename);

  const createRes = await fetch(`${NOTION_API_BASE}/file_uploads`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_UPLOAD_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mode: 'single_part',
      filename,
      content_type: contentType,
    }),
    signal: AbortSignal.timeout(30000),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !created?.id) {
    throw new Error(formatNotionUploadError(createRes.status, created, 'No se pudo iniciar la subida en Notion'));
  }

  const form = new FormData();
  const payloadBytes = new Uint8Array(params.bytes.byteLength);
  payloadBytes.set(params.bytes);
  form.append('file', new Blob([payloadBytes], { type: contentType }), filename);

  const sendRes = await fetch(`${NOTION_API_BASE}/file_uploads/${created.id}/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_UPLOAD_VERSION,
    },
    body: form,
    signal: AbortSignal.timeout(90000),
  });
  const sent = await sendRes.json().catch(() => ({}));
  if (!sendRes.ok || sent?.status !== 'uploaded') {
    throw new Error(formatNotionUploadError(sendRes.status, sent, 'Notion rechazó el archivo adjunto'));
  }

  return {
    fileUploadId: created.id,
    status: sent.status,
    contentLength: Number(sent.content_length || params.bytes.byteLength),
    contentType,
  };
}

export async function createNotionMultipartUpload(
  notionToken: string,
  params: { filename: string; contentType?: string; sizeBytes: number; numberOfParts: number }
): Promise<{ fileUploadId: string; numberOfParts: number; contentType: string }> {
  const token = notionToken.trim();
  if (!token) throw new Error('Configura el token de Notion antes de subir.');
  if (!Number.isSafeInteger(params.sizeBytes) || params.sizeBytes <= 0 || params.sizeBytes > NOTION_DIRECT_UPLOAD_MAX_BYTES) {
    throw new Error(`El archivo debe pesar como máximo ${Math.round(NOTION_DIRECT_UPLOAD_MAX_BYTES / (1024 * 1024))} MB.`);
  }
  if (!Number.isInteger(params.numberOfParts) || params.numberOfParts < 2 || params.numberOfParts > 1000) {
    throw new Error('Número de partes inválido para subida multiparte en Notion.');
  }
  const filename = String(params.filename || 'archivo.bin').trim().slice(0, 255) || 'archivo.bin';
  const contentType = normalizeUploadContentType(params.contentType, filename);

  const createRes = await fetch(`${NOTION_API_BASE}/file_uploads`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_UPLOAD_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      mode: 'multi_part',
      number_of_parts: params.numberOfParts,
      filename,
      content_type: contentType,
    }),
    signal: AbortSignal.timeout(30000),
  });
  const created = await createRes.json().catch(() => ({}));
  if (!createRes.ok || !created?.id) {
    throw new Error(formatNotionUploadError(createRes.status, created, 'No se pudo iniciar la subida por partes en Notion'));
  }
  return {
    fileUploadId: created.id,
    numberOfParts: params.numberOfParts,
    contentType,
  };
}

export async function sendNotionUploadPart(
  notionToken: string,
  params: { fileUploadId: string; partNumber: number; filename: string; contentType?: string; bytes: Uint8Array }
): Promise<{ fileUploadId: string; partNumber: number; status: string }> {
  const token = notionToken.trim();
  if (!token) throw new Error('Configura el token de Notion antes de subir.');
  const fileUploadId = assertValidUploadId(params.fileUploadId);
  if (!Number.isInteger(params.partNumber) || params.partNumber < 1 || params.partNumber > 1000) {
    throw new Error('Número de parte inválido.');
  }
  if (!params.bytes.byteLength || params.bytes.byteLength > MAX_PART_BYTES) {
    throw new Error('Cada parte debe pesar entre 1 byte y 20 MB.');
  }
  const filename = String(params.filename || 'archivo.bin').trim().slice(0, 255) || 'archivo.bin';
  const contentType = normalizeUploadContentType(params.contentType, filename);

  const form = new FormData();
  const payloadBytes = new Uint8Array(params.bytes.byteLength);
  payloadBytes.set(params.bytes);
  form.append('file', new Blob([payloadBytes], { type: contentType }), filename);
  form.append('part_number', String(params.partNumber));

  const sendRes = await fetch(`${NOTION_API_BASE}/file_uploads/${fileUploadId}/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_UPLOAD_VERSION,
    },
    body: form,
    signal: AbortSignal.timeout(90000),
  });
  const sent = await sendRes.json().catch(() => ({}));
  if (!sendRes.ok) {
    throw new Error(
      formatNotionUploadError(sendRes.status, sent, `Notion rechazó la parte ${params.partNumber}`)
    );
  }
  return {
    fileUploadId,
    partNumber: params.partNumber,
    status: String(sent?.status || 'pending'),
  };
}

export async function completeNotionMultipartUpload(
  notionToken: string,
  params: { fileUploadId: string }
): Promise<{ fileUploadId: string; status: string; contentLength: number }> {
  const token = notionToken.trim();
  if (!token) throw new Error('Configura el token de Notion antes de subir.');
  const fileUploadId = assertValidUploadId(params.fileUploadId);

  const compRes = await fetch(`${NOTION_API_BASE}/file_uploads/${fileUploadId}/complete`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Notion-Version': NOTION_UPLOAD_VERSION,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(45000),
  });
  const comp = await compRes.json().catch(() => ({}));
  if (!compRes.ok || comp?.status !== 'uploaded') {
    throw new Error(
      formatNotionUploadError(compRes.status, comp, 'Notion no confirmó el archivo completo')
    );
  }
  return {
    fileUploadId,
    status: comp.status,
    contentLength: Number(comp.content_length || 0),
  };
}
