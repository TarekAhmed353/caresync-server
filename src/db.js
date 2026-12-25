import { MongoClient } from "mongodb";

const uri = process.env.MONGODB_URI;

if (!uri) {
  throw new Error("MONGODB_URI is not set. Add it to the .env file.");
}

const client = new MongoClient(uri);
export const db = client.db(process.env.DB_NAME || "caresync");

export const collections = {
  users: db.collection("user"),
  doctors: db.collection("doctors"),
  departments: db.collection("departments"),
  slots: db.collection("slots"),
  appointments: db.collection("appointments"),
  transactions: db.collection("transactions"),
  prescriptions: db.collection("prescriptions"),
  reviews: db.collection("reviews"),
  savedDoctors: db.collection("savedDoctors"),
  tickets: db.collection("tickets"),
};

export async function connectDB() {
  await client.connect();
  await db.command({ ping: 1 });
  return db.databaseName;
}

export async function closeDB() {
  await client.close();
}
