const DHAKA_OFFSET_MS = 6 * 60 * 60 * 1000;

export function lastMonths(count) {
  const now = new Date(Date.now() + DHAKA_OFFSET_MS);
  return Array.from({ length: count }, (_, index) => {
    const date = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - (count - 1 - index), 1));
    return {
      key: date.toISOString().slice(0, 7),
      label: date.toLocaleString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" }),
      start: new Date(date.getTime() - DHAKA_OFFSET_MS),
    };
  });
}

export function monthKey(field) {
  return { $dateToString: { date: field, format: "%Y-%m", timezone: "Asia/Dhaka" } };
}

export function mergeMonths(months, appointments, revenue) {
  const appointmentsByMonth = new Map(appointments.map((item) => [item.month, item.appointments]));
  const revenueByMonth = new Map(revenue.map((item) => [item.month, item.revenue]));
  return months.map(({ key, label }) => ({
    month: key,
    label,
    appointments: appointmentsByMonth.get(key) ?? 0,
    revenue: revenueByMonth.get(key) ?? 0,
  }));
}
