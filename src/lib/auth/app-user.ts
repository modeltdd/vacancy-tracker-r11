import type { Queryable } from "../db";
import type { AppUser, AuthIdentity } from "./types";

/** Maps an authenticated identity to an active app_user. Unknown or inactive users get null. */
export async function findActiveAppUser(db: Queryable, identity: AuthIdentity): Promise<AppUser | null> {
  const rows = await db.query<AppUser>(
    `select id, email, role, active from app_user where id = $1 and active`,
    [identity.userId],
  );
  return rows[0] ?? null;
}
