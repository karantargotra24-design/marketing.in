/** Appointment types and statuses (shared by server actions and UI). */
export const APPOINTMENT_KINDS = { test_drive: "Test drive", site_visit: "Site visit", meeting: "Meeting", call: "Call", consultation: "Consultation", other: "Other" } as const;
export type AppointmentKind = keyof typeof APPOINTMENT_KINDS;
export const APPOINTMENT_STATUS = { scheduled: "Scheduled", completed: "Completed", cancelled: "Cancelled", no_show: "No-show" } as const;
export type AppointmentStatus = keyof typeof APPOINTMENT_STATUS;
