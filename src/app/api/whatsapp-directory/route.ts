import { NextRequest, NextResponse } from "next/server";
import fs from "fs";
import path from "path";
import {
  WhatsappGroupItem,
  detectGroupDomain,
  cleanInviteUrl,
  mergeWhatsappGroups,
} from "@/lib/whatsappDirectory";
import { normalizePerson, PERSON_ALIASES } from "@/services/identityNormalizer";
import { sessionActor,requireActor,assertSameOrigin } from "@/services/serverAuth";
import { supabaseConfigured, supabaseAdmin } from "@/services/supabaseServer";

const DATA_DIR = path.join(process.cwd(), "data");
const DIRECTORY_FILE = path.join(DATA_DIR, "whatsapp_groups_directory.json");

function getCorsHeaders() {
  return {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
  };
}

export async function OPTIONS() {
  return new NextResponse(null, {
    status: 204,
    headers: getCorsHeaders(),
  });
}

function getUserDirectoryFile(user?: string): string {
  const norm = normalizePerson(user);
  if (!norm || norm === "Sin asignar" || norm === "legacy") {
    return DIRECTORY_FILE;
  }
  const clean = norm.toLowerCase().replace(/[^a-z0-9_]/g, "");
  return path.join(DATA_DIR, `whatsapp_groups_${clean}.json`);
}

function readStoredGroups(user?: string): { groups: WhatsappGroupItem[]; lastSynced?: string } {
  try {
    const filePath = getUserDirectoryFile(user);
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, "utf-8");
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed)) {
        return { groups: parsed };
      }
      if (Array.isArray(parsed?.groups)) {
        return { groups: parsed.groups, lastSynced: parsed.lastSynced };
      }
    }

    // Fallback to legacy file if user file does not exist yet
    if (filePath !== DIRECTORY_FILE && fs.existsSync(DIRECTORY_FILE)) {
      const content = fs.readFileSync(DIRECTORY_FILE, "utf-8");
      const parsed = JSON.parse(content);
      const groups = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.groups) ? parsed.groups : [];
      if (groups.length > 0) {
        return { groups, lastSynced: parsed?.lastSynced };
      }
    }
  } catch {}
  return { groups: [] };
}

function readAllStoredGroups(): { groups: WhatsappGroupItem[]; byUser: Record<string, number> } {
  const allGroups: WhatsappGroupItem[] = [];
  const byUser: Record<string, number> = {};

  try {
    if (!fs.existsSync(DATA_DIR)) return { groups: [], byUser: {} };
    const files = fs.readdirSync(DATA_DIR).filter((f) => f.startsWith("whatsapp_groups_") && f.endsWith(".json"));

    for (const f of files) {
      try {
        const full = path.join(DATA_DIR, f);
        const content = fs.readFileSync(full, "utf-8");
        const parsed = JSON.parse(content);
        const list: WhatsappGroupItem[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.groups)
          ? parsed.groups
          : [];

        // Determine owner from filename (e.g. whatsapp_groups_karla.json -> Karla)
        let fileOwner: string | undefined = undefined;
        if (f !== "whatsapp_groups_directory.json") {
          const raw = f.replace(/^whatsapp_groups_/, "").replace(/\.json$/, "");
          fileOwner = normalizePerson(raw);
        }

        for (const item of list) {
          const owner = item.owner || fileOwner || "Neftali";
          allGroups.push({ ...item, owner });
          byUser[owner] = (byUser[owner] || 0) + 1;
        }
      } catch {}
    }
  } catch {}

  // Merge items so duplicates across files are consolidated (preserving best links)
  const merged = mergeWhatsappGroups([], allGroups, undefined, { unifyByGroupId: true });
  return { groups: merged.groups, byUser };
}

