import {groupedSearch,evaluateGroupedSearch,type SearchExpression} from './groupedSearch';
import { SearchResultRow } from '@/types/anfeta';
import {matchesActivityTagQuery} from './activityTags';
import { isNotionViewItem, isTemplateItem } from '@/lib/notionViewsCatalog';

export interface QueryPlan {
  sorts: Array<{ field: string; desc: boolean }>;
  limit?: number;
  page?: number;
  extList: string[];
  onlyFolders?: boolean;
  folderContains?: string;
  noPath: string[];
}

export type QNode =
  | { type: 'AND'; left: QNode; right: QNode }
  | { type: 'OR'; left: QNode; right: QNode }
  | { type: 'NOT'; child: QNode }
  | { type: 'TEXT'; pattern: string }
  | { type: 'FIELD'; field: string; op: 'EQ' | 'CMP' | 'RANGE'; valA: string; valB?: string; cmp?: string }
  | { type: 'REGEX'; raw: string; regex: RegExp | null };

const IMG_EXTENSIONS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'avif', 'heic', 'svg', 'tif', 'tiff', 'ico'];

export class AdvancedQueryV3 {
  public static parse(input: string): { plan: QueryPlan; expr: QNode | null } {
    const raw = (input || '').trim();
    if (!raw) {
      return {
        plan: { sorts: [], extList: [], noPath: [] },
        expr: null,
      };
    }

    const plan: QueryPlan = {
      sorts: [],
      extList: [],
      noPath: [],
    };

    // Extract special tokens like nopath:, ext:, folder:, type:
    // and replace pipe syntax: pdf|docx|xlsx -> (ext:pdf OR ext:docx OR ext:xlsx)
    const tokens = this.tokenize(raw);
    const filterTokens: string[] = [];

    for (const token of tokens) {
      const lower = token.toLowerCase();

      if (lower.startsWith('nopath:')) {
        const val = token.slice(7).trim();
        if (val) plan.noPath.push(val);
      } else if (lower.startsWith('ext:')) {
        const val = lower.slice(4).trim();
        if (val === 'img') {
          plan.extList.push(...IMG_EXTENSIONS);
        } else {
          val.split(';').forEach(e => {
            const clean = e.trim().replace(/^\./, '');
            if (clean) plan.extList.push(clean);
          });
        }
      } else if (lower.startsWith('.') && lower.length > 1 && !lower.includes(' ')) {
        // e.g. .pdf
        plan.extList.push(lower.slice(1));
      } else if (lower.startsWith('type:folder')) {
        plan.onlyFolders = true;
      } else if (lower.startsWith('type:file')) {
        plan.onlyFolders = false;
      } else if (lower.startsWith('folder:')) {
        plan.folderContains = token.slice(7).replace(/^"|"$/g, "");
      } else {
        filterTokens.push(token);
      }
    }

    const expr = this.buildAst(filterTokens);
    return { plan, expr };
  }

