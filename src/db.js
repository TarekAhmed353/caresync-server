import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is not set. Add it to the .env file.");
}

const dbName = process.env.DB_NAME || "caresync";

const options = {
  serverSelectionTimeoutMS: 10000,
  maxIdleTimeMS: 60000,
};

let connection = null;

export function getClient() {
  if (connection && !connection.closed) {
    return connection.client;
  }

  const next = { client: new MongoClient(uri, options), closed: false };
  next.client.on("topologyClosed", () => {
    next.closed = true;
  });
  connection = next;

  return next.client;
}

export function getDb() {
  return getClient().db(dbName);
}

export const db = new Proxy(
  {},
  {
    get(_, property) {
      const target = getDb();
      const value = Reflect.get(target, property, target);
      return typeof value === "function" ? value.bind(target) : value;
    },
  },
);

const collectionNames = {
  users: "user",
  accounts: "account",
  sessions: "session",
  verifications: "verification",
  doctors: "doctors",
  departments: "departments",
  slots: "slots",
  appointments: "appointments",
  transactions: "transactions",
  prescriptions: "prescriptions",
  reviews: "reviews",
  savedDoctors: "savedDoctors",
  tickets: "tickets",
};

export const collections = Object.defineProperties(
  {},
  Object.fromEntries(
    Object.entries(collectionNames).map(([key, name]) => [
      key,
      { enumerable: true, get: () => getDb().collection(name) },
    ]),
  ),
);

export async function connectDB() {
  await getClient().connect();
  await getDb().command({ ping: 1 });
  return dbName;
}

export async function closeDB() {
  if (connection) {
    await connection.client.close();
  }
}
