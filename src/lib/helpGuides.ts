export type HelpGuideSlug =
  | "acceso-persona"
  | "extension-navegador"
  | "pwa-notificaciones"
  | "atajos-teclado"
  | "posicion-modales"
  | "config-notion"
  | "config-reportes-ftf"
  | "config-dropbox"
  | "config-audio"
  | "config-whatsapp"
  | "pantallas-calendario"
  | "columnas-nube"
  | "grabacion-pantalla"
  | "plantillas-notion"
  | "organizar-jornada"
  | "recordatorios-importar"
  | "horario-comida"
  | "plan-b-contingencia"
  | "logs-diagnostico";

export type HelpGuideCategory =
  | "Acceso e Instalación"
  | "Integraciones y Configuración"
  | "Calendario y Pantallas"
  | "Herramientas Operativas"
  | "Soporte y Contingencia";

export interface HelpGuideEntry {
  slug: HelpGuideSlug;
  title: string;
  shortLabel: string;
  summary: string;
  category: HelpGuideCategory;
  url: string;
  keywords: string[];
}

export const HELP_GUIDES_MASTER_URL =
  "https://app.notion.com/p/429abd7d91b781d88c2bd332a574300a";

export const HELP_GUIDES_BOARD_URL =
  "https://app.notion.com/p/429abd7d91b781bba77ae7e7b30941e1";

