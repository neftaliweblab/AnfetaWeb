import { notionRequest } from './notionMutations';
import type { CalendarSettings } from './notionCalendar';
import { normalizePerson, PERSON_ALIASES } from './identityNormalizer';
import { activityPerson } from './activityTags';
import { cleanPageId } from './notionEventSync';

export interface NotionDebateComment {
  id: string;
  discussionId: string;
  pageId: string;
  author: string;
  authorIsAnfeta: boolean;
  mentions: string[];
  text: string;
  rawText: string;
  createdTime: string;
}

export interface NotionDebateThread {
  discussionId: string;
  comments: NotionDebateComment[];
  latestTime: string;
  mentions: string[];
}

export interface RecentDebateSummary {
  pageId: string;
  pageTitle: string;
  pageUrl: string;
  lastAuthor: string;
  lastText: string;
  mentions: string[];
  updatedAt: string;
  commentCount: number;
}

const recentDebatesMemory = new Map<string, RecentDebateSummary>();
const MAX_RECENT_DEBATES = 120;

export function formatNotionUuid(rawId: string): string {
  const clean = cleanPageId(rawId);
  if (!/^[a-f0-9]{32}$/.test(clean)) return rawId.trim();
  return `${clean.slice(0, 8)}-${clean.slice(8, 12)}-${clean.slice(12, 16)}-${clean.slice(16, 20)}-${clean.slice(20)}`;
}

/**
 * Extrae menciones de integrantes del equipo desde texto libre de un comentario:
 * soporta @Isaias, @iisai, @iisai@pprin.com, @John, @Neftali, @Oscar, @todos / @equipo.
 */
export function extractDebateMentions(text: string): string[] {
  const source = String(text || '');
  if (!source.includes('@')) return [];
  const found = new Set<string>();
  const allTeam = Object.keys(PERSON_ALIASES);

  for (const match of source.matchAll(/@([a-zA-Z0-9._áéíóúñÁÉÍÓÚÑ-]{2,40})(?:@[a-zA-Z0-9.-]+)?/g)) {
    const token = match[1].trim();
    const folded = token.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
    if (folded === 'todos' || folded === 'equipo' || folded === 'all') {
      for (const member of allTeam) found.add(member);
      continue;
    }
    const viaTag = activityPerson(folded);
    if (viaTag && PERSON_ALIASES[viaTag]) {
      found.add(viaTag);
      continue;
    }
    const norm = normalizePerson(token);
    if (PERSON_ALIASES[norm]) {
      found.add(norm);
    }
  }
  return [...found];
}

/**
 * Extrae firma de autor puesta por ANFETA (ej. "[Neftali] Revisar esto") sin perder el mensaje original.
 */
export function parseSignedDebateBody(rawText: string): {
  author: string;
  authorIsAnfeta: boolean;
  text: string;
} {
  const trimmed = String(rawText || '').trim();
  const signed = trimmed.match(/^\[([A-Za-zÁÉÍÓÚáéíóúñÑ ]{2,24})\]\s*([\s\S]*)$/);
  if (signed) {
    const candidate = normalizePerson(signed[1]);
    if (PERSON_ALIASES[candidate]) {
      return {
        author: candidate,
        authorIsAnfeta: true,
        text: signed[2].trim() || trimmed,
      };
    }
  }
  return {
    author: 'ANFETA',
    authorIsAnfeta: false,
    text: trimmed,
  };
}

/**
 * Firma el comentario con el usuario real de ANFETA (útil porque en Notion todos comparten la cuenta ANFETA).
 */
export function formatSignedDebateBody(author: string, text: string): string {
  const cleanText = String(text || '').trim();
  const canonical = normalizePerson(author);
  if (!canonical || canonical === 'Sin asignar' || !PERSON_ALIASES[canonical]) {
    return cleanText;
  }
  const alreadySigned = cleanText.match(/^\[([A-Za-zÁÉÍÓÚáéíóúñÑ ]{2,24})\]\s*/);
  if (alreadySigned && normalizePerson(alreadySigned[1]) === canonical) {
    return cleanText;
  }
  return `[${canonical}] ${cleanText}`;
}

function richTextToPlain(richText: any[]): string {
  if (!Array.isArray(richText)) return '';
  return richText
    .map((run: any) => run?.plain_text || run?.text?.content || '')
    .join('');
}

