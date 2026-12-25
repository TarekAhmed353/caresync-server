import { closeDB, connectDB } from "../src/db.js";
import { createIndexes } from "../src/indexes.js";

let exitCode = 0;

try {
  const dbName = await connectDB();
  await createIndexes();
  console.log(`Indexes are ready in "${dbName}".`);
} catch (error) {
  console.error(`Could not create indexes: ${error.message}`);
  exitCode = 1;
} finally {
  await closeDB();
}

process.exit(exitCode);
