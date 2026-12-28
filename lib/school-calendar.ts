/**
 * Builds one school timeline from data the portal already has: assignment
 * due dates, attendance days and announcements. Used by the student and
 * teacher Calendar sections and the student overview "Coming up" panel, so
 * every workspace shows the same dates in the same order.
 */

export type SchoolCalendarEvent = {
  id: string;
  kind: "assignment" | "attendance" | "announcement";
  kindLabel: string;
  title: string;
  detail: string;
  date: Date;
  past: boolean;
};

type CalendarAssignment = {
  id: string;
  title: string;
  due_at: string | null;
  subjectName?: string;
  /** Truthy when the student already submitted (boolean or submission object). */
  submitted?: unknown;
};

type CalendarAttendance = {
  id: string;
  date?: string | null;
  title?: string | null;
  status?: string;
};

type CalendarAnnouncement = {
  id: string;
  title: string;
  published_at: string | null;
};

function startOfDay(date: Date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  return copy;
}

export function schoolCalendarEvents({
  assignments = [],
  attendance = [],
  announcements = [],
  now = new Date(),
}: {
  assignments?: CalendarAssignment[];
  attendance?: CalendarAttendance[];
  announcements?: CalendarAnnouncement[];
  now?: Date;
}): SchoolCalendarEvent[] {
  const today = startOfDay(now);
  const events: SchoolCalendarEvent[] = [];

  for (const assignment of assignments) {
    if (!assignment.due_at) continue;
    const date = new Date(assignment.due_at);
    if (Number.isNaN(date.getTime())) continue;
    events.push({
      id: `assignment-${assignment.id}`,
      kind: "assignment",
      kindLabel: assignment.submitted ? "Submitted" : "Due date",
      title: assignment.title,
      detail: [assignment.subjectName ?? "Assignment", assignment.submitted ? "Already submitted" : "Submission due"].join(" · "),
      date,
      past: startOfDay(date) < today,
    });
  }

  for (const record of attendance) {
    if (!record.date) continue;
    const date = new Date(record.date);
    if (Number.isNaN(date.getTime())) continue;
    events.push({
      id: `attendance-${record.id}`,
      kind: "attendance",
      kindLabel: "Attendance",
      title: record.title || "Attendance recorded",
      detail: record.status ? `Marked ${record.status}` : "Attendance was recorded for this day",
      date,
      past: startOfDay(date) < today,
    });
  }

  for (const announcement of announcements) {
    if (!announcement.published_at) continue;
    const date = new Date(announcement.published_at);
    if (Number.isNaN(date.getTime())) continue;
    events.push({
      id: `announcement-${announcement.id}`,
      kind: "announcement",
      kindLabel: "Announcement",
      title: announcement.title,
      detail: "Published by the school",
      date,
      past: startOfDay(date) < today,
    });
  }

  return events.sort((a, b) => a.date.getTime() - b.date.getTime());
}
