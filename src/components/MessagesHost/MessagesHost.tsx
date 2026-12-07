"use client";
import React, { useEffect, useState, useCallback } from 'react';
import { GeneralMessages } from './GeneralMessages';
import { NotionDebatesPanel } from '@/components/NotionDebatesPanel';
import { calendarTime } from '@/services/calendarPresentation';
import { readApiJson } from '@/lib/readApiJson';
import { MessageSquare, RefreshCw, Search } from 'lucide-react';

interface RecentDebateItem {
  pageId: string;
  pageTitle: string;
  pageUrl: string;
  lastAuthor: string;
  lastText: string;
  mentions: string[];
  updatedAt: string;
  commentCount: number;
}

function DebatesMessagesHost() {
  const [items, setItems] = useState<RecentDebateItem[]>([]);
  const [selectedId, setSelectedId] = useState(() => {
    if (typeof window === 'undefined') return '';
    const pid = new URLSearchParams(window.location.search).get('pageId') || '';
    return pid.replace(/-/g, '').toLowerCase();
  });
  const [filterText, setFilterText] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [currentUser, setCurrentUser] = useState('');

  const loadInbox = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    setError('');
    try {
      const data = await readApiJson(
        await fetch('/api/notion-comments?mode=inbox', { cache: 'no-store', signal })
      );
      if (signal?.aborted) return;
      const list: RecentDebateItem[] = Array.isArray(data.items) ? data.items : [];
      setItems(list);
      if (data.actor) setCurrentUser(String(data.actor));
      setSelectedId((prev) => prev || list[0]?.pageId || '');
    } catch (e) {
      if (!signal?.aborted) {
        setError(e instanceof Error ? e.message : 'No se pudieron cargar los debates.');
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    void loadInbox(controller.signal);
    const timer = setInterval(() => {
      if (!document.hidden) void loadInbox();
    }, 45000);
    return () => {
      controller.abort();
      clearInterval(timer);
    };
  }, [loadInbox]);

  const visibleItems = items.filter((it) => {
    const q = filterText.trim().toLowerCase();
    if (!q) return true;
    return (
      it.pageTitle.toLowerCase().includes(q) ||
      it.lastText.toLowerCase().includes(q) ||
      it.lastAuthor.toLowerCase().includes(q)
    );
  });

  const selectedItem = items.find((it) => it.pageId === selectedId);

  return (
    <div className="flex h-full min-w-0 flex-col md:flex-row bg-[#080B0F] text-slate-200">
      <aside className="w-full md:w-80 shrink-0 max-h-56 md:max-h-none flex flex-col border-r border-slate-800 bg-[#0B1018]">
        <div className="p-3 border-b border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold text-cyan-200 flex items-center gap-1.5">
              <MessageSquare className="w-4 h-4 text-cyan-400" />
              <span>Debates por página · Notion</span>
            </h2>
            <button
              type="button"
              onClick={() => void loadInbox()}
              disabled={loading}
              className="rounded border border-slate-700 bg-slate-900 p-1 text-slate-300 hover:border-cyan-500 hover:text-cyan-200 cursor-pointer"
              title="Actualizar debates"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
          </div>
          <div className="flex items-center gap-1.5 rounded border border-slate-800 bg-slate-950 px-2 py-1">
            <Search className="w-3.5 h-3.5 text-slate-500 shrink-0" />
            <input
              type="text"
              value={filterText}
              onChange={(e) => setFilterText(e.target.value)}
              placeholder="Filtrar debates por página o persona…"
              className="w-full bg-transparent text-xs text-slate-200 placeholder-slate-500 focus:outline-none"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1.5 scrollbar-thin">
          {error && (
            <p role="alert" className="rounded border border-rose-800 bg-rose-950/40 p-2 text-xs text-rose-200">
              {error}
            </p>
          )}
          {!loading && visibleItems.length === 0 && (
            <div className="p-3 text-xs text-slate-400 leading-relaxed space-y-1.5">
              <p>Aún no hay debates recientes registrados aquí.</p>
              <p className="text-slate-500">
                Abre cualquier página en ANFETA (desplegando la fila, en Detalles o en el Calendario) y escribe en <strong>💬 Debates de Notion</strong> usando <span className="font-mono text-cyan-400">@nombre</span>.
              </p>
            </div>
          )}
          {visibleItems.map((it) => {
            const active = selectedId === it.pageId;
            return (
              <button
                key={it.pageId}
                type="button"
                onClick={() => setSelectedId(it.pageId)}
                className={`block w-full text-left rounded-lg border p-2.5 transition-colors cursor-pointer ${
                  active
                    ? 'border-cyan-500/80 bg-cyan-950/35'
                    : 'border-slate-800/80 bg-[#0F1622] hover:border-slate-700 hover:bg-[#131D2D]'
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-1">
                  <span className="text-xs font-semibold text-slate-100 truncate">
                    {it.pageTitle}
                  </span>
                  <span className="shrink-0 rounded-full bg-cyan-950 border border-cyan-800/70 px-1.5 py-0.2 text-[10px] font-mono text-cyan-300">
                    {it.commentCount}
                  </span>
                </div>
                <p className="text-[11px] text-slate-400 line-clamp-2">
                  <span className="text-cyan-300 font-medium">{it.lastAuthor}:</span> {it.lastText}
                </p>
                {it.mentions.length > 0 && (
                  <div className="mt-1 flex flex-wrap gap-1">
                    {it.mentions.slice(0, 4).map((m) => (
                      <span
                        key={m}
                        className="rounded bg-cyan-950/70 border border-cyan-800/50 px-1 text-[9.5px] text-cyan-300"
                      >
                        @{m}
                      </span>
                    ))}
                  </div>
                )}
              </button>
            );
          })}
        </div>
      </aside>

      <section className="flex-1 min-h-0 min-w-0 flex flex-col">
        {!selectedId ? (
          <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-slate-400 gap-2">
            <MessageSquare className="w-8 h-8 text-cyan-500/50" />
            <p className="text-sm font-medium text-slate-300">Selecciona un debate para ver los comentarios y responder</p>
            <p className="text-xs text-slate-500 max-w-md">
              Todo lo que respondas aquí se guarda directo en <strong>Debates de Notion</strong> de esa página y avisa automáticamente a quien menciones con <span className="font-mono text-cyan-400">@nombre</span>.
            </p>
          </div>
        ) : (
          <NotionDebatesPanel
            key={selectedId}
            pageId={selectedId}
            pageTitle={selectedItem?.pageTitle || `Página ${selectedId.slice(0, 8)}`}
            pageUrl={selectedItem?.pageUrl || `https://www.notion.so/${selectedId}`}
            currentUser={currentUser}
            compact={false}
            defaultOpen={true}
          />
        )}
      </section>
    </div>
  );
}

function ReviewMessagesHost() {
  const [user,setUser]=useState(''),[items,setItems]=useState<any[]>([]),[selected,setSelected]=useState(''),[entries,setEntries]=useState<any[]>([]),[text,setText]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false),[revision,setRevision]=useState(0);
  const [sourceActivity, setSourceActivity] = useState<any>(null);
  const [threadUrl, setThreadUrl] = useState<string>('');
  useEffect(()=>{const read=()=>{try{setUser(JSON.parse(localStorage.getItem('anfeta_settings') || '{}').currentUser || 'nneft');}catch{setUser('nneft');}};read();window.addEventListener('anfeta_settings_changed',read);return()=>window.removeEventListener('anfeta_settings_changed',read);},[]);
  useEffect(()=>{if(!user)return;const controller=new AbortController();let loading=false;const load=async()=>{if(loading||document.hidden)return;loading=true;try{const res=await fetch('/api/data?type=review-notifications&person='+encodeURIComponent(user),{cache:'no-store',signal:controller.signal});const data=await res.json();if(!res.ok)throw new Error(data.error);setItems(data.items || []);}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'No se pudieron cargar los hilos');}finally{loading=false;}};void load();const timer=setInterval(load,60000);return()=>{controller.abort();clearInterval(timer);};},[user]);
  useEffect(()=>{if(!selected)return;const controller=new AbortController();let loading=false;const load=async()=>{if(loading||document.hidden)return;loading=true;try{const res=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},signal:controller.signal,body:JSON.stringify({action:'get-review-thread',payload:{pageId:selected,currentUser:user}})});const data=await res.json();if(!res.ok)throw new Error(data.error);setEntries(data.entries || []);setSourceActivity(data.sourceActivity || null);setThreadUrl(data.url || '');}catch(e){if(!controller.signal.aborted)setError(e instanceof Error?e.message:'No se pudo cargar el hilo');}finally{loading=false;}};setEntries([]);setSourceActivity(null);setThreadUrl('');setError('');void load();const timer=setInterval(load,60000);return()=>{controller.abort();clearInterval(timer);};},[selected,user,revision]);
  const send=async(e:React.FormEvent)=>{e.preventDefault();if(busy||!text.trim())return;setBusy(true);setError('');try{const res=await fetch('/api/data',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'reply-review-thread',payload:{pageId:selected,currentUser:user,text}})});const data=await res.json();if(!res.ok||!data.success)throw new Error(data.error);setText('');setRevision(value=>value+1);}catch(e){setError(e instanceof Error?e.message:'No se pudo guardar');}finally{setBusy(false);}};
  return <div className="flex h-full min-w-0 flex-col md:flex-row bg-[#080B0F] text-slate-200"><aside className="w-full md:w-72 shrink-0 max-h-48 md:max-h-none overflow-auto border-r border-slate-800 p-3"><h2 className="text-sm font-semibold mb-3">Hilos de revisión · Notion</h2>{!items.length&&!error&&<p className="text-xs text-slate-400">Sin avisos de revisión para tu cuenta.</p>}{items.map(item=><button key={item.id} onClick={()=>setSelected(item.id)} className={"block w-full text-left text-xs rounded border p-3 mb-2 "+(selected===item.id?'border-cyan-700 bg-slate-800':'border-slate-800')}>{item.title}</button>)}</aside><section className="flex flex-1 min-h-0 min-w-0 flex-col p-4">{error&&<p role="alert" className="rounded border border-rose-800 p-3 text-sm text-rose-300">{error}</p>}{!selected?<p className="text-sm text-slate-400">Selecciona un hilo para consultar su historial y responder.</p>:<><div className="flex-1 overflow-auto space-y-3 py-3">{sourceActivity?.PageUrl&&<div className="flex items-center justify-between gap-2 p-2.5 mb-2 rounded bg-cyan-950/40 border border-cyan-800 text-xs"><div className="flex items-center gap-1.5 overflow-hidden"><span className="font-semibold text-cyan-300 shrink-0">Actividad original:</span><span className="truncate text-slate-200">{sourceActivity.Title || 'Sin título'}</span></div><div className="flex items-center gap-2 shrink-0"><a href={sourceActivity.PageUrl} target="_blank" rel="noopener noreferrer" className="px-2 py-0.5 rounded bg-sky-900 hover:bg-sky-800 text-sky-200 font-medium">🔗 Abrir en Notion</a>{threadUrl&&<a href={threadUrl} target="_blank" rel="noopener noreferrer" className="text-slate-400 hover:text-slate-200 underline text-[11px]">Ver aviso</a>}</div></div>}{entries.map((entry,index)=><article key={entry.id || index} className="rounded border border-slate-800 p-3"><p className="text-xs text-cyan-300">{entry.AuthorName} → {entry.RecipientName} · {calendarTime(entry.CreatedAt)}</p><p className="text-sm whitespace-pre-wrap mt-2">{entry.Text}</p></article>)}</div><form onSubmit={send} className="flex gap-2"><input aria-label="Respuesta al hilo" disabled={busy} maxLength={1800} value={text} onChange={e=>setText(e.target.value)} placeholder="Escribe una respuesta…" className="min-w-0 flex-1 rounded bg-slate-800 p-3 text-sm"/><button disabled={busy||!text.trim()} className="rounded bg-cyan-800 px-4 disabled:opacity-40">{busy?'Guardando…':'Responder'}</button></form></>}</section></div>;
}

