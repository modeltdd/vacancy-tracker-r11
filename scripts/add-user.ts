/**
 * Register a Supabase Auth user in the app (role + scope). The user must already exist in
 * Supabase Auth (Dashboard → Authentication → Add user); pass its UUID here.
 *
 *   npm run db:add-user -- <auth-user-uuid> <email> admin
 *   npm run db:add-user -- <auth-user-uuid> <email> staff --province "<ชื่อจังหวัด>"
 */
import { openDb } from "../src/lib/db";

const [id, email, role, flag, value] = process.argv.slice(2);
if (!id || !email || !["admin", "staff"].includes(role)) {
  console.error('usage: db:add-user -- <uuid> <email> admin|staff [--province "<name>"]');
  process.exit(2);
}
const db = await openDb();
try {
  await db.transaction(async (tx) => {
    await tx.query(
      `insert into app_user (id, email, role) values ($1, $2, $3)
       on conflict (id) do update set email = excluded.email, role = excluded.role, active = true`,
      [id, email, role],
    );
    if (flag === "--province") {
      const [p] = await tx.query<{ id: number }>(`select id from province where name = $1`, [value]);
      if (!p) throw new Error(`province not found: ${value}`);
      await tx.query(`insert into user_scope (user_id, province_id) values ($1, $2)`, [id, p.id]);
    }
  });
  console.log(`ok: ${email} (${role})`);
} finally {
  await db.close();
}
