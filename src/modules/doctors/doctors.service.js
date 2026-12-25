import { collections } from "../../db.js";

export const PUBLIC_DOCTOR_PROJECTION = {
  licenseImage: 0,
  rejectionReason: 0,
  email: 0,
  userId: 0,
  isDemo: 0,
};

export function toPublicDoctor(doctor) {
  const {
    _id,
    licenseImage,
    rejectionReason,
    email,
    userId,
    isDemo,
    ...rest
  } = doctor;
  return { id: _id.toString(), ...rest };
}

export function toOwnDoctor(doctor) {
  if (!doctor) return null;
  const { _id, userId, ...rest } = doctor;
  return { id: _id.toString(), userId: userId.toString(), ...rest };
}

export function findDoctorByUser(userId) {
  return collections.doctors.findOne({ userId });
}
