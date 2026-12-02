const DEFAULT_URL = 'https://anfeta-web.onrender.com/';
const KNOWN_ORIGINS = [
  'https://anfeta-web-ijxg.onrender.com/*',
  'https://anfeta-web.onrender.com/*',
  'https://*.onrender.com/*',
  'https://anfeta-web.vercel.app/*',
  'https://anfeta-web-iota.vercel.app/*',
  'https://*.weblab.mx/*',
  'https://*.anfeta.com/*',
];

let inFlightToggle = null;

function normalizeTargetUrl(raw) {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null;
    return {
      openUrl: parsed.href,
      originUrl: `${parsed.origin}/`,
      queryPattern: `${parsed.origin}/*`,
    };
  } catch {
    return null;
  }
}

async function getTargetConfig() {
  try {
    const { customAppUrl } = await chrome.storage.local.get('customAppUrl');
    const normalized = normalizeTargetUrl(customAppUrl);
    if (normalized) {
      return {
        openUrl: normalized.openUrl,
        originUrl: normalized.originUrl,
        queryUrl: normalized.queryPattern,
        isCustom: true,
      };
    }
  } catch {}
  return {
    openUrl: DEFAULT_URL,
    originUrl: DEFAULT_URL,
    queryUrl: KNOWN_ORIGINS,
    isCustom: false,
  };
}

function selectBestAnfetaTab(tabs, managedWindowId, focusedWindowId) {
  if (!Array.isArray(tabs) || tabs.length === 0) return null;
  if (typeof managedWindowId === 'number') {
    const managedActive = tabs.find((t) => t.windowId === managedWindowId && t.active);
    if (managedActive) return managedActive;
    const managedAny = tabs.find((t) => t.windowId === managedWindowId);
    if (managedAny) return managedAny;
  }
  if (typeof focusedWindowId === 'number') {
    const focusedActive = tabs.find((t) => t.windowId === focusedWindowId && t.active);
    if (focusedActive) return focusedActive;
    const focusedAny = tabs.find((t) => t.windowId === focusedWindowId);
    if (focusedAny) return focusedAny;
  }
  return tabs.find((t) => t.active) || tabs[0];
}

function matchesConfigOrigin(tabUrl, config) {
  if (!tabUrl || typeof tabUrl !== 'string') return true;
  if (config.isCustom) return tabUrl.startsWith(config.originUrl);
  if (KNOWN_ORIGINS.some((pattern) => !pattern.includes('*.') && tabUrl.startsWith(pattern.replace(/\*$/, '')))) return true;
  try {
    const parsed = new URL(tabUrl);
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      (host.endsWith('.onrender.com') && host.includes('anfeta')) ||
      (host.endsWith('.vercel.app') && host.includes('anfeta')) ||
      host.endsWith('.weblab.mx') ||
      host.endsWith('.anfeta.com') ||
      host === 'anfeta.com'
    );
  } catch {
    return false;
  }
}

async function runToggleAnfeta() {
  try {
    const config = await getTargetConfig();
    const queriedTabs = await chrome.tabs.query({ url: config.queryUrl });
    const tabs = Array.isArray(queriedTabs)
      ? queriedTabs.filter((t) => matchesConfigOrigin(t.url, config))
      : [];

    const { managedWindowId, managedPrevState } = await chrome.storage.local.get([
      'managedWindowId',
      'managedPrevState',
    ]);

    let validManagedId = undefined;
    if (typeof managedWindowId === 'number') {
      try {
        await chrome.windows.get(managedWindowId);
        validManagedId = managedWindowId;
      } catch {
        await chrome.storage.local.remove(['managedWindowId', 'managedPrevState']);
      }
    }

    let focusedWindowId = undefined;
    try {
      const lastFocused = await chrome.windows.getLastFocused?.();
      if (lastFocused && typeof lastFocused.id === 'number') focusedWindowId = lastFocused.id;
    } catch {}

    const tab = selectBestAnfetaTab(tabs, validManagedId, focusedWindowId);
    if (tab) {
      const win = await chrome.windows.get(tab.windowId, { populate: true });
      // Minimizar solo una ventana dedicada; nunca ocultar pestañas ajenas.
      const dedicated =
        win.type === 'popup' ||
        win.type === 'app' ||
        (Array.isArray(win.tabs) && win.tabs.length === 1 && win.tabs[0].id === tab.id);

      if (dedicated && win.focused && win.state !== 'minimized') {
        const stateBeforeMinimize =
          win.state === 'maximized' || win.state === 'fullscreen' ? win.state : 'normal';
        await chrome.storage.local.set({
          managedWindowId: win.id,
          managedPrevState: stateBeforeMinimize,
        });
        await chrome.windows.update(win.id, { state: 'minimized' });
      } else {
        await chrome.tabs.update(tab.id, { active: true });
        if (win.state === 'minimized') {
          const restoreState =
            managedPrevState === 'maximized' || managedPrevState === 'fullscreen'
              ? managedPrevState
              : 'normal';
          await chrome.windows.update(win.id, { state: restoreState, focused: true });
        } else {
          await chrome.windows.update(win.id, { focused: true });
        }
        if (dedicated) {
          await chrome.storage.local.set({ managedWindowId: win.id });
        }
      }
    } else {
      const win = await chrome.windows.create({
        url: config.openUrl,
        type: 'popup',
        width: 1400,
        height: 900,
        focused: true,
      });
      await chrome.storage.local.set({ managedWindowId: win.id, managedPrevState: 'normal' });
    }

    await chrome.storage.local.remove('lastError');
    await chrome.action.setBadgeText({ text: '' });
    await chrome.action.setTitle({ title: 'Mostrar u ocultar ANFETA Web' });
  } catch (error) {
    await chrome.storage.local.set({
      lastError: error instanceof Error ? error.message : String(error),
    });
    await chrome.action.setBadgeText({ text: '!' });
    await chrome.action.setTitle({
      title: 'No se pudo abrir ANFETA. Revisa las opciones de la extensión.',
    });
  }
}

