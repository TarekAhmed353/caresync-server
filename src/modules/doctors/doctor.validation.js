import { CITIES, MAX_FEE, MIN_FEE } from "../../constants.js";
import {
  checkLength,
  cleanMultiline,
  cleanText,
  isHttpsUrl,
  toInt,
} from "../../lib/validate.js";
import { findActiveDepartment } from "../departments/departments.service.js";

export async function validateDoctorProfile(body = {}) {
  const errors = {};

  const department = await findActiveDepartment(body.department);
  if (!department) errors.department = "Please choose a department.";

  const conditions = Array.isArray(body.conditions)
    ? [...new Set(body.conditions.map(cleanText).filter(Boolean))]
    : [];
  if (conditions.length < 1) {
    errors.conditions = "Add at least one condition you treat.";
  } else if (conditions.length > 12) {
    errors.conditions = "Add up to 12 conditions.";
  } else if (conditions.some((item) => item.length > 40)) {
    errors.conditions = "Each condition must be 40 characters or less.";
  }

  const qualifications = cleanText(body.qualifications);
  checkLength(errors, "qualifications", qualifications, "Qualifications", 2, 200);

  const registrationNumber = cleanText(body.registrationNumber).toUpperCase();
  if (!/^[A-Z]{1,3}-?\d{4,8}$/.test(registrationNumber)) {
    errors.registrationNumber = "Enter a BMDC registration number like A-12345.";
  }

  const experienceYears = toInt(body.experienceYears);
  if (experienceYears === null || experienceYears < 0 || experienceYears > 60) {
    errors.experienceYears = "Experience must be a whole number from 0 to 60.";
  }

  const clinic = cleanText(body.clinic);
  checkLength(errors, "clinic", clinic, "Clinic or hospital", 3, 120);

  const city = cleanText(body.city);
  if (!CITIES.includes(city)) errors.city = "Please choose a city.";

  const baseFee = toInt(body.baseFee);
  if (baseFee === null || baseFee < MIN_FEE || baseFee > MAX_FEE) {
    errors.baseFee = `Fee must be a whole number from ${MIN_FEE} to ${MAX_FEE} BDT.`;
  }

  const bio = cleanMultiline(body.bio);
  checkLength(errors, "bio", bio, "Bio", 30, 1200);

  const photo = body.photo ? String(body.photo) : "";
  if (photo && !isHttpsUrl(photo)) errors.photo = "Photo must be an https link.";

  const licenseImage = body.licenseImage ? String(body.licenseImage) : "";
  if (!isHttpsUrl(licenseImage)) errors.licenseImage = "Please upload your license image.";

  return {
    errors,
    value: {
      department: department?.slug,
      departmentName: department?.name,
      conditions,
      qualifications,
      registrationNumber,
      experienceYears,
      clinic,
      city,
      baseFee,
      bio,
      photo: photo || null,
      licenseImage,
    },
  };
}
