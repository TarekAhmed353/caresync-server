import { collections } from "./db.js";

export async function createIndexes() {
  await Promise.all([
    collections.users.createIndex({ email: 1 }, { unique: true }),
    collections.users.createIndex({ role: 1 }),
    collections.departments.createIndex({ slug: 1 }, { unique: true }),
    collections.doctors.createIndex({ userId: 1 }, { unique: true }),
    collections.doctors.createIndex({ status: 1, department: 1, baseFee: 1 }),
    collections.doctors.createIndex({ status: 1, city: 1 }),
    collections.doctors.createIndex({ status: 1, averageRating: -1 }),
    collections.slots.createIndex({ doctorId: 1, start: 1 }),
    collections.slots.createIndex({ doctorId: 1, end: 1 }),
    collections.appointments.createIndex(
      { slotId: 1 },
      {
        unique: true,
        partialFilterExpression: { isActive: true },
        name: "one_active_appointment_per_slot",
      },
    ),
    collections.appointments.createIndex({ patientId: 1, createdAt: -1 }),
    collections.appointments.createIndex({ doctorId: 1, slotStart: 1 }),
    collections.appointments.createIndex({ status: 1, paymentStatus: 1, holdExpiresAt: 1 }),
    collections.transactions.createIndex(
      { stripeSessionId: 1 },
      { unique: true },
    ),
    collections.transactions.createIndex({ patientId: 1, createdAt: -1 }),
    collections.transactions.createIndex({ doctorId: 1, createdAt: -1 }),
    collections.prescriptions.createIndex({ appointmentId: 1 }, { unique: true }),
    collections.reviews.createIndex({ appointmentId: 1 }, { unique: true }),
    collections.reviews.createIndex({ doctorId: 1, createdAt: -1 }),
    collections.savedDoctors.createIndex(
      { patientId: 1, doctorId: 1 },
      { unique: true },
    ),
    collections.tickets.createIndex({ createdAt: -1 }),
  ]);
}
