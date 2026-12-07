import {stripTitlePlaceholders} from '../lib/titlePlaceholders';
import {classifiedDomain} from '../lib/contentClassification';
import {stripProgressiveStage,PROGRESSIVE_WORKFLOW_PRIMARY,progressiveStage} from './progressiveWorkflow';

import {scanActivityTags,stripActivityTags} from './activityTags';
const TYPES: [RegExp, string][] = [
  [/\b(?:aads|ads|google\s*ads|campañas?)\b/i, 'ADS'],
  [/\b(?:sseo|seo|posicionamiento|keywords)\b/i, 'SEO'],
  [/\b(?:wwebs|webs?|wordpress|landing|elementor|hosting)\b/i, 'WEBS'],
  [/\b(?:mmaps|maps|gmb|google\s*maps)\b/i, 'MAPS'],
  [/\b(?:ddise|diseño|diseno|branding|flyer|logo)\b/i, 'DISEÑO'],
  [/\b(?:aapli|aplicaci[oó]n|apps?)\b/i, 'APLICACIÓN'],
  [/\b(?:pprog|programas?|software)\b/i, 'PROGRAMAS'],
  [/\b(?:rrede|redes|social)\b/i, 'REDES'],
  [/\b(?:cobranza|cobros?|pagos?|factura)\b/i, 'COBRO'],
  [/\b(?:soporte|ticket|mantenimiento)\b/i, 'SOPORTE'],
];
const DOMAIN_TLDS='com|mx|net|org|io|vip|app|edu|gob|co|ai|dev|info|biz|us|es|online|site';
const DOMAIN_CHANNELS='webs?|ads|seo|maps|cotizacion|biblioteca|aplicacion|software|proyecto|app|prog|redes|instalador|tutoriales|weblab|cliente|correos|0[1-4](?:wl|_weblab)?';
const domainEnding=new RegExp('\\.(?:'+DOMAIN_TLDS+')$','i');
const channelEnding=new RegExp('(?:\\.(?:'+DOMAIN_CHANNELS+'))+$','i');
function displayDomainTokens(value:string){
  const pattern=new RegExp('(?<![\\p{L}\\p{N}_@./-])(?:https?:\\/\\/)?(?:[01pd]\\.)?(?:[a-z0-9-]+\\.)+(?:'+DOMAIN_TLDS+')(?:\\.[a-z0-9-]+)*(?=[\\s/|#\\](),:;!?]|$)','giu');
  return [...String(value||'').matchAll(pattern)].flatMap(match=>{
    let host=match[0].replace(/^https?:\/\//i,'').toLowerCase();
    const withoutChannel=host.replace(channelEnding,'');
    if(domainEnding.test(withoutChannel))host=withoutChannel;
    // A technical suffix may follow the public domain in the new title format.
    while(host.includes('.')&&!domainEnding.test(host))host=host.slice(0,host.lastIndexOf('.'));
    host=classifiedDomain(host).replace(/^(?:(?:www|webs|web|ads|seo|maps|cotizacion|biblioteca|aplicacion|software|proyecto)\.)+/i,'');
    host=classifiedDomain(host);
    if(!domainEnding.test(host)||/^(?:dominio|midominio|ejemplo|example)\./i.test(host))return [];
    return [{text:match[0],index:match.index!,domain:host}];
  });
}
const FTF_DOMAIN_TITLE_RE = /(?<![\p{L}\p{Nd}_])(?:ftf|fftf|ffftff|00ftf|jjoftf|ggstf)(?![\p{L}\p{Nd}_])/iu;
const PERSON_SYNTHETIC_DOMAINS = new Set([
  'john', 'jjohn', 'jhon',
  'genaro', 'ggena',
  'karla', 'karlo', 'carla', 'carlo', 'kkarl',
  'andrade', 'aandr',
  'neftali', 'nneft', 'nnetf',
  'isaias', 'iisai', 'iisaia',
  'brian', 'bbria',
  'acalli', 'aacal',
  'sotelo', 'ssote',
  'edwin', 'eedwin', 'eedwi',
  'oscar', 'ooscar', 'oosca',
  'eduardo', 'eedua',
  'emmanuel', 'eemma',
  'isaac', 'iisac',
  'gabriel',
]);

export function isFtfDomainTitle(title: string) {
  return FTF_DOMAIN_TITLE_RE.test(String(title || ''));
}

export function isPersonSyntheticDomain(domain: string) {
  const host = classifiedDomain(String(domain || '').trim().toLowerCase());
  const firstLabel = host.split('.')[0]?.normalize('NFD').replace(/[\u0300-\u036f]/g, '') || '';
  return PERSON_SYNTHETIC_DOMAINS.has(firstLabel) && /\.(?:com|mx|net|org|io|app|co|dev)$/i.test(host);
}

/** Los FTFs usan anfeta.com en lugar de dominios sintéticos con nombre de persona o quedar sin dominio. */
export function normalizeFtfDomain(title: string, rawDomain = '') {
  const clean = classifiedDomain(String(rawDomain || '').trim().toLowerCase());
  if (!isFtfDomainTitle(title)) return clean;
  if (!clean || /^(?:general|sin dominio)$/i.test(clean) || isPersonSyntheticDomain(clean)) {
    return 'anfeta.com';
  }
  return clean;
}

/** Read-only presentation: a real #p./#d. domain is data, not an empty template slot. */
export function calendarDomain(title: string, project = '') {
  const domainField=String(title||'').split('|').find(field=>field.includes('🌐'))||'';
  let resolved = '';
  for(const value of [domainField,project,title]){
    const found=displayDomainTokens(value)[0];
    if(found){resolved=found.domain;break;}
  }
  if (!resolved) resolved = isFtfDomainTitle(title) ? normalizeFtfDomain(title, '') : '';
  else resolved = normalizeFtfDomain(title, resolved);
  return resolved || 'general';
}
export function calendarType(title: string, project = '') {
  title = stripTitlePlaceholders(title);
  project = stripTitlePlaceholders(project);
  const category=PROGRESSIVE_WORKFLOW_PRIMARY?progressiveStage(title)?.category:null;
  if(category==='software')return 'PROGRAMAS';if(category==='cobro')return 'COBRO';if(category==='pago')return 'PAGO';
  // Official tokens take priority over words in the description.
  const official = title.match(/\b(aads|sseo|wwebs|mmaps|ddise|aapli|pprog|rrede)\b/i)?.[0];
  return TYPES.find(([pattern]) => pattern.test(official || title + ' ' + (/^(sin|no content|general)/i.test(project) ? '' : project)))?.[1] || null;
}
export function calendarUrgent(title: string) {
  return scanActivityTags(stripTitlePlaceholders(title)).some(tag=>tag.role==='active'&&tag.priority==='00');
}
export function calendarDisplayTitle(title: string, domain = '') {
  const visualDomain=calendarDomain(title,domain);
  const ftf=isFtfDomainTitle(title);
  let visibleTitle=title;
  for(const token of displayDomainTokens(title).reverse()){
    if(token.domain===visualDomain||(ftf&&isPersonSyntheticDomain(token.domain)))visibleTitle=visibleTitle.slice(0,token.index)+' '+visibleTitle.slice(token.index+token.text.length);
  }
  title = stripTitlePlaceholders(visibleTitle);
  let text = stripActivityTags(PROGRESSIVE_WORKFLOW_PRIMARY?stripProgressiveStage(title):title).replace(/\[COPIA REVISIÓN\]\s*/gi, '')
    .replace(/\b(?:sprtuzREVISION|prtuzREVISION|rtuzREVISION|zREVISION|TERMINAD[OA]|PENDIENTE|Bloqueada_ANFETA)\b/gi, '')
    .replace(/\b(?:jjohn|nneft|nnetf|kkarl|bbria|iisai|iisaia|aandr|ggena|ssote|aacal|eemma|eedwin|eedwi|eed|edwin|ed|ooscar|oosca|oscar|oos)(?:0{2,4}|00[1-3])?\b/gi, '')
    .replace(/\b(?:aads|sseo|wwebs|mmaps|ddise|aapli|pprog|rrede|cchat|rrapi|mmapi|bblib|ccoti|coti|eegre?s?|iingre?s?)\b/gi, '')
    .replace(/\b\d{1,2}(?:[A-Za-z]{3,4})?\.(?:[a-z]|\[tipo\])\.(?:f\d{1,3}|\d{1,2})\.(?:\d{2}|\d{4})\b/gi,' ')
    .replace(/(?:🛠\uFE0F?)\s*[A-Z0-9]{3,}(?:-[A-Z0-9]{3,})*/gu,' ')
    .replace(/\(\s*(?:(?:[01pd]\.)?(?:[a-z0-9-]+\.)+[a-z0-9-]+|\.[a-z0-9._-]+)\s*\)/gi,' ')
    .replace(/(?:\b\d{2}-)?\[\d{2,4}[A-ZÁÉÍÓÚ]+\]/gi, '')
    .replace(/\(?\b\d{2,4}(?:-)?(?:0[1-9]|1[0-2])?(?:ENER|FEBR|MARZ|ABRI|MAYO|JUNI|JULI|AGOS|SEPT|OCTU|NOVI|DICI|ENE|FEB|MAR|ABR|MAY|JUN|JUL|AGO|SEP|OCT|NOV|DIC)\b\)?/gi, '')
    .replace(/(?:^|\s)00(?=\s|$)/g, ' ');
  if (domain && !/^(general|DOMINIO)$/i.test(domain)) {
    const escaped = domain.replace(/[.*+?^{}$()|[\]\\]/g, '\\$&');
    text = text.replace(new RegExp('(?<![a-z0-9.-])(?:\\b(?:www|webs|web|seo|ads|maps|cotizacion|biblioteca|proyecto)\\.)*' + escaped + '(?![a-z0-9.-])', 'gi'), ' ');
  }
  text = text
    .replace(/(?<![\p{L}\p{N}_])\[[A-Z]{4,}(?:\s+[A-Z]{4,})*\](?![\p{L}\p{N}_])/gu,' ')
    .replace(/\b(?:ssoft|ccobr|ppaga|ffase\d+)\b/gi,' ')
    .replace(/\bmes\s+seo\s+seo\b/gi,'SEO')
    .replace(/\bseo\s+seo\b/gi,'SEO')
    .replace(/[\p{Extended_Pictographic}\uFE0F\u200D]/gu,' ')
    .replace(/\|/g,' ')
    .replace(/(?:^|\s)--+(?=\s|$)/g,' ')
    .replace(/(?:^|\s)#(?=\s|$)/g,' ')
    .replace(/\[\s*\]|\(\s*\)/g,' ');
  text = text.replace(/\s+\b(?:en|de|del|la|el|los|las|por|para|con)\s*$/i, '').replace(/^\s*(?:[01]\.(?!\d)|\d+(?:\.\d+)?(?:\s*[-–]\s*|\s+))/, '').replace(/\s+/g, ' ').replace(/^[\s·|—–-]+|[\s·|—–-]+$/g,'').trim();
  return text || 'Actividad';
}
const mexicoDayFormatter=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'});
const mexicoTimeFormatter=new Intl.DateTimeFormat('en-GB',{timeZone:'America/Mexico_City',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function mexicoDate(value: string | Date = new Date()) {
  const date = typeof value === 'string' ? new Date(value.length === 10 ? value + 'T12:00:00-06:00' : /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + '-06:00') : value;
  if (!Number.isFinite(date.getTime())) return '';
  const parts = mexicoDayFormatter.formatToParts(date);
  const part = (type: string) => parts.find(p => p.type === type)?.value;
  return part('year') + '-' + part('month') + '-' + part('day');
}
export function mexicoMinutes(value: string) {
  if (!value) return 480;
  const date = new Date(value.length === 10 ? value + 'T08:00:00-06:00' : /(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : value + '-06:00');
  if (!Number.isFinite(date.getTime())) return 480;
  const parts = mexicoTimeFormatter.formatToParts(date);
  return Number(parts.find(p => p.type === 'hour')?.value) * 60 + Number(parts.find(p => p.type === 'minute')?.value);
}
export function calendarTime(value: string) {
  const minutes = mexicoMinutes(value);
  return String(Math.floor(minutes / 60)).padStart(2,'0') + ':' + String(minutes % 60).padStart(2,'0');
}
export function calendarInterval(start: string, end: string, day = mexicoDate(start)) {
  const dayStart = Date.parse(day + 'T00:00:00-06:00');
  const parse = (v: string) => Date.parse(v.length === 10 ? v + 'T08:00:00-06:00' : /(?:Z|[+-]\d{2}:\d{2})$/.test(v) ? v : v + '-06:00');
  const a = parse(start), b = parse(end);
  const s = Number.isFinite(a) ? (a-dayStart)/60000 : 480;
  const e = Number.isFinite(b) && b > a ? (b-dayStart)/60000 : s + 60;
  return { start: Math.max(480, Math.min(1320, s)), end: Math.max(480, Math.min(1320, e)) };
}