function toggleAnfeta() {
  if (inFlightToggle) return inFlightToggle;
  inFlightToggle = runToggleAnfeta().finally(() => {
    inFlightToggle = null;
  });
  return inFlightToggle;
}

function switchModuleInMainWorld(mode) {
  const MODULES = ['results', 'calendar', 'dailyProgress', 'messages', 'reminders'];
  const ARIA_BY_MODULE = {
    results: 'Buscador',
    calendar: 'Calendario',
    dailyProgress: 'Avance Diario',
    messages: 'Mensajes',
    reminders: 'Recordatorios',
  };
  const findButton = (view) =>
    document.querySelector(`button[data-anfeta-view="${view}"]`) ||
    document.querySelector(`button[aria-label="${ARIA_BY_MODULE[view]}"]`);

  let currentView = null;
  for (const view of MODULES) {
    const btn = findButton(view);
    if (btn && typeof btn.className === 'string' && btn.className.includes('bg-[#18212B]')) {
      currentView = view;
      break;
    }
  }
  if (!currentView) {
    try {
      const saved = localStorage.getItem('anfeta_active_view');
      if (saved && MODULES.includes(saved)) currentView = saved;
    } catch {}
  }
  if (!currentView) {
    currentView = window.location.pathname.startsWith('/calendar') ? 'calendar' : 'results';
  }

  let target = mode;
  if (mode === 'toggle-search-calendar') {
    target = currentView === 'calendar' ? 'results' : 'calendar';
  } else if (mode === 'cycle') {
    const idx = MODULES.indexOf(currentView);
    target = MODULES[(idx + 1) % MODULES.length];
  } else if (!MODULES.includes(target)) {
    target = 'results';
  }

  window.dispatchEvent(new CustomEvent('anfeta:extension-module', { detail: { mode } }));
  window.postMessage({ type: 'ANFETA_EXTENSION_MODULE', mode }, '*');

  if (window.location.pathname.startsWith('/calendar')) {
    if (target !== 'calendar') {
      window.location.href = '/?view=' + encodeURIComponent(target);
    }
    return true;
  }

  setTimeout(() => {
    const activeAfterEvent = (() => {
      for (const view of MODULES) {
        const b = findButton(view);
        if (b && typeof b.className === 'string' && b.className.includes('bg-[#18212B]')) return view;
      }
      return null;
    })();
    if (activeAfterEvent !== target) {
      const targetBtn = findButton(target);
      if (targetBtn instanceof HTMLElement) {
        targetBtn.click();
        if (target === 'results') {
          requestAnimationFrame(() => {
            const input = document.getElementById('anfeta-search-input');
            if (input instanceof HTMLInputElement) {
              input.focus();
              input.select();
            }
          });
        }
      }
    }
  }, 25);
  return true;
}

async function deliverModuleSwitch(tabId, mode) {
  let delivered = false;
  if (chrome.scripting?.executeScript) {
    try {
      await chrome.scripting.executeScript({
        target: { tabId },
        world: 'MAIN',
        func: switchModuleInMainWorld,
        args: [mode],
      });
      delivered = true;
    } catch {}
  }
  if (!delivered && typeof chrome.tabs?.sendMessage === 'function') {
    await chrome.tabs.sendMessage(tabId, { action: 'ANFETA_SWITCH_MODULE', mode });
    delivered = true;
  }
  if (!delivered) {
    throw new Error('No se pudo enviar el cambio de módulo a la pestaña de ANFETA.');
  }
}