  private static tokenize(input: string): string[] {
    const tokens: string[] = [];
    const regex = /([a-zA-Z]+:"[^"]+")|"([^"]+)"|(\([^)]+\))|(\S+)/g;
    let match: RegExpExecArray | null;

    while ((match = regex.exec(input)) !== null) {
      if (match[1]) {
        // Special prefixed token with quotes (e.g. folder:"my folder")
        tokens.push(match[1]);
      } else if (match[2]) {
        // Quoted phrase
        tokens.push(`"${match[2]}"`);
      } else if (match[3]) {
        // Parenthesized
        tokens.push(match[3]);
      } else if (match[4]) {
        tokens.push(match[4]);
      }
    }
    return tokens;
  }

  private static buildAst(tokens: string[]): QNode | null {
    if (tokens.length === 0) return null;

    const terms: QNode[] = [];

    for (const t of tokens) {
      // Check negation prefix: -term or !term
      if ((t.startsWith('-') || t.startsWith('!')) && t.length > 1) {
        const inner = this.createTermNode(t.slice(1));
        terms.push({ type: 'NOT', child: inner });
        continue;
      }

      // Check pipe expansion: term1|term2
      if (t.includes('|') && !t.startsWith('"')) {
        const parts = t.split('|').map(p => p.trim()).filter(Boolean);
        if (parts.length > 1) {
          let orNode: QNode = this.createTermNode(parts[0]);
          for (let i = 1; i < parts.length; i++) {
            orNode = { type: 'OR', left: orNode, right: this.createTermNode(parts[i]) };
          }
          terms.push(orNode);
          continue;
        }
      }

      terms.push(this.createTermNode(t));
    }

    if (terms.length === 1) return terms[0];

    // Combine with AND by default
    let root: QNode = terms[0];
    for (let i = 1; i < terms.length; i++) {
      root = { type: 'AND', left: root, right: terms[i] };
    }
    return root;
  }

  private static createTermNode(token: string): QNode {
    const clean = token.replace(/^"(.*)"$/, '$1');

    if (clean.toLowerCase().startsWith('regex:')) {
      const rawPattern = clean.slice(6);
      try {
        const compiled = new RegExp(rawPattern, 'i');
        return { type: 'REGEX', raw: rawPattern, regex: compiled };
      } catch {
        return { type: 'REGEX', raw: rawPattern, regex: null };
      }
    }

    // Size filter: size:>10MB
    const sizeMatch = clean.match(/^size:([<>=!]+)?(\d+(?:\.\d+)?)\s*(B|KB|MB|GB)?$/i);
    if (sizeMatch) {
      const cmp = sizeMatch[1] || '>=';
      const num = parseFloat(sizeMatch[2]);
      const unit = (sizeMatch[3] || 'MB').toUpperCase();
      const mult = unit === 'GB' ? 1073741824 : unit === 'MB' ? 1048576 : unit === 'KB' ? 1024 : 1;
      return {
        type: 'FIELD',
        field: 'size',
        op: 'CMP',
        cmp,
        valA: (num * mult).toString(),
      };
    }

    // Days modified filter: dm:<14
    const dmMatch = clean.match(/^dm:([<>=!]+)?(\d+)$/i);
    if (dmMatch) {
      return {
        type: 'FIELD',
        field: 'daysModified',
        op: 'CMP',
        cmp: dmMatch[1] || '<=',
        valA: dmMatch[2],
      };
    }

    return { type: 'TEXT', pattern: clean };
  }

  public static evaluate(item: SearchResultRow, plan: QueryPlan, expr: QNode | null): boolean {
    // 1. Evaluate Plan Restrictions
    if (plan.noPath.length > 0) {
      const pathLower = (item.path || '').toLowerCase();
      for (const np of plan.noPath) {
        if (pathLower.includes(np.toLowerCase())) return false;
      }
    }

    if (plan.extList.length > 0) {
      const itemExt = (item.extension || '').replace(/^\./, '').toLowerCase();
      if (!plan.extList.includes(itemExt)) return false;
    }

    if (plan.onlyFolders === true && item.extension !== 'FOLDER') return false;
    if (plan.onlyFolders === false && item.extension === 'FOLDER') return false;

    if (plan.folderContains) {
      const folderVal = (
        ((item as any).folder || "") +
        " " +
        (item.target || "") +
        " " +
        (item.path || "") +
        " " +
        (item.name || "")
      ).toLowerCase();
      if (!folderVal.includes(plan.folderContains.toLowerCase())) return false;
    }

    // 2. Evaluate AST Expression
    if (!expr) return true;
    return this.evaluateNode(expr, item);
  }

  private static evaluateNode(node: QNode, item: SearchResultRow): boolean {
    switch (node.type) {
      case 'AND':
        return this.evaluateNode(node.left, item) && this.evaluateNode(node.right, item);

      case 'OR':
        return this.evaluateNode(node.left, item) || this.evaluateNode(node.right, item);

      case 'NOT':
        return !this.evaluateNode(node.child, item);

      case 'REGEX':
        if (!node.regex) return false;
        return node.regex.test(item.name) || node.regex.test(item.path);

      case 'TEXT':
        const tagMatch=matchesActivityTagQuery(item.name||'',node.pattern);
        if(tagMatch!==undefined)return tagMatch;
        return this.wildcardMatch(item.name, node.pattern) || 
               this.wildcardMatch(item.path, node.pattern) ||
               (item.description ? this.wildcardMatch(item.description, node.pattern) : false) ||
               (item.pageContent ? this.wildcardMatch(item.pageContent, node.pattern) : false);

      case 'FIELD':
        if (node.field === 'size') {
          const itemSize = item.sizeBytes || 0;
          const target = parseFloat(node.valA);
          return this.compare(itemSize, target, node.cmp || '>=');
        }
        if (node.field === 'daysModified') {
          const itemDm = item.daysModified || 0;
          const target = parseInt(node.valA, 10);
          return this.compare(itemDm, target, node.cmp || '<=');
        }
        return true;
    }
  }

  private static wildcardMatch(text: string, pattern: string): boolean {
    if (!text) return false;
    const t = text.toLowerCase();
    const p = pattern.toLowerCase();

    if (!p.includes('*')) {
      return t.includes(p);
    }

    // Convert glob to regex
    const regexPattern = '^' + p.replace(/[-/\\^$+?.()|[\]{}]/g, '\\$&').replace(/\*/g, '.*') + '$';
    try {
      return new RegExp(regexPattern, 'i').test(text);
    } catch {
      return t.includes(p.replace(/\*/g, ''));
    }
  }

  private static compare(a: number, b: number, cmp: string): boolean {
    switch (cmp) {
      case '>': return a > b;
      case '>=': return a >= b;
      case '<': return a < b;
      case '<=': return a <= b;
      case '=':
      case '==': return a === b;
      case '!=': return a !== b;
      default: return a >= b;
    }
  }
}

export function parseAdvancedQuery(input: string): { plan: QueryPlan; expr: QNode | null } {
  return AdvancedQueryV3.parse(input);
}

export function evaluateQueryAST(
  item: SearchResultRow,
  parsed: { plan: QueryPlan; expr: QNode | null }
): boolean {
  return AdvancedQueryV3.evaluate(item, parsed.plan, parsed.expr);
}

/**
 * Motor de búsqueda flexible por tokens y comillas (Paridad 1:1 con MatchesFlexibleOrQuotedQuery de ANFETA WinUI 3).
 */
export interface SearchMatchOptions {
  matchCase?: boolean;
  matchWholeWord?: boolean;
  matchRegex?: boolean;
  contentOnly?: boolean;
}

/**
 * Motor de búsqueda flexible por tokens y comillas (Paridad 1:1 con MatchesFlexibleOrQuotedQuery de ANFETA WinUI 3).
 * Soporta:
 * - Tokens AND en cualquier orden (ej: "sseo mes SSEPT SEO Optimización Técnica seo. bria ggena")
 * - Búsqueda por ID directo / UUID de Notion
 * - Descomposición de prefijos de dominio (ads.dominio.com, seo.dominio.com, tzp.maps...)
 * - Normalización de caracteres conectores (. - _ /)
 * - Filtros rápidos: ext:pdf, folder:dropbox, type:folder, type:file, -negacion
 * - Frases exactas entre comillas: "frase exacta"
 * - Opciones avanzadas del escritorio: matchCase, matchWholeWord, matchRegex
 */
interface ParsedClauseToken {
  value: string;
  isExact: boolean;
  isNegated: boolean;
}

interface ParsedQueryPlan {
  cleanQ: string;
  matchRegex: boolean;
  rx: RegExp | null;
  activeClauses: ParsedClauseToken[][];
  expression?:SearchExpression;
}

const queryPlanLRUCache = new Map<string, ParsedQueryPlan>();
const MAX_PLAN_CACHE = 128;

function getParsedQueryPlan(q: string, options?: SearchMatchOptions): ParsedQueryPlan {
  const matchCase = !!options?.matchCase;
  const matchRegex = !!options?.matchRegex;
  const matchWholeWord = !!options?.matchWholeWord;
  const cacheKey = q + '::' + matchCase + '::' + matchRegex + '::' + matchWholeWord;

  const cached = queryPlanLRUCache.get(cacheKey);
  if (cached) return cached;

  if (matchRegex) {
    let rx: RegExp | null = null;
    try {
      rx = new RegExp(q, matchCase ? "" : "i");
    } catch {
      rx = null;
    }
    const plan: ParsedQueryPlan = { cleanQ: "", matchRegex: true, rx, activeClauses: [] };
    if (queryPlanLRUCache.size >= MAX_PLAN_CACHE) {
      const oldest = queryPlanLRUCache.keys().next().value;
      if (oldest) queryPlanLRUCache.delete(oldest);
    }
    queryPlanLRUCache.set(cacheKey, plan);
    return plan;
  }

  const normalizedQ = q
    .replace(/\bz\s+(programas?|proyectos?|clientes?|dominios?|correos?|pagar|cobrar|revision(?:es)?)\b/gi, "z$1")
    .trim();

  const cleanQ = normalizedQ.replace(/-/g, "").toLowerCase();

  const rawTokens: Array<{ raw: string; isQuoted: boolean }> = [];
  const regex = /([a-zA-Z]+:"[^"]+")|"([^"]+)"|(\S+)/g;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(normalizedQ)) !== null) {
    if (match[1]) {
      rawTokens.push({ raw: match[1], isQuoted: false });
    } else if (match[2]) {
      rawTokens.push({ raw: match[2], isQuoted: true });
    } else if (match[3]) {
      rawTokens.push({ raw: match[3], isQuoted: false });
    }
  }

  const clauses: Array<Array<ParsedClauseToken>> = [[]];
  let currentClause = clauses[0];
  let nextIsNegated = false;

  for (const t of rawTokens) {
    if (!t.isQuoted) {
      const lower = t.raw.toLowerCase();
      if (lower === "or" || lower === "||" || lower === "|") {
        currentClause = [];
        clauses.push(currentClause);
        nextIsNegated = false;
        continue;
      }
      if (lower === "and" || lower === "&&" || lower === "&" || lower === "+") {
        continue;
      }
      if (lower === "not") {
        nextIsNegated = true;
        continue;
      }
    }

    let val = t.raw.replace(/^[\(\[\{]+|[\)\]\}]+$/g, "").trim();
    if (!val) continue;

    let isNegated = nextIsNegated;
    nextIsNegated = false;

    if (!t.isQuoted && (val.startsWith("-") || val.startsWith("!")) && val.length > 1) {
      isNegated = true;
      val = val.slice(1);
    }

    if (val) {
      let isExact = t.isQuoted;
      if (!t.isQuoted && val.startsWith("=") && val.length > 1) {
        isExact = true;
        val = val.slice(1);
      }
      currentClause.push({ value: val, isExact, isNegated });
    }
  }

  const activeClauses = clauses.filter((c) => c.length > 0);
  const plan: ParsedQueryPlan = {
    cleanQ,
    matchRegex: false,
    rx: null,
    activeClauses,
    expression:groupedSearch(normalizedQ),
  };

  if (queryPlanLRUCache.size >= MAX_PLAN_CACHE) {
    const oldest = queryPlanLRUCache.keys().next().value;
    if (oldest) queryPlanLRUCache.delete(oldest);
  }
  queryPlanLRUCache.set(cacheKey, plan);
  return plan;
}

const itemSearchableCache = new WeakMap<SearchResultRow, {
  searchable: string;
  searchableWithSpaces: string;
  searchableCompact: string;
  searchableFolded: string;
  rawId: string;
  rawExtId: string;
}>();

function isNotionRow(item: any): boolean {
  if (!item) return false;
  const s = String(item.source || "").toLowerCase();
  const src = String(item.sourceName || item.externalSourceName || "").toLowerCase();
  const target = String(item.target || item.path || "").toLowerCase();
  return s === "notion" || item.source === 0 || src === "notion" || target.includes("notion.so") || target.includes("notion.site") || (src !== "dropbox" && s !== "dropbox" && !!item.externalId);
}

export function indexedContentText(item: Pick<SearchResultRow, 'name' | 'description' | 'contentSnippet' | 'pageContent' | 'checklistProgressText'> & Record<string, any>): string {
  const isNotion = isNotionRow(item);
  const aiProp = (
    (item as any).aiContent ||
    (item as any)['busqueda palabras por contenido pagina IA'] ||
    (item as any)['busqueda palabras por contenido pagina ia'] ||
    (item as any)['búsqueda palabras por contenido página IA'] ||
    (item as any)['Búsqueda palabras por contenido pagina'] ||
    (item as any)['busqueda palabras por contenido pagina'] ||
    (item as any)['busqueda palabras por contenido'] ||
    (item as any)['búsqueda palabras por contenido'] ||
    (item as any).busqueda_palabras_por_contenido_pagina_ia ||
    ""
  ).trim();

  const title = (item.name || "").trim();
  const segments = [
    aiProp,
    item.description,
    item.contentSnippet,
    item.pageContent,
    item.checklistProgressText,
    (item as any).summary,
    (item as any).notes,
  ]
    .map(value => value?.trim())
    .filter((value): value is string => Boolean(value && value !== title));
  return [...new Set(segments)].join(" ");
}

export function hasIndexedContentMatch(item: SearchResultRow, query: string, options?: SearchMatchOptions): boolean {
  if (!query.trim()) return false;
  const plan = getParsedQueryPlan(query.trim(), options);
  const { searchable, searchableWithSpaces, searchableCompact } = getItemSearchable(item, !!options?.matchCase, true);
  if (!searchable) return false;
  if (plan.matchRegex) return plan.rx?.test(searchable) ?? false;
  const bodyOptions = { ...options, contentOnly: true };
  return plan.activeClauses.some(clause => clause.some(token =>
    !token.isNegated && (token.isExact || !/^(?:source|ext|folder|type):/i.test(token.value)) &&
    checkSingleToken(token, item, bodyOptions, searchable, searchableWithSpaces, searchableCompact),
  ));
}

function getItemSearchable(item: SearchResultRow, matchCase: boolean, contentOnly = false) {
  if (!matchCase && !contentOnly) {
    const cached = itemSearchableCache.get(item);
    if (cached) return cached;
  }

  if (contentOnly) {
    const rawSearchable = indexedContentText(item);

    const searchable = matchCase ? rawSearchable : rawSearchable.toLowerCase();
    const searchableWithSpaces = searchable.replace(/[.\-_/]/g, " ");
    const searchableCompact = searchable.replace(/[\s.\-_/()[\]]+/g, "");
    const searchableFolded = searchable.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    return {
      searchable,
      searchableWithSpaces,
      searchableCompact,
      searchableFolded,
      rawId: "",
      rawExtId: "",
    };
  }

  const cleanTarget = (item.target || "")
    .replace(/^https?:\/\/(?:app\.|www\.)?notion\.(?:com|so)\/[a-z0-9_\/]*\/?/i, "")
    .replace(/^.*[\\/]Dropbox[\\/]/i, "");

  const cleanPath = (item.path || "")
    .replace(/^.*[\\/]Dropbox[\\/]/i, "");

  const cleanSourceName = item.sourceName && item.sourceName !== "Notion" && item.sourceName !== "Dropbox" ? item.sourceName : undefined;
  const cleanExtSourceName = item.externalSourceName && item.externalSourceName !== "Notion" && item.externalSourceName !== "Dropbox" ? item.externalSourceName : undefined;

  const rawSearchable = [
    item.name,
    item.displayName,
    item.domainChip,
    item.areaChip,
    item.displayLocation,
    cleanTarget,
    cleanPath,
    (item as any).pathColumn,
    item.searchText,
    item.description,
    (item as any).contentSnippet,
    (item as any).pageContent,
    (item as any).aiContent,
    (item as any)['busqueda palabras por contenido pagina IA'],
    (item as any)['busqueda palabras por contenido pagina ia'],
    (item as any)['búsqueda palabras por contenido página IA'],
    (item as any)['busqueda palabras por contenido'],
    item.projectUpdateStatus,
    item.status,
    item.scheduledDate,
    cleanExtSourceName,
    cleanSourceName,
    item.assignedPerson,
    ...(item.assignmentKeys || []),
  ]
    .filter(Boolean)
    .join(" ");

  const searchable = matchCase ? rawSearchable : rawSearchable.toLowerCase();
  const searchableWithSpaces = searchable.replace(/[.\-_/]/g, " ");
  const searchableCompact = searchable.replace(/[\s.\-_/()[\]]+/g, "");
  const searchableFolded = searchable.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

  const rawId = (item.id || "").replace(/-/g, "").toLowerCase();
  const rawExtId = ((item as any).externalId || "").replace(/-/g, "").toLowerCase();

  const result = {
    searchable,
    searchableWithSpaces,
    searchableCompact,
    searchableFolded,
    rawId,
    rawExtId,
  };

  if (!matchCase) {
    itemSearchableCache.set(item, result);
  }

  return result;
}

export function matchesFlexibleOrQuotedQuery(
  item: SearchResultRow,
  query: string,
  options?: SearchMatchOptions
): boolean {
  const q = (query || "").trim();
  if (!q) return true;

  const plan = getParsedQueryPlan(q, options);

  if (plan.matchRegex) {
    if (!plan.rx) return false;
    const target = options?.contentOnly ? indexedContentText(item) : [
      item.name,
      item.displayName,
      item.path,
      item.description,
      item.searchText,
      (item as any).pageContent,
    (item as any).aiContent,
    (item as any)['busqueda palabras por contenido pagina IA'],
    (item as any)['busqueda palabras por contenido pagina ia'],
    (item as any)['búsqueda palabras por contenido página IA'],
    (item as any)['busqueda palabras por contenido'],
    ]
      .filter(Boolean)
      .join(" ");
    return !!target && plan.rx.test(target);
  }

  const contentOnly = !!options?.contentOnly;
  const { searchable, searchableWithSpaces, searchableCompact, rawId, rawExtId } = getItemSearchable(item, !!options?.matchCase, contentOnly);

  if (contentOnly && !searchable.trim()) {
    return false;
  }

  if (!contentOnly && plan.cleanQ.length >= 8 && (rawId === plan.cleanQ || rawExtId === plan.cleanQ)) {
    return true;
  }

  if(plan.expression)return evaluateGroupedSearch(plan.expression,(value,isExact)=>checkSingleToken({value,isExact,isNegated:false},item,options,searchable,searchableWithSpaces,searchableCompact));
  if (plan.activeClauses.length === 0) return true;

  return plan.activeClauses.some((clause) =>
    clause.every((token) =>
      checkSingleToken(token, item, options, searchable, searchableWithSpaces, searchableCompact)
    )
  );
}

function checkSingleToken(
  token: { value: string; isExact: boolean; isNegated: boolean },
  item: SearchResultRow,
  options: SearchMatchOptions | undefined,
  searchable: string,
  searchableWithSpaces: string,
  searchableCompact: string
): boolean {
  const matchCase = !!options?.matchCase;
  const matchWholeWord = !!options?.matchWholeWord;
  const contentOnly = !!options?.contentOnly;
  const tokenVal = matchCase ? token.value : token.value.toLowerCase();
  const valLow = token.value.toLowerCase();
  const itemStatus = String(item.updateStatus || item.statusLabel || item.status || '');
  if (!contentOnly) {
    const tagMatch = matchesActivityTagQuery(item.name || '', token.value, matchCase, itemStatus, item);
    if(tagMatch!==undefined)return token.isNegated?!tagMatch:tagMatch;
  }

  // Filtro explícito de título / nombre (title:uzR, titulo:uzR, name:uzR)
  if (/^(title|titulo|título|name|nombre):/i.test(token.value) && !token.isExact) {
    const rawVal = token.value.replace(/^(title|titulo|título|name|nombre):/i, "").replace(/^"|"$/g, "").trim();
    const isPrefix = rawVal.startsWith("^");
    const cleanTerm = isPrefix ? rawVal.slice(1) : rawVal;
    const term = matchCase ? cleanTerm : cleanTerm.toLowerCase();
    const termFolded = term.normalize("NFD").replace(/[̀-ͯ]/g, "");

    const titleRaw = String(item.name || (item as any).title || "");
    const title = matchCase ? titleRaw : titleRaw.toLowerCase();
    const titleFolded = title.normalize("NFD").replace(/[̀-ͯ]/g, "");

    let titleMatch = false;
    if (isPrefix) {
      titleMatch =
        title.startsWith(term) ||
        titleFolded.startsWith(termFolded) ||
        title.replace(/^\[[^\]]+\]\s*/, "").startsWith(term) ||
        titleFolded.replace(/^\[[^\]]+\]\s*/, "").startsWith(termFolded);
    } else {
      titleMatch = title.includes(term) || titleFolded.includes(termFolded);
    }
    return token.isNegated ? !titleMatch : titleMatch;
  }

  // Búsqueda directa por inicio de título con circunflejo (^prefijo, ej. ^uzR, ^"uzR")
  if (token.value.startsWith("^") && token.value.length > 1) {
    const rawPrefix = token.value.slice(1).replace(/^"|"$/g, "");
    const prefix = matchCase ? rawPrefix : rawPrefix.toLowerCase();
    const prefixFolded = prefix.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    const titleRaw = String(item.name || (item as any).title || "");
    const title = matchCase ? titleRaw : titleRaw.toLowerCase();
    const titleFolded = title.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const titleWithoutBrackets = title.replace(/^\[[^\]]+\]\s*/, "");
    const titleWithoutBracketsFolded = titleFolded.replace(/^\[[^\]]+\]\s*/, "");

    const startsMatch =
      title.startsWith(prefix) ||
      titleFolded.startsWith(prefixFolded) ||
      titleWithoutBrackets.startsWith(prefix) ||
      titleWithoutBracketsFolded.startsWith(prefixFolded) ||
      new RegExp("(?:^|[\\s|\\[])" + prefix.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"), matchCase ? "" : "i").test(title);

    return token.isNegated ? !startsMatch : startsMatch;
  }

  // Búsqueda por prefijo con comodín asterisco (ej. uzR*)
  if (token.value.endsWith("*") && token.value.length > 2 && !token.value.startsWith("*") && !token.isExact) {
    const cleanPrefix = token.value.slice(0, -1).replace(/^"|"$/g, "");
    const pfx = matchCase ? cleanPrefix : cleanPrefix.toLowerCase();
    const pfxFolded = pfx.normalize("NFD").replace(/[̀-ͯ]/g, "");
    const titleRaw = String(item.name || (item as any).title || "");
    const title = matchCase ? titleRaw : titleRaw.toLowerCase();
    const titleFolded = title.normalize("NFD").replace(/[̀-ͯ]/g, "");

    const wildcardMatch =
      new RegExp("\\b" + pfx.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"), matchCase ? "" : "i").test(title) ||
      new RegExp("\\b" + pfxFolded.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&"), matchCase ? "" : "i").test(titleFolded);

    return token.isNegated ? !wildcardMatch : wildcardMatch;
  }

  // Filtro por proveedor / fuente explícita (ej. source:notion, source:dropbox)
  if (valLow.startsWith("source:") && !token.isExact) {
    const sWant = valLow.slice(7).replace(/^"|"$/g, "").toLowerCase().trim();
    const sMatch = (item.source || "").toLowerCase().includes(sWant) || ((item.sourceName || "").toLowerCase().includes(sWant));
    return token.isNegated ? !sMatch : sMatch;
  }

  // Filtro por extensión (ej. ext:pdf, ext:img)
  if (valLow.startsWith("ext:") && !token.isExact) {
    const extWant = valLow.slice(4).replace(/^"|"$/g, "").replace(/^\./, "");
    const itemExt = (item.extension || "").toLowerCase().replace(/^\./, "");
    const extMatch =
      extWant === "img"
        ? ["png", "jpg", "jpeg", "webp", "gif", "svg", "bmp", "ico"].includes(itemExt)
        : itemExt === extWant;
    return token.isNegated ? !extMatch : extMatch;
  }

  // Filtro por carpeta (ej. folder:dropbox, folder:"aaa Carperizacion.programa")
  if (valLow.startsWith("folder:") && !token.isExact) {
    const fWant = valLow.slice(7).replace(/^"|"$/g, "").toLowerCase().trim();
    const folderVal = (
      ((item as any).folder || "") +
      " " +
      (item.target || "") +
      " " +
      (item.path || "") +
      " " +
      (item.name || "")
    ).toLowerCase();
    const fMatch = folderVal.includes(fWant);
    return token.isNegated ? !fMatch : fMatch;
  }

  // Filtros de tipo: folder / file
  if (valLow === "type:folder" && !token.isExact) {
    const isFolder = item.isFolder || item.extension === "FOLDER" || item.type === "FOLDER";
    return token.isNegated ? !isFolder : isFolder;
  }
  if (valLow === "type:file" && !token.isExact) {
    const isFile = !item.isFolder && item.extension !== "FOLDER" && item.type !== "FOLDER";
    return token.isNegated ? !isFile : isFile;
  }

  // Frase o término exacto (comillas "uzR" u operador =uzR)
  if (token.isExact) {
    const tokenValFolded = tokenVal.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const searchableFolded = searchable.normalize("NFD").replace(/[\u0300-\u036f]/g, "");

    const isSingleWord = !tokenVal.includes(" ");
    const escVal = tokenVal.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
    const escFolded = tokenValFolded.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");

    const hasExact = isSingleWord
      ? (new RegExp(`(?<![\\p{L}\\p{N}_])${escVal}(?![\\p{L}\\p{N}_])`, matchCase ? "u" : "iu").test(searchable) ||
         new RegExp(`(?<![\\p{L}\\p{N}_])${escFolded}(?![\\p{L}\\p{N}_])`, matchCase ? "u" : "iu").test(searchableFolded))
      : (searchable.includes(tokenVal) || searchableFolded.includes(tokenValFolded));

    return token.isNegated ? !hasExact : hasExact;
  }

  // Descomposición de prefijo operativo (ej. seo.tornillosam.com -> seo + tornillosam.com)
  const pfxMatch = valLow.match(
    /^(tzp|tzs|ads|aads|seo|sseo|webs?|wwebs|maps?|mmaps|app|apli|aapli|software|prog|pprog|coti|cotizacion|cotización|redes|rrede|disen[oó]|diseñ[oó]|ddise)\.(.+)$/i
  );
  const subParts = pfxMatch ? [pfxMatch[1], pfxMatch[2]] : [tokenVal];

  for (const sp of subParts) {
    const cleanSp = sp.replace(/^\.+|\.+$/g, "");
    if (!cleanSp) continue;

    const srcName = (
      (item.sourceName || (item as any).externalSourceName || "") +
      " " +
      (item.source || "")
    ).toLowerCase();

    const cleanSpFolded = cleanSp.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const searchableFolded = searchable.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const escSp = cleanSp.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
    const escSpFolded = cleanSpFolded.replace(/[-/\\^$*+?.()|[\]{}]/g, "\\$&");
    let has = matchWholeWord
      ? (new RegExp(`(?<![\\p{L}\\p{N}_])${escSp}(?![\\p{L}\\p{N}_])`, matchCase ? "u" : "iu").test(searchable) ||
         new RegExp(`(?<![\\p{L}\\p{N}_])${escSpFolded}(?![\\p{L}\\p{N}_])`, matchCase ? "u" : "iu").test(searchableFolded))
      : (searchable.includes(cleanSp) ||
         searchableWithSpaces.includes(cleanSp) ||
         searchableFolded.includes(cleanSpFolded) ||
         (cleanSp.length >= 4 &&
           (searchableCompact.includes(cleanSp.replace(/[\s.\-_/()[\]]+/g, "")) ||
            searchableCompact.normalize("NFD").replace(/[\u0300-\u036f]/g, "").includes(cleanSpFolded.replace(/[\s.\-_/()[\]]+/g, "")))));

    if (!has && !contentOnly) {
      // Alias y equivalencias automáticas de ANFETA
      if (cleanSp === "zproyectos" || cleanSp === "zproyecto" || cleanSp === "proyectos" || cleanSp === "proyecto") {
        has =
          searchable.includes("zproyecto") ||
          searchable.includes("zproyectos") ||
          (srcName.includes("programa") && searchable.includes("proyecto")) ||
          searchable.includes("[programas y proyectos]");
      } else if (cleanSp === "programas" || cleanSp === "programa" || cleanSp === "pprog" || cleanSp === "zprogramas" || cleanSp === "zprograma") {
        has =
          srcName.includes("programa") ||
          searchable.includes("programas y proyectos") ||
          searchable.includes("pprog") ||
          searchable.includes("programa") ||
          searchable.includes("software") ||
          searchable.includes("ssoft");
      } else if (cleanSp === "zclientes" || cleanSp === "zcliente" || cleanSp === "clientes" || cleanSp === "cliente") {
        has =
          srcName.includes("cliente") ||
          searchable.includes("zcliente") ||
          searchable.includes("cliente") ||
          searchable.includes("[clientes");
      } else if (cleanSp === "zdominios" || cleanSp === "zdominio" || cleanSp === "dominios" || cleanSp === "dominio") {
        has =
          srcName.includes("dominio") ||
          searchable.includes("zdominio") ||
          searchable.includes("dominio") ||
          searchable.includes("[dominios");
      } else if (cleanSp === "zcorreos" || cleanSp === "zcorreo" || cleanSp === "correos" || cleanSp === "correo") {
        has =
          srcName.includes("correo") ||
          searchable.includes("correos contraseñas") ||
          searchable.includes("ccorr") ||
          searchable.includes("zcorreo") ||
          searchable.includes("correo") ||
          searchable.includes("@");
      } else if (cleanSp === "zpagar" || cleanSp === "pagar") {
        has = searchable.includes("pagar") || srcName.includes("pagar");
      } else if (cleanSp === "zcobrar" || cleanSp === "cobrar") {
        has = searchable.includes("cobrar") || srcName.includes("cobrar");
      } else if (cleanSp === "bdzu") {
        has = searchable.includes("bdzu") || srcName.includes("bdzu") || srcName.includes("cobrar y pagar");
      } else if (cleanSp === "dropbox") {
        has = String(item.source || "").toLowerCase() === "dropbox" || srcName === "dropbox" || !isNotionRow(item);
      } else if (
        cleanSp === "plantilla" ||
        cleanSp === "plantillas" ||
        cleanSp === "ffase00" ||
        cleanSp === "#ffase00"
      ) {
        has = isTemplateItem(item);
      } else if (
        cleanSp === "vista" ||
        cleanSp === "vistas" ||
        cleanSp === "vvist" ||
        cleanSp === "vsz" ||
        cleanSp === "vvsz" ||
        cleanSp === "vvszvszu" ||
        cleanSp === "ttabl"
      ) {
        has = isNotionViewItem(item);
      } else if (cleanSp === "revisiones" || cleanSp === "revision" || cleanSp === "prtuzrevision" || cleanSp === "rtuzrevision" || cleanSp === "zrevision") {
        has =
          srcName.includes("revision") ||
          searchable.includes("revision") ||
          searchable.includes("rtuzrevision") ||
          searchable.includes("prtuzrevision");
      } else if (cleanSp === "z") {
        has =
          searchable.includes("zproyecto") ||
          searchable.includes("zcliente") ||
          searchable.includes("zdominio") ||
          searchable.includes("zpagar") ||
          searchable.includes("zcobrar") ||
          searchable.includes("zrevision") ||
          searchable.includes("[programas") ||
          searchable.includes("[clientes") ||
          searchable.includes("[dominios") ||
          searchable.includes("[cobrar");
      } else if (cleanSp === "nneft" || cleanSp === "nnetf" || cleanSp === "neftali" || cleanSp === "neft") {
        has =
          searchable.includes("neftali") ||
          searchable.includes("nneft") ||
          searchable.includes("nnetf") ||
          searchable.includes("neft");
      } else if (cleanSp === "jjohn" || cleanSp === "john") {
        has = searchable.includes("john") || searchable.includes("jjohn");
      } else if (cleanSp === "kkarl" || cleanSp === "karla" || cleanSp === "karl") {
        has = searchable.includes("karla") || searchable.includes("kkarl") || searchable.includes("karl");
      } else if (cleanSp === "bbria" || cleanSp === "brian") {
        has = searchable.includes("brian") || searchable.includes("bbria");
      } else if (cleanSp === "ggena" || cleanSp === "genaro") {
        has = searchable.includes("genaro") || searchable.includes("ggena");
      } else if (cleanSp === "iisai" || cleanSp === "isai" || cleanSp === "isaias" || cleanSp === "iisaia") {
        has = searchable.includes("isaias") || searchable.includes("isai") || searchable.includes("iisai") || searchable.includes("iisaia");
      } else if (cleanSp === "ssote" || cleanSp === "sotelo") {
        has = searchable.includes("sotelo") || searchable.includes("ssote");
      } else if (cleanSp === "aacal" || cleanSp === "acalli") {
        has = searchable.includes("acalli") || searchable.includes("aacal");
      } else if (cleanSp === "aandr" || cleanSp === "andrade") {
        has = searchable.includes("andrade") || searchable.includes("aandr");
      } else if (cleanSp === "edwin" || cleanSp === "eedwin" || cleanSp === "eedwi" || cleanSp === "edwi" || cleanSp === "eed" || cleanSp === "ed") {
        has = searchable.includes("edwin") || searchable.includes("eedwin") || searchable.includes("eedwi") || searchable.includes("edwi") || searchable.includes("eed11") || searchable.includes("eed00") || searchable.includes("eed22") || searchable.includes("eed33") || searchable.includes("eed000") || searchable.includes("ed11") || searchable.includes("ed00") || searchable.includes("ed22") || searchable.includes("ed33") || searchable.includes("ed000");
      } else if (cleanSp === "oscar" || cleanSp === "ooscar" || cleanSp === "oosca" || cleanSp === "osca" || cleanSp === "oos") {
        has = searchable.includes("oscar") || searchable.includes("ooscar") || searchable.includes("oosca") || searchable.includes("osca") || searchable.includes("oos11") || searchable.includes("oos00") || searchable.includes("oos22") || searchable.includes("oos33") || searchable.includes("oos000") || searchable.includes("os11") || searchable.includes("os00") || searchable.includes("os22") || searchable.includes("os33") || searchable.includes("os000");
      } else if (cleanSp === "eemma" || cleanSp === "eedua" || cleanSp === "emmanuel" || cleanSp === "eduardo") {
        has = searchable.includes("emmanuel") || searchable.includes("eduardo") || searchable.includes("eemma") || searchable.includes("eedua");
      }
    }

    if (token.isNegated ? has : !has) return false;
  }

  return true;
}