export function MessagesHost() {
  const [tab, setTab] = useState<'debates' | 'review' | 'general'>(() => {
    if (typeof window === 'undefined') return 'debates';
    const params = new URLSearchParams(window.location.search);
    if (params.get('tab') === 'debates' || params.has('pageId')) return 'debates';
    if (params.has('thread')) return 'general';
    return 'debates';
  });
  return (
    <div className="flex flex-col h-full min-h-0">
      <nav className="flex gap-2 p-2 bg-slate-950 border-b border-slate-800 text-sm text-slate-200">
        {(['debates', 'general', 'review'] as const).map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTab(t)}
            className={
              'rounded px-3 py-2 cursor-pointer transition-colors ' +
              (tab === t ? 'bg-sky-900 text-white font-semibold' : 'bg-slate-900 text-slate-300 hover:bg-slate-800')
            }
          >
            {t === 'debates' ? '💬 Debates Notion' : t === 'general' ? 'Conversaciones' : 'Revisiones'}
          </button>
        ))}
      </nav>
      <div className="flex-1 min-h-0">
        {tab === 'debates' ? (
          <DebatesMessagesHost />
        ) : tab === 'review' ? (
          <ReviewMessagesHost />
        ) : (
          <GeneralMessages />
        )}
      </div>
    </div>
  );
}