async function runSwitchAnfetaModule(mode) {
  try {
    const config = await getTargetConfig();
    const queriedTabs = await chrome.tabs.query({ url: config.queryUrl });
    const tabs = Array.isArray(queriedTabs)
      ? queriedTabs.filter((t) => matchesConfigOrigin(t.url, config))
      : [];

    const { managedWindowId, managedPrevState } = await chrome.storage.local.get([
      'managedWindowId',
      'managedPrevState',
    ]);

    let validManagedId = undefined;
    if (typeof managedWindowId === 'number') {
      try {
        await chrome.windows.get(managedWindowId);
        validManagedId = managedWindowId;
      } catch {
        await chrome.storage.local.remove(['managedWindowId', 'managedPrevState']);
      }
    }

    let focusedWindowId = undefined;
    try {
      const lastFocused = await chrome.windows.getLastFocused?.();
      if (lastFocused && typeof lastFocused.id === 'number') focusedWindowId = lastFocused.id;
    } catch {}

    let tab = selectBestAnfetaTab(tabs, validManagedId, focusedWindowId);
    let createdNew = false;
    if (tab) {
      const win = await chrome.windows.get(tab.windowId, { populate: true });
      await chrome.tabs.update(tab.id, { active: true });
      if (win.state === 'minimized') {
        const restoreState =
          managedPrevState === 'maximized' || managedPrevState === 'fullscreen'
            ? managedPrevState
            : 'normal';
        await chrome.windows.update(win.id, { state: restoreState, focused: true });
      } else if (!win.focused) {
        await chrome.windows.update(win.id, { focused: true });
      }
    } else {
      const initialTarget = mode === 'toggle-search-calendar' || mode === 'cycle' ? 'calendar' : mode;
      const openUrl = `${config.openUrl.replace(/\/+$/, '')}/?view=${encodeURIComponent(initialTarget)}`;
      const win = await chrome.windows.create({
        url: openUrl,
        type: 'popup',
        width: 1400,
        height: 900,
        focused: true,
      });
      await chrome.storage.local.set({ managedWindowId: win.id, managedPrevState: 'normal' });
      tab = Array.isArray(win.tabs) ? win.tabs[0] : null;
      createdNew = true;
    }

    if (!createdNew && tab && typeof tab.id === 'number') {
      await deliverModuleSwitch(tab.id, mode);
    }

    await chrome.storage.local.remove('lastError');
    await chrome.action.setBadgeText({ text: '' });
  } catch (error) {
    await chrome.storage.local.set({
      lastError: error instanceof Error ? error.message : String(error),
    });
    await chrome.action.setBadgeText({ text: '!' });
  }
}

function switchAnfetaModule(mode) {
  return runSwitchAnfetaModule(mode);
}

chrome.windows?.onRemoved?.addListener?.(async (windowId) => {
  try {
    const { managedWindowId } = await chrome.storage.local.get('managedWindowId');
    if (managedWindowId === windowId) {
      await chrome.storage.local.remove(['managedWindowId', 'managedPrevState']);
    }
  } catch {}
});

chrome.commands.onCommand.addListener((command) => {
  if (command === 'toggle-anfeta') {
    void toggleAnfeta();
  } else if (command === 'toggle-buscador-calendario') {
    void switchAnfetaModule('toggle-search-calendar');
  } else if (command === 'next-module') {
    void switchAnfetaModule('cycle');
  }
});

chrome.action.onClicked.addListener(() => {
  void toggleAnfeta();
});

chrome.runtime.onInstalled?.addListener?.(async (details) => {
  if (details?.reason === 'install') await chrome.runtime.openOptionsPage?.();
});

