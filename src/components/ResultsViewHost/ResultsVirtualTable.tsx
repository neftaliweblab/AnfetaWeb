"use client";
import {RESULT_STATUS_FILTERS,resultDuration,matchesResultStatus} from '@/lib/resultIndicators';
import {ResultUnderstanding} from './ResultUnderstanding';
import {VisibleActivityDetails} from '../VisibleActivityDetails';
import {ContentClassificationBadge} from '../ContentClassificationBadge';
import {NotionHoverPreview} from './NotionHoverPreview';
import {SearchResultRow} from '@/types/anfeta';

import React, { useState, useEffect, useRef } from "react";
import { parseVisualParts, formatAreaLabel, formatMonthBadgeLabel, resolveItemDomain } from "@/lib/visualTitleParser";
import { highlightMultiSearch } from "@/lib/multiSearchHighlight";
import {ResultIdentityBadges} from './ResultIdentityBadges';
import {lastSearchTerm,isFutureScheduled,isFullMatch} from '@/lib/searchPresentation';
import {matchesFlexibleOrQuotedQuery, type SearchMatchOptions} from '@/services/advancedQuery';
import {WorkflowStageBadge} from '../WorkflowStageBadge';
import {OrderCodeBadge} from '../OrderCodeBadge';
import {FinanceFlowBadge} from '../FinanceFlowBadge';
import {NotionDebatesPanel} from '../NotionDebatesPanel';
import {formatNotionSourceDisplayName, formatNotionDisplayPathText} from '@/lib/notionBaseCatalog';
import {workflowState} from '@/services/activityWorkflow';
import {detectActivityConflict} from '@/services/activityConflict';
import {activeResultsFirst, sortResultGroups, isCompletedResult, getItemGroupKey, isBillingItem} from '@/lib/activeResultsFirst';
import {
  Globe,
  Folder,
  FileText,
  FileSpreadsheet,
  Image as ImageIcon,
  FileCode,
  Check, Calendar,
  Trash2,
  Archive,
  Upload,
  Star,
  Clock,
  Send,
  CheckCircle,
  ExternalLink,
  FolderOpen,
  Edit2,
  Copy,
  Link,
  FolderPlus,
  CopyPlus,
  ChevronRight,
  ChevronDown,
  Eye,
  EyeOff,
  Columns,
  Download,
} from "lucide-react";
import { formatSmartDate } from "@/lib/dateUtils";
import { playCopyChime } from "@/services/windowsIntegration";
import { ActivityContentPanel } from "../CalendarHost/ActivityContentPanel";
import { ActivityWhatsappGroups } from "../ActivityWhatsappGroups";
import { WhatsAppIcon } from "@/components/WhatsappDirectoryModal/WhatsAppIcon";
import { useWhatsappDirectory } from "@/hooks/useWhatsappDirectory";
import { resultAssignedPerson, scanActivityTags, activityPerson } from "@/services/activityTags";
import { normalizePerson } from "@/services/identityNormalizer";
import type { NotionCalendarActivity } from "@/types/anfeta";

export function itemToActivity(item: any): NotionCalendarActivity {
  const rawId = item.originalPageId || item.externalId || item.pageId || item.id || "";
  let cleanId = String(rawId).replace(/^review-mirror-/, "").replace(/-/g, "");
  if (!cleanId || cleanId.startsWith("idx") || cleanId.startsWith("Item")) {
    const match = (item.target || item.externalUrl || item.url || "").match(/[a-f0-9]{32}/i);
    if (match) cleanId = match[0];
    else if (item.target || item.path) {
      cleanId = item.target || item.path || "";
    }
  }
  const person = item.assignedPerson || item.AssignedPerson || item.person || resultAssignedPerson(item) || "";
  const title = String(item.name || item.title || "");
  const domain = item.domainChip || item.domain || "";
  const status = item.updateStatus || item.statusLabel || item.status || "POR HACER";
  const start = item.scheduledDate || item.start || new Date().toISOString();
  const end = item.scheduledEnd || item.end || start;

  return {
    pageId: cleanId,
    originalPageId: cleanId,
    title,
    shortTitle: title,
    person,
    originalPerson: person,
    project: item.project || "",
    domain,
    status,
    start,
    end,
    originalScheduledDate: start,
    currentScheduledDate: start,
    moveCount: 0,
    routeDates: [],
    checklistScanned: Boolean(item.hasChecklistProgress || item.checklistTotal),
    checklistTotal: item.checklistTotal || 0,
    checklistCompleted: item.checklistCompleted || 0,
    todayChecklistCompleted: 0,
    isUrgent: false,
    isCompletedForReview: /rtuzREVISION|rtuzR/i.test(title) || /REVISI/i.test(status),
    isFinalized: /zREVISION|tuzR/i.test(title) || /TERMINADA|FINALIZADA/i.test(status),
    isSuspended: /sprtuz/i.test(title),
    isLocked: /Bloqueada_ANFETA/i.test(title),
    pageUrl: item.externalUrl || item.url || item.pageUrl || (cleanId && !cleanId.includes("/") && !cleanId.includes("\\") ? `https://www.notion.so/${cleanId}` : ""),
    estimatedWorkMinutes: item.estimatedWorkMinutes || 0,
  };
}

export interface ResultItem {
  id: string;
  name: string;
  source?: string;
  sourceName?: string;
  externalSourceName?: string;
  target?: string;
  path?: string;
  [key: string]: any;
}

interface ResultsTableProps {
  currentUser: string;
  items: any[];
  selectedId: string | null;
  selectedIds: Set<string>;
  searchQuery?: string;
  searchOptions?: SearchMatchOptions;
  favorites?: Set<string>;
  selectedScope?: string;
  onSelect: (item: any) => void;
  onToggleCheck: (id: string) => void;
  onToggleBookmark?: (item: any) => void;
  onDelete: (item: any) => void;
  onArchive?: (item: any) => void;
  onDoubleClick: (item: any) => void;
  onOpenExternal?: (item: any) => void;
  onOpenLocation?: (item: any) => void;
  onCopyName?: (item: any) => void;
  onCopyPath?: (item: any) => void;
  onCopyLink?: (item: any) => void;
  onCopyDomain?: (item: any) => void;
  onCopyDomainType?: (item: any) => void;
  onCopyContent?: (item: any) => void;
  onOpenDomain?: (domain: string) => void;
  onRename?: (item: any) => void;
  onDuplicate?: (item: any) => void;
  onCreateFolder?: (targetDir?: string) => void;
  onUpdateStatus?: (item: any, newStatus: string) => void;
  onActivityAction?:(item:any,mode:'review'|'handoff'|'schedule'|'menu'|'finish',position:{x:number;y:number})=>void;
  onToggleSelectAll?: () => void;
  onClearSelection?: () => void;
  onOpenSelected?: () => void;
  onDeleteSelected?: () => void;
  onOpenUploadDropbox?: (targetDir?: string) => void;
  onDropFiles?: (files: File[]) => void;
  visibleCols?: { path: boolean; status: boolean; scheduledDate: boolean; modifiedDate: boolean };
  onToggleCol?: (col: "path" | "status" | "scheduledDate" | "modifiedDate") => void;
  onMaximizeNameCol?: () => void;
  onResetCols?: () => void;
  showPath?: boolean;
  statusFilter?:string;
  onStatusFilterChange?:(value:string)=>void;
  onUnderstood?:(id:string,checked:boolean)=>void;
  showStatus?: boolean;
  showScheduledDate?: boolean;
  showModifiedDate?: boolean;
  viewZoom?: "list" | "small" | "medium" | "large";
  onChangeViewZoom?: (zoom: "list" | "small" | "medium" | "large") => void;
  textScale?: string;
  groupBy?: string;
  headerActions?: React.ReactNode;
  onOpenDetailModal?: (item: any) => void;
  resultSort?: string;
  onChangeResultSort?: (sort: string) => void;
  currentPage?: number;
  totalFilteredCount?: number;
  onNextPage?: () => void;
}

