import { randomBytes, scrypt } from "node:crypto";
import { ObjectId } from "mongodb";
import { closeDB, collections, connectDB } from "../src/db.js";
import { createIndexes } from "../src/indexes.js";
import { ensureDefaultDepartments } from "../src/modules/departments/departments.service.js";
import { demoDoctors, demoPatients, demoPrescriptions, reviewComments, symptomsByDepartment } from "./seed-data.js";

const password = process.env.DEMO_PASSWORD;
const clientUrl = (process.env.CLIENT_URL_PUBLIC || "https://caresync-tarek.vercel.app").replace(/\/$/, "");
const licenseImage = `${clientUrl}/samples/bmdc-license-sample.svg`;
const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const SLOT_MINUTES = 30;

if (!password) {
  console.error("Set DEMO_PASSWORD in the .env file before running this script.");
  process.exit(1);
}

let seed = 20261226;
function random() {
  seed = (seed * 1664525 + 1013904223) % 4294967296;
  return seed / 4294967296;
}
function pick(list) {
  return list[Math.floor(random() * list.length)];
}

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

function avatar(name, background) {
  const params = new URLSearchParams({ seed: name, backgroundColor: background });
  return `https://api.dicebear.com/9.x/notionists/svg?${params}`;
}

function dhakaDayStart(offsetDays) {
  const dhakaNow = new Date(Date.now() + DHAKA_OFFSET_MS);
  const midnight = Date.UTC(dhakaNow.getUTCFullYear(), dhakaNow.getUTCMonth(), dhakaNow.getUTCDate());
  return midnight - DHAKA_OFFSET_MS + offsetDays * DAY_MS;
}

function dhakaTime(dayStart, hour, minute = 0) {
  return new Date(dayStart + (hour * 60 + minute) * 60 * 1000);
}

function isFriday(dayStart) {
  return new Date(dayStart + DHAKA_OFFSET_MS).getUTCDay() === 5;
}

function sessionTimes(index) {
  const evening = 16 + (index % 4);
  return index % 3 === 0
    ? [[10, 0], [10, 30], [evening, 0], [evening, 30]]
    : [[evening, 0], [evening, 30], [evening + 1, 0], [evening + 1, 30]];
}

function slotFee(doctor, mode) {
  return mode === "online" ? Math.max(200, doctor.baseFee - 200) : doctor.baseFee;
}

let exitCode = 0;

