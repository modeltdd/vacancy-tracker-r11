import type { AppUser } from "../auth/types";

/**
 * SQL predicate limiting rows of `vacancy v` to what the user may see.
 * Admin: everything. Staff: vacancies whose province or unit is in user_scope.
 * Vacancies with unknown province/unit are therefore admin-only.
 * `p` is the 1-based index to use for the user-id parameter.
 */
export function scopePredicate(user: AppUser, p: number): { sql: string; params: unknown[] } {
  if (user.role === "admin") return { sql: "true", params: [] };
  return {
    sql: `exists (select 1 from user_scope us
                  where us.user_id = $${p}
                    and (us.province_id = v.province_id or us.unit_id = v.unit_id))`,
    params: [user.id],
  };
}
