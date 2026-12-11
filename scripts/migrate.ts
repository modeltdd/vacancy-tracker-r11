import { openDb } from "../src/lib/db";
import { migrate } from "../src/lib/db/migrate";

const db = await openDb();
try {
  const applied = await migrate(db);
  console.log(applied.length ? `applied: ${applied.join(", ")}` : "schema is up to date");
} finally {
  await db.close();
}