function normalizeNotionComment(raw: any, fallbackPageId: string): NotionDebateComment {
  const rawText = richTextToPlain(raw?.rich_text || []);
  const parsed = parseSignedDebateBody(rawText);
  const pageId = cleanPageId(raw?.parent?.page_id || raw?.parent?.block_id || fallbackPageId);
  return {
    id: String(raw?.id || ''),
    discussionId: String(raw?.discussion_id || raw?.id || ''),
    pageId,
    author: parsed.author,
    authorIsAnfeta: parsed.authorIsAnfeta,
    mentions: extractDebateMentions(rawText),
    text: parsed.text,
    rawText,
    createdTime: String(raw?.created_time || new Date().toISOString()),
  };
}

export function groupDebateThreads(comments: NotionDebateComment[]): NotionDebateThread[] {
  const map = new Map<string, NotionDebateComment[]>();
  for (const comment of comments) {
    const key = comment.discussionId || comment.id;
    if (!map.has(key)) map.set(key, []);
    map.get(key)!.push(comment);
  }
  const threads: NotionDebateThread[] = [];
  for (const [discussionId, list] of map.entries()) {
    list.sort((a, b) => a.createdTime.localeCompare(b.createdTime));
    const latestTime = list[list.length - 1]?.createdTime || '';
    const mentionSet = new Set<string>();
    for (const c of list) for (const m of c.mentions) mentionSet.add(m);
    threads.push({
      discussionId,
      comments: list,
      latestTime,
      mentions: [...mentionSet],
    });
  }
  return threads.sort((a, b) => b.latestTime.localeCompare(a.latestTime));
}

export function rememberRecentDebate(summary: RecentDebateSummary): void {
  const key = cleanPageId(summary.pageId);
  if (!key) return;
  recentDebatesMemory.set(key, { ...summary, pageId: key });
  if (recentDebatesMemory.size > MAX_RECENT_DEBATES) {
    const oldest = [...recentDebatesMemory.entries()].sort((a, b) =>
      a[1].updatedAt.localeCompare(b[1].updatedAt)
    )[0];
    if (oldest) recentDebatesMemory.delete(oldest[0]);
  }
}

export function listRecentDebatesFromMemory(): RecentDebateSummary[] {
  return [...recentDebatesMemory.values()].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

export async function listPageComments(
  settings: CalendarSettings,
  pageId: string
): Promise<{ pageId: string; comments: NotionDebateComment[]; threads: NotionDebateThread[] }> {
  const cleanId = cleanPageId(pageId);
  if (!/^[a-f0-9]{32}$/.test(cleanId)) {
    throw new Error('ID de página de Notion inválido.');
  }
  const uuid = formatNotionUuid(cleanId);
  const all: NotionDebateComment[] = [];
  let cursor: string | undefined;
  let pages = 0;

  do {
    const qs = new URLSearchParams({ block_id: uuid, page_size: '100' });
    if (cursor) qs.set('start_cursor', cursor);
    const data = await notionRequest(settings, `comments?${qs.toString()}`, 'GET');
    for (const item of data?.results || []) {
      all.push(normalizeNotionComment(item, cleanId));
    }
    cursor = data?.has_more && data?.next_cursor ? String(data.next_cursor) : undefined;
    pages += 1;
  } while (cursor && pages < 5);

  const threads = groupDebateThreads(all);
  return { pageId: cleanId, comments: all, threads };
}

export async function createPageComment(
  settings: CalendarSettings,
  input: {
    pageId: string;
    discussionId?: string;
    author: string;
    text: string;
  }
): Promise<NotionDebateComment> {
  const cleanId = cleanPageId(input.pageId);
  if (!/^[a-f0-9]{32}$/.test(cleanId)) {
    throw new Error('ID de página de Notion inválido.');
  }
  const cleanText = String(input.text || '').trim();
  if (!cleanText || cleanText.length > 1800) {
    throw new Error('Escribe un comentario entre 1 y 1800 caracteres.');
  }

  const signedBody = formatSignedDebateBody(input.author, cleanText);
  const payload: Record<string, any> = {
    rich_text: [
      {
        type: 'text',
        text: { content: signedBody.slice(0, 1950) },
      },
    ],
  };

  if (input.discussionId && /^[a-f0-9-]{32,36}$/i.test(input.discussionId.trim())) {
    payload.discussion_id = input.discussionId.trim();
  } else {
    payload.parent = { page_id: formatNotionUuid(cleanId) };
  }

  try {
    const created = await notionRequest(settings, 'comments', 'POST', payload);
    return normalizeNotionComment(created, cleanId);
  } catch (err: any) {
    const msg = String(err?.message || '');
    if (/403|restricted_resource|permission|capability|insert.*comment/i.test(msg)) {
      throw new Error(
        'La integración de Notion necesita el permiso «Insert comments» para responder desde ANFETA. Actívalo en Notion → Integrations.'
      );
    }
    throw err;
  }
}
