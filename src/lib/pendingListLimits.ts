/** Active tasks that count toward the product cap. Archived rows do not. */
export const MAX_ACTIVE_PENDING_TASKS = 500;

/** Hard ceiling for one save, including archived rows. */
export const MAX_TOTAL_PENDING_TASKS = 4000;

/**
 * Matches octet_length(values::text) and octet_length(p_patch::text) in
 * supabase/migrations/202612050001_pending_list_capacity.sql.
 */
export const MAX_PREFERENCE_JSON_BYTES = 4000000;

/** Leave room for Postgres jsonb text differing slightly from JSON.stringify. */
export const MAX_PENDING_PATCH_BYTES = 3500000;

export function describePendingList(payload: unknown): { count: number; activeCount: number; problem: string | null } {
  if (!Array.isArray(payload)) {
    return { count: 0, activeCount: 0, problem: 'Lista de pendientes inválida (0 elementos).' };
  }
  const count = payload.length;
  const activeCount = payload.filter((item) => {
    if (!item || typeof item !== 'object') return false;
    return !Boolean((item as { isArchived?: unknown }).isArchived);
  }).length;
  const problem =
    activeCount > MAX_ACTIVE_PENDING_TASKS || count > MAX_TOTAL_PENDING_TASKS
      ? `Lista de pendientes inválida (${count} elementos).`
      : null;
  return { count, activeCount, problem };
}