try {
  await connectDB();
  await createIndexes();
  await ensureDefaultDepartments();

  const departments = await collections.departments.find({}).toArray();
  const departmentBySlug = new Map(departments.map((department) => [department.slug, department]));
  const demoEmails = [...demoDoctors, ...demoPatients].map((person) => person.email);

  const oldUsers = await collections.users
    .find({ $or: [{ isDemo: true }, { email: { $in: demoEmails } }] }, { projection: { _id: 1 } })
    .toArray();
  const oldUserIds = oldUsers.map((user) => user._id);
  const oldDoctors = await collections.doctors
    .find({ $or: [{ isDemo: true }, { userId: { $in: oldUserIds } }] }, { projection: { _id: 1 } })
    .toArray();
  const oldDoctorIds = oldDoctors.map((doctor) => doctor._id);
  const byDemo = { $or: [{ isDemo: true }, { doctorId: { $in: oldDoctorIds } }, { patientId: { $in: oldUserIds } }] };

  await Promise.all([
    collections.reviews.deleteMany(byDemo),
    collections.transactions.deleteMany(byDemo),
    collections.prescriptions.deleteMany(byDemo),
    collections.appointments.deleteMany(byDemo),
    collections.slots.deleteMany({ $or: [{ isDemo: true }, { doctorId: { $in: oldDoctorIds } }] }),
    collections.savedDoctors.deleteMany(byDemo),
    collections.doctors.deleteMany({ _id: { $in: oldDoctorIds } }),
    collections.sessions.deleteMany({ userId: { $in: oldUserIds } }),
    collections.accounts.deleteMany({ userId: { $in: oldUserIds } }),
  ]);
  await collections.users.deleteMany({ _id: { $in: oldUserIds } });
  console.log(`Removed old demo data for ${oldUserIds.length} users.`);

  const passwordHash = await hashPassword(password);
  const now = new Date();
  const users = [];
  const accounts = [];

  const patients = demoPatients.map((patient, index) => {
    const user = {
      _id: new ObjectId(),
      name: patient.name,
      email: patient.email,
      emailVerified: true,
      image: avatar(patient.name, "ffe9a8"),
      role: "patient",
      roleChosen: true,
      isSuspended: false,
      phone: patient.phone,
      medicalHistory: patient.medicalHistory,
      isDemo: true,
      createdAt: new Date(now.getTime() - (120 - index * 5) * DAY_MS),
      updatedAt: now,
    };
    users.push(user);
    return { ...patient, user };
  });

  const doctors = demoDoctors.map((doctor, index) => {
    const photo = avatar(doctor.name, "d9e8ff");
    const department = departmentBySlug.get(doctor.department);
    const joined = new Date(now.getTime() - (150 - index * 4) * DAY_MS);
    const user = {
      _id: new ObjectId(),
      name: doctor.name,
      email: doctor.email,
      emailVerified: true,
      image: photo,
      role: "operator",
      roleChosen: true,
      isSuspended: false,
      isDemo: true,
      createdAt: joined,
      updatedAt: now,
    };
    users.push(user);
    const record = {
      _id: new ObjectId(),
      userId: user._id,
      name: doctor.name,
      email: doctor.email,
      department: doctor.department,
      departmentName: department?.name ?? doctor.department,
      conditions: doctor.conditions,
      qualifications: doctor.qualifications,
      registrationNumber: doctor.registrationNumber,
      experienceYears: doctor.experienceYears,
      clinic: doctor.clinic,
      city: doctor.city,
      baseFee: doctor.baseFee,
      bio: doctor.bio,
      photo,
      licenseImage,
      status: doctor.status,
      isVerified: doctor.isVerified,
      rejectionReason: doctor.rejectionReason ?? null,
      averageRating: 0,
      reviewCount: 0,
      isDemo: true,
      submittedAt: joined,
      approvedAt: doctor.status === "approved" ? new Date(joined.getTime() + 2 * DAY_MS) : null,
      createdAt: joined,
      updatedAt: now,
    };
    return { ...doctor, index, user, record };
  });

  for (const user of users) {
    accounts.push({
      accountId: user._id.toString(),
      userId: user._id,
      providerId: "credential",
      password: passwordHash,
      createdAt: user.createdAt,
      updatedAt: now,
    });
  }

  await collections.users.insertMany(users);
  await collections.accounts.insertMany(accounts);
  await collections.doctors.insertMany(doctors.map((doctor) => doctor.record));
  console.log(`Created ${patients.length} patients and ${doctors.length} doctors.`);

  const approved = doctors.filter((doctor) => doctor.status === "approved");
  const slots = [];
  const appointments = [];
  const transactions = [];
  const reviews = [];

  function makeSlot(doctor, start, mode) {
    const slot = {
      _id: new ObjectId(),
      doctorId: doctor.record._id,
      doctorUserId: doctor.user._id,
      doctorName: doctor.name,
      clinic: doctor.clinic,
      city: doctor.city,
      department: doctor.department,
      start,
      end: new Date(start.getTime() + SLOT_MINUTES * 60 * 1000),
      fee: slotFee(doctor, mode),
      mode,
      isDemo: true,
      createdAt: new Date(start.getTime() - 7 * DAY_MS),
      updatedAt: new Date(start.getTime() - 7 * DAY_MS),
    };
    slots.push(slot);
    return slot;
  }

  function book(slot, doctor, patient, status) {
    const createdAt = new Date(slot.start.getTime() - (1 + Math.floor(random() * 5)) * DAY_MS);
    const paid = status !== "cancelled";
    const appointment = {
      _id: new ObjectId(),
      slotId: slot._id,
      doctorId: doctor.record._id,
      doctorUserId: doctor.user._id,
      doctorName: doctor.name,
      doctorPhoto: doctor.record.photo,
      department: doctor.department,
      departmentName: doctor.record.departmentName,
      clinic: doctor.clinic,
      city: doctor.city,
      registrationNumber: doctor.registrationNumber,
      patientId: patient.user._id,
      patientName: patient.name,
      patientEmail: patient.email,
      slotStart: slot.start,
      slotEnd: slot.end,
      mode: slot.mode,
      fee: slot.fee,
      symptoms: pick(symptomsByDepartment[doctor.department]),
      status,
      paymentStatus: paid ? "paid" : "unpaid",
      isActive: status !== "cancelled",
      holdExpiresAt: null,
      stripeSessionId: null,
      attended: status === "completed" ? true : null,
      isDemo: true,
      createdAt,
      updatedAt: createdAt,
      confirmedAt: paid ? new Date(createdAt.getTime() + 3 * 60 * 1000) : null,
      completedAt: status === "completed" ? slot.end : null,
      cancelledAt: status === "cancelled" ? new Date(createdAt.getTime() + 10 * 60 * 1000) : null,
    };

    if (paid) {
      appointment.stripeSessionId = `cs_demo_${appointment._id.toString()}`;
      transactions.push({
        stripeSessionId: appointment.stripeSessionId,
        paymentIntentId: `pi_demo_${appointment._id.toString()}`,
        appointmentId: appointment._id,
        patientId: patient.user._id,
        patientName: patient.name,
        patientEmail: patient.email,
        doctorId: doctor.record._id,
        doctorName: doctor.name,
        amount: slot.fee,
        currency: "bdt",
        status: "paid",
        isDemo: true,
        createdAt: appointment.confirmedAt,
        paidAt: appointment.confirmedAt,
      });
    }

    appointments.push(appointment);
    return appointment;
  }

  function review(appointment, patient, entry) {
    const [rating, comment] = entry;
    reviews.push({
      appointmentId: appointment._id,
      doctorId: appointment.doctorId,
      patientId: patient.user._id,
      patientName: patient.name,
      patientImage: patient.user.image,
      rating,
      comment,
      isDemo: true,
      createdAt: new Date(appointment.slotEnd.getTime() + (2 + Math.floor(random() * 30)) * 60 * 60 * 1000),
    });
  }

  const mainPatient = patients.find((patient) => patient.key === "main-patient");
  const otherPatients = patients.filter((patient) => patient.key !== "main-patient");
  const bookedFuture = new Set();

  for (const doctor of approved) {
    const times = sessionTimes(doctor.index);
    for (let day = 0; day <= 10; day += 1) {
      const dayStart = dhakaDayStart(day);
      if (isFriday(dayStart)) continue;
      times.forEach(([hour, minute], position) => {
        const start = dhakaTime(dayStart, hour, minute);
        if (start.getTime() <= now.getTime() + 60 * 60 * 1000) return;
        makeSlot(doctor, start, position % 2 === 0 ? "in-person" : "online");
      });
    }

    const pastCount = 5 + Math.floor(random() * 6);
    const usedDays = new Set();
    for (let made = 0; made < pastCount; ) {
      const daysAgo = 2 + Math.floor(random() * 88);
      if (usedDays.has(daysAgo)) continue;
      usedDays.add(daysAgo);
      const dayStart = dhakaDayStart(-daysAgo);
      if (isFriday(dayStart)) continue;
      const [hour, minute] = pick(times);
      const slot = makeSlot(doctor, dhakaTime(dayStart, hour, minute), random() < 0.5 ? "in-person" : "online");
      const patient = pick(otherPatients);
      const status = random() < 0.12 ? "cancelled" : "completed";
      const appointment = book(slot, doctor, patient, status);
      if (status === "completed" && random() < 0.85) {
        review(appointment, patient, pick(reviewComments.slice(0, doctor.isVerified ? 10 : 7)));
      }
      made += 1;
    }
  }

  function futureSlot(doctorKey, mode) {
    return slots.find(
      (slot) =>
        slot.doctorId.equals(doctors.find((doctor) => doctor.key === doctorKey).record._id) &&
        slot.mode === mode &&
        slot.start > now &&
        !bookedFuture.has(slot._id.toString()),
    );
  }

  function bookFuture(doctorKey, patient, mode) {
    const slot = futureSlot(doctorKey, mode);
    if (!slot) return null;
    bookedFuture.add(slot._id.toString());
    const doctor = doctors.find((item) => item.key === doctorKey);
    const appointment = book(slot, doctor, patient, "confirmed");
    appointment.createdAt = new Date(now.getTime() - DAY_MS);
    appointment.confirmedAt = new Date(now.getTime() - DAY_MS + 3 * 60 * 1000);
    appointment.updatedAt = appointment.confirmedAt;
    const transaction = transactions[transactions.length - 1];
    transaction.createdAt = appointment.confirmedAt;
    transaction.paidAt = appointment.confirmedAt;
    return appointment;
  }

  const mainDoctor = doctors.find((doctor) => doctor.key === "main-doctor");
  const mainPastSlot = makeSlot(mainDoctor, dhakaTime(dhakaDayStart(-12), 17, 0), "in-person");
  const mainPast = book(mainPastSlot, mainDoctor, mainPatient, "completed");
  review(mainPast, mainPatient, [5, "Dr. Farhana explained my ECG clearly and gave me a simple plan for diet and walking. Very reassuring."]);

  const neuro = doctors.find((doctor) => doctor.key === "nusrat");
  const neuroPastSlot = makeSlot(neuro, dhakaTime(dhakaDayStart(-5), 18, 0), "online");
  const neuroPast = book(neuroPastSlot, neuro, mainPatient, "completed");
  const prescriptions = [
    [mainPast, demoPrescriptions["main-doctor"]],
    [neuroPast, demoPrescriptions.nusrat],
  ].map(([appointment, content]) => ({
    ...content,
    appointmentId: appointment._id,
    doctorId: appointment.doctorId,
    patientId: appointment.patientId,
    isDemo: true,
    createdAt: appointment.slotEnd,
    updatedAt: appointment.slotEnd,
  }));

  bookFuture("main-doctor", mainPatient, "online");
  bookFuture("mehnaz", mainPatient, "in-person");
  bookFuture("main-doctor", otherPatients[0], "in-person");
  bookFuture("main-doctor", otherPatients[3], "online");
  bookFuture("main-doctor", otherPatients[1], "in-person");

  await collections.slots.insertMany(slots);
  await collections.appointments.insertMany(appointments);
  await collections.transactions.insertMany(transactions);
  await collections.reviews.insertMany(reviews);
  await collections.prescriptions.insertMany(prescriptions);

  for (const doctor of doctors) {
    const own = reviews.filter((item) => item.doctorId.equals(doctor.record._id));
    const total = own.reduce((sum, item) => sum + item.rating, 0);
    await collections.doctors.updateOne(
      { _id: doctor.record._id },
      {
        $set: {
          reviewCount: own.length,
          averageRating: own.length ? Math.round((total / own.length) * 10) / 10 : 0,
        },
      },
    );
  }

  console.log(
    `Created ${slots.length} slots, ${appointments.length} appointments, ${transactions.length} transactions and ${reviews.length} reviews.`,
  );
  console.log("Demo doctor: doctor@caresync.com. Demo patient: patient@caresync.com. Password is DEMO_PASSWORD.");
} catch (error) {
  console.error(`Seeding failed: ${error.message}`);
  exitCode = 1;
} finally {
  await closeDB();
}

process.exit(exitCode);