export const HELP_GUIDES_LIST: readonly HelpGuideEntry[] = [
  {
    slug: "acceso-persona",
    title: "Inicio de sesión y persona activa",
    shortLabel: "Acceso y persona",
    summary: "Cómo iniciar sesión con clave corporativa y cambiar tu perfil activo.",
    category: "Acceso e Instalación",
    url: "https://app.notion.com/p/429abd7d91b781d4b4e0c91cbed27710",
    keywords: ["login", "sesion", "clave", "usuario", "persona", "perfil", "entrar"],
  },
  {
    slug: "extension-navegador",
    title: "Extensión del navegador (Atajo global y WhatsApp)",
    shortLabel: "Extensión",
    summary: "Instalar ZIP v1.1.10 en Chrome/Edge/Brave, activar alcance Global y solucionar fallos.",
    category: "Acceso e Instalación",
    url: "https://app.notion.com/p/429abd7d91b7818396dbc5e1e87fd10e",
    keywords: ["extension", "chrome", "edge", "brave", "zip", "ctrl+shift+8", "global", "atajo", "preparar-carpeta"],
  },
  {
    slug: "pwa-notificaciones",
    title: "Instalar ANFETA como PWA y activar avisos Push",
    shortLabel: "PWA y avisos",
    summary: "Instalar como aplicación en Windows y habilitar notificaciones Push de revisiones.",
    category: "Acceso e Instalación",
    url: "https://app.notion.com/p/429abd7d91b781bb867ad5888fe19465",
    keywords: ["pwa", "instalar", "push", "notificaciones", "avisos", "revisiones", "campana"],
  },
  {
    slug: "atajos-teclado",
    title: "Atajos de teclado internos",
    shortLabel: "Atajos",
    summary: "Cambiar rápido entre Buscador, Calendario y módulos con Alt+C, Alt+Q y Alt+1..5.",
    category: "Acceso e Instalación",
    url: "https://app.notion.com/p/429abd7d91b781968222deef1065333a",
    keywords: ["atajos", "teclado", "alt+c", "alt+q", "alt+1", "alt+2", "shortcuts"],
  },
  {
    slug: "posicion-modales",
    title: "Posición de ventanas y vistas previas",
    shortLabel: "Posición modales",
    summary: "Ajustar la altura de apertura de modales y popovers para pantallas secundarias.",
    category: "Integraciones y Configuración",
    url: "https://app.notion.com/p/429abd7d91b7815c88f1ef16f563af94",
    keywords: ["modal", "posicion", "altura", "hover", "preview", "ventanas", "monitor"],
  },
  {
    slug: "config-notion",
    title: "Conexión con Notion y modo de apertura",
    shortLabel: "Notion",
    summary: "Token, base de datos, abrir en navegador o app de escritorio y sincronizar enlaces.",
    category: "Integraciones y Configuración",
    url: "https://app.notion.com/p/429abd7d91b7814fbb6ef890c96d17f4",
    keywords: ["notion", "token", "database", "escritorio", "app", "sincronizar", "enlaces", "abrir en anfeta"],
  },
  {
    slug: "config-reportes-ftf",
    title: "Reportes y bitácora FTF",
    shortLabel: "Reportes FTF",
    summary: "Cortes diarios/semanales 18:30, destinatarios locales y publicación en Notion.",
    category: "Integraciones y Configuración",
    url: "https://app.notion.com/p/429abd7d91b7812badc8faf8e30a1544",
    keywords: ["ftf", "bitacora", "reporte", "correo", "gmail", "18:30", "puntaje"],
  },
  {
    slug: "config-dropbox",
    title: "Conexión con Dropbox Cloud (OAuth 2.0)",
    shortLabel: "Dropbox",
    summary: "Autorizar cuenta con código oficial, elegir carpeta remota (/DRX) e indexar archivos.",
    category: "Integraciones y Configuración",
    url: "https://app.notion.com/p/429abd7d91b7813c8e7df339bb7f33e2",
    keywords: ["dropbox", "oauth", "carpeta", "cloud", "indexar", "vincular", "token", "drx"],
  },
  {
    slug: "config-audio",
    title: "Sonidos y audio de notificaciones",
    shortLabel: "Audio",
    summary: "Probar volumen de tonos y revisar configuración de salida en Windows.",
    category: "Integraciones y Configuración",
    url: "https://app.notion.com/p/429abd7d91b781f0b0e7d2e3e0b63196",
    keywords: ["audio", "sonido", "volumen", "windows", "chime", "silencio"],
  },
  {
    slug: "config-whatsapp",
    title: "Directorio y sincronización de Grupos de WhatsApp",
    shortLabel: "WhatsApp",
    summary: "Sincronizar grupos con la extensión o el script en WhatsApp Web y gestionar enlaces.",
    category: "Integraciones y Configuración",
    url: "https://app.notion.com/p/429abd7d91b78186af89c337c40d70ae",
    keywords: ["whatsapp", "grupos", "script", "consola", "f12", "portapapeles", "json", "directorio"],
  },
  {
    slug: "pantallas-calendario",
    title: "Pantallas, zoom, divisiones y Multi-Monitor",
    shortLabel: "Pantallas",
    summary: "Perfiles por monitor, líneas del reloj, vista ampliada y ventana independiente.",
    category: "Calendario y Pantallas",
    url: "https://app.notion.com/p/429abd7d91b781689a43c40d05550829",
    keywords: ["pantallas", "monitor", "zoom", "divisiones", "multi-monitor", "altura", "ampliar"],
  },
  {
    slug: "columnas-nube",
    title: "Columnas visibles, paleta y vista en la cuenta",
    shortLabel: "Columnas y nube",
    summary: "Elegir colaboradores, orden/ancho, Ingresos/Egresos/Secundarias y guardar vista en la nube.",
    category: "Calendario y Pantallas",
    url: "https://app.notion.com/p/429abd7d91b781d2be87cacbe9ef959c",
    keywords: ["columnas", "colaboradores", "ingresos", "egresos", "secundarias", "paleta", "nube", "guardar vista"],
  },
  {
    slug: "horario-comida",
    title: "Horario Especial / Comida",
    shortLabel: "Comida",
    summary: "Configurar franja visual reservada de comida en el calendario.",
    category: "Calendario y Pantallas",
    url: "https://app.notion.com/p/429abd7d91b781d7aa92c32dc2d238f3",
    keywords: ["comida", "horario especial", "meal", "break", "descanso"],
  },
  {
    slug: "grabacion-pantalla",
    title: "Grabación de pantalla y asignación rápida",
    shortLabel: "Grabación",
    summary: "Permisos de pantalla/micrófono, límite de 128 MB, subida a Notion y portapapeles rápido.",
    category: "Herramientas Operativas",
    url: "https://app.notion.com/p/429abd7d91b7812fad5fd7574343b8f7",
    keywords: ["grabar", "pantalla", "video", "microfono", "portapapeles", "asignacion rapida", "recording", "mp4", "webm"],
  },
  {
    slug: "plantillas-notion",
    title: "Catálogo de Plantillas (Plantilla Fase1)",
    shortLabel: "Plantillas",
    summary: "Seleccionar categorías, crear copias independientes en Notion y resolver permisos.",
    category: "Herramientas Operativas",
    url: "https://app.notion.com/p/429abd7d91b781b0b224fd16aec15a61",
    keywords: ["plantillas", "fase1", "template", "secuencial", "crear", "permisos"],
  },
  {
    slug: "organizar-jornada",
    title: "Organizar jornada (Planificar, Ordenar, Mover varias, Robot 05:00)",
    shortLabel: "Organizar jornada",
    summary: "Reprogramar lotes, desempalmar con prioridad, mover varias tarjetas y correr Robot 05:00.",
    category: "Herramientas Operativas",
    url: "https://app.notion.com/p/429abd7d91b78121909ac3dc4ee331c0",
    keywords: ["planificar", "ordenar", "desempalmar", "mover varias", "pasar abajo", "robot", "05:00", "rezagadas", "lote"],
  },
  {
    slug: "recordatorios-importar",
    title: "Recordatorios, alarmas e importación Desktop JSON",
    shortLabel: "Recordatorios",
    summary: "Activar alarmas del navegador, crear repeticiones e importar reminders.json de Desktop.",
    category: "Herramientas Operativas",
    url: "https://app.notion.com/p/429abd7d91b781fd8a5ef944da68e926",
    keywords: ["recordatorios", "alarma", "repeticion", "reminders.json", "desktop", "importar", "csv"],
  },
  {
    slug: "plan-b-contingencia",
    title: "Plan B · Contingencia y accesos a Notion",
    shortLabel: "Plan B",
    summary: "Consultar calendarios directos en Notion y entender el modo solo lectura ante caídas.",
    category: "Soporte y Contingencia",
    url: "https://app.notion.com/p/429abd7d91b78145a961f9d1d3a9e060",
    keywords: ["plan b", "contingencia", "caida", "solo lectura", "respaldo", "emergencia"],
  },
  {
    slug: "logs-diagnostico",
    title: "Visor Logs y recuperación sin conexión",
    shortLabel: "Logs y offline",
    summary: "Leer causas sugeridas, copiar reporte de soporte y reintentar pendientes locales.",
    category: "Soporte y Contingencia",
    url: "https://app.notion.com/p/429abd7d91b7818e839af07c89eb07c1",
    keywords: ["logs", "diagnostico", "error", "offline", "sin conexion", "pendientes", "reintentar", "reporte"],
  },
] as const;

export const HELP_GUIDES: Record<HelpGuideSlug, HelpGuideEntry> =
  Object.fromEntries(HELP_GUIDES_LIST.map((entry) => [entry.slug, entry])) as Record<
    HelpGuideSlug,
    HelpGuideEntry
  >;

export const HELP_GUIDE_CATEGORIES: readonly HelpGuideCategory[] = [
  "Acceso e Instalación",
  "Integraciones y Configuración",
  "Calendario y Pantallas",
  "Herramientas Operativas",
  "Soporte y Contingencia",
];
