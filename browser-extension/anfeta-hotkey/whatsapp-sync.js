// Content script for https://web.whatsapp.com/*
// Reads project groups locally (read-only, zero risk) and syncs to ANFETA Web directory

(function () {
  const SCRIPT_ID = "anfeta-whatsapp-sync-widget";
  if (document.getElementById(SCRIPT_ID)) return;

  function createNotification(msg, isSuccess = true) {
    const existing = document.getElementById("anfeta-toast");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.id = "anfeta-toast";
    toast.style.cssText = `
      position: fixed;
      top: 24px;
      right: 24px;
      z-index: 999999;
      background: ${isSuccess ? "#0F281E" : "#2E1114"};
      color: ${isSuccess ? "#4ADE80" : "#FCA5A5"};
      border: 1px solid ${isSuccess ? "#22C55E" : "#EF4444"};
      padding: 12px 18px;
      border-radius: 10px;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 13px;
      font-weight: 600;
      box-shadow: 0 10px 30px rgba(0,0,0,0.5);
      display: flex;
      align-items: center;
      gap: 10px;
      animation: anfetaFadeIn 0.2s ease-out;
    `;
    toast.innerHTML = `<span>${msg}</span>`;
    document.body.appendChild(toast);
    setTimeout(() => {
      toast.style.opacity = "0";
      toast.style.transition = "opacity 0.3s";
      setTimeout(() => toast.remove(), 300);
    }, 4000);
  }

  async function getTargetAnfetaUrl() {
    try {
      if (typeof chrome !== "undefined" && chrome.storage && chrome.storage.local) {
        const { customAppUrl } = await chrome.storage.local.get("customAppUrl");
        if (customAppUrl && typeof customAppUrl === "string" && customAppUrl.trim()) {
          return customAppUrl.trim().replace(/\/+$/, "") + "/";
        }
      }
    } catch {}
    // Default to production ANFETA Web origin (Render)
    return "https://anfeta-web.onrender.com/";
  }

  async function extractGroupsFromIndexedDB() {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open("model-storage");
        req.onerror = () => resolve([]);
        req.onsuccess = async () => {
          const db = req.result;
          if (!db.objectStoreNames.contains("chat")) {
            resolve([]);
            return;
          }

          const metadataMap = new Map();
          const messageLinksMap = new Map();

          const findInviteLink = (val) => {
            if (!val) return undefined;
            try {
              const text = typeof val === "object" ? JSON.stringify(val) : String(val);
              const match = text.match(/https:\/\/chat\.whatsapp\.com\/[a-zA-Z0-9_-]+/i);
              return match ? match[0] : undefined;
            } catch {
              return undefined;
            }
          };

          // 1. Scan message store for invite links shared in chats
          if (db.objectStoreNames.contains("message")) {
            try {
              const msgTx = db.transaction("message", "readonly");
              const msgStore = msgTx.objectStore("message");
              const msgReq = msgStore.getAll();
              await new Promise((res) => {
                msgReq.onsuccess = () => {
                  for (const m of msgReq.result || []) {
                    const rawRemote = m.id?.remote || m.chatId || m.to || m.from;
                    const remote = String(rawRemote?._serialized || (typeof rawRemote === "string" ? rawRemote : "")).trim();
                    if (!remote.includes("@g.us")) continue;
                    const link = findInviteLink(m.body) || findInviteLink(m.caption) || findInviteLink(m.text) || findInviteLink(m.quotedMsg);
                    if (link && !messageLinksMap.has(remote)) {
                      messageLinksMap.set(remote, link);
                    }
                  }
                  res();
                };
                msgReq.onerror = () => res();
              });
            } catch {}
          }

          // 2. Read group-metadata store
          if (db.objectStoreNames.contains("group-metadata")) {
            try {
              const metaTx = db.transaction("group-metadata", "readonly");
              const metaStore = metaTx.objectStore("group-metadata");
              const metaReq = metaStore.getAll();
              await new Promise((res) => {
                metaReq.onsuccess = () => {
                  for (const m of metaReq.result || []) {
                    if (m && m.id) {
                      const mid = String(m.id?._serialized || (typeof m.id === "string" ? m.id : "")).trim();
                      if (mid) metadataMap.set(mid, m);
                    }
                  }
                  res();
                };
                metaReq.onerror = () => res();
              });
            } catch {}
          }

          // 3. Read chats and resolve invite links (including group-metadata fallback)
          try {
            const tx = db.transaction("chat", "readonly");
            const store = tx.objectStore("chat");
            const allReq = store.getAll();
            allReq.onerror = () => resolve([]);
            allReq.onsuccess = () => {
              const rows = allReq.result || [];
              const groups = [];
              const seenIds = new Set();

              const resolveInviteUrl = (id, rawId, c, meta) => {
                let inviteUrl = undefined;
                const rawCode = meta?.inviteCode || meta?.groupMetadata?.inviteCode || meta?.invite || c?.inviteCode;
                if (rawCode && typeof rawCode === "string") {
                  inviteUrl = "https://chat.whatsapp.com/" + rawCode.replace(/^https:\/\/chat\.whatsapp\.com\//i, "");
                }
                if (!inviteUrl) {
                  inviteUrl = findInviteLink(meta?.desc) || findInviteLink(meta?.description) || findInviteLink(c?.desc);
                }
                if (!inviteUrl) {
                  inviteUrl = messageLinksMap.get(id) || messageLinksMap.get(rawId?._serialized);
                }
                if (!inviteUrl && meta) {
                  inviteUrl = findInviteLink(meta);
                }
                return inviteUrl;
              };

              for (const c of rows) {
                const rawId = c.id;
                const id = String(rawId?._serialized || (typeof rawId === "string" ? rawId : "")).trim();
                const isGroup = c.isGroup === true || id.endsWith("@g.us") || id.includes("@g.us");
                if (!isGroup) continue;

                const bareId = id.replace(/@g\.us$/i, "");
                const meta =
                  metadataMap.get(id) ||
                  metadataMap.get(rawId?._serialized) ||
                  metadataMap.get(rawId?.user) ||
                  metadataMap.get(bareId);

                const name = String(
                  c.formattedTitle ||
                  c.name ||
                  c.subject ||
                  c.contact?.name ||
                  c.contact?.formattedName ||
                  meta?.subject ||
                  meta?.name ||
                  ""
                ).trim();
                if (!name) continue;

                const finalId = id || `group_${Math.random().toString(36).slice(2, 8)}@g.us`;
                if (seenIds.has(finalId)) continue;
                seenIds.add(finalId);

                groups.push({
                  id: finalId,
                  name: name,
                  inviteUrl: resolveInviteUrl(id, rawId, c, meta),
                  participantsCount: Array.isArray(meta?.participants) ? meta.participants.length : undefined,
                  unreadCount: typeof c.unreadCount === "number" ? c.unreadCount : 0,
                  lastSynced: new Date().toISOString(),
                });
              }

              // 4. Include groups present in group-metadata that were not yet hydrated in chat
              for (const [mid, meta] of metadataMap.entries()) {
                if (!mid || !mid.includes("@g.us") || seenIds.has(mid)) continue;
                const name = String(meta?.subject || meta?.name || "").trim();
                if (!name) continue;
                seenIds.add(mid);
                groups.push({
                  id: mid,
                  name: name,
                  inviteUrl: resolveInviteUrl(mid, meta?.id, null, meta),
                  participantsCount: Array.isArray(meta?.participants) ? meta.participants.length : undefined,
                  unreadCount: 0,
                  lastSynced: new Date().toISOString(),
                });
              }

              resolve(groups);
            };
          } catch {
            resolve([]);
          }
        };
      } catch {
        resolve([]);
      }
    });
  }

  function extractGroupsFromDOM() {
    const list = [];
    const elements = document.querySelectorAll('#pane-side div[role="listitem"], #pane-side div[data-testid="cell-frame-container"]');
    elements.forEach((el) => {
      const titleEl = el.querySelector('span[title], [data-testid="cell-frame-title"]');
      if (titleEl) {
        const name = titleEl.getAttribute("title") || titleEl.textContent || "";
        if (name && name.length >= 2) {
          list.push({
            id: `dom_${name.toLowerCase().replace(/\s+/g, "_")}`,
            name: name.trim(),
          });
        }
      }
    });
    return list;
  }

  async function syncGroups() {
    const btn = document.getElementById(SCRIPT_ID);
    if (btn) btn.textContent = "⏳ Sincronizando…";

    try {
      let groups = await extractGroupsFromIndexedDB();
      if (!groups.length) {
        groups = extractGroupsFromDOM();
      }

      if (!groups.length) {
        createNotification("⚠️ No se detectaron grupos en WhatsApp Web. Asegúrate de tener los chats cargados.", false);
        if (btn) btn.textContent = "⚡ Sincronizar con ANFETA";
        return;
      }

      const targetUrl = await getTargetAnfetaUrl();

      // Delegate network request to background service worker to completely bypass page CSP
      if (typeof chrome !== "undefined" && chrome.runtime && chrome.runtime.sendMessage) {
        chrome.runtime.sendMessage(
          { action: "SYNC_WHATSAPP_GROUPS", groups, targetUrl },
          (resp) => {
            if (resp && resp.ok) {
              const d = resp.data;
              const count = d?.count || groups.length;
              const parts = [];
              if (d?.addedCount > 0) parts.push(`${d.addedCount} nuevos`);
              if (d?.updatedCount > 0) parts.push(`${d.updatedCount} actualizados`);
              if (d?.unchangedCount > 0) parts.push(`${d.unchangedCount} sin cambios`);
              const detail = parts.length > 0 ? ` (${parts.join(", ")})` : "";
              createNotification(`✅ ¡${count} grupos sincronizados en ANFETA!${detail}`);
              if (btn) btn.textContent = "✓ Sincronizado";
              setTimeout(() => { if (btn) btn.textContent = "⚡ Sincronizar con ANFETA"; }, 3000);
            } else {
              // Copy to clipboard fallback if direct sync failed and show exact error
              let copied = false;
              try {
                navigator.clipboard.writeText(JSON.stringify({ groups, total: groups.length }, null, 2));
                copied = true;
              } catch {}
              const reason = resp?.error || "No se pudo conectar con ANFETA.";
              createNotification(
                copied
                  ? `⚠️ ${reason} (${groups.length} grupos copiados al portapapeles para pegar en ANFETA).`
                  : `❌ ${reason}`,
                false
              );
              if (btn) btn.textContent = "⚡ Reintentar sincronizar";
            }
          }
        );
        return;
      }

      // If chrome.runtime is not available (e.g. running in browser console directly), copy to clipboard
      try {
        navigator.clipboard.writeText(JSON.stringify({ groups, total: groups.length }, null, 2));
        createNotification(`📋 ${groups.length} grupos copiados al portapapeles. Pégalos en ANFETA.`);
        if (btn) btn.textContent = "✓ Copiado";
      } catch {
        createNotification("No se pudo copiar automáticamente.", false);
      }
    } catch (err) {
      console.error("[ANFETA Sync]", err);
      createNotification("❌ Error de sincronización.", false);
      if (btn) btn.textContent = "⚡ Reintentar";
    }
  }

  // Inject Floating Sync Pill
  function injectWidget() {
    if (document.getElementById(SCRIPT_ID)) return;

    const btn = document.createElement("button");
    btn.id = SCRIPT_ID;
    btn.textContent = "⚡ Sincronizar con ANFETA";
    btn.title = "Sincroniza tus grupos de proyectos con el directorio de ANFETA (100% seguro, sin bots)";
    btn.style.cssText = `
      position: fixed;
      bottom: 20px;
      left: 20px;
      z-index: 99999;
      background: #0B131E;
      color: #38BDF8;
      border: 1px solid #0284C7;
      padding: 8px 14px;
      border-radius: 20px;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 11.5px;
      font-weight: 700;
      cursor: pointer;
      box-shadow: 0 4px 14px rgba(2, 132, 199, 0.35);
      transition: all 0.2s ease;
      display: flex;
      align-items: center;
      gap: 6px;
    `;

    btn.addEventListener("mouseenter", () => {
      btn.style.background = "#0284C7";
      btn.style.color = "#FFFFFF";
      btn.style.transform = "translateY(-1px)";
    });

    btn.addEventListener("mouseleave", () => {
      btn.style.background = "#0B131E";
      btn.style.color = "#38BDF8";
      btn.style.transform = "translateY(0)";
    });

    btn.addEventListener("click", syncGroups);

    document.body.appendChild(btn);
  }

  // Strictly read-only sidebar search helper (NEVER touches #main composer or sends messages)
  function findSidebarSearchInput() {
    const side = document.querySelector("#side");
    if (!side) return null;
    return (
      side.querySelector('[data-testid="chat-list-search"]') ||
      side.querySelector('div[contenteditable="true"][data-tab="3"]') ||
      side.querySelector('div[role="textbox"][contenteditable="true"]') ||
      side.querySelector('input[type="text"], input[type="search"]')
    );
  }

  function applyQueryToSidebarInput(input, query) {
    // Clear previous search if WhatsApp shows a cancel/clear button inside #side
    const side = document.querySelector("#side");
    const clearBtn = side?.querySelector(
      'button[aria-label*="Cancelar"], button[aria-label*="Cancel"], button[aria-label*="Limpiar"], button[aria-label*="Clear"], span[data-icon="x-alt"]'
    );
    if (clearBtn) {
      const clickable = clearBtn.closest("button") || clearBtn;
      if (clickable instanceof HTMLElement) clickable.click();
    }

    input.focus();

    if (input instanceof HTMLInputElement || input instanceof HTMLTextAreaElement) {
      input.select();
      input.value = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }

    // Lexical / contenteditable search box used by WhatsApp Web
    try {
      const sel = window.getSelection();
      const range = document.createRange();
      range.selectNodeContents(input);
      if (sel) {
        sel.removeAllRanges();
        sel.addRange(range);
      }
      document.execCommand("delete", false);
      const inserted = document.execCommand("insertText", false, query);
      if (!inserted) {
        input.textContent = query;
        input.dispatchEvent(new InputEvent("input", { bubbles: true, data: query, inputType: "insertText" }));
      }
      return true;
    } catch {
      input.textContent = query;
      input.dispatchEvent(new Event("input", { bubbles: true }));
      return true;
    }
  }

  function normalizeCompareText(value) {
    return String(value || "")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/\s+/g, " ")
      .trim()
      .toLowerCase();
  }

  function clickBestMatchingSidebarChat(query, fullGroupName) {
    const targetFull = normalizeCompareText(fullGroupName || query);
    const targetQuery = normalizeCompareText(query);
    if (!targetQuery) return false;

    const rows = Array.from(
      document.querySelectorAll('#pane-side div[role="listitem"], #pane-side div[data-testid="cell-frame-container"]')
    );
    if (rows.length === 0) return false;

    let exactMatch = null;
    const partialMatches = [];

    for (const row of rows) {
      const titleEl = row.querySelector('span[title], [data-testid="cell-frame-title"] span[title], [data-testid="cell-frame-title"]');
      const rawTitle = (titleEl?.getAttribute("title") || titleEl?.textContent || "").trim();
      if (!rawTitle) continue;
      const normTitle = normalizeCompareText(rawTitle);

      if (normTitle === targetFull || normTitle === targetQuery) {
        exactMatch = { row, title: rawTitle };
        break;
      }
      if (
        (targetFull.length >= 6 && (normTitle.includes(targetFull) || targetFull.includes(normTitle))) ||
        (targetQuery.length >= 4 && normTitle.includes(targetQuery))
      ) {
        partialMatches.push({ row, title: rawTitle });
      }
    }

    const chosen = exactMatch || (partialMatches.length === 1 ? partialMatches[0] : null);
    if (!chosen) return false;

    const clickTarget =
      chosen.row.querySelector('[data-testid="cell-frame-container"], [role="gridcell"], [tabindex="-1"]') ||
      chosen.row;

    try {
      clickTarget.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, cancelable: true, view: window }));
      clickTarget.dispatchEvent(new MouseEvent("mouseup", { bubbles: true, cancelable: true, view: window }));
      clickTarget.click();
      createNotification(`✅ Grupo abierto: "${chosen.title}"`);
      return true;
    } catch {
      return false;
    }
  }

  function runSidebarSearch(rawQuery, rawGroupName) {
    const query = String(rawQuery || "").trim();
    const groupName = String(rawGroupName || rawQuery || "").trim();
    if (!query) return;

    let attempts = 0;
    const maxAttempts = 40; // Up to ~16s while WhatsApp Web finishes booting
    const trySearch = () => {
      attempts++;
      const input = findSidebarSearchInput();
      if (input) {
        // Tiny delay so Lexical finishes mounting handlers
        setTimeout(() => {
          applyQueryToSidebarInput(input, query);
          createNotification(`🔍 Buscando "${query}" en WhatsApp Web…`);

          // Poll briefly for sidebar search results and auto-open exact match (read-only)
          let matchAttempts = 0;
          const tryOpenMatch = () => {
            matchAttempts++;
            if (clickBestMatchingSidebarChat(query, groupName)) return;
            if (matchAttempts < 10) {
              setTimeout(tryOpenMatch, 350);
            }
          };
          setTimeout(tryOpenMatch, 450);
        }, 120);
        return;
      }
      if (attempts < maxAttempts) {
        setTimeout(trySearch, 400);
      } else {
        createNotification(`⚠️ No se encontró el buscador de chats. Pega "${query}" con Ctrl+V.`, false);
      }
    };
    trySearch();
  }

  // Passive, zero-risk invite link detector: when the user opens a group's
  // "Enlace de invitación" drawer in WhatsApp Web, offer a 1-click button to save it to ANFETA.
  const seenCapturedLinks = new Set();
  const INVITE_URL_RE = /https:\/\/chat\.whatsapp\.com\/([A-Za-z0-9_-]{15,})/;

  function getActiveOpenChatTitle() {
    const headerTitle =
      document.querySelector('#main header span[title]') ||
      document.querySelector('#main header [data-testid="conversation-info-header-chat-title"]');
    return (headerTitle?.getAttribute("title") || headerTitle?.textContent || "").trim();
  }

  function showPassiveLinkCaptureBanner(groupName, inviteUrl) {
    const existing = document.getElementById("anfeta-capture-link-banner");
    if (existing) existing.remove();

    const box = document.createElement("div");
    box.id = "anfeta-capture-link-banner";
    box.style.cssText = `
      position: fixed;
      top: 76px;
      right: 24px;
      z-index: 999998;
      background: #0B1622;
      color: #E2E8F0;
      border: 1px solid #25D366;
      padding: 12px 14px;
      border-radius: 12px;
      font-family: system-ui, -apple-system, sans-serif;
      font-size: 12px;
      box-shadow: 0 12px 30px rgba(0,0,0,0.55);
      max-width: 340px;
    `;

    const titleRow = document.createElement("div");
    titleRow.style.cssText = "display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;";
    const titleB = document.createElement("b");
    titleB.style.color = "#4ADE80";
    titleB.textContent = "🔗 Enlace de grupo detectado";
    const closeBtn = document.createElement("button");
    closeBtn.textContent = "✕";
    closeBtn.style.cssText = "background:transparent;border:none;color:#94A3B8;cursor:pointer;font-size:14px;";
    closeBtn.onclick = () => box.remove();
    titleRow.appendChild(titleB);
    titleRow.appendChild(closeBtn);

    const desc = document.createElement("div");
    desc.style.cssText = "color:#CBD5E1;margin-bottom:10px;line-height:1.35;word-break:break-word;";
    desc.textContent = groupName ? `${groupName} → ${inviteUrl}` : inviteUrl;

    const saveBtn = document.createElement("button");
    saveBtn.textContent = "Guardar enlace en ANFETA";
    saveBtn.style.cssText =
      "width:100%;padding:7px 10px;border:none;border-radius:8px;background:#25D366;color:#082012;font-weight:700;font-size:12px;cursor:pointer;";

    saveBtn.onclick = async () => {
      saveBtn.disabled = true;
      saveBtn.textContent = "⏳ Guardando…";
      try {
        const allGroups = await extractGroupsFromIndexedDB();
        const normTarget = normalizeCompareText(groupName);
        const matched = allGroups.find((g) => normalizeCompareText(g.name) === normTarget);
        const payloadGroup = matched
          ? { ...matched, inviteUrl, lastSynced: new Date().toISOString() }
          : {
              id: `manual_${Date.now()}`,
              name: groupName || "Grupo WhatsApp",
              inviteUrl,
              lastSynced: new Date().toISOString(),
            };

        const targetUrl = await getTargetAnfetaUrl();
        if (typeof chrome !== "undefined" && chrome.runtime?.sendMessage) {
          chrome.runtime.sendMessage(
            { action: "SYNC_WHATSAPP_GROUPS", groups: [payloadGroup], targetUrl },
            (resp) => {
              if (resp && resp.ok) {
                createNotification(`✅ Enlace guardado en ANFETA para "${payloadGroup.name}"`);
                box.remove();
              } else {
                try { navigator.clipboard.writeText(inviteUrl); } catch {}
                createNotification(`⚠️ ${resp?.error || "No se pudo guardar en ANFETA"} (enlace copiado).`, false);
                saveBtn.disabled = false;
                saveBtn.textContent = "Reintentar guardar";
              }
            }
          );
        }
      } catch {
        createNotification("❌ Error al guardar el enlace en ANFETA.", false);
        saveBtn.disabled = false;
        saveBtn.textContent = "Reintentar guardar";
      }
    };

    box.appendChild(titleRow);
    box.appendChild(desc);
    box.appendChild(saveBtn);
    document.body.appendChild(box);
  }

  let passiveScanTimer = null;
  function scanForGroupInviteDrawerLink() {
    const mainEl = document.querySelector("#main");
    const sideEl = document.querySelector("#side");
    const candidates = document.querySelectorAll('a[href^="https://chat.whatsapp.com/"], span, div');
    for (const el of candidates) {
      if (mainEl && mainEl.contains(el)) continue;
      if (sideEl && sideEl.contains(el)) continue;
      if (el.id === "anfeta-capture-link-banner" || el.closest("#anfeta-capture-link-banner")) continue;
      const href = el.getAttribute && el.getAttribute("href");
      const text = href || (el.childElementCount === 0 ? el.textContent : "");
      if (!text || text.length > 200) continue;
      const match = text.match(INVITE_URL_RE);
      if (!match) continue;
      const inviteUrl = `https://chat.whatsapp.com/${match[1]}`;
      if (seenCapturedLinks.has(inviteUrl)) return;
      const groupName = getActiveOpenChatTitle();
      if (!groupName) return;
      seenCapturedLinks.add(inviteUrl);
      showPassiveLinkCaptureBanner(groupName, inviteUrl);
      return;
    }
  }

  function startPassiveInviteLinkObserver() {
    if (window.__anfetaInviteObserverStarted) return;
    window.__anfetaInviteObserverStarted = true;
    const observer = new MutationObserver(() => {
      if (passiveScanTimer) return;
      passiveScanTimer = setTimeout(() => {
        passiveScanTimer = null;
        scanForGroupInviteDrawerLink();
      }, 600);
    });
    const root = document.querySelector("#app") || document.body;
    if (root) observer.observe(root, { childList: true, subtree: true });
  }

  // Listen for direct search commands from the ANFETA extension service worker
  if (typeof chrome !== "undefined" && chrome.runtime?.onMessage?.addListener) {
    chrome.runtime.onMessage.addListener((message, _sender, sendResponse) => {
      if (message?.action === "WHATSAPP_SEARCH_GROUP") {
        runSidebarSearch(message.query, message.groupName);
        sendResponse({ ok: true });
        return false;
      }
    });
  }

  // Check if opened with ?anfeta_search=... from ANFETA Web
  let pendingInitialSearch = null;
  let pendingInitialGroupName = null;
  try {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("anfeta_search");
    const gn = params.get("anfeta_group");
    if (q && q.trim()) {
      pendingInitialSearch = q.trim();
      pendingInitialGroupName = gn ? gn.trim() : q.trim();
      params.delete("anfeta_search");
      params.delete("anfeta_group");
      const cleanSearch = params.toString();
      const cleanUrl = window.location.pathname + (cleanSearch ? "?" + cleanSearch : "") + window.location.hash;
      window.history.replaceState({}, "", cleanUrl);
    }
  } catch {}

  // Wait for WhatsApp Web to load
  const checkInterval = setInterval(() => {
    if (document.querySelector("#pane-side, #app")) {
      injectWidget();
      startPassiveInviteLinkObserver();
      if (pendingInitialSearch) {
        const q = pendingInitialSearch;
        const gn = pendingInitialGroupName;
        pendingInitialSearch = null;
        pendingInitialGroupName = null;
        runSidebarSearch(q, gn);
      }
      clearInterval(checkInterval);
    }
  }, 1000);
})();