function ResultsVirtualTableComponent({
  items,
  selectedId,
  selectedIds,
  searchQuery = "",
  currentPage = 1,
  totalFilteredCount,
  onNextPage,
  searchOptions,
  favorites = new Set(),
  selectedScope = "Todo",
  onSelect,
  onToggleCheck,
  onToggleBookmark,
  onDelete,
  onArchive,
  onDoubleClick,
  onOpenExternal,
  onOpenLocation,
  onCopyName,
  onCopyPath,
  onCopyLink,
  onCopyDomain,
  onCopyDomainType,
  onCopyContent,
  onOpenDomain,
  onRename,
  onDuplicate,
  onCreateFolder,
  onUpdateStatus, onActivityAction, currentUser,
  onToggleSelectAll,
  onClearSelection,
  onOpenSelected,
  onDeleteSelected,
  onOpenDetailModal,
  resultSort,
  onChangeResultSort,
  onOpenUploadDropbox,
  onDropFiles,
  visibleCols,
  onToggleCol,
  onMaximizeNameCol,
  onResetCols,
  showPath = true,
  statusFilter='all',onStatusFilterChange,onUnderstood,
  showStatus = true,
  showScheduledDate = true,
  showModifiedDate = true,
  viewZoom = "list",
  onChangeViewZoom,
  textScale = "100%",
  groupBy = "none",
  headerActions,
}: ResultsTableProps) {
  const [contextMenu, setContextMenu] = useState<{ item: any; x: number; y: number } | null>(null);
  const { matchActivity: matchWhatsappActivity, openActivityGroup: openActivityWhatsapp } =
    useWhatsappDirectory(currentUser);
  const [activeSubmenu, setActiveSubmenu] = useState<string | null>(null);
  const [showHeaderColsMenu, setShowHeaderColsMenu] = useState(false);
  const [headerColsMenuPos, setHeaderColsMenuPos] = useState<{ top: number; left: number } | null>(null);
  const headerColsMenuRef = useRef<HTMLDivElement>(null);
  const headerColsBtnRef = useRef<HTMLButtonElement>(null);
  const [isDraggingOver, setIsDraggingOver] = useState(false);
  const contextMenuRef = useRef<HTMLDivElement>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const lastWheelTimeRef = useRef<number>(0);
  const viewZoomRef = useRef(viewZoom);
  const [zoomBadge, setZoomBadge] = useState<string | null>(null);
  const zoomBadgeTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [expandedRowIds, setExpandedRowIds] = useState<Set<string>>(() => new Set());
  const [copiedFullTitleId, setCopiedFullTitleId] = useState<string | null>(null);
  const [collapsedGroups, setCollapsedGroups] = useState<Set<string>>(() => new Set());
  const visibleExpandedCount=items.filter(item=>expandedRowIds.has(item.id)).length;
  const allVisibleExpanded=items.length>0&&visibleExpandedCount===items.length;
  const toggleRowExpanded = (id: string) => {
    setExpandedRowIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };
  const toggleGroupCollapsed = (groupKey: string) => {
    setCollapsedGroups((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };
  useEffect(() => {
    setCollapsedGroups(new Set());
  }, [groupBy]);

  useEffect(() => {
    viewZoomRef.current = viewZoom;
  }, [viewZoom]);

  const [hoveredPreview, setHoveredPreview] = useState<{
    item: SearchResultRow;
    rect: DOMRect;
  } | null>(null);
  const hoverTimerRef = useRef<NodeJS.Timeout | null>(null);
  const leaveTimerRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(()=>()=>{if(hoverTimerRef.current)clearTimeout(hoverTimerRef.current);if(leaveTimerRef.current)clearTimeout(leaveTimerRef.current);},[]);
  const handleTitleMouseEnter = (item: SearchResultRow, el: HTMLElement) => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
    }
    hoverTimerRef.current = setTimeout(() => {
      const rect = el.getBoundingClientRect();
      setHoveredPreview({ item, rect });
    }, 250);
  };

  const handleTitleMouseLeave = () => {
    if (hoverTimerRef.current) {
      clearTimeout(hoverTimerRef.current);
      hoverTimerRef.current = null;
    }
    leaveTimerRef.current = setTimeout(() => {
      setHoveredPreview(null);
    }, 220);
  };

  const handlePopoverMouseEnter = () => {
    if (leaveTimerRef.current) {
      clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
  };

  const handlePopoverMouseLeave = () => {
    leaveTimerRef.current = setTimeout(() => {
      setHoveredPreview(null);
    }, 220);
  };

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const handleWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;
      // Evitar el zoom de todo el navegador
      e.preventDefault();

      const now = Date.now();
      if (now - lastWheelTimeRef.current < 160) return;
      if (Math.abs(e.deltaY) < 5) return;

      lastWheelTimeRef.current = now;

      const levels: ("list" | "small" | "medium" | "large")[] = ["list", "small", "medium", "large"];
      const labels: Record<string, string> = {
        list: "Lista Detallada",
        small: "Cuadrícula Pequeña",
        medium: "Cuadrícula Mediana",
        large: "Cuadrícula Grande",
      };

      const current = viewZoomRef.current;
      const idx = levels.indexOf(current);

      let nextZoom: "list" | "small" | "medium" | "large" | null = null;
      if (e.deltaY < 0) {
        // Rueda hacia arriba -> Zoom in (agrandar vista)
        if (idx < levels.length - 1) {
          nextZoom = levels[idx + 1];
        }
      } else if (e.deltaY > 0) {
        // Rueda hacia abajo -> Zoom out (reducir vista)
        if (idx > 0) {
          nextZoom = levels[idx - 1];
        }
      }

      if (nextZoom && onChangeViewZoom) {
        onChangeViewZoom(nextZoom);
        setZoomBadge(`🔍 Vista: ${labels[nextZoom] || nextZoom}`);
        if (zoomBadgeTimeoutRef.current) clearTimeout(zoomBadgeTimeoutRef.current);
        zoomBadgeTimeoutRef.current = setTimeout(() => setZoomBadge(null), 900);
      }
    };

    el.addEventListener("wheel", handleWheel, { passive: false });
    return () => {
      el.removeEventListener("wheel", handleWheel);
      if (zoomBadgeTimeoutRef.current) clearTimeout(zoomBadgeTimeoutRef.current);
    };
  }, [onChangeViewZoom]);

  // Anchos de columna configurables y redimensionables interactivamente
  type ColumnKey = "path" | "status" | "scheduledDate" | "modifiedDate";
  const defaultColWidths: Record<ColumnKey, number> = {
    path: 130,
    status: 120,
    scheduledDate: 185, // Suficiente espacio para mostrar fechas completas con hora sin recortar
    modifiedDate: 140,
  };

  const [colWidths, setColWidths] = useState<Record<ColumnKey, number>>(() => {
    if (typeof window !== "undefined") {
      try {
        const saved = localStorage.getItem("anfeta_col_widths");
        if (saved) {
          const widths=JSON.parse(saved);return { ...defaultColWidths, ...widths,status:widths.status===160?120:widths.status||120 };
        }
      } catch {}
    }
    return defaultColWidths;
  });

  const resizingColRef = useRef<{
    col: ColumnKey;
    startX: number;
    startW: number;
  } | null>(null);

  const handleStartColResize = (col: ColumnKey, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    resizingColRef.current = {
      col,
      startX: e.clientX,
      startW: colWidths[col],
    };

    const handleMouseMove = (moveEvent: MouseEvent) => {
      if (!resizingColRef.current) return;
      const { col: activeCol, startX, startW } = resizingColRef.current;
      const diff = moveEvent.clientX - startX;
      const minWidths: Record<ColumnKey, number> = {
        path: 80,
        status: 100,
        scheduledDate: 120,
        modifiedDate: 90,
      };
      const newW = Math.max(minWidths[activeCol], startW + diff);
      setColWidths((prev) => ({ ...prev, [activeCol]: newW }));
    };

    const handleMouseUp = () => {
      window.removeEventListener("mousemove", handleMouseMove);
      window.removeEventListener("mouseup", handleMouseUp);
      resizingColRef.current = null;
      setColWidths((latest) => {
        try {
          localStorage.setItem("anfeta_col_widths", JSON.stringify(latest));
        } catch {}
        return latest;
      });
    };

    window.addEventListener("mousemove", handleMouseMove);
    window.addEventListener("mouseup", handleMouseUp);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      if (contextMenuRef.current && !contextMenuRef.current.contains(e.target as Node)) {
        setContextMenu(null);
        setActiveSubmenu(null);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setContextMenu(null);
        setActiveSubmenu(null);
      }
    };
    if (contextMenu) {
      document.addEventListener("mousedown", handleClickOutside);
      document.addEventListener("keydown", handleKeyDown);
    }
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  useEffect(() => {
    if (!showHeaderColsMenu) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (
        headerColsMenuRef.current &&
        !headerColsMenuRef.current.contains(e.target as Node) &&
        headerColsBtnRef.current &&
        !headerColsBtnRef.current.contains(e.target as Node)
      ) {
        setShowHeaderColsMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setShowHeaderColsMenu(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [showHeaderColsMenu]);

  const listScrollRef = useRef<HTMLDivElement | null>(null);
  const [moreBelowCount, setMoreBelowCount] = useState<number>(0);
  const [nextBelowId, setNextBelowId] = useState<string | null>(null);

  const checkMoreBelow = () => {
    const container = listScrollRef.current;
    if (!container || !searchQuery.trim()) {
      setMoreBelowCount(0);
      setNextBelowId(null);
      return;
    }
    const viewBottom = container.scrollTop + container.clientHeight;
    const matchSelector = lastSearchTerm(searchQuery) ? '[data-latest-match="true"]' : '[data-search-result]';
    const matchingNodes = Array.from(container.querySelectorAll<HTMLElement>(matchSelector));
    const belowNodes = matchingNodes.filter(node => node.offsetTop > viewBottom - 15);
    setMoreBelowCount(belowNodes.length);
    setNextBelowId(belowNodes.length > 0 ? (belowNodes[0].getAttribute('data-search-result') || null) : null);
  };

  const lastSearchQueryRef = useRef(searchQuery);
  const lastScopeRef = useRef(selectedScope);
  const lastStatusFilterRef = useRef(statusFilter);
  const lastResultSortRef = useRef(resultSort);
  const lastGroupByRef = useRef(groupBy);
  const lastPageRef = useRef(currentPage);

  useEffect(() => {
    const queryChanged = lastSearchQueryRef.current !== searchQuery;
    const scopeChanged = lastScopeRef.current !== selectedScope;
    const statusChanged = lastStatusFilterRef.current !== statusFilter;
    const sortChanged = lastResultSortRef.current !== resultSort;
    const groupByChanged = lastGroupByRef.current !== groupBy;
    const pageChanged = lastPageRef.current !== currentPage;

    if (queryChanged || scopeChanged || statusChanged || sortChanged || groupByChanged || pageChanged) {
      lastSearchQueryRef.current = searchQuery;
      lastScopeRef.current = selectedScope;
      lastStatusFilterRef.current = statusFilter;
      lastResultSortRef.current = resultSort;
      lastGroupByRef.current = groupBy;
      lastPageRef.current = currentPage;
      if (listScrollRef.current) {
        listScrollRef.current.scrollTop = 0;
      }
    }
    const t = setTimeout(checkMoreBelow, 80);
    return () => clearTimeout(t);
  }, [items, searchQuery, selectedScope, statusFilter, resultSort, groupBy, currentPage]);

  const scrollToNextMatchBelow = () => {
    if (!nextBelowId || !listScrollRef.current) return;
    const target = listScrollRef.current.querySelector<HTMLElement>(`[data-search-result="${nextBelowId}"]`);
    if (target) {
      target.scrollIntoView({ behavior: 'smooth', block: 'center' });
      target.classList.add('ring-2', 'ring-cyan-400', 'bg-cyan-900/40');
      setTimeout(() => {
        target.classList.remove('ring-2', 'ring-cyan-400', 'bg-cyan-900/40');
      }, 1200);
    }
  };

  const scale = (() => {
    if (!textScale) return 1.0;
    const num = parseFloat(textScale.replace("%", "").trim());
    return !isNaN(num) && num > 0 ? num / 100 : 1.0;
  })();

  const orderedItems = React.useMemo(() => {
    if (!groupBy || groupBy === "none") return activeResultsFirst(items);
    return items;
  }, [items, groupBy]);

  const searchedPeople = React.useMemo(() => {
    if (!searchQuery || !searchQuery.trim()) return [];
    const scanned = scanActivityTags(searchQuery).map(t => t.person);
    const words = searchQuery.split(/\s+/).map(w => w.replace(/^["(]+|[)"]+$/g, ""));
    const fromWords = words.map(w => activityPerson(w)).filter(Boolean) as string[];
    return [...new Set([...scanned, ...fromWords])].map(p => normalizePerson(p));
  }, [searchQuery]);

  const partitionedItems = React.useMemo(() => {
    if (groupBy && groupBy !== "none") {
      return { exact: orderedItems, secondary: [], type: "none" as const };
    }
    if (searchedPeople.length > 0) {
      const exact: any[] = [];
      const secondary: any[] = [];
      for (const item of orderedItems) {
        const assigned = normalizePerson(resultAssignedPerson(item) || "");
        if (searchedPeople.includes(assigned)) {
          exact.push(item);
        } else {
          secondary.push(item);
        }
      }
      return { exact, secondary, type: "person" as const };
    }

    // Si la búsqueda es explícita de título (ej. title:..., name:..., ^...), no particionar en contenido
    const isExplicitTitleQuery = /^(title|titulo|título|name|nombre):/i.test(searchQuery || "") || (searchQuery || "").trim().startsWith("^");
    if (isExplicitTitleQuery) {
      return { exact: orderedItems, secondary: [], type: "none" as const };
    }

    // Búsqueda inteligente: Título primero, luego Contenido interno separado
    const cleanQ = (searchQuery || "").trim().toLowerCase();
    const cleanTerms = cleanQ
      .split(/\s+/)
      .map((t) => t.replace(/^["(=^]+|[)"=]+$/g, "").replace(/^(title|titulo|título|name|nombre):/i, ""))
      .filter((t) => t.length > 1 && !["and", "or", "not", "&&", "||"].includes(t));

    if (cleanTerms.length > 0 && selectedScope !== "Contenido") {
      const titleMatches: any[] = [];
      const contentMatches: any[] = [];

      const normalizeText = (s: string) =>
        s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();

      const normalizedTerms = cleanTerms.map(normalizeText);

      for (const item of orderedItems) {
        const titleStr = normalizeText(String(item.name || item.title || ""));
        const matchesInTitle = normalizedTerms.some((t) => titleStr.includes(t));

        if (matchesInTitle) {
          titleMatches.push(item);
        } else {
          contentMatches.push(item);
        }
      }

      if (contentMatches.length > 0) {
        return { exact: titleMatches, secondary: contentMatches, type: "content" as const };
      }
    }

    return { exact: orderedItems, secondary: [], type: "none" as const };
  }, [orderedItems, searchedPeople, groupBy, searchQuery, selectedScope]);

  const statusCounts = React.useMemo(() => {
    const counts: Record<string, number> = { all: items.length };
    for (const [val] of RESULT_STATUS_FILTERS) {
      if (val !== 'all') {
        counts[val] = items.filter(it => matchesResultStatus(it, val)).length;
      }
    }
    return counts;
  }, [items]);

  const groupedItems = React.useMemo(() => {
    if (!groupBy || groupBy === "none") return null;

    const map = new Map<string, any[]>();
    for (const item of items) {
      if (groupBy.includes("nobilling") && isBillingItem(item)) {
        continue;
      }

      const key = getItemGroupKey(item, groupBy);
      if (!map.has(key)) {
        map.set(key, []);
      }
      map.get(key)!.push(item);
    }

    return sortResultGroups(Array.from(map.entries()).map(([key, groupRows]) => ({
      key,
      items: groupRows,
    })),groupBy);
  }, [items, groupBy]);

  const renderIcon = (item: any) => {
    const ext = (item.extension || item.name?.split(".").pop() || "").toLowerCase();
    const isFolder = item.type?.toLowerCase() === "folder";
    const srcLower = (item.source || "").toString().toLowerCase();
    const iconStyle = {
      width: `${Math.round(14 * scale)}px`,
      height: `${Math.round(14 * scale)}px`,
    };

    if (srcLower === "notion") return <Globe style={iconStyle} className="text-[#B8B8B8]" />;
    if (isFolder) return <Folder style={iconStyle} className="text-[#F59E0B]" />;
    if (ext === "pdf") return <FileText style={iconStyle} className="text-[#EF4444]" />;
    if (["xlsx", "xls", "csv"].includes(ext)) return <FileSpreadsheet style={iconStyle} className="text-[#10B981]" />;
    if (["docx", "doc"].includes(ext)) return <FileText style={iconStyle} className="text-[#3B82F6]" />;
    if (["png", "jpg", "jpeg", "webp"].includes(ext)) return <ImageIcon style={iconStyle} className="text-[#8B5CF6]" />;
    return <FileCode style={iconStyle} className="text-[#06B6D4]" />;
  };

  const visualPartsCache = useRef<Map<string, any>>(new Map());
  const getVisualPartsCached = (rawName: string, status?: string, snippet?: string) => {
    const key = `${rawName}|${status || ""}|${snippet || ""}`;
    let cached = visualPartsCache.current.get(key);
    if (!cached) {
      if (visualPartsCache.current.size > 2000) visualPartsCache.current.clear();
      cached = parseVisualParts(rawName, status, snippet);
      visualPartsCache.current.set(key, cached);
    }
    return cached;
  };

  const highlightMatch = (text: string) => {
    return highlightMultiSearch(text, searchQuery);
  };

  const renderRow = (item: any) => {
    const isSelected = selectedId === item.id;
    const isChecked = selectedIds.has(item.id);
    const isExpanded = expandedRowIds.has(item.id);
    const parsed = getVisualPartsCached(item.name, item.updateStatus || item.statusLabel, item.contentSnippet);
    const displayDomain = resolveItemDomain(item, parsed.domain);
    const conflict = detectActivityConflict(item);
    const upcoming=isFutureScheduled(item);
    const isFav = favorites.has(String(item.externalId || item.path || item.id));
    const targetPath = item.target || item.path || "";
    const activity = itemToActivity(item);
    // Para Dropbox: mostrar la carpeta contenedora real (ej. /DRX/apartallante.com o el folder) en lugar de solo "Dropbox"
    let displayPath = "—";
    if (item.source === "Dropbox" || item.sourceName === "Dropbox") {
      if (item.folder && item.folder !== "/" && item.folder !== "Dropbox") {
        displayPath = item.folder.replace(/\\/g, "/").replace(/^\/+/, "");
      } else if (targetPath) {
        const parts = targetPath.replace(/\\/g, "/").split("/").filter(Boolean);
        displayPath = parts.length > 1 ? parts.slice(0, -1).join("/") : (parts[0] || "Dropbox");
      } else {
        displayPath = "Dropbox";
      }
    } else {
      displayPath =
        formatNotionSourceDisplayName(item.sourceName) ||
        (targetPath ? formatNotionSourceDisplayName(targetPath.replace(/\\/g, "/").split("/").slice(-2, -1)[0]) : "—");
    }

    return (
      <div key={item.id} style={{ contentVisibility: isExpanded ? 'visible' : 'auto', containIntrinsicSize: '0 34px' }} className={"flex flex-col border-b border-[#17212F]/70 "+(item.ftfVerified?"rounded border border-emerald-400 shadow-[inset_0_0_8px_#34d39955]":"")}>
        <div
          data-search-result={item.id}
          data-full-match={!upcoming && isFullMatch(item, searchQuery)}
          tabIndex={-1}
          aria-label={item.name}
          onClick={(e) => {
            if ((e.ctrlKey || e.metaKey) && !(e.target as Element).closest("button,input,select,textarea,a")) {
              e.preventDefault();
              e.stopPropagation();
              (onOpenExternal || onDoubleClick)(item);
              return;
            }
            onSelect(item);
          }}
          onDoubleClick={e=>{if((e.target as Element).closest('button,input,select,textarea,a'))return;onDoubleClick(item);}}
          onContextMenu={(e) => {
            e.preventDefault();
            setContextMenu({ item, x: e.clientX, y: e.clientY });
          }}
          style={{
            minHeight: `${Math.round(32 * scale)}px`,
            paddingTop: `${Math.max(2, Math.round(3 * scale))}px`,
            paddingBottom: `${Math.max(2, Math.round(3 * scale))}px`,
          }}
          className={`flex items-center px-3 cursor-pointer transition-colors ${!upcoming && isFullMatch(item, searchQuery) ? "ring-1 ring-inset ring-cyan-400/60 bg-cyan-950/25" : ""} ${
            isSelected
              ? "bg-[#1E293B] border-l-2 border-[#38BDF8] text-white"
              : isChecked
              ? "bg-[#131F2E] border-l-2 border-[#1E3A5F] text-[#F1F5F9]"
              : isExpanded
              ? "bg-[#15202E] border-l-2 border-[#0284C7] text-white"
              : "hover:bg-[#172230] text-[#CBD5E1]"
          }`}
        >

          {showPath && (
            <div
              style={{
                fontSize: `${(11 * scale).toFixed(1)}px`,
                width: `${colWidths.path}px`,
              }}
              className="shrink-0 truncate text-[#74808B] font-mono pr-2"
              title={displayPath}
            >
              {highlightMatch(displayPath)}
            </div>
          )}

          {/* Nombre + Chips + Dominio */}
          <div className="flex-1 flex items-center min-w-0 pr-2 gap-1.5 overflow-hidden">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-label={isExpanded ? "Ocultar contenido de " + item.name : "Desplegar contenido de " + item.name}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
              }}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                toggleRowExpanded(item.id);
              }}
              style={{
                width: `${Math.max(22, Math.round(22 * scale))}px`,
                height: `${Math.max(20, Math.round(20 * scale))}px`,
              }}
              className={`shrink-0 flex items-center justify-center rounded border transition-all cursor-pointer ${
                isExpanded
                  ? "bg-cyan-950/60 border-cyan-500/60 text-cyan-300 shadow-xs"
                  : "bg-[#141F2D] border-slate-700/80 text-slate-300 hover:text-cyan-200 hover:border-cyan-400/70 hover:bg-[#1A2A3D]"
              }`}
              title={isExpanded ? "Ocultar contenido y checks" : "Desplegar contenido y checks"}
            >
              {isExpanded ? (
                <ChevronDown
                  style={{
                    width: `${Math.max(14, Math.round(14 * scale))}px`,
                    height: `${Math.max(14, Math.round(14 * scale))}px`,
                  }}
                  className="text-cyan-300"
                />
              ) : (
                <ChevronRight
                  style={{
                    width: `${Math.max(14, Math.round(14 * scale))}px`,
                    height: `${Math.max(14, Math.round(14 * scale))}px`,
                  }}
                  className="text-slate-300"
                />
              )}
            </button>
            <span
              className="shrink-0 flex items-center justify-center"
              style={{
                width: `${Math.round(14 * scale)}px`,
                height: `${Math.round(14 * scale)}px`,
              }}
            >
            {renderIcon(item)}
          </span>
          <span className="shrink-0 sm:w-[20px] flex items-center justify-center">
            <ContentClassificationBadge title={item.name} domain={displayDomain}/>
          </span>
          <span className="shrink-0 sm:w-[20px] flex items-center justify-center">
            {parsed.financeFlow ? (
              <FinanceFlowBadge flow={parsed.financeFlow} scale={scale} variant="table" />
            ) : null}
          </span>
          <span className="shrink-0 sm:w-[74px] flex items-center overflow-hidden">
            {parsed.area ? (
              <span
                style={{
                  fontSize: `${Math.max(8.5, 9 * scale).toFixed(1)}px`,
                  padding: `${Math.max(1, Math.round(1 * scale))}px ${Math.max(3, Math.round(4 * scale))}px`,
                }}
                className="shrink-0 max-w-full truncate rounded font-bold bg-[#1B4764]/40 border border-[#38B6FF]/60 text-[#7DD3FC]"
                title={`Área / tipo: ${formatAreaLabel(parsed.area)}`}
              >
                {formatAreaLabel(parsed.area)}
              </span>
            ) : (
              <span
                style={{
                  fontSize: `${Math.max(8, 8.5 * scale).toFixed(1)}px`,
                  padding: `${Math.max(1, Math.round(1 * scale))}px ${Math.max(3, Math.round(4 * scale))}px`,
                }}
                className="hidden sm:inline-block shrink-0 rounded font-medium bg-[#0E1622] border border-[#1E2A38] text-slate-500"
                title="Sin área / tipo asignado"
              >
                Sin tipo
              </span>
            )}
          </span>
          <span className="shrink-0 sm:w-[50px] flex items-center">
            {parsed.monthCode ? (() => {
              const monthLabel = formatMonthBadgeLabel(parsed.monthCode);
              return (
                <span
                  style={{
                    fontSize: `${Math.max(8.5, 9 * scale).toFixed(1)}px`,
                    padding: `${Math.max(1, Math.round(1 * scale))}px ${Math.max(3, Math.round(4 * scale))}px`,
                  }}
                  className="shrink-0 rounded font-bold bg-[#104E3E]/40 border border-[#2DD4BF]/60 text-[#5EEAD4]"
                  title={`Mes: ${monthLabel}`}
                >
                  {monthLabel}
                </span>
              );
            })() : null}
          </span>
          <span className="shrink-0 sm:w-[52px] flex items-center">
            {parsed.orderCode ? (
              <OrderCodeBadge orderCode={parsed.orderCode} scale={scale} variant="table" />
            ) : null}
          </span>
          {conflict && (
            <span
              title={conflict.description}
              style={{
                fontSize: `${Math.max(8.5, 9 * scale).toFixed(1)}px`,
                padding: `${Math.max(1, Math.round(1 * scale))}px ${Math.max(3, Math.round(4 * scale))}px`,
              }}
              className="shrink-0 inline-flex items-center gap-0.5 rounded px-1 py-0.2 bg-amber-500/20 border border-amber-400/60 text-amber-300 font-bold cursor-help"
            >
              ⚠️ <span className="hidden sm:inline">{conflict.label}</span>
            </span>
          )}
          <span
            onMouseEnter={(e) => {
              const isNotion = item.source === 'Notion' || item.sourceName === 'Notion' || item.externalSourceName === 'Notion' || /^[a-f0-9]{32}$/i.test((item.externalId || item.id || '').replace(/-/g, '')) || /[a-f0-9]{32}/i.test(item.target || '');
              if (isNotion) {
                handleTitleMouseEnter(item, e.currentTarget);
              }
            }}
            onMouseLeave={handleTitleMouseLeave}
            style={{ fontSize: `${(12 * scale).toFixed(1)}px` }}
            title={formatNotionDisplayPathText(parsed.rawTitle || item.name)}
            className={'min-w-0 flex-1 block truncate font-semibold cursor-pointer '+(workflowState(item.updateStatus||'',item.name)==='completed'?'text-slate-400 line-through decoration-slate-400/60 decoration-1 opacity-75':'text-[#E2E8F0] hover:text-purple-300')}
          >
            {highlightMatch(parsed.title)}
          </span>
          <div
            style={{ width: `${Math.round(170 * Math.min(1.4, Math.max(0.9, scale)))}px` }}
            className="hidden sm:flex items-center shrink-0 ml-2 overflow-hidden"
          >
            {displayDomain && (
              <span
                style={{
                  fontSize: `${Math.max(10, 11 * scale).toFixed(1)}px`,
                  padding: `${Math.max(1, Math.round(1.5 * scale))}px ${Math.max(5, Math.round(6 * scale))}px`,
                }}
                className="inline-flex items-center max-w-full truncate rounded bg-[#1E293B]/70 border border-[#60A5FA]/30 text-[#93C5FD] font-mono font-medium"
                title={displayDomain}
              >
                {highlightMatch(displayDomain)}
              </span>
            )}
          </div>
          <div
            style={{ '--badges-col-w': `${Math.round(235 * Math.min(1.35, Math.max(0.95, scale)))}px` } as React.CSSProperties}
            className="flex items-center justify-end gap-1.5 shrink-0 ml-2 overflow-hidden min-w-0 max-w-full sm:w-[var(--badges-col-w)]"
          >
            <ResultIdentityBadges item={item} query={searchQuery} searchOptions={searchOptions} scale={scale}/>
          </div>
        </div>

        {/* Estado */}
        {showStatus && (
          <div
            style={{ width: `${colWidths.status}px` }}
            className="shrink-0 px-1 flex items-center justify-center gap-1 overflow-hidden"
          >
            <ResultUnderstanding item={item} onSaved={onUnderstood}/><WorkflowStageBadge status={item.updateStatus||item.statusLabel||item.status||''} title={item.name} scale={scale}/>{conflict && <span title={conflict.description} className="shrink-0 cursor-help text-amber-400 text-xs inline-flex items-center">⚠️</span>}
          </div>
        )}

        {/* Fecha por hacer */}
        {showScheduledDate && (
          <div
            style={{
              fontSize: `${(11 * scale).toFixed(1)}px`,
              width: `${colWidths.scheduledDate}px`,
            }}
            className={'shrink-0 px-1 truncate font-mono whitespace-nowrap '+(upcoming?'text-slate-500':'text-[#CBD5E1]')}
            title={item.scheduledDate ? formatSmartDate(item.scheduledDate) : undefined}
          >
            {formatSmartDate(item.scheduledDate)}{resultDuration(item)&&<span className="ml-1 text-[10px] text-cyan-400" title="Duración estimada/programada; no cambia el orden">· {resultDuration(item)}</span>}
          </div>
        )}

        {/* Fecha modificada */}
        {showModifiedDate && (
          <div
            style={{
              fontSize: `${(11 * scale).toFixed(1)}px`,
              width: `${colWidths.modifiedDate}px`,
            }}
            className="shrink-0 px-1 text-[#94A3B8] truncate font-mono whitespace-nowrap"
            title={formatSmartDate(item.serverModified || item.modifiedLocalDate)}
          >
            {formatSmartDate(item.serverModified || item.modifiedLocalDate)}
          </div>
        )}

        {/* WhatsApp automático + Vista previa directa (1ra) + Enlace respaldo + Favorito + Checkbox + Eliminar */}
        <div className="w-[174px] shrink-0 flex items-center justify-end gap-1 px-1">
          {(() => {
            const isDropboxRow =
              selectedScope === "Dropbox" ||
              selectedScope === "Carpetas" ||
              item.source === "Dropbox" ||
              item.sourceName === "Dropbox" ||
              item.externalSourceName === "Dropbox" ||
              item.type === "FILE" ||
              item.type === "FOLDER" ||
              Boolean(item.target && (item.target.startsWith("/") || item.target.includes(":\\")));
            if (isDropboxRow) return null;
            const wppMatch = matchWhatsappActivity(item.name || "");
            const primaryWpp = wppMatch.groups[0];
            return (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  openActivityWhatsapp(item.name || "", primaryWpp);
                }}
                style={{
                  width: `${Math.round(18 * scale)}px`,
                  height: `${Math.round(18 * scale)}px`,
                }}
                className={`rounded border flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                  primaryWpp
                    ? "border-[#25D366]/75 bg-[#25D366]/20 hover:bg-[#25D366]/35 shadow-[0_0_6px_rgba(37,211,102,0.3)]"
                    : "border-transparent hover:border-[#25D366]/50 hover:bg-[#25D366]/15 opacity-55 hover:opacity-100"
                }`}
                title={
                  primaryWpp
                    ? `Abrir grupo WhatsApp: ${primaryWpp.name}${wppMatch.groups.length > 1 ? ` (+${wppMatch.groups.length - 1} más)` : ""}`
                    : "Buscar grupo de esta actividad en WhatsApp Web"
                }
                aria-label={`WhatsApp de ${item.name}`}
              >
                <WhatsAppIcon
                  className="shrink-0"
                  style={{ width: `${Math.round(11 * scale)}px`, height: `${Math.round(11 * scale)}px` }}
                />
              </button>
            );
          })()}
          {onOpenDetailModal && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onOpenDetailModal(item);
              }}
              style={{
                height: `${Math.round(18 * scale)}px`,
                fontSize: `${(9 * scale).toFixed(1)}px`,
              }}
              className="px-1.5 rounded bg-[#0284C7] hover:bg-[#0369A1] text-white font-semibold flex items-center gap-1 shrink-0 cursor-pointer shadow-sm transition-colors"
              title="Vista previa directa desde Notion (1ra opción)"
            >
              <Eye style={{ width: `${Math.round(10 * scale)}px`, height: `${Math.round(10 * scale)}px` }} />
              <span className="hidden xl:inline">Vista previa</span>
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              (onOpenExternal || onDoubleClick)(item);
            }}
            style={{
              width: `${Math.round(16 * scale)}px`,
              height: `${Math.round(16 * scale)}px`,
            }}
            className="rounded hover:bg-[#1E2836] text-[#94A3B8] hover:text-[#38BDF8] flex items-center justify-center cursor-pointer transition-colors"
            title="2da opción (respaldo) · Abrir rápido en Notion (1 clic)"
            aria-label={`Abrir ${item.name} en Notion (respaldo)`}
          >
            <ExternalLink
              style={{
                width: `${Math.round(10.5 * scale)}px`,
                height: `${Math.round(10.5 * scale)}px`,
              }}
            />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleBookmark?.(item);
            }}
            style={{
              width: `${Math.round(15 * scale)}px`,
              height: `${Math.round(15 * scale)}px`,
            }}
            className="flex items-center justify-center cursor-pointer transition-transform hover:scale-110"
            title={isFav ? "Quitar de Favoritos" : "Agregar a Favoritos"}
          >
            <Star
              style={{
                width: `${Math.round(11 * scale)}px`,
                height: `${Math.round(11 * scale)}px`,
              }}
              className={isFav ? "fill-[#F59E0B] text-[#F59E0B]" : "text-[#475569] hover:text-[#F59E0B]"}
            />
          </button>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onToggleCheck(item.id);
            }}
            style={{
              width: `${Math.round(14 * scale)}px`,
              height: `${Math.round(14 * scale)}px`,
            }}
            className={`rounded border flex items-center justify-center transition-colors cursor-pointer ${
              isChecked
                ? "bg-[#0C4A6E] border-[#38BDF8] text-[#38BDF8]"
                : "bg-[#11161D] border-[#475569] hover:border-[#38BDF8]"
            }`}
            title={isChecked ? "Deseleccionar" : "Seleccionar"}
          >
            {isChecked && (
              <Check
                className="stroke-[3]"
                style={{
                  width: `${Math.round(10 * scale)}px`,
                  height: `${Math.round(10 * scale)}px`,
                }}
              />
            )}
          </button>
          {onArchive && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onArchive(item);
              }}
              style={{
                width: `${Math.round(16 * scale)}px`,
                height: `${Math.round(16 * scale)}px`,
              }}
              className="rounded hover:bg-amber-500/20 text-amber-400 flex items-center justify-center cursor-pointer"
              title="Archivar"
            >
              <Archive
                style={{
                  width: `${Math.round(10 * scale)}px`,
                  height: `${Math.round(10 * scale)}px`,
                }}
              />
            </button>
          )}
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              onDelete(item);
            }}
            style={{
              width: `${Math.round(16 * scale)}px`,
              height: `${Math.round(16 * scale)}px`,
            }}
            className="rounded hover:bg-[#EF4444]/20 text-[#EF4444] flex items-center justify-center cursor-pointer"
            title="Eliminar"
          >
            <Trash2
              style={{
                width: `${Math.round(10 * scale)}px`,
                height: `${Math.round(10 * scale)}px`,
              }}
            />
          </button>
        </div>
      </div>

      {(isSelected || isExpanded) && (() => {
        const fullTitleText = formatNotionDisplayPathText(parsed.rawTitle || item.name || "");
        if (!fullTitleText) return null;
        return (
          <div
            data-selected-full-title="true"
            className="w-full bg-[#0C1726]/95 border-t border-cyan-800/50 px-3 sm:px-6 py-1.5 select-text flex items-start justify-between gap-2"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <span
              style={{ fontSize: `${Math.max(11, 11.5 * scale).toFixed(1)}px` }}
              className="font-mono text-[#E2E8F0] leading-snug break-words min-w-0 flex-1"
            >
              {highlightMatch(fullTitleText)}
            </span>
            <button
              type="button"
              onClick={() => {
                navigator.clipboard?.writeText(fullTitleText).catch(() => {});
                setCopiedFullTitleId(item.id);
                setTimeout(() => setCopiedFullTitleId((cur) => (cur === item.id ? null : cur)), 1500);
              }}
              className="shrink-0 rounded border border-slate-700/80 bg-[#142030] hover:border-cyan-400/70 hover:text-cyan-200 px-1.5 py-0.5 text-[10px] text-slate-300 cursor-pointer transition-colors"
              title="Copiar nombre completo"
            >
              {copiedFullTitleId === item.id ? "✓ Copiado" : "Copiar"}
            </button>
          </div>
        );
      })()}

      {isExpanded && (
        <div
          className="w-full bg-[#080D15] border-t border-b border-[#1E293B] px-3 sm:px-6 py-3.5 shadow-2xl select-text transition-all"
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
        >
          <div className="w-full max-w-5xl mx-auto space-y-2">
            <ActivityWhatsappGroups title={item.name || ""} currentUser={currentUser} />
            {(item.source === "Notion" || item.sourceName === "Notion" || /^[a-f0-9-]{32,36}$/i.test(String(item.externalId || item.id || ""))) && (
              <NotionDebatesPanel
                pageId={String(item.externalId || item.id || "")}
                pageTitle={formatNotionDisplayPathText(parsed.rawTitle || item.name || "")}
                pageUrl={item.externalUrl || item.url || undefined}
                currentUser={currentUser}
                compact={true}
                defaultOpen={true}
              />
            )}
            <VisibleActivityDetails><ActivityContentPanel
              activity={activity}
              currentUser={currentUser}
              defaultOpen={true}
              embedded={true}
              maxHeight="max-h-[350px]"
            /></VisibleActivityDetails>
          </div>
        </div>
      )}
    </div>
  );
};

  const renderCard = (item: any) => {
    const isSelected = selectedId === item.id;
    const isChecked = selectedIds.has(item.id);
    const isExpanded = expandedRowIds.has(item.id);
    const activity = itemToActivity(item);
    const parsed = getVisualPartsCached(item.name, item.updateStatus || item.statusLabel, item.contentSnippet);
    const displayDomain = resolveItemDomain(item, parsed.domain);
    const conflict = detectActivityConflict(item);
    const upcoming=isFutureScheduled(item);
    const isFav = favorites.has(String(item.externalId || item.path || item.id));
    const targetPath = (item.target || item.path || "").trim();
    const isImg =
      item.type === "IMAGE" ||
      /\.(png|jpe?g|gif|webp|bmp|ico|svg|tiff?)$/i.test(targetPath) ||
      /\.(png|jpe?g|gif|webp|bmp|ico|svg|tiff?)($|\s|\.)/i.test(item.name || "") ||
      /\.(png|jpe?g|gif|webp|bmp|ico|svg|tiff?)/i.test(item.extension || "") ||
      Boolean(item.coverUrl || item.thumbnailUrl);
    const isDoc = /\.(txt|md|log|json|csv|pdf|docx?|xlsx?|pptx?)$/i.test(item.name || targetPath);
    const isCode = /\.(js|jsx|ts|tsx|py|html|css|php|sql|cs|java|c|cpp|sh|bat|ps1)$/i.test(item.name || targetPath);
    const ext = (item.extension || (item.name || "").split(".").pop() || "").toUpperCase();
    const rawSnippet = (item.contentSnippet || (item as any).pageContent || item.description || "").trim();
    const textSnippet = rawSnippet !== (item.name || "").trim() && rawSnippet !== String((item as any).searchText || "").trim() ? rawSnippet : "";
    const imgHeightClass =
      viewZoom === "large" ? "h-48" : viewZoom === "medium" ? "h-36" : "h-24";
    const docHeightClass =
      viewZoom === "large" ? "h-40" : viewZoom === "medium" ? "h-28" : "h-20";
    let clientToken = "";
    if (typeof window !== "undefined") {
      try {
        const savedSettings = localStorage.getItem("anfeta_settings");
        if (savedSettings) {
          const parsedSettings = JSON.parse(savedSettings);
          clientToken = parsedSettings.dropboxToken || "";
        }
      } catch {}
    }
    const tokenQuery = clientToken ? `&token=${encodeURIComponent(clientToken)}` : "";
    const activePath = (targetPath || item.path || item.name || "").trim();
    let imgSrc = item.coverUrl || item.thumbnailUrl || "";
    if (!imgSrc) {
      imgSrc = activePath.startsWith("http")
        ? activePath
        : `/api/data?type=file-preview&path=${encodeURIComponent(activePath)}${tokenQuery}`;
    }
    return (
      <div
        key={item.id}
        data-search-result={item.id}
        data-full-match={!upcoming && isFullMatch(item, searchQuery)}
        tabIndex={-1}
        aria-label={item.name}
        onClick={(e) => {
          if ((e.ctrlKey || e.metaKey) && !(e.target as Element).closest("button,input,select,textarea,a")) {
            e.preventDefault();
            e.stopPropagation();
            (onOpenExternal || onDoubleClick)(item);
            return;
          }
          onSelect(item);
        }}
        onDoubleClick={e=>{if((e.target as Element).closest('button,input,select,textarea,a'))return;onDoubleClick(item);}}
        onContextMenu={(e) => {
          e.preventDefault();
          setContextMenu({ item, x: e.clientX, y: e.clientY });
        }}
        className={`${item.ftfVerified?"ring-1 ring-emerald-400 shadow-[0_0_10px_#34d39955]":""} relative flex flex-col justify-between p-2.5 rounded-lg border transition-all cursor-pointer min-h-[90px] ${!upcoming && isFullMatch(item, searchQuery) ? "ring-1 ring-cyan-400/60 bg-cyan-950/25" : ""} ${
          isSelected
            ? "bg-[#1E293B] border-[#38BDF8] shadow-lg shadow-[#38BDF8]/10"
            : isChecked
            ? "bg-[#131F2E] border-[#1E3A5F]"
            : "bg-[#121822] border-[#1E2836] hover:border-[#2E3C4E] hover:bg-[#161F2C]"
        }`}
      >
        <div className="flex items-start justify-between gap-1 mb-1.5">
          <div className="flex items-center gap-1.5 overflow-hidden">
            <button
              type="button"
              aria-expanded={isExpanded}
              aria-label={isExpanded ? "Ocultar contenido de " + item.name : "Desplegar contenido de " + item.name}
              onMouseDown={(e) => e.stopPropagation()}
              onPointerDown={(e) => e.stopPropagation()}
              onDoubleClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
              }}
              onClick={(e) => {
                e.stopPropagation();
                e.preventDefault();
                toggleRowExpanded(item.id);
              }}
              style={{
                width: `${Math.max(22, Math.round(22 * scale))}px`,
                height: `${Math.max(20, Math.round(20 * scale))}px`,
              }}
              className={`shrink-0 flex items-center justify-center rounded border transition-all cursor-pointer ${
                isExpanded
                  ? "bg-cyan-950/60 border-cyan-500/60 text-cyan-300 shadow-xs"
                  : "bg-[#141F2D] border-slate-700/80 text-slate-300 hover:text-cyan-200 hover:border-cyan-400/70 hover:bg-[#1A2A3D]"
              }`}
              title={isExpanded ? "Ocultar contenido y checks" : "Desplegar contenido y checks"}
            >
              {isExpanded ? (
                <ChevronDown
                  style={{
                    width: `${Math.max(14, Math.round(14 * scale))}px`,
                    height: `${Math.max(14, Math.round(14 * scale))}px`,
                  }}
                  className="text-cyan-300"
                />
              ) : (
                <ChevronRight
                  style={{
                    width: `${Math.max(14, Math.round(14 * scale))}px`,
                    height: `${Math.max(14, Math.round(14 * scale))}px`,
                  }}
                  className="text-slate-300"
                />
              )}
            </button>
            <span className="shrink-0">{renderIcon(item)}</span>
            <ContentClassificationBadge title={item.name} domain={displayDomain}/>
            {parsed.financeFlow && (
              <FinanceFlowBadge flow={parsed.financeFlow} scale={scale} variant="compact" />
            )}
            {parsed.area && (
              <span
                style={{ fontSize: `${Math.max(8, 8.5 * scale).toFixed(1)}px` }}
                className="shrink-0 px-1 py-0.2 rounded font-bold bg-[#1B4764]/40 border border-[#38B6FF]/60 text-[#7DD3FC]"
                title={`Área / tipo: ${formatAreaLabel(parsed.area)}`}
              >
                {formatAreaLabel(parsed.area)}
              </span>
            )}
            {parsed.monthCode && (() => {
              const monthLabel = formatMonthBadgeLabel(parsed.monthCode);
              return (
                <span
                  style={{ fontSize: `${Math.max(8, 8.5 * scale).toFixed(1)}px` }}
                  className="shrink-0 px-1 py-0.2 rounded font-bold bg-[#104E3E]/40 border border-[#2DD4BF]/60 text-[#5EEAD4]"
                  title={`Mes: ${monthLabel}`}
                >
                  {monthLabel}
                </span>
              );
            })()}
            {parsed.orderCode && (
              <OrderCodeBadge orderCode={parsed.orderCode} scale={scale} variant="compact" />
            )}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {(() => {
              const isDropboxCard =
                selectedScope === "Dropbox" ||
                selectedScope === "Carpetas" ||
                item.source === "Dropbox" ||
                item.sourceName === "Dropbox" ||
                item.externalSourceName === "Dropbox" ||
                item.type === "FILE" ||
                item.type === "FOLDER" ||
                Boolean(item.target && (item.target.startsWith("/") || item.target.includes(":\\")));
              if (isDropboxCard) return null;
              const wppMatch = matchWhatsappActivity(item.name || "");
              const primaryWpp = wppMatch.groups[0];
              return (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    openActivityWhatsapp(item.name || "", primaryWpp);
                  }}
                  style={{
                    width: `${Math.round(18 * scale)}px`,
                    height: `${Math.round(18 * scale)}px`,
                  }}
                  className={`rounded border flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                    primaryWpp
                      ? "border-[#25D366]/75 bg-[#25D366]/20 hover:bg-[#25D366]/35 shadow-[0_0_6px_rgba(37,211,102,0.3)]"
                      : "border-transparent hover:border-[#25D366]/50 hover:bg-[#25D366]/15 opacity-55 hover:opacity-100"
                  }`}
                  title={
                    primaryWpp
                      ? `Abrir grupo WhatsApp: ${primaryWpp.name}`
                      : "Buscar grupo de esta actividad en WhatsApp Web"
                  }
                  aria-label={`WhatsApp de ${item.name}`}
                >
                  <WhatsAppIcon
                    className="shrink-0"
                    style={{ width: `${Math.round(11 * scale)}px`, height: `${Math.round(11 * scale)}px` }}
                  />
                </button>
              );
            })()}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDoubleClick(item);
              }}
              style={{
                width: `${Math.round(16 * scale)}px`,
                height: `${Math.round(16 * scale)}px`,
              }}
              className="rounded hover:bg-[#0284C7]/25 text-[#38BDF8] flex items-center justify-center cursor-pointer transition-colors"
              title="Abrir rápido en Notion (1 clic)"
              aria-label={`Abrir ${item.name} en Notion`}
            >
              <ExternalLink
                style={{
                  width: `${Math.round(10.5 * scale)}px`,
                  height: `${Math.round(10.5 * scale)}px`,
                }}
              />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleBookmark?.(item);
              }}
              style={{
                width: `${Math.round(15 * scale)}px`,
                height: `${Math.round(15 * scale)}px`,
              }}
              className="flex items-center justify-center cursor-pointer transition-transform hover:scale-110"
              title={isFav ? "Quitar de Favoritos" : "Agregar a Favoritos"}
            >
              <Star
                style={{
                  width: `${Math.round(11 * scale)}px`,
                  height: `${Math.round(11 * scale)}px`,
                }}
                className={isFav ? "fill-[#F59E0B] text-[#F59E0B]" : "text-[#475569] hover:text-[#F59E0B]"}
              />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCheck(item.id);
              }}
              style={{
                width: `${Math.round(14 * scale)}px`,
                height: `${Math.round(14 * scale)}px`,
              }}
              className={`rounded border flex items-center justify-center transition-colors cursor-pointer ${
                isChecked
                  ? "bg-[#0C4A6E] border-[#38BDF8] text-[#38BDF8]"
                  : "bg-[#11161D] border-[#475569] hover:border-[#38BDF8]"
              }`}
              title={isChecked ? "Deseleccionar" : "Seleccionar"}
            >
              {isChecked && <Check className="w-2.5 h-2.5 stroke-[3]" />}
            </button>
            {onArchive && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  onArchive(item);
                }}
                style={{
                  width: `${Math.round(16 * scale)}px`,
                  height: `${Math.round(16 * scale)}px`,
                }}
                className="rounded hover:bg-amber-500/20 text-amber-400 flex items-center justify-center cursor-pointer"
                title="Archivar"
              >
                <Archive className="w-2.5 h-2.5" />
              </button>
            )}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onDelete(item);
              }}
              style={{
                width: `${Math.round(16 * scale)}px`,
                height: `${Math.round(16 * scale)}px`,
              }}
              className="rounded hover:bg-[#EF4444]/20 text-[#EF4444] flex items-center justify-center cursor-pointer"
              title="Eliminar"
            >
              <Trash2 className="w-2.5 h-2.5" />
            </button>
          </div>
        </div>

        {/* Si es imagen, mostrar vista previa en el cuadro con fallback estético */}
        {isImg ? (
          <div className={`w-full ${imgHeightClass} my-1.5 rounded-md bg-[#0A0F16] border border-[#1E293B] overflow-hidden flex items-center justify-center relative group/img`}>
            <img
              src={imgSrc}
              alt={item.name}
              loading="lazy"
              referrerPolicy="no-referrer"
              className="max-h-full max-w-full object-contain transition-transform group-hover/img:scale-105"
              onError={(e) => {
                const imgEl = e.currentTarget as HTMLImageElement;
                if (!imgEl.dataset.retried && item.id) {
                  imgEl.dataset.retried = "true";
                  imgEl.src = item.source==='Dropbox'||item.sourceName==='Dropbox'||imgSrc.startsWith('/api/data?type=file-preview')
                    ? `/api/data?type=file-preview&path=${encodeURIComponent(activePath)}${tokenQuery}&original=1`
                    : `/api/data?type=image-proxy&blockId=${encodeURIComponent(item.externalId || item.id || "")}&url=${encodeURIComponent(imgSrc)}`;
                  return;
                }
                imgEl.style.display = "none";
                const fallback = imgEl.parentElement?.querySelector(".img-fallback") as HTMLElement | null;
                if (fallback) fallback.style.display = "flex";
              }}
            />
            <div className="img-fallback hidden flex-col items-center justify-center p-2 text-center text-[#64748B] w-full h-full">
              <ImageIcon className="w-8 h-8 text-[#38BDF8]/40 mb-1 animate-pulse" />
              <span className="text-[10px] text-[#94A3B8] font-medium truncate max-w-[90%]">{item.name}</span>
              <span className="text-[8.5px] text-[#475569]">Sin vista previa</span>
            </div>
          </div>
        ) : (isDoc || isCode || ext) && ext !== item.name.toUpperCase() ? (
          <div className={`w-full ${docHeightClass} my-1.5 rounded-md bg-[#070A0F] border border-[#1E293B] p-2 flex flex-col justify-between overflow-hidden relative group/doc`}>
            <div className="flex items-center justify-between z-10">
              <span
                className={`px-1.5 py-0.5 rounded text-[8.5px] font-bold tracking-wider uppercase border ${
                  ext === "PDF"
                    ? "bg-[#EF4444]/15 border-[#EF4444]/40 text-[#FCA5A5]"
                    : ext === "TXT" || ext === "MD" || ext === "LOG"
                    ? "bg-[#38BDF8]/15 border-[#38BDF8]/40 text-[#7DD3FC]"
                    : ext === "XLS" || ext === "XLSX" || ext === "CSV"
                    ? "bg-[#10B981]/15 border-[#10B981]/40 text-[#6EE7B7]"
                    : isCode
                    ? "bg-[#8B5CF6]/15 border-[#8B5CF6]/40 text-[#C4B5FD]"
                    : "bg-[#64748B]/15 border-[#64748B]/40 text-[#94A3B8]"
                }`}
              >
                {ext || "FILE"}
              </span>
              <span className="text-[#64748B] text-[8.5px] font-mono">
                {item.size ? (item.size > 1048576 ? `${(item.size / 1048576).toFixed(1)} MB` : `${Math.round(item.size / 1024)} KB`) : ""}
              </span>
            </div>
            <div className="my-auto py-1">
              {textSnippet ? (
                <p className="text-[#94A3B8] text-[9.5px] font-mono leading-relaxed line-clamp-3 break-all select-none opacity-85">
                  {highlightMatch(textSnippet)}
                </p>
              ) : (
                <div className="flex items-center gap-1.5 text-[#475569] text-[9px] font-mono">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#38BDF8]/50 animate-pulse"></span>
                  <span className="truncate max-w-[140px]">{highlightMatch(targetPath || item.name)}</span>
                </div>
              )}
            </div>
            <div className="text-[8px] text-[#475569] truncate font-mono text-right">
              {item.sourceName || "Archivo"}
            </div>
          </div>
        ) : null}

        {conflict && (
          <div
            title={conflict.description}
            className="mb-1.5 flex items-center gap-1 rounded border border-amber-500/60 bg-amber-950/40 px-1.5 py-0.5 text-[9px] font-semibold text-amber-300"
          >
            <span>⚠️</span>
            <span className="truncate">{conflict.label}</span>
          </div>
        )}
        <ResultIdentityBadges item={item} query={searchQuery} searchOptions={searchOptions} scale={scale} wrap/>
        <div
          onMouseEnter={(e) => {
            const isNotion = item.source === 'Notion' || item.sourceName === 'Notion' || item.externalSourceName === 'Notion' || /^[a-f0-9]{32}$/i.test((item.externalId || item.id || '').replace(/-/g, '')) || /[a-f0-9]{32}/i.test(item.target || '');
            if (isNotion) {
              handleTitleMouseEnter(item, e.currentTarget);
            }
          }}
          onMouseLeave={handleTitleMouseLeave}
          style={{ fontSize: `${(12 * scale).toFixed(1)}px` }}
          className={'font-semibold line-clamp-2 mb-2 cursor-pointer '+(workflowState(item.updateStatus||'',item.name)==='completed'?'text-slate-400 line-through decoration-slate-500/70 decoration-1':'text-[#E2E8F0] hover:text-purple-300')}
        >
          {highlightMatch(parsed.title)}
        </div>
        {(isSelected || isExpanded) && (() => {
          const fullTitleText = formatNotionDisplayPathText(parsed.rawTitle || item.name || "");
          if (!fullTitleText) return null;
          return (
            <div
              data-selected-full-title="true"
              onClick={(e) => e.stopPropagation()}
              className="mb-2 rounded border border-cyan-800/50 bg-[#0C1726]/90 px-2 py-1 font-mono text-[10.5px] leading-snug text-[#E2E8F0] break-words select-text"
            >
              {highlightMatch(fullTitleText)}
            </div>
          );
        })()}

        <div
          style={{ fontSize: `${(11 * scale).toFixed(1)}px` }}
          className="flex items-center justify-between text-[#94A3B8] pt-1 border-t border-[#1E2836] gap-1"
        >
          {(() => {
            const gridDomain = resolveItemDomain(item, parsed.domain);
            return gridDomain ? (
              <span className="inline-flex items-center truncate max-w-[140px] rounded bg-[#1E293B]/70 border border-[#60A5FA]/30 px-1.5 py-0.5 text-[#93C5FD] font-mono font-medium">{highlightMatch(gridDomain)}</span>
            ) : (
              <span className="truncate max-w-[90px] text-[#64748B] font-mono">{formatNotionSourceDisplayName(item.sourceName) || "—"}</span>
            );
          })()}
          {(item.scheduledDate || item.serverModified) && (
            <span
              className="text-[9px] text-[#CBD5E1] font-mono truncate max-w-[130px]"
              title={formatSmartDate(item.scheduledDate || item.serverModified)}
            >
              {formatSmartDate(item.scheduledDate || item.serverModified)}
            </span>
          )}
          {parsed.workflow && <><ResultUnderstanding item={item} onSaved={onUnderstood}/><WorkflowStageBadge status={item.updateStatus||item.statusLabel||item.status||''} title={item.name} scale={scale}/>{conflict && <span title={conflict.description} className="text-amber-400 text-xs cursor-help">⚠️</span>}</>}
        </div>

        {isExpanded && (
          <div
            className="mt-2.5 pt-2 border-t border-[#1E293B] bg-[#080D15] -mx-2.5 -mb-2.5 p-3 rounded-b-lg shadow-inner select-text space-y-2"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            <ActivityWhatsappGroups title={item.name || ""} currentUser={currentUser} />
            {(item.source === "Notion" || item.sourceName === "Notion" || /^[a-f0-9-]{32,36}$/i.test(String(item.externalId || item.id || ""))) && (
              <NotionDebatesPanel
                pageId={String(item.externalId || item.id || "")}
                pageTitle={formatNotionDisplayPathText(parsed.rawTitle || item.name || "")}
                pageUrl={item.externalUrl || item.url || undefined}
                currentUser={currentUser}
                compact={true}
                defaultOpen={false}
              />
            )}
            <VisibleActivityDetails><ActivityContentPanel
              activity={activity}
              currentUser={currentUser}
              defaultOpen={true}
              embedded={true}
              maxHeight="max-h-[280px]"
            /></VisibleActivityDetails>
          </div>
        )}
      </div>
    );
  };

  return (
    <div
      ref={containerRef}
      className={`flex-1 flex flex-col h-full bg-[#0F141C] border ${
        isDraggingOver ? "border-[#38BDF8] ring-2 ring-[#38BDF8]/40" : "border-[#1E2836]"
      } rounded-lg select-none text-[11.5px] overflow-hidden relative transition-colors`}
      onClick={() => setContextMenu(null)}
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingOver(true);
      }}
      onDragLeave={() => setIsDraggingOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingOver(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          onDropFiles?.(Array.from(e.dataTransfer.files));
        }
      }}
    >
      {/* Indicador HUD al alternar zoom con Ctrl + Rueda */}
      {zoomBadge && (
        <div className="absolute top-10 right-4 z-40 bg-[#0C1A2E]/95 border border-[#38BDF8] text-[#38BDF8] px-3 py-1.5 rounded-lg shadow-xl font-bold text-xs flex items-center gap-2 pointer-events-none animate-in fade-in duration-100">
          <span>{zoomBadge}</span>
        </div>
      )}

      {/* Overlay al arrastrar archivos */}
      {isDraggingOver && (
        <div className="absolute inset-0 bg-[#0284C7]/20 backdrop-blur-sm z-30 flex flex-col items-center justify-center border-2 border-dashed border-[#38BDF8] rounded-lg pointer-events-none">
          <Upload className="w-10 h-10 text-[#38BDF8] animate-bounce mb-2" />
          <span className="text-sm font-bold text-white">Suelta archivos para subir a Dropbox</span>
          <span className="text-xs text-[#93C5FD]">Se guardarán en la carpeta activa</span>
        </div>
      )}
      {/* Subheader de Agrupación rápida y Estadísticas */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-2 sm:px-3 py-1.5 bg-[#121822] border-b border-[#1E2836] text-[10.5px] min-w-0">
        {headerActions}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 min-w-0 max-w-full">
          {groupedItems && groupedItems.length > 0 && (() => {
            const visibleCollapsedGroupsCount = groupedItems.filter((g) => collapsedGroups.has(g.key)).length;
            const allGroupsCollapsed = visibleCollapsedGroupsCount === groupedItems.length;
            return (
              <>
                <button
                  type="button"
                  disabled={allGroupsCollapsed}
                  onClick={() => setCollapsedGroups(new Set(groupedItems.map((g) => g.key)))}
                  className="rounded border border-[#3A779B]/70 bg-[#162636]/80 hover:bg-[#1E344A] px-2 py-1 text-[10px] text-[#7DD3FC] disabled:opacity-40 cursor-pointer transition-colors"
                  title="Ocultar las páginas dentro de cada grupo/dominio para ver solo los encabezados"
                >
                  Ocultar grupos
                </button>
                <button
                  type="button"
                  disabled={!visibleCollapsedGroupsCount}
                  onClick={() => setCollapsedGroups(new Set())}
                  className="rounded border border-slate-700 hover:border-[#38BDF8]/60 px-2 py-1 text-[10px] text-slate-300 disabled:opacity-40 cursor-pointer transition-colors"
                  title="Mostrar todas las páginas de todos los grupos/dominios"
                >
                  Mostrar grupos
                </button>
              </>
            );
          })()}
          <button type="button" disabled={!items.length||allVisibleExpanded} onClick={()=>setExpandedRowIds(new Set(items.map(item=>item.id)))} className="rounded border border-cyan-800 px-2 py-1 text-[10px] text-cyan-300 disabled:opacity-40 whitespace-nowrap cursor-pointer" title="Desplegar las actividades de esta página; el contenido carga al acercarse">Desplegar todas</button>
          <button type="button" disabled={!visibleExpandedCount} onClick={()=>setExpandedRowIds(new Set())} className="rounded border border-slate-700 px-2 py-1 text-[10px] text-slate-300 disabled:opacity-40 whitespace-nowrap cursor-pointer">Contraer todas</button>
          <span className="text-[10px] text-slate-400 whitespace-nowrap" aria-live="polite">{visibleExpandedCount}/{items.length} abiertas</span>
          <span className="text-[#94A3B8] font-mono whitespace-nowrap">{items.length} páginas</span>
          {selectedIds.size > 0 && (
            <span className="text-[#38BDF8] font-semibold text-[10px]">
              ({selectedIds.size} seleccionada{selectedIds.size > 1 ? "s" : ""})
            </span>
          )}
          <button
            type="button"
            onClick={onToggleSelectAll}
            className={`px-1.5 py-0.5 rounded border text-[9.5px] font-bold transition-colors ${
              selectedIds.size > 0
                ? "bg-[#0C4A6E] border-[#38BDF8] text-[#38BDF8]"
                : "bg-[#161F2C] border-[#26354A] text-[#94A3B8] hover:text-[#CBD5E1] hover:border-[#38BDF8]"
            }`}
            title="Seleccionar todas / Deseleccionar todas"
          >
            ✓ / ✕
          </button>
          {selectedIds.size > 0 && onOpenSelected && (
            <button
              type="button"
              onClick={onOpenSelected}
              className="flex items-center gap-1 px-2 py-0.5 rounded bg-[#0284C7] hover:bg-[#0369A1] text-white text-[9.5px] font-semibold transition-colors cursor-pointer"
              title={`Abrir ${selectedIds.size} resultado${selectedIds.size > 1 ? "s" : ""} en Notion`}
            >
              <ExternalLink className="w-2.5 h-2.5" />
              <span>Abrir en Notion ({selectedIds.size})</span>
            </button>
          )}
          {selectedIds.size > 0 && onDeleteSelected && (
            <button
              type="button"
              onClick={onDeleteSelected}
              className="flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#EF4444]/20 border border-[#EF4444]/40 hover:bg-[#EF4444]/30 text-[#FCA5A5] text-[9.5px] font-semibold transition-colors"
              title={`Borrar ${selectedIds.size} páginas seleccionadas`}
            >
              <Trash2 className="w-2.5 h-2.5" />
              Borrar
            </button>
          )}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-x-auto">
      <div className="flex h-full min-h-0 flex-col" style={{minWidth:viewZoom==='list'?Math.max(880,Math.round(580*Math.max(1,scale))+(showPath?colWidths.path:0)+(showStatus?colWidths.status:0)+(showScheduledDate?colWidths.scheduledDate:0)+(showModifiedDate?colWidths.modifiedDate:0)+90):undefined}}>
      {/* Encabezados de Columna (Modo Lista) */}
      {viewZoom === "list" && (
        <div
          style={{
            minHeight: `${Math.round(28 * scale)}px`,
            fontSize: `${(9.5 * scale).toFixed(1)}px`,
          }}
          className="flex items-center px-3 bg-[#141B26] border-b border-[#1E2836] font-bold text-[#94A3B8] select-none"
        >
          {showPath && (
            <div
              style={{ width: `${colWidths.path}px` }}
              className="shrink-0 relative flex items-center justify-between pr-2 group/col"
            >
              <span className="truncate">Path / Base</span>
              <div className="flex items-center gap-0.5">
                {onToggleCol && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCol("path");
                    }}
                    title="Ocultar columna Path / Base"
                    className="opacity-0 group-hover/col:opacity-100 p-0.5 rounded hover:bg-[#1E293B] text-slate-400 hover:text-amber-400 transition cursor-pointer"
                  >
                    <EyeOff className="w-3 h-3" />
                  </button>
                )}
                <div
                  onMouseDown={(e) => handleStartColResize("path", e)}
                  className="w-2.5 cursor-col-resize z-10 flex items-center justify-center hover:bg-[#38BDF8]/20 group-hover/col:bg-[#38BDF8]/10"
                  title="Arrastra para cambiar el ancho de la columna"
                >
                  <div className="w-[1.5px] h-3 bg-[#26354A] group-hover/col:bg-[#38BDF8]" />
                </div>
              </div>
            </div>
          )}

          <div className="flex-1 px-1 min-w-[120px] min-w-0 flex items-center gap-1.5 overflow-visible">
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (allVisibleExpanded) {
                  setExpandedRowIds(new Set());
                } else {
                  setExpandedRowIds(new Set(items.map((it) => it.id)));
                }
              }}
              className="p-0.5 rounded text-slate-400 hover:text-cyan-300 transition-colors cursor-pointer"
              title={
                allVisibleExpanded
                  ? "Contraer todos los contenidos"
                  : "Desplegar todos los contenidos"
              }
            >
              {allVisibleExpanded ? (
                <ChevronDown className="w-3.5 h-3.5 text-cyan-400" />
              ) : (
                <ChevronRight className="w-3.5 h-3.5" />
              )}
            </button>
            <span className="truncate">Título ▲</span>

            {/* Acceso rápido ojito al lado del título para gestionar columnas */}
            {onToggleCol && (
              <div className="inline-flex items-center ml-1">
                <button
                  ref={headerColsBtnRef}
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const rect = e.currentTarget.getBoundingClientRect();
                    setHeaderColsMenuPos({
                      top: Math.min(rect.bottom + 4, (typeof window !== "undefined" ? window.innerHeight : 800) - 280),
                      left: Math.max(10, Math.min(rect.left, (typeof window !== "undefined" ? window.innerWidth : 1200) - 270)),
                    });
                    setShowHeaderColsMenu((prev) => !prev);
                  }}
                  className={`p-1 rounded transition cursor-pointer flex items-center gap-1 text-[10px] font-normal ${
                    (!showPath || !showStatus || !showScheduledDate || !showModifiedDate)
                      ? "text-amber-300 bg-amber-950/60 border border-amber-700/80 px-1.5 shadow-xs"
                      : "text-slate-400 hover:text-cyan-300 hover:bg-[#1A2536]"
                  }`}
                  title={
                    (!showPath || !showStatus || !showScheduledDate || !showModifiedDate)
                      ? "Hay columnas ocultas. Clic para ver u ocultar columnas."
                      : "Ocultar o mostrar columnas de la lista (ojito)"
                  }
                >
                  <Eye className="w-3 h-3 text-cyan-400" />
                  {(!showPath || !showStatus || !showScheduledDate || !showModifiedDate) && (
                    <span className="font-mono text-[9px] font-bold">
                      {4 - [showPath, showStatus, showScheduledDate, showModifiedDate].filter(Boolean).length} ocultas
                    </span>
                  )}
                </button>
              </div>
            )}
          </div>

          {showStatus && (
            <div
              style={{ width: `${colWidths.status}px` }}
              className="shrink-0 px-1 relative flex items-center justify-between group/col gap-1"
            >
              <select aria-label="Filtrar por estado de actualización" title="Filtrar todos los resultados por estado" value={statusFilter} onChange={e=>onStatusFilterChange?.(e.target.value)} className="min-w-0 flex-1 truncate cursor-pointer rounded border border-slate-700 bg-[#101720] px-1 py-0.5 text-center text-[10px] text-cyan-200">{RESULT_STATUS_FILTERS.map(([value,label])=><option key={value} value={value}>{label}{statusCounts[value]!==undefined?` (${statusCounts[value]})`:''}</option>)}</select>
              <div className="flex items-center shrink-0">
                {onToggleCol && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCol("status");
                    }}
                    title="Ocultar columna Estado"
                    className="opacity-0 group-hover/col:opacity-100 p-0.5 rounded hover:bg-[#1E293B] text-slate-400 hover:text-amber-400 transition cursor-pointer"
                  >
                    <EyeOff className="w-3 h-3" />
                  </button>
                )}
                <div
                  onMouseDown={(e) => handleStartColResize("status", e)}
                  className="w-2 cursor-col-resize z-10 flex items-center justify-center hover:bg-[#38BDF8]/20 group-hover/col:bg-[#38BDF8]/10"
                  title="Arrastra para cambiar el ancho de la columna"
                >
                  <div className="w-[1.5px] h-3 bg-[#26354A] group-hover/col:bg-[#38BDF8]" />
                </div>
              </div>
            </div>
          )}

          {showScheduledDate && (
            <div
              style={{ width: `${colWidths.scheduledDate}px` }}
              className="shrink-0 px-1 relative flex items-center justify-between group/col"
            >
              <button
                type="button"
                onClick={() => {
                  const next = resultSort === 'scheduled-desc' ? 'scheduled-asc' : 'scheduled-desc';
                  onChangeResultSort?.(next);
                }}
                className={`truncate flex items-center gap-1 cursor-pointer transition-colors hover:text-[#38BDF8] ${
                  resultSort?.startsWith('scheduled') ? 'text-[#38BDF8] font-bold' : 'text-slate-400'
                }`}
                title={`Fecha por hacer · ${
                  resultSort === 'scheduled-desc'
                    ? 'Más reciente / posterior primero (▼). Clic para ordenar más antigua primero.'
                    : resultSort === 'scheduled-asc'
                    ? 'Más antigua / anterior primero (▲). Clic para ordenar más reciente primero.'
                    : 'Clic para ordenar por fecha de calendario'
                }`}
              >
                <span className="truncate">Fecha por hacer</span>
                {resultSort === 'scheduled-desc' && <span className="text-[10px] text-cyan-400">▼</span>}
                {resultSort === 'scheduled-asc' && <span className="text-[10px] text-cyan-400">▲</span>}
                {!resultSort?.startsWith('scheduled') && <span className="text-[9px] text-slate-500 opacity-60">⇅</span>}
              </button>
              <div className="flex items-center shrink-0">
                {onToggleCol && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCol("scheduledDate");
                    }}
                    title="Ocultar columna Fecha por hacer"
                    className="opacity-0 group-hover/col:opacity-100 p-0.5 rounded hover:bg-[#1E293B] text-slate-400 hover:text-amber-400 transition cursor-pointer"
                  >
                    <EyeOff className="w-3 h-3" />
                  </button>
                )}
                <div
                  onMouseDown={(e) => handleStartColResize("scheduledDate", e)}
                  className="w-2.5 cursor-col-resize z-10 flex items-center justify-center hover:bg-[#38BDF8]/20 group-hover/col:bg-[#38BDF8]/10"
                  title="Arrastra para cambiar el ancho de la columna"
                >
                  <div className="w-[1.5px] h-3 bg-[#26354A] group-hover/col:bg-[#38BDF8]" />
                </div>
              </div>
            </div>
          )}

          {showModifiedDate && (
            <div
              style={{ width: `${colWidths.modifiedDate}px` }}
              className="shrink-0 px-1 relative flex items-center justify-between group/col"
            >
              <button
                type="button"
                onClick={() => {
                  const next = resultSort === 'modified-desc' ? 'modified-asc' : 'modified-desc';
                  onChangeResultSort?.(next);
                }}
                className={`truncate flex items-center gap-1 cursor-pointer transition-colors hover:text-[#38BDF8] ${
                  resultSort?.startsWith('modified') ? 'text-[#38BDF8] font-bold' : 'text-slate-400'
                }`}
                title={`Fecha modificada · ${
                  resultSort === 'modified-desc'
                    ? 'Más reciente primero (▼). Clic para ordenar más antigua primero.'
                    : resultSort === 'modified-asc'
                    ? 'Más antigua primero (▲). Clic para ordenar más reciente primero.'
                    : 'Clic para ordenar por última edición'
                }`}
              >
                <span className="truncate">Fecha modificada</span>
                {resultSort === 'modified-desc' && <span className="text-[10px] text-cyan-400">▼</span>}
                {resultSort === 'modified-asc' && <span className="text-[10px] text-cyan-400">▲</span>}
                {!resultSort?.startsWith('modified') && <span className="text-[9px] text-slate-500 opacity-60">⇅</span>}
              </button>
              <div className="flex items-center shrink-0">
                {onToggleCol && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleCol("modifiedDate");
                    }}
                    title="Ocultar columna Fecha modificada"
                    className="opacity-0 group-hover/col:opacity-100 p-0.5 rounded hover:bg-[#1E293B] text-slate-400 hover:text-amber-400 transition cursor-pointer"
                  >
                    <EyeOff className="w-3 h-3" />
                  </button>
                )}
                <div
                  onMouseDown={(e) => handleStartColResize("modifiedDate", e)}
                  className="w-2.5 cursor-col-resize z-10 flex items-center justify-center hover:bg-[#38BDF8]/20 group-hover/col:bg-[#38BDF8]/10"
                  title="Arrastra para cambiar el ancho de la columna"
                >
                  <div className="w-[1.5px] h-3 bg-[#26354A] group-hover/col:bg-[#38BDF8]" />
                </div>
              </div>
            </div>
          )}

          {/* Acciones y selección: ancho 152px alineado exactamente con las filas */}
          <div className="w-[174px] shrink-0 flex items-center justify-end gap-2 px-1">
            <span className="text-[10px] text-[#F59E0B]" title="Favoritos">★</span>
            <button
              type="button"
              onClick={onToggleSelectAll}
              className="hover:text-[#38BDF8] cursor-pointer transition-colors text-[10px] font-mono"
              title="Seleccionar todas / Deseleccionar todas"
            >
              ✓ / ✕
            </button>
          </div>
        </div>
      )}

      {/* Lista de Resultados (Modo Lista o Cuadrícula) */}
      {viewZoom === "list" ? (
        <div ref={listScrollRef} onScroll={checkMoreBelow} className="flex-1 overflow-y-auto divide-y divide-[#17212F] scrollbar-thin">
          {groupedItems ? (
            groupedItems.map((group) => {
              const isGroupCollapsed = collapsedGroups.has(group.key);
              return (
                <div key={group.key} className="mb-1">
                  <button
                    type="button"
                    aria-expanded={!isGroupCollapsed}
                    onClick={() => toggleGroupCollapsed(group.key)}
                    style={{
                      minHeight: `${Math.round(26 * scale)}px`,
                      marginTop: `${Math.round(6 * scale)}px`,
                      marginBottom: `${Math.round(2 * scale)}px`,
                    }}
                    className="w-full text-left flex items-center bg-[#162636]/90 hover:bg-[#1C3247]/95 border-y border-[#3A779B]/40 hover:border-[#38BDF8]/60 select-none sticky top-0 z-10 backdrop-blur-sm cursor-pointer transition-colors"
                    title={isGroupCollapsed ? `Mostrar ${group.items.length} página(s) de ${group.key}` : `Ocultar ${group.items.length} página(s) de ${group.key}`}
                  >
                    <div
                      style={{ width: `${Math.round(4 * scale)}px` }}
                      className={`self-stretch shrink-0 transition-colors ${isGroupCollapsed ? "bg-[#38BDF8]/50" : "bg-[#28B8F5]"}`}
                    />
                    <div
                      style={{
                        fontSize: `${(12.5 * scale).toFixed(1)}px`,
                        padding: `${Math.round(3 * scale)}px ${Math.round(10 * scale)}px`,
                      }}
                      className="font-semibold text-[#E5F1FA] flex items-center justify-between w-full gap-2"
                    >
                      <span className="flex items-center gap-2 min-w-0 truncate">
                        <span
                          style={{
                            width: `${Math.max(18, Math.round(18 * scale))}px`,
                            height: `${Math.max(18, Math.round(18 * scale))}px`,
                          }}
                          className={`shrink-0 inline-flex items-center justify-center rounded border transition-colors ${
                            isGroupCollapsed
                              ? "bg-[#0F1B28] border-[#38BDF8]/40 text-[#7DD3FC]"
                              : "bg-[#0C4A6E]/50 border-[#38BDF8]/70 text-[#38BDF8]"
                          }`}
                        >
                          {isGroupCollapsed ? (
                            <ChevronRight style={{ width: `${Math.max(12, Math.round(12 * scale))}px`, height: `${Math.max(12, Math.round(12 * scale))}px` }} />
                          ) : (
                            <ChevronDown style={{ width: `${Math.max(12, Math.round(12 * scale))}px`, height: `${Math.max(12, Math.round(12 * scale))}px` }} />
                          )}
                        </span>
                        <span className="truncate">{group.key}</span>
                      </span>
                      <span
                        style={{ fontSize: `${(9.5 * scale).toFixed(1)}px` }}
                        className="shrink-0 text-[#38BDF8] font-mono font-normal flex items-center gap-1.5"
                      >
                        {isGroupCollapsed && (
                          <span className="px-1.5 py-0.5 rounded bg-[#0F1B28] border border-[#3A779B]/50 text-[#94A3B8]">
                            oculta{group.items.length > 1 ? "s" : ""}
                          </span>
                        )}
                        <span>{group.items.length} página{group.items.length > 1 ? "s" : ""}</span>
                      </span>
                    </div>
                  </button>
                  {!isGroupCollapsed && (
                    <div className="divide-y divide-[#17212F]">
                      {group.items.map(renderRow)}
                    </div>
                  )}
                </div>
              );
            })
          ) : partitionedItems.secondary.length > 0 ? (
            <>
              {partitionedItems.exact.map(renderRow)}
              <div
                className={`flex items-center gap-2 px-3 py-1.5 border-y text-xs font-semibold select-none sticky top-0 z-10 backdrop-blur-sm shadow-md ${
                  partitionedItems.type === "content"
                    ? "bg-[#0F2238]/95 border-cyan-500/50 text-cyan-200"
                    : "bg-[#172233]/90 border-amber-500/40 text-amber-200"
                }`}
              >
                {partitionedItems.type === "content" ? (
                  <>
                    <span className="text-cyan-400">📄</span>
                    <span>
                      Coincidencias en Contenido interno y notas ({partitionedItems.secondary.length})
                      {partitionedItems.exact.length === 0 ? " · Sin coincidencias directas en el título" : ""}
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal ml-auto">
                      Términos presentes en el cuerpo o notas de la página
                    </span>
                  </>
                ) : (
                  <>
                    <span className="text-amber-400">📝</span>
                    <span>
                      Menciones en texto secundario o notas ({partitionedItems.secondary.length})
                      {partitionedItems.exact.length === 0 ? " · Sin coincidencias directas de asignación" : ""}
                    </span>
                    <span className="text-[10px] text-slate-400 font-normal ml-auto">
                      Coincidencia de etiqueta o notas (asignado a otra persona o sin asignar)
                    </span>
                  </>
                )}
              </div>
              {partitionedItems.secondary.map(renderRow)}
            </>
          ) : (
            orderedItems.map(renderRow)
          )}
          {totalFilteredCount !== undefined && onNextPage && currentPage !== undefined && (
            (() => {
              const totalPages = Math.max(1, Math.ceil(totalFilteredCount / (items.length || 100)));
              if (currentPage < totalPages) {
                return (
                  <div className="flex items-center justify-center p-3 bg-[#111823]/80 border-t border-[#1E2836]">
                    <button
                      type="button"
                      onClick={onNextPage}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-800 bg-cyan-950/60 text-xs font-semibold text-cyan-300 hover:bg-cyan-900 transition cursor-pointer shadow-md"
                    >
                      <span>Ver página siguiente ({currentPage + 1} de {totalPages}) →</span>
                    </button>
                  </div>
                );
              }
              return null;
            })()
          )}
        </div>
      ) : (
        <div
          ref={listScrollRef}
          onScroll={checkMoreBelow}
          className={`flex-1 overflow-y-auto p-3 grid gap-2.5 scrollbar-thin ${
            viewZoom === "small"
              ? "grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-6 auto-rows-max"
              : viewZoom === "medium"
              ? "grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-4 auto-rows-max"
              : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-max"
          }`}
        >
          {groupedItems ? (
            groupedItems.map((group) => {
              const isGroupCollapsed = collapsedGroups.has(group.key);
              return (
                <React.Fragment key={group.key}>
                  <button
                    type="button"
                    aria-expanded={!isGroupCollapsed}
                    onClick={() => toggleGroupCollapsed(group.key)}
                    style={{
                      minHeight: `${Math.round(28 * scale)}px`,
                      fontSize: `${(12.5 * scale).toFixed(1)}px`,
                    }}
                    className="col-span-full w-full text-left flex items-center bg-[#162636]/90 hover:bg-[#1C3247]/95 border border-[#3A779B]/40 hover:border-[#38BDF8]/60 rounded px-3 py-1 font-semibold text-[#E5F1FA] justify-between cursor-pointer transition-colors"
                    title={isGroupCollapsed ? `Mostrar ${group.items.length} página(s) de ${group.key}` : `Ocultar ${group.items.length} página(s) de ${group.key}`}
                  >
                    <span className="flex items-center gap-2 min-w-0 truncate">
                      {isGroupCollapsed ? (
                        <ChevronRight className="w-3.5 h-3.5 shrink-0 text-[#7DD3FC]" />
                      ) : (
                        <ChevronDown className="w-3.5 h-3.5 shrink-0 text-[#38BDF8]" />
                      )}
                      <span className="truncate">{group.key}</span>
                    </span>
                    <span className="shrink-0 text-[#38BDF8] font-mono text-xs flex items-center gap-1.5">
                      {isGroupCollapsed && (
                        <span className="px-1.5 py-0.5 rounded bg-[#0F1B28] border border-[#3A779B]/50 text-[#94A3B8] text-[10px]">
                          oculta{group.items.length > 1 ? "s" : ""}
                        </span>
                      )}
                      <span>{group.items.length} página{group.items.length > 1 ? "s" : ""}</span>
                    </span>
                  </button>
                  {!isGroupCollapsed && group.items.map(renderCard)}
                </React.Fragment>
              );
            })
          ) : partitionedItems.secondary.length > 0 ? (
            <>
              {partitionedItems.exact.map(renderCard)}
              <div
                className={`col-span-full flex items-center border rounded px-3 py-1 font-semibold justify-between ${
                  partitionedItems.type === "content"
                    ? "bg-[#0F2238]/95 border-cyan-500/50 text-cyan-200"
                    : "bg-[#172233]/90 border-amber-500/40 text-amber-200"
                }`}
              >
                {partitionedItems.type === "content" ? (
                  <>
                    <span>
                      📄 Coincidencias en Contenido interno y notas ({partitionedItems.secondary.length})
                      {partitionedItems.exact.length === 0 ? " · Sin coincidencias directas en el título" : ""}
                    </span>
                    <span className="text-cyan-400 font-mono text-xs">Cuerpo de la página</span>
                  </>
                ) : (
                  <>
                    <span>
                      📝 Menciones en texto secundario o notas ({partitionedItems.secondary.length})
                      {partitionedItems.exact.length === 0 ? " · Sin coincidencias directas" : ""}
                    </span>
                    <span className="text-amber-400 font-mono text-xs">Coincidencia de etiqueta</span>
                  </>
                )}
              </div>
              {partitionedItems.secondary.map(renderCard)}
            </>
          ) : (
            orderedItems.map(renderCard)
          )}
          {totalFilteredCount !== undefined && onNextPage && currentPage !== undefined && (
            (() => {
              const totalPages = Math.max(1, Math.ceil(totalFilteredCount / (items.length || 100)));
              if (currentPage < totalPages) {
                return (
                  <div className="col-span-full flex items-center justify-center p-3 bg-[#111823]/80 border-t border-[#1E2836]">
                    <button
                      type="button"
                      onClick={onNextPage}
                      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-cyan-800 bg-cyan-950/60 text-xs font-semibold text-cyan-300 hover:bg-cyan-900 transition cursor-pointer shadow-md"
                    >
                      <span>Ver página siguiente ({currentPage + 1} de {totalPages}) →</span>
                    </button>
                  </div>
                );
              }
              return null;
            })()
          )}
        </div>
      )}

      </div>
      </div>
      {/* Barrita flotante indicadora de resultados abajo */}
      {moreBelowCount > 0 && (
        <button
          type="button"
          onClick={scrollToNextMatchBelow}
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-35 flex items-center gap-2 px-4 py-2 rounded-full bg-[#0B1E33]/95 hover:bg-[#112A47] border border-[#38BDF8] text-[#38BDF8] shadow-[0_10px_30px_rgba(0,0,0,0.7)] backdrop-blur-md cursor-pointer text-xs font-semibold transition-all duration-200 hover:scale-105 active:scale-95 animate-in fade-in slide-in-from-bottom-2"
        >
          <span className="flex h-2 w-2 relative">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-cyan-400 opacity-75"></span>
            <span className="relative inline-flex rounded-full h-2 w-2 bg-cyan-500"></span>
          </span>
          <span>Hay {moreBelowCount} resultado{moreBelowCount > 1 ? 's' : ''} más abajo para tu búsqueda</span>
          <span className="text-[10px] text-cyan-200 bg-cyan-600/30 px-2 py-0.5 rounded-full font-mono font-bold">Ver ↓</span>
        </button>
      )}

      {/* Menú Flotante de Gestión de Columnas (Inmune a clipping por overflow) */}
      {showHeaderColsMenu && headerColsMenuPos && (
        <div
          ref={headerColsMenuRef}
          onClick={(e) => e.stopPropagation()}
          style={{
            position: "fixed",
            top: `${headerColsMenuPos.top}px`,
            left: `${headerColsMenuPos.left}px`,
            zIndex: 9999,
          }}
          className="w-64 bg-[#0D1522]/98 backdrop-blur-md border border-cyan-500/60 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.85)] p-2.5 space-y-1.5 text-xs animate-in fade-in select-none text-slate-200"
        >
          <div className="flex items-center justify-between px-1 pb-1.5 border-b border-[#1E293B]">
            <div className="flex items-center gap-1.5">
              <Eye className="w-3.5 h-3.5 text-cyan-400" />
              <span className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-cyan-400">
                Columnas visibles
              </span>
            </div>
            <span className="text-[9.5px] text-slate-400 font-mono bg-cyan-950/60 px-1.5 py-0.5 rounded border border-cyan-800/50">
              {[showPath, showStatus, showScheduledDate, showModifiedDate].filter(Boolean).length}/4 activas
            </span>
          </div>

          <div className="space-y-1">
            {[
              { key: "path" as const, label: "Path / Base Notion", desc: "Ruta o base de datos de origen", isVis: showPath },
              { key: "status" as const, label: "Estado actualización", desc: "Badge de estado del documento", isVis: showStatus },
              { key: "scheduledDate" as const, label: "Fecha por hacer", desc: "Horario asignado en calendario", isVis: showScheduledDate },
              { key: "modifiedDate" as const, label: "Fecha modificada", desc: "Última fecha de edición en Notion", isVis: showModifiedDate },
            ].map(({ key, label, desc, isVis }) => (
              <button
                key={key}
                type="button"
                onClick={() => onToggleCol?.(key)}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition cursor-pointer border ${
                  isVis
                    ? "bg-[#142338]/80 hover:bg-[#1B2F4B] border-cyan-800/60 text-slate-100"
                    : "bg-[#0E1520] hover:bg-[#151F2E] border-slate-800/60 text-slate-400 opacity-70"
                }`}
              >
                <div>
                  <div className={`text-[11px] font-medium ${isVis ? "text-cyan-200" : "text-slate-400 line-through"}`}>
                    {label}
                  </div>
                  <div className="text-[9.5px] text-slate-400">{desc}</div>
                </div>
                <div
                  className={`w-4 h-4 rounded border flex items-center justify-center shrink-0 ml-2 transition-all ${
                    isVis
                      ? "bg-cyan-500 border-cyan-300 text-black shadow-[0_0_8px_rgba(6,182,212,0.4)]"
                      : "border-slate-600 bg-slate-900/80 text-transparent"
                  }`}
                >
                  <Check className="w-3 h-3 stroke-[3]" />
                </div>
              </button>
            ))}
          </div>

          <div className="pt-2 border-t border-[#1E293B] mt-1 space-y-1">
            {onMaximizeNameCol && (
              <button
                type="button"
                onClick={() => {
                  onMaximizeNameCol();
                  setShowHeaderColsMenu(false);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#1A2536] text-cyan-300 text-[11px] font-medium transition cursor-pointer flex items-center justify-between"
              >
                <span>Maximizar columna Nombre</span>
                <span className="text-[10px] text-cyan-400/80">⤢</span>
              </button>
            )}
            {onResetCols && (
              <button
                type="button"
                onClick={() => {
                  onResetCols();
                  setShowHeaderColsMenu(false);
                }}
                className="w-full text-left px-2.5 py-1.5 rounded-lg hover:bg-[#1A2536] text-slate-400 hover:text-slate-200 text-[11px] transition cursor-pointer flex items-center justify-between"
              >
                <span>Restablecer todas las columnas</span>
                <span className="text-[10px] text-slate-500">↺</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* Menú Contextual (Clic Derecho) - 1:1 ANFETA ResultsContextFlyout */}
      {contextMenu && (
        <div
          ref={contextMenuRef}
          className="fixed z-50 bg-[#0D1522]/98 backdrop-blur-md border border-[#00C8FF]/40 rounded-xl shadow-[0_12px_40px_rgba(0,0,0,0.85)] p-1 text-xs w-64 max-h-[calc(100dvh-24px)] overflow-y-auto select-none animate-in fade-in zoom-in-95 duration-100"
          style={{
            top: Math.max(10, Math.min(contextMenu.y, (typeof window !== "undefined" ? window.innerHeight : 800) - 520)),
            left: Math.max(10, Math.min(contextMenu.x, (typeof window !== "undefined" ? window.innerWidth : 1200) - 270)),
          }}
          onClick={(e) => e.stopPropagation()}
        >
          {(() => {
            const item = contextMenu.item;
            const parsed = parseVisualParts(item.name, item.updateStatus, item.contentSnippet);
            const domain = parsed.domain || item.sourceName || "";
            const chatCode = `${domain} · ${parsed.workflow || "Activo"}`;
            const isFav = favorites.has(String(item.externalId || item.path || item.id));

            const isDropbox =
              selectedScope === "Dropbox" ||
              selectedScope === "Carpetas" ||
              item.source === "Dropbox" ||
              item.sourceName === "Dropbox" ||
              item.externalSourceName === "Dropbox" ||
              item.type === "FILE" ||
              item.type === "FOLDER" ||
              (item.target && (item.target.startsWith("/") || item.target.includes(":\\")));

            const getPreviewUrl = () => {
              const targetPath = (item.target || item.path || item.name || "").trim();
              if (targetPath.startsWith("http")) return targetPath;
              let clientToken = "";
              if (typeof window !== "undefined") {
                try {
                  const saved = localStorage.getItem("anfeta_settings");
                  if (saved) clientToken = JSON.parse(saved).dropboxToken || "";
                } catch {}
              }
              const tokenQuery = clientToken ? `&token=${encodeURIComponent(clientToken)}` : "";
              return `/api/data?type=file-preview&path=${encodeURIComponent(targetPath)}${tokenQuery}`;
            };

            return isDropbox ? (
              /* ======================================================== */
              /*                 MENÚ DEDICADO DE DROPBOX                 */
              /* ======================================================== */
              <>
                {/* 1. Abrir / Ver vista previa */}
                <button
                  type="button"
                  onClick={() => {
                    onDoubleClick(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5 text-[#00C8FF]" />
                  <span>{item.isFolder || item.type === "FOLDER" ? "Abrir carpeta" : "Abrir / Ver vista previa"}</span>
                </button>

                {/* 2. Ubicación / Explorar carpeta */}
                <button
                  type="button"
                  onClick={() => {
                    onOpenLocation?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <FolderOpen className="w-3.5 h-3.5 text-[#FFB900]" />
                  <span>{item.isFolder || item.type === "FOLDER" ? "Explorar esta carpeta" : "Ir a la carpeta contenedora"}</span>
                </button>

                {/* 3. Descargar archivo */}
                {!(item.isFolder || item.type === "FOLDER") && (
                  <button
                    type="button"
                    onClick={() => {
                      const downloadUrl = getPreviewUrl();
                      const a = document.createElement("a");
                      a.href = downloadUrl;
                      a.download = item.name || "archivo";
                      a.target = "_blank";
                      document.body.appendChild(a);
                      a.click();
                      document.body.removeChild(a);
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#34D399] text-[11px] flex items-center gap-2 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-[#34D399]" />
                    <span>Descargar archivo</span>
                  </button>
                )}

                <div className="h-px bg-[#26354A] my-1" />

                {/* 4. Subir archivo a esta carpeta */}
                <button
                  type="button"
                  onClick={() => {
                    const target = item.isFolder || item.type === "FOLDER" ? (item.target || item.path) : item.folder;
                    onOpenUploadDropbox?.(target);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#60A5FA] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Upload className="w-3.5 h-3.5 text-[#60A5FA]" />
                  <span>Subir archivo aquí…</span>
                </button>

                {/* 5. Crear carpeta aquí... */}
                <button
                  type="button"
                  onClick={() => {
                    const target = item.isFolder || item.type === "FOLDER" ? (item.target || item.path) : item.folder;
                    onCreateFolder?.(target);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#00C8FF] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <FolderPlus className="w-3.5 h-3.5 text-[#00C8FF]" />
                  <span>Crear carpeta aquí…</span>
                </button>

                <div className="h-px bg-[#26354A] my-1" />

                {/* 6. Renombrar archivo / carpeta */}
                <button
                  type="button"
                  onClick={() => {
                    onRename?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5 text-[#A78BFA]" />
                  <span>Renombrar…</span>
                </button>

                {/* 7. Duplicar archivo */}
                <button
                  type="button"
                  onClick={() => {
                    onDuplicate?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <CopyPlus className="w-3.5 h-3.5 text-[#818CF8]" />
                  <span>Duplicar…</span>
                </button>

                <div className="h-px bg-[#26354A] my-1" />

                {/* 8. Copiar nombre */}
                <button
                  type="button"
                  onClick={() => {
                    onCopyName?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span>Copiar nombre</span>
                </button>

                {/* 9. Copiar ruta de archivo */}
                <button
                  type="button"
                  onClick={() => {
                    onCopyPath?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Link className="w-3.5 h-3.5 text-[#38BDF8]" />
                  <span>Copiar ruta de archivo</span>
                </button>

                {/* 10. Copiar enlace de vista previa */}
                <button
                  type="button"
                  onClick={() => {
                    const preview = typeof window !== "undefined" ? `${window.location.origin}${getPreviewUrl()}` : getPreviewUrl();
                    navigator.clipboard.writeText(preview);
                    playCopyChime?.();
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#00B4FF]" />
                  <span>Copiar enlace de vista previa</span>
                </button>

                {/* 11. Copiar contenido extraído (si tiene) */}
                {item.contentSnippet && (
                  <button
                    type="button"
                    onClick={() => {
                      onCopyContent?.(item);
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                  >
                    <FileText className="w-3.5 h-3.5 text-[#CBD5E1]" />
                    <span>Copiar texto extraído</span>
                  </button>
                )}

                <div className="h-px bg-[#26354A] my-1" />

                {/* 12. Agregar / Quitar de Favoritos */}
                <button
                  type="button"
                  onClick={() => {
                    onToggleBookmark?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#FBBF24] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Star className={`w-3.5 h-3.5 ${isFav ? "fill-[#FBBF24] text-[#FBBF24]" : "text-[#FBBF24]"}`} />
                  <span>{isFav ? "Quitar de Favoritos" : "Agregar a Favoritos"}</span>
                </button>

                {/* 13. Eliminar archivo */}
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIds.has(item.id) && selectedIds.size > 1 && onDeleteSelected) {
                      onDeleteSelected();
                    } else {
                      onDelete(item);
                    }
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#EF4444]/20 text-[#EF4444] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#F87171]" />
                  <span>
                    {selectedIds.has(item.id) && selectedIds.size > 1
                      ? `Eliminar seleccionados (${selectedIds.size})`
                      : "Eliminar archivo"}
                  </span>
                </button>
              </>
            ) : (
              /* ======================================================== */
              /*                  MENÚ DEDICADO DE NOTION                 */
              /* ======================================================== */
              <>
                {/* 1. Vista previa directa desde Notion (1ra opción) */}
                {onOpenDetailModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onOpenDetailModal(item);
                      setContextMenu(null);
                    }}
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#38BDF8] font-medium text-[11px] flex items-center gap-2 cursor-pointer"
                  >
                    <Eye className="w-3.5 h-3.5 text-[#38BDF8]" />
                    <span>Vista previa directa desde Notion</span>
                  </button>
                )}

                {/* 2. Abrir en Notion (2da opción de respaldo) */}
                <button
                  type="button"
                  onClick={() => {
                    (onOpenExternal || onDoubleClick)(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#94A3B8] hover:text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <ExternalLink className="w-3.5 h-3.5 text-[#64748B]" />
                  <span>Abrir en Notion (respaldo) ↗</span>
                  <span className="ml-auto text-[9px] font-mono text-slate-400">Ctrl+Clic</span>
                </button>

                {/* 2.5 Grupo de WhatsApp detectado automáticamente */}
                {(() => {
                  const wppMatch = matchWhatsappActivity(item.name || "");
                  const primaryWpp = wppMatch.groups[0];
                  return (
                    <button
                      type="button"
                      onClick={() => {
                        openActivityWhatsapp(item.name || "", primaryWpp);
                        setContextMenu(null);
                      }}
                      title={
                        primaryWpp
                          ? `Abrir grupo WhatsApp: ${primaryWpp.name}`
                          : "Buscar grupo de esta actividad en WhatsApp Web automáticamente"
                      }
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#132C1E] text-[#86EFAC] font-medium text-[11px] flex items-center gap-2 cursor-pointer"
                    >
                      <WhatsAppIcon className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate">
                        {primaryWpp
                          ? `WhatsApp: ${primaryWpp.name}`
                          : "Buscar grupo en WhatsApp Web"}
                      </span>
                    </button>
                  );
                })()}

                {onActivityAction&&<div className="my-1 border-y border-slate-700 py-1">{([
                  ['handoff','◇ Reasignar actividad…'],['review','◇ Enviar a revisión final…'],['finish','✓ Finalizar actividad'],['schedule','▣ Editar fecha y horario…'],['menu','↪ Mover fecha / Duración…']
                ] as const).map(([mode,label])=><button key={mode} type="button" onClick={()=>{onActivityAction(item,mode,{x:contextMenu.x,y:contextMenu.y});setContextMenu(null);}} className="w-full rounded px-2.5 py-2 text-left text-[11px] text-cyan-200 hover:bg-slate-800">{label}</button>)}</div>}
                {/* 2. Cambiar estado (Submenú): fallback para consumidores sin acciones completas */}
                {!onActivityAction&&<div
                  className="relative"
                  onMouseEnter={() => setActiveSubmenu("status")}
                  onMouseLeave={() => setActiveSubmenu(null)}
                >
                  <button
                    type="button"
                    className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center justify-between cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <Clock className="w-3.5 h-3.5 text-[#F59E0B]" />
                      <span>Cambiar estado</span>
                    </div>
                    <ChevronRight className="w-3 h-3 text-[#64748B]" />
                  </button>

                  {activeSubmenu === "status" && (
                    <div className="absolute left-full top-0 ml-1 bg-[#0D1522] border border-[#00C8FF]/40 rounded-lg shadow-2xl p-1 w-48 z-50">
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateStatus?.(item, "REVISION");
                          setContextMenu(null);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5 text-[#38BDF8]" />
                        <span>Enviar a revisión…</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onUpdateStatus?.(item, "TERMINADO");
                          setContextMenu(null);
                        }}
                        className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                      >
                        <CheckCircle className="w-3.5 h-3.5 text-[#22C55E]" />
                        <span>T · Terminar…</span>
                      </button>
                    </div>
                  )}
                </div>}

                <div className="h-px bg-[#26354A] my-1" />

                {/* 3. Renombrar página… */}
                <button
                  type="button"
                  onClick={() => {
                    onRename?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Edit2 className="w-3.5 h-3.5 text-[#A78BFA]" />
                  <span>Renombrar página…</span>
                </button>

                {/* 4. Duplicar página… */}
                <button
                  type="button"
                  onClick={() => {
                    onDuplicate?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <CopyPlus className="w-3.5 h-3.5 text-[#818CF8]" />
                  <span>Duplicar en Notion…</span>
                </button>

                <div className="h-px bg-[#26354A] my-1" />

                {/* 5. Copiar enlace de Notion */}
                <button
                  type="button"
                  onClick={() => {
                    onCopyLink?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Link className="w-3.5 h-3.5 text-[#00B4FF]" />
                  <span>Copiar enlace de Notion</span>
                </button>

                {/* 6. Copiar nombre */}
                <button
                  type="button"
                  onClick={() => {
                    onCopyName?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Copy className="w-3.5 h-3.5 text-[#94A3B8]" />
                  <span>Copiar nombre</span>
                </button>

                {/* 7. Copiar dominio (si existe) */}
                {domain && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        onCopyDomain?.(domain);
                        setContextMenu(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5 text-[#34D399]" />
                      <span>Copiar dominio ({domain})</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onCopyDomainType?.(chatCode);
                        setContextMenu(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                    >
                      <FileCode className="w-3.5 h-3.5 text-[#22C55E]" />
                      <span>Copiar dominio y tipo</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onOpenDomain?.(domain);
                        setContextMenu(null);
                      }}
                      className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                    >
                      <Globe className="w-3.5 h-3.5 text-[#38BDF8]" />
                      <span>Ir al dominio web</span>
                    </button>
                  </>
                )}

                {/* 8. Copiar contenido */}
                <button
                  type="button"
                  onClick={() => {
                    onCopyContent?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#CBD5E1] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <FileText className="w-3.5 h-3.5 text-[#CBD5E1]" />
                  <span>Copiar contenido / notas</span>
                </button>

                <div className="h-px bg-[#26354A] my-1" />

                {/* 9. Agregar / Quitar de Favoritos */}
                <button
                  type="button"
                  onClick={() => {
                    onToggleBookmark?.(item);
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#1E2836] text-[#FBBF24] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Star className={`w-3.5 h-3.5 ${isFav ? "fill-[#FBBF24] text-[#FBBF24]" : "text-[#FBBF24]"}`} />
                  <span>{isFav ? "Quitar de Favoritos" : "Agregar a Favoritos"}</span>
                </button>

                {/* 10. Eliminar */}
                <button
                  type="button"
                  onClick={() => {
                    if (selectedIds.has(item.id) && selectedIds.size > 1 && onDeleteSelected) {
                      onDeleteSelected();
                    } else {
                      onDelete(item);
                    }
                    setContextMenu(null);
                  }}
                  className="w-full text-left px-2.5 py-1.5 rounded hover:bg-[#EF4444]/20 text-[#EF4444] text-[11px] flex items-center gap-2 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5 text-[#F87171]" />
                  <span>
                    {selectedIds.has(item.id) && selectedIds.size > 1
                      ? `Eliminar seleccionadas (${selectedIds.size})`
                      : "Eliminar página"}
                  </span>
                </button>
              </>
            );
          })()}
        </div>
      )}
      <NotionHoverPreview
        item={hoveredPreview?.item || null}
        anchorRect={hoveredPreview?.rect || null}
        isOpen={Boolean(hoveredPreview)}
        onMouseEnter={handlePopoverMouseEnter}
        onMouseLeave={handlePopoverMouseLeave}
      />
    </div>
  );
}
export const ResultsVirtualTable = React.memo(ResultsVirtualTableComponent);
