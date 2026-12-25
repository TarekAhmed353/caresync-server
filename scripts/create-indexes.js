import { closeDB, connectDB } from "../src/db.js";
import { createIndexes } from "../src/indexes.js";
import { ensureDefaultDepartments } from "../src/modules/departments/departments.service.js";

let exitCode = 0;

try {
  const dbName = await connectDB();
  await createIndexes();
  await ensureDefaultDepartments();
  console.log(`Indexes are ready in "${dbName}".`);
} catch (error) {
  console.error(`Could not create indexes: ${error.message}`);
  exitCode = 1;
} finally {
  await closeDB();
}

process.exit(exitCode);
