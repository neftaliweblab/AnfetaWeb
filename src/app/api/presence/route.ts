import {NextResponse} from 'next/server';
import {assertSameOrigin,requireActor} from '@/services/serverAuth';
import {supabaseConfigured,supabaseIdentity,supabaseAdmin} from '@/services/supabaseServer';
import {normalizePerson,PERSON_ALIASES} from '@/services/identityNormalizer';

function formatLastSeen(lastSeen: string | null, isOnline: boolean): string {
  if (!lastSeen) return 'Sin conexión';
  const d = new Date(lastSeen);
  const validDate = Number.isFinite(d.getTime());
  const timeStr = validDate
    ? d.toLocaleTimeString('es-MX', {
        hour: '2-digit',
        minute: '2-digit',
        hour12: true,
        timeZone: 'America/Mexico_City',
      })
    : '';

  if (isOnline) {
    return timeStr ? `En línea (desde ${timeStr})` : 'En línea';
  }

  if (!validDate) return 'Hora de conexión sin confirmar';

  const diffMs = Date.now() - d.getTime();
  // Tolerancia de 60 segundos para evitar falsos positivos de desfase de reloj
  if (diffMs < -60000) return 'Hora de conexión sin confirmar';
  if (diffMs <= 60000) return 'Hace un momento';

  const mins = Math.floor(diffMs / 60000);
  const now = new Date();
  const dDay = d.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const today = now.toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });
  const yesterday = new Date(now.getTime() - 86400000).toLocaleDateString('en-CA', { timeZone: 'America/Mexico_City' });

  if (mins < 60 && dDay === today) return 'Hace ' + mins + ' min';
  if (dDay === today) {
    return 'Hoy ' + timeStr;
  }
  if (dDay === yesterday) {
    return 'Ayer ' + timeStr;
  }
  return d.toLocaleDateString('es-MX', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
    timeZone: 'America/Mexico_City',
  });
}

let presenceCache: { expiresAt: number; people: any[] } | null = null;
const PRESENCE_CACHE_TTL_MS = 60_000;

async function getTeamPresenceList(forceRefresh = false) {
  if (!forceRefresh && presenceCache && presenceCache.expiresAt > Date.now()) {
    return presenceCache.people;
  }
  const admin = supabaseAdmin();
  const [presence, profiles] = await Promise.all([
    admin.from('team_presence').select('user_id,last_seen').limit(100),
    admin.from('profiles').select('id,person_tag').eq('active', true).limit(100)
  ]);
  if (presence.error || profiles.error) {
    throw new Error('No se pudo consultar la presencia del equipo.');
  }

  interface PresenceRow { user_id: string; last_seen: string; }
  interface ProfileRow { id: string; person_tag: string; }

  const presenceMap = new Map<string, string>();
  for (const row of ((presence.data as PresenceRow[] | null) || [])) {
    presenceMap.set(row.user_id, row.last_seen);
  }

  const list = (((profiles.data as ProfileRow[] | null) || [])).filter(prof=>!!PERSON_ALIASES[normalizePerson(prof.person_tag)]).map(prof => {
    const lastSeen = presenceMap.get(prof.id) || null;
    const age=lastSeen?Date.now()-new Date(lastSeen).getTime():Infinity;
    const isOnline = Number.isFinite(age)&&age>=-30000&&age<=180000;
    return {
      name: normalizePerson(prof.person_tag),
      tag: prof.person_tag,
      isOnline,
      lastSeen,
      lastSeenLabel: formatLastSeen(lastSeen, isOnline)
    };
  });

  list.sort((a, b) => {
    if (a.isOnline !== b.isOnline) return a.isOnline ? -1 : 1;
    if (a.lastSeen && b.lastSeen) return new Date(b.lastSeen).getTime() - new Date(a.lastSeen).getTime();
    if (a.lastSeen) return -1;
    if (b.lastSeen) return 1;
    return a.name.localeCompare(b.name);
  });

  const sorted = [...new Map(list.slice().reverse().map(person=>[person.name,person])).values()].sort((a,b)=>Number(b.isOnline)-Number(a.isOnline)||a.name.localeCompare(b.name));
  presenceCache = { expiresAt: Date.now() + PRESENCE_CACHE_TTL_MS, people: sorted };
  return sorted;
}

export async function GET(req: Request) {
  try {
    assertSameOrigin(req);
    await requireActor(req);
    if (!supabaseConfigured()) return NextResponse.json({configured: false, people: []});
    presenceCache = null;
    const people = await getTeamPresenceList(true);
    return NextResponse.json({configured: true, people}, {headers: {'Cache-Control': 'no-store'}});
  } catch {
    return NextResponse.json({error:'No se pudo consultar presencia.'}, {status:503,headers: {'Cache-Control': 'no-store'}});
  }
}

export async function POST(req: Request) {
  try {
    assertSameOrigin(req);
    await requireActor(req);
    if (!supabaseConfigured()) return NextResponse.json({configured: false, people: []});
    const identity = await supabaseIdentity(req), admin = supabaseAdmin();
    const result = await admin.from('team_presence').upsert({user_id: identity.id, last_seen: new Date().toISOString()});
    if (result.error) {
      return NextResponse.json({error:'No se pudo actualizar presencia.'}, {status:503,headers: {'Cache-Control': 'no-store'}});
    }
    presenceCache = null;
    const people = await getTeamPresenceList(true);
    return NextResponse.json({configured: true, people}, {headers: {'Cache-Control': 'no-store'}});
  } catch {
    return NextResponse.json({error:'No se pudo consultar presencia.'}, {status:503,headers: {'Cache-Control': 'no-store'}});
  }
}
