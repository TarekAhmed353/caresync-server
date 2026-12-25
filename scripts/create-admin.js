import { randomBytes, scrypt } from "node:crypto";
import { closeDB, collections, connectDB, db } from "../src/db.js";

const email = (process.env.ADMIN_EMAIL || "admin@caresync.com").trim().toLowerCase();
const password = process.env.ADMIN_PASSWORD;
const name = process.env.ADMIN_NAME || "CareSync Admin";

function hashPassword(plain) {
  const salt = randomBytes(16).toString("hex");
  return new Promise((resolve, reject) => {
    scrypt(
      plain.normalize("NFKC"),
      salt,
      64,
      { N: 16384, r: 16, p: 1, maxmem: 128 * 16384 * 16 * 2 },
      (error, key) => (error ? reject(error) : resolve(`${salt}:${key.toString("hex")}`)),
    );
  });
}

if (!password) {
  console.error("Set ADMIN_PASSWORD in the .env file before running this script.");
  process.exit(1);
}

let exitCode = 0;

try {
  await connectDB();

  const now = new Date();
  const passwordHash = await hashPassword(password);
  const accounts = db.collection("account");
  let user = await collections.users.findOne({ email });

  if (!user) {
    const result = await collections.users.insertOne({
      name,
      email,
      emailVerified: true,
      image: null,
      role: "admin",
      roleChosen: true,
      isSuspended: false,
      createdAt: now,
      updatedAt: now,
    });
    user = { _id: result.insertedId };
    console.log(`Created admin user ${email}.`);
  } else {
    await collections.users.updateOne(
      { _id: user._id },
      { $set: { role: "admin", roleChosen: true, isSuspended: false, updatedAt: now } },
    );
    console.log(`${email} already existed. Role set to admin.`);
  }

  await accounts.updateOne(
    { userId: user._id, providerId: "credential" },
    {
      $set: { password: passwordHash, updatedAt: now },
      $setOnInsert: {
        accountId: user._id.toString(),
        userId: user._id,
        providerId: "credential",
        createdAt: now,
      },
    },
    { upsert: true },
  );

  console.log("Admin password is set. You can now log in with email and password.");
} catch (error) {
  console.error(`Could not create the admin: ${error.message}`);
  exitCode = 1;
} finally {
  await closeDB();
}

process.exit(exitCode);