function writeStoredGroups(groups: WhatsappGroupItem[], user?: string, lastSynced?: string): void {
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    const targetFile = getUserDirectoryFile(user);
    const tempFile = `${targetFile}.${Date.now()}.tmp`;
    fs.writeFileSync(
      tempFile,
      JSON.stringify(
        {
          owner: normalizePerson(user),
          groups,
          lastSynced: lastSynced || new Date().toISOString(),
          total: groups.length,
        },
        null,
        2
      ),
      "utf-8"
    );
    fs.renameSync(tempFile, targetFile);

    // Always mirror and consolidate into global shared DIRECTORY_FILE for the whole team
    try {
      const existing = readStoredGroups();
      const consolidated = mergeWhatsappGroups(existing.groups, groups, undefined, { unifyByGroupId: true });
      fs.writeFileSync(DIRECTORY_FILE, JSON.stringify({ groups: consolidated.groups, lastSynced }, null, 2), "utf-8");
    } catch {}
  } catch (err) {
    console.error("[whatsapp-directory] Error saving groups:", err);
  }
}

function removeGroupsFromStoredFiles(removeIds: Set<string>, user?: string, removeAllOwners = false): void {
  if (removeIds.size === 0) return;
  try {
    if (!fs.existsSync(DATA_DIR)) return;
    const filesToUpdate = removeAllOwners
      ? fs.readdirSync(DATA_DIR).filter((f) => f.startsWith("whatsapp_groups_") && f.endsWith(".json")).map((f) => path.join(DATA_DIR, f))
      : Array.from(new Set([getUserDirectoryFile(user), DIRECTORY_FILE]));

    for (const filePath of filesToUpdate) {
      if (!fs.existsSync(filePath)) continue;
      try {
        const parsed = JSON.parse(fs.readFileSync(filePath, "utf-8"));
        const list: WhatsappGroupItem[] = Array.isArray(parsed)
          ? parsed
          : Array.isArray(parsed?.groups)
          ? parsed.groups
          : [];
        const filtered = list.filter((g) => !removeIds.has(g.id));
        if (filtered.length === list.length) continue;
        const payload = Array.isArray(parsed)
          ? filtered
          : { ...parsed, groups: filtered, total: filtered.length };
        const tempFile = `${filePath}.${Date.now()}.tmp`;
        fs.writeFileSync(tempFile, JSON.stringify(payload, null, 2), "utf-8");
        fs.renameSync(tempFile, filePath);
      } catch {}
    }
  } catch (err) {
    console.error("[whatsapp-directory] Error removing groups from files:", err);
  }
}

async function backupToSupabase(
  groups: WhatsappGroupItem[],
  lastSynced: string,
  ownerName: string,
  removeGroupIds?: string[],
  removeAllOwners = false
): Promise<{ ok: boolean; warning?: string }> {
  if (!supabaseConfigured()) return { ok: true };
  try {
    const admin = supabaseAdmin();
    // Try to ensure account row exists in whatsapp_accounts (silently ignore if check constraint)
    try {
      await admin.from("whatsapp_accounts").upsert(
        { owner: ownerName, account_key: `anfeta-key-${ownerName.toLowerCase()}` },
        { onConflict: "owner" }
      );
    } catch {}

    if (Array.isArray(removeGroupIds) && removeGroupIds.length > 0) {
      // Chunk deletes to stay well within PostgREST URL length limits
      for (let i = 0; i < removeGroupIds.length; i += 100) {
        const chunk = removeGroupIds.slice(i, i + 100);
        let delQuery = admin.from("whatsapp_groups").delete().in("group_id", chunk);
        if (!removeAllOwners) {
          delQuery = delQuery.eq("owner", ownerName);
        }
        const { error: delErr } = await delQuery;
        if (delErr) {
          console.warn("[whatsapp-directory] Supabase delete warning:", delErr.message);
          return { ok: false, warning: `No se pudieron eliminar grupos en Supabase: ${delErr.message}` };
        }
      }
    }

    const dedupMap = new Map<string, { owner: string; group_id: string; name: string; access_url: string | null; last_seen_at: string }>();
    for (const g of groups) {
      if (!g.id || !(g.id.includes("@g.us") || /^[0-9]+(-[0-9]+)?@g\.us$/.test(g.id))) continue;
      dedupMap.set(g.id, {
        owner: ownerName,
        group_id: g.id,
        name: g.name.slice(0, 1024),
        access_url: g.inviteUrl || null,
        last_seen_at: g.lastSynced || lastSynced,
      });
    }
    const rows = Array.from(dedupMap.values());

    if (rows.length > 0) {
      // Chunk large sync batches (e.g. 900+ groups) so PostgREST stays fast and within payload limits
      for (let i = 0; i < rows.length; i += 250) {
        const chunk = rows.slice(i, i + 250);
        const { error } = await admin.from("whatsapp_groups").upsert(chunk, { onConflict: "owner,group_id" });
        if (error) {
          console.warn("[whatsapp-directory] Supabase upsert warning:", error.message);
          return { ok: false, warning: `Guardado local OK, pero falló el respaldo en Supabase: ${error.message}` };
        }
      }
    }
    return { ok: true };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn("[whatsapp-directory] Supabase backup notice:", message);
    return { ok: false, warning: `Guardado local OK, pero falló la conexión con Supabase: ${message}` };
  }
}

