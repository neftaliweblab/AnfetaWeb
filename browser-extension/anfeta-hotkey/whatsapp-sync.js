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

  // Wait for WhatsApp Web to load
  const checkInterval = setInterval(() => {
    if (document.querySelector("#pane-side, #app")) {
      injectWidget();
      clearInterval(checkInterval);
    }
  }, 1500);
})();
