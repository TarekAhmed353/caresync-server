export const HOLD_MINUTES = 35;
export const MAX_OPEN_HOLDS = 3;

export function toAppointmentResponse(appointment, { includeSession = false } = {}) {
  if (!appointment) return null;
  const { _id, slotId, doctorId, doctorUserId, patientId, isDemo, stripeSessionId, stripeSessionUrl, ...rest } = appointment;
  return {
    id: _id.toString(),
    slotId: slotId?.toString(),
    doctorId: doctorId?.toString(),
    patientId: patientId?.toString(),
    ...rest,
    ...(includeSession ? { hasCheckout: Boolean(stripeSessionId) } : {}),
  };
}

export function canView(appointment, user) {
  if (user.role === "admin") return true;
  if (user.role === "patient") return appointment.patientId.equals(user._id);
  if (user.role === "operator") return appointment.doctorUserId.equals(user._id);
  return false;
}