async function fetchFromSupabase(ownerName?: string): Promise<{ groups: WhatsappGroupItem[]; warning?: string }> {
  if (!supabaseConfigured()) return { groups: [] };
  try {
    const admin = supabaseAdmin();
    let query = admin.from("whatsapp_groups").select("owner, group_id, name, access_url, last_seen_at");
    if (ownerName && ownerName !== "__all__") {
      query = query.eq("owner", ownerName);
    }
    const { data, error } = await query;
    if (error) {
      console.warn("[whatsapp-directory] Supabase read warning:", error.message);
      return { groups: [], warning: `No se pudo consultar Supabase: ${error.message}` };
    }
    if (Array.isArray(data) && data.length > 0) {
      return {
        groups: data.map((d: any) => ({
          id: d.group_id,
          name: d.name,
          domain: detectGroupDomain(d.name),
          inviteUrl: cleanInviteUrl(d.access_url),
          owner: d.owner || ownerName,
          lastSynced: d.last_seen_at,
        })),
      };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { groups: [], warning: `Error de red consultando Supabase: ${message}` };
  }
  return { groups: [] };
}

export async function GET(req: NextRequest) {
  try{await requireActor(req);}catch{return NextResponse.json({error:"Inicia sesión para consultar grupos."},{status:401});}
  const userParam = req.nextUrl.searchParams.get("user");
  const isAll = req.nextUrl.searchParams.get("all") === "1" || userParam === "__all__";

  if (isAll) {
    const localAll = readAllStoredGroups();
    let finalGroups = localAll.groups;
    let warning: string | undefined;

    if (supabaseConfigured()) {
      const remoteAll = await fetchFromSupabase("__all__");
      if (remoteAll.warning) warning = remoteAll.warning;
      if (remoteAll.groups.length > 0) {
        const merged = mergeWhatsappGroups(finalGroups, remoteAll.groups, undefined, { unifyByGroupId: true });
        finalGroups = merged.groups;
      }
    }

    return NextResponse.json(
      {
        groups: finalGroups,
        total: finalGroups.length,
        isAll: true,
        byUser: localAll.byUser,
        ...(warning ? { warning } : {}),
      },
      {
        headers: {
          ...getCorsHeaders(),
          "Cache-Control": "no-store",
        },
      }
    );
  }

  const normUser = normalizePerson(userParam || sessionActor(req) || "Neftali");
  let data = readStoredGroups(normUser);
  let warning: string | undefined;

  if (supabaseConfigured()) {
    const remote = await fetchFromSupabase(normUser);
    if (remote.warning) warning = remote.warning;
    if (remote.groups.length > 0) {
      const merged = mergeWhatsappGroups(data.groups, remote.groups, normUser);
      data = {
        groups: merged.groups,
        lastSynced: remote.groups[0]?.lastSynced || data.lastSynced,
      };
      if (merged.addedCount > 0 || merged.updatedCount > 0) {
        writeStoredGroups(merged.groups, normUser, data.lastSynced);
      }
    }
  }

  return NextResponse.json(
    {
      groups: data.groups,
      owner: normUser,
      lastSynced: data.lastSynced,
      total: data.groups.length,
      ...(warning ? { warning } : {}),
    },
    {
      headers: {
        ...getCorsHeaders(),
        "Cache-Control": "no-store",
      },
    }
  );
}

export async function POST(req: NextRequest) {
  let actor: string;
  try{actor=await requireActor(req);assertSameOrigin(req);}catch{return NextResponse.json({error:"Inicia sesión para actualizar grupos desde ANFETA."},{status:401});}
  try {
    const body = await req.json();
    const incoming: any[] = Array.isArray(body?.groups) ? body.groups : Array.isArray(body) ? body : [];
    const singleRemoveId = typeof body?.removeGroupId === "string" ? body.removeGroupId.trim() : "";
    const batchRemoveIds: string[] = Array.isArray(body?.removeGroupIds)
      ? body.removeGroupIds.map((id: unknown) => String(id || "").trim()).filter(Boolean)
      : [];
    const removeGroupIds = Array.from(new Set([...(singleRemoveId ? [singleRemoveId] : []), ...batchRemoveIds]));
    const isAdminActor = ["John", "Neftali"].includes(normalizePerson(actor));
    const removeAllOwners = Boolean(body?.removeAllOwners) && isAdminActor;

    const userParam = body?.user || req.nextUrl.searchParams.get("user") || actor || "Neftali";
    const normUser = normalizePerson(userParam);
    if(!PERSON_ALIASES[normUser])return NextResponse.json({error:'Selecciona una persona del equipo.'},{status:400});
    if(normUser!==normalizePerson(actor)&&!isAdminActor)return NextResponse.json({error:"No puedes modificar el directorio de otra persona."},{status:403});

    const now = new Date().toISOString();

    // Pure deletion request (single or bulk): remove without re-upserting deleted groups
    if (removeGroupIds.length > 0 && incoming.length === 0) {
      const removeSet = new Set(removeGroupIds);
      removeGroupsFromStoredFiles(removeSet, normUser, removeAllOwners);
      const backup = await backupToSupabase([], now, normUser, removeGroupIds, removeAllOwners);

      return NextResponse.json(
        {
          success: true,
          removedCount: removeGroupIds.length,
          lastSynced: now,
          owner: normUser,
          ...(backup.warning ? { warning: backup.warning } : {}),
        },
        {
          headers: getCorsHeaders(),
        }
      );
    }

    const current = readStoredGroups(normUser);
    const removeSet = new Set(removeGroupIds);
    const baseGroups =
      removeSet.size > 0
        ? current.groups.filter((g) => !removeSet.has(g.id))
        : current.groups;
    const filteredIncoming =
      removeSet.size > 0
        ? incoming.filter((g) => !removeSet.has(String(g?.id || "")))
        : incoming;

    if (removeSet.size > 0) {
      removeGroupsFromStoredFiles(removeSet, normUser, removeAllOwners);
    }

    const mergeResult = mergeWhatsappGroups(baseGroups, filteredIncoming, normUser);

    writeStoredGroups(mergeResult.groups, normUser, now);
    const backup = await backupToSupabase(mergeResult.groups, now, normUser, removeGroupIds, removeAllOwners);

    return NextResponse.json(
      {
        success: true,
        count: mergeResult.groups.length,
        removedCount: removeGroupIds.length,
        addedCount: mergeResult.addedCount,
        updatedCount: mergeResult.updatedCount,
        unchangedCount: mergeResult.unchangedCount,
        lastSynced: now,
        owner: normUser,
        groups: mergeResult.groups,
        ...(backup.warning ? { warning: backup.warning } : {}),
      },
      {
        headers: getCorsHeaders(),
      }
    );
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Error al procesar grupos de WhatsApp.";
    return NextResponse.json({ error: msg }, { status: 500, headers: getCorsHeaders() });
  }
}