if (chrome.runtime?.onMessage?.addListener) {
  chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
    if (message?.action === 'OPEN_WHATSAPP_SEARCH') {
      (async () => {
        try {
          const query = typeof message.query === 'string' ? message.query.trim() : '';
          if (!query) {
            sendResponse({ ok: false, error: 'Búsqueda vacía.' });
            return;
          }
          const wppTabs = await chrome.tabs.query({ url: 'https://web.whatsapp.com/*' }).catch(() => []);
          const existingTab = Array.isArray(wppTabs) && wppTabs.length > 0
            ? (wppTabs.find((t) => t.active) || wppTabs[0])
            : null;

          if (existingTab && typeof existingTab.id === 'number') {
            await chrome.tabs.update(existingTab.id, { active: true });
            if (typeof existingTab.windowId === 'number') {
              await chrome.windows.update(existingTab.windowId, { focused: true }).catch(() => {});
            }

            const sendSearch = () =>
              new Promise((resolve) => {
                chrome.tabs.sendMessage(
                  existingTab.id,
                  { action: 'WHATSAPP_SEARCH_GROUP', query, groupName: message.groupName || query },
                  (resp) => {
                    if (chrome.runtime.lastError) {
                      resolve({ __missing: true });
                    } else {
                      resolve(resp || { ok: true });
                    }
                  }
                );
              });

            let resp = await sendSearch();
            if (resp && resp.__missing && chrome.scripting?.executeScript) {
              try {
                await chrome.scripting.executeScript({
                  target: { tabId: existingTab.id },
                  files: ['whatsapp-sync.js'],
                });
                resp = await sendSearch();
              } catch {}
            }
            sendResponse({ ok: true, reusedTab: true, resp });
            return;
          }

          const params = new URLSearchParams();
          params.set('anfeta_search', query);
          if (message.groupName) params.set('anfeta_group', String(message.groupName));
          const url = 'https://web.whatsapp.com/?' + params.toString();
          await chrome.tabs.create({ url, active: true });
          sendResponse({ ok: true, reusedTab: false });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      })();
      return true;
    }

    if (message?.action === 'SYNC_WHATSAPP_GROUPS') {
      (async () => {
        try {
          const config = await getTargetConfig();
          const queryPatterns = Array.from(
            new Set([
              ...(Array.isArray(config.queryUrl) ? config.queryUrl : [config.queryUrl]),
              ...KNOWN_ORIGINS,
              'http://localhost:3000/*',
              'http://localhost:3001/*',
              'http://127.0.0.1:3000/*',
              'http://127.0.0.1:3001/*',
            ])
          );

          const queriedTabs = await chrome.tabs.query({ url: queryPatterns }).catch(() => []);
          const anfetaTabs = (Array.isArray(queriedTabs) ? queriedTabs : []).filter((t) => {
            if (!t?.url || t.discarded) return false;
            if (matchesConfigOrigin(t.url, config)) return true;
            return /^http:\/\/(?:localhost|127\.0\.0\.1):(?:3000|3001)\//.test(t.url);
          });

          const primaryTab = selectBestAnfetaTab(anfetaTabs);
          const orderedTabs = primaryTab
            ? [primaryTab, ...anfetaTabs.filter((t) => t.id !== primaryTab.id)]
            : [];

          if (orderedTabs.length === 0) {
            sendResponse({
              ok: false,
              needsOpenTab: true,
              error: 'Abre ANFETA Web con sesión iniciada para sincronizar directo.',
            });
            return;
          }

          let lastFailure = null;
          for (const candidateTab of orderedTabs) {
            if (typeof candidateTab.id !== 'number') continue;

            const sendToBridge = () =>
              new Promise((resolve) => {
                chrome.tabs.sendMessage(
                  candidateTab.id,
                  { action: 'ANFETA_SYNC_WHATSAPP_GROUPS', groups: message.groups },
                  (resp) => {
                    if (chrome.runtime.lastError) {
                      resolve({ __bridgeMissing: true, error: chrome.runtime.lastError.message });
                    } else {
                      resolve(resp || { ok: false, error: 'Sin respuesta de la pestaña de ANFETA.' });
                    }
                  }
                );
              });

            let bridgeResp = await sendToBridge();
            if (bridgeResp && bridgeResp.__bridgeMissing && chrome.scripting?.executeScript) {
              try {
                await chrome.scripting.executeScript({
                  target: { tabId: candidateTab.id },
                  files: ['anfeta-bridge.js'],
                });
                bridgeResp = await sendToBridge();
              } catch (injectErr) {
                const rawMsg = injectErr instanceof Error ? injectErr.message : String(injectErr);
                let hostLabel = '';
                try { hostLabel = new URL(candidateTab.url).origin; } catch {}
                const friendly = /permission|host|cannot access contents/i.test(rawMsg)
                  ? `Sin permiso de sitio para ${hostLabel || 'ANFETA'}. Recarga la extensión v1.1.10 en chrome://extensions y recarga la pestaña de ANFETA.`
                  : rawMsg;
                bridgeResp = { ok: false, error: friendly };
              }
            }

            if (bridgeResp && bridgeResp.ok) {
              sendResponse({ ok: true, data: bridgeResp.data });
              return;
            }
            lastFailure = bridgeResp;
          }

          sendResponse({
            ok: false,
            status: lastFailure?.status,
            offline: lastFailure?.offline,
            error: lastFailure?.error || 'No se pudo sincronizar con ANFETA.',
          });
        } catch (err) {
          sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
        }
      })();
      return true;
    }
  });
}
