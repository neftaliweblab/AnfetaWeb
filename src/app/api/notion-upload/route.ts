import { NextRequest, NextResponse } from 'next/server';
import { requireActor, assertSameOrigin } from '@/services/serverAuth';
import { getSettings } from '@/services/serverSettings';
import {
  completeNotionMultipartUpload,
  createNotionMultipartUpload,
  sealNotionUploadReceipt,
  sendNotionSinglePartUpload,
  sendNotionUploadPart,
} from '@/services/notionDirectUploadServer';

export const maxDuration = 180;

function resolveToken(req: NextRequest): string {
  const fromHeader = req.headers.get('x-notion-token');
  let fromCookie: string | undefined;
  try {
    const cookieHeader = req.headers.get('cookie') || '';
    const match = cookieHeader.match(/anfeta_notion_token=([^;]+)/);
    if (match) fromCookie = decodeURIComponent(match[1]);
  } catch {}
  return (fromHeader || fromCookie || getSettings().notionToken || process.env.NOTION_TOKEN || '').trim();
}

export async function POST(req: NextRequest) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor(req);
    const notionToken = resolveToken(req);
    if (!notionToken) {
      return NextResponse.json(
        { success: false, error: 'Configura el token de Notion en Ajustes o variables de entorno.' },
        { status: 400 }
      );
    }

    const contentTypeHeader = (req.headers.get('content-type') || '').toLowerCase();

    if (contentTypeHeader.includes('multipart/form-data')) {
      const form = await req.formData();
      const phase = String(form.get('phase') || '').trim();
      const file = form.get('file');
      if (!(file instanceof Blob)) {
        return NextResponse.json({ success: false, error: 'Falta el archivo o fragmento binario.' }, { status: 400 });
      }
      const filename = String(form.get('filename') || (file as File).name || 'archivo.bin').trim();
      const contentType = String(form.get('contentType') || file.type || '').trim();
      const bytes = new Uint8Array(await file.arrayBuffer());

      if (phase === 'single') {
        const result = await sendNotionSinglePartUpload(notionToken, { filename, contentType, bytes });
        const notionReceipt = sealNotionUploadReceipt({
          actor,
          fileUploadId: result.fileUploadId,
          filename,
          contentType: result.contentType,
          sizeBytes: result.contentLength,
          expires: Date.now() + 55 * 60 * 1000,
        });
        return NextResponse.json(
          {
            success: true,
            fileUploadId: result.fileUploadId,
            status: result.status,
            sizeBytes: result.contentLength,
            contentType: result.contentType,
            notionReceipt,
          },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      if (phase === 'part') {
        const fileUploadId = String(form.get('fileUploadId') || '').trim();
        const partNumber = Number(form.get('partNumber'));
        const result = await sendNotionUploadPart(notionToken, {
          fileUploadId,
          partNumber,
          filename,
          contentType,
          bytes,
        });
        return NextResponse.json(
          { success: true, ...result },
          { headers: { 'Cache-Control': 'no-store' } }
        );
      }

      return NextResponse.json({ success: false, error: 'Fase de subida multipart inválida.' }, { status: 400 });
    }

    const body = await req.json().catch(() => null);
    const phase = String(body?.phase || '').trim();

    if (phase === 'init') {
      const result = await createNotionMultipartUpload(notionToken, {
        filename: String(body?.filename || ''),
        contentType: String(body?.contentType || ''),
        sizeBytes: Number(body?.sizeBytes || 0),
        numberOfParts: Number(body?.numberOfParts || 0),
      });
      return NextResponse.json(
        { success: true, ...result },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    if (phase === 'complete') {
      const fileUploadId = String(body?.fileUploadId || '').trim();
      const filename = String(body?.filename || 'archivo.bin').trim();
      const contentType = String(body?.contentType || 'application/octet-stream').trim();
      const result = await completeNotionMultipartUpload(notionToken, { fileUploadId });
      const notionReceipt = sealNotionUploadReceipt({
        actor,
        fileUploadId: result.fileUploadId,
        filename,
        contentType,
        sizeBytes: result.contentLength || Number(body?.sizeBytes || 0),
        expires: Date.now() + 55 * 60 * 1000,
      });
      return NextResponse.json(
        {
          success: true,
          fileUploadId: result.fileUploadId,
          status: result.status,
          sizeBytes: result.contentLength,
          notionReceipt,
        },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    return NextResponse.json({ success: false, error: 'Fase de subida inválida.' }, { status: 400 });
  } catch (error: any) {
    const message = error instanceof Error ? error.message : 'No se pudo subir el archivo a Notion.';
    const status = /Inicia sesión|sesión inválida|autorizado/i.test(message)
      ? 401
      : /origen|CSRF/i.test(message)
      ? 403
      : /inválido|máximo|Falta|entre 1 byte/i.test(message)
      ? 400
      : 502;
    return NextResponse.json(
      { success: false, error: message },
      { status, headers: { 'Cache-Control': 'no-store' } }
    );
  }
}
