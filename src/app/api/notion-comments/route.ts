import { NextResponse, after } from 'next/server';
import { requireActor, assertSameOrigin } from '@/services/serverAuth';
import { getSettings } from '@/services/serverSettings';
import { supabaseConfigured, supabaseAdmin, supabaseIdentity } from '@/services/supabaseServer';
import { normalizePerson, PERSON_ALIASES } from '@/services/identityNormalizer';
import { sendPwaPush } from '@/services/pwaPush';
import { cleanPageId } from '@/services/notionEventSync';
import { verifyNotionUploadReceipt } from '@/services/notionDirectUploadServer';
import {
  listPageComments,
  createPageComment,
  rememberRecentDebate,
  listRecentDebatesFromMemory,
  extractDebateMentions,
  type RecentDebateSummary,
} from '@/services/notionComments';

export const dynamic = 'force-dynamic';

const DEBATE_CONV_PREFIX = '💬 Debate · ';

function parseDebateMetaFromConversation(conv: any): RecentDebateSummary | null {
  const title = String(conv?.title || '');
  const preview = String(conv?.last_message_preview || '');
  const idMatch = (title + '\n' + preview).match(/\[page:([a-f0-9]{32})\]/i);
  if (!idMatch) return null;
  const pageId = idMatch[1].toLowerCase();
  const cleanTitle = title.replace(/^💬\s*Debate\s*·\s*/i, '').replace(/\s*\[page:[a-f0-9]{32}\]/i, '').trim() || 'Página de Notion';
  const cleanPreview = preview.replace(/\s*\[page:[a-f0-9]{32}\]/gi, '').replace(/https?:\/\/(?:www\.)?notion\.so\/[a-f0-9-]+/gi, '').trim();
  return {
    pageId,
    pageTitle: cleanTitle,
    pageUrl: `https://www.notion.so/${pageId}`,
    lastAuthor: 'Equipo',
    lastText: cleanPreview || 'Ver debate en Notion',
    mentions: extractDebateMentions(cleanPreview),
    updatedAt: String(conv?.updated_at || conv?.created_at || new Date().toISOString()),
    commentCount: 1,
  };
}

export async function GET(req: Request) {
  try {
    const actor = await requireActor(req);
    const url = new URL(req.url);
    const mode = url.searchParams.get('mode');
    const pageId = url.searchParams.get('pageId') || '';

    if (mode === 'inbox') {
      const merged = new Map<string, RecentDebateSummary>();
      for (const item of listRecentDebatesFromMemory()) {
        merged.set(item.pageId, item);
      }

      if (supabaseConfigured()) {
        try {
          const identity = await supabaseIdentity(req);
          const threads = await identity.client
            .from('conversations')
            .select('id,title,last_message_preview,updated_at,created_at')
            .ilike('title', `${DEBATE_CONV_PREFIX}%`)
            .order('updated_at', { ascending: false })
            .limit(60);
          for (const conv of threads.data || []) {
            const parsed = parseDebateMetaFromConversation(conv);
            if (!parsed) continue;
            const existing = merged.get(parsed.pageId);
            if (!existing || parsed.updatedAt > existing.updatedAt) {
              merged.set(parsed.pageId, {
                ...parsed,
                lastAuthor: existing?.lastAuthor || parsed.lastAuthor,
                commentCount: Math.max(existing?.commentCount || 0, parsed.commentCount),
              });
            }
          }
        } catch {
          // Si conversations no está disponible, se devuelven los debates en memoria.
        }
      }

      const items = [...merged.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      return NextResponse.json(
        { success: true, actor: normalizePerson(actor), items },
        { headers: { 'Cache-Control': 'no-store' } }
      );
    }

    const cleanId = cleanPageId(pageId);
    if (!/^[a-f0-9]{32}$/.test(cleanId)) {
      return NextResponse.json({ error: 'Falta un pageId válido de Notion.' }, { status: 400 });
    }

    const settings = getSettings();
    const result = await listPageComments(settings, cleanId);
    const latest = result.comments[result.comments.length - 1];
    if (latest) {
      const pageTitle = url.searchParams.get('pageTitle') || '';
      rememberRecentDebate({
        pageId: cleanId,
        pageTitle: pageTitle || `Página ${cleanId.slice(0, 8)}`,
        pageUrl: `https://www.notion.so/${cleanId}`,
        lastAuthor: latest.author,
        lastText: latest.text,
        mentions: result.threads.flatMap((t) => t.mentions),
        updatedAt: latest.createdTime,
        commentCount: result.comments.length,
      });
    }

    return NextResponse.json(
      {
        success: true,
        pageId: cleanId,
        count: result.comments.length,
        threads: result.threads,
        comments: result.comments,
      },
      { headers: { 'Cache-Control': 'no-store' } }
    );
  } catch (e: any) {
    const message = e instanceof Error ? e.message : 'No se pudieron cargar los debates de Notion.';
    const status = /Inicia sesión|autorizad/i.test(message) ? 401 : 502;
    return NextResponse.json({ error: message }, { status });
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    const actor = await requireActor(req);
    const body = await req.json();

    const cleanId = cleanPageId(body?.pageId);
    const discussionId = typeof body?.discussionId === 'string' ? body.discussionId.trim() : undefined;
    const text = typeof body?.text === 'string' ? body.text.trim() : '';
    const rawAttachments = Array.isArray(body?.attachments) ? body.attachments.slice(0, 3) : [];
    const pageTitle = typeof body?.pageTitle === 'string' ? body.pageTitle.trim().slice(0, 140) : '';
    const pageUrl =
      typeof body?.pageUrl === 'string' && /^https?:\/\//i.test(body.pageUrl)
        ? body.pageUrl
        : `https://www.notion.so/${cleanId}`;

    if (!/^[a-f0-9]{32}$/.test(cleanId)) {
      return NextResponse.json({ error: 'ID de página de Notion inválido.' }, { status: 400 });
    }
    if ((!text && rawAttachments.length === 0) || text.length > 1800) {
      return NextResponse.json(
        { error: 'Escribe un comentario o adjunta un archivo (máximo 1800 caracteres).' },
        { status: 400 }
      );
    }

    const verifiedAttachments: Array<{ fileUploadId: string; filename?: string }> = [];
    for (const att of rawAttachments) {
      const fileUploadId = String(att?.fileUploadId || '').trim();
      const filename = typeof att?.filename === 'string' ? att.filename.trim().slice(0, 140) : undefined;
      if (!/^[a-f0-9-]{32,36}$/i.test(fileUploadId)) {
        return NextResponse.json({ error: 'ID de archivo adjunto inválido.' }, { status: 400 });
      }
      if (att?.notionReceipt || process.env.SUPABASE_SECRET_KEY || process.env.ANFETA_UPLOAD_SECRET) {
        verifyNotionUploadReceipt(String(att?.notionReceipt || ''), { actor, fileUploadId });
      }
      verifiedAttachments.push({ fileUploadId, filename });
    }

    const author = normalizePerson(actor);
    const settings = getSettings();
    const created = await createPageComment(settings, {
      pageId: cleanId,
      discussionId,
      author,
      text,
      attachments: verifiedAttachments,
    });

    const refreshed = await listPageComments(settings, cleanId);
    const mentionedTargets = created.mentions.filter((m) => m !== author);

    rememberRecentDebate({
      pageId: cleanId,
      pageTitle: pageTitle || `Página ${cleanId.slice(0, 8)}`,
      pageUrl,
      lastAuthor: author,
      lastText: created.text,
      mentions: created.mentions,
      updatedAt: created.createdTime,
      commentCount: refreshed.comments.length,
    });

    // Notificar en segundo plano a las personas mencionadas (Push + Conversación interna en ANFETA)
    if (mentionedTargets.length > 0 && supabaseConfigured()) {
      let senderId = '';
      try {
        senderId = (await supabaseIdentity(req)).id;
      } catch {}

      after(async () => {
        try {
          const admin = supabaseAdmin();
          const excerpt = created.text.length > 140 ? created.text.slice(0, 137) + '…' : created.text;
          const shortTitle = (pageTitle || 'Página de Notion').slice(0, 90);

          for (const target of mentionedTargets) {
            await sendPwaPush(settings, target, {
              title: `💬 Debate · ${author} te mencionó`,
              body: `${shortTitle}: ${excerpt}`,
              tag: `debate-${cleanId}`,
              url: `/?view=messages&tab=debates&pageId=${cleanId}`,
            }).catch(() => {});
          }

          if (senderId) {
            const profilesRes = await admin
              .from('profiles')
              .select('id,person_tag')
              .eq('active', true);
            const targetIds = (profilesRes.data || [])
              .filter((p: any) => {
                const name = normalizePerson(p.person_tag);
                return PERSON_ALIASES[name] && mentionedTargets.includes(name) && p.id !== senderId;
              })
              .map((p: any) => p.id as string);

            if (targetIds.length > 0) {
              const marker = `[page:${cleanId}]`;
              const existingConv = await admin
                .from('conversations')
                .select('id,members')
                .ilike('title', `%${marker}%`)
                .order('updated_at', { ascending: false })
                .limit(1);

              const convMessage = `${author} comentó en «${shortTitle}»:\n${created.text}\n\n🔗 ${pageUrl} ${marker}`;
              const existing = existingConv.data?.[0];
              if (existing?.id) {
                await admin.rpc('change_conversation', {
                  p_actor: senderId,
                  p_action: 'send',
                  p_input: { thread: existing.id, text: convMessage.slice(0, 3900) },
                });
              } else {
                const convTitle = `${DEBATE_CONV_PREFIX}${shortTitle.slice(0, 140)} ${marker}`.slice(0, 198);
                await admin.rpc('change_conversation', {
                  p_actor: senderId,
                  p_action: 'create',
                  p_input: {
                    title: convTitle,
                    members: targetIds.slice(0, 18),
                    text: convMessage.slice(0, 3900),
                  },
                });
              }
            }
          }
        } catch (notifyErr) {
          console.warn('[notion-comments] Aviso interno de mención no completado:', notifyErr);
        }
      });
    }

    return NextResponse.json({
      success: true,
      comment: created,
      notified: mentionedTargets,
      count: refreshed.comments.length,
      threads: refreshed.threads,
      comments: refreshed.comments,
    });
  } catch (e: any) {
    const message = e instanceof Error ? e.message : 'No se pudo enviar el comentario a Notion.';
    const status = /Inicia sesión|autorizad/i.test(message)
      ? 401
      : /permiso|Insert comments/i.test(message)
      ? 403
      : 502;
    return NextResponse.json({ error: message }, { status });
  }
}
