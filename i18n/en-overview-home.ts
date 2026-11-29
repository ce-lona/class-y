// English texts for the overview as a welcome page. Counterpart of de-overview-home.ts.
import type { Messages } from "./types";

export const overviewHomeEn: Messages["overviewHome"] = {
  hello: {
    morning: "Good morning, {name}",
    day: "Hello, {name}",
    evening: "Good evening, {name}",
  },
  helloNoName: {
    morning: "Good morning",
    day: "Hello",
    evening: "Good evening",
  },

  allDone: "All done, nothing is waiting for you.",
  weekStatus: "This week {done} of {total} classes are logged",
  weekNothingOverdue: ", nothing is overdue.",
  weekOverdueOne: ", {count} class is overdue.",
  weekOverdue: ", {count} classes are overdue.",
  weekEmpty: "No classes are scheduled this week.",
  todayAheadOne: "{count} more class today.",
  todayAhead: "{count} more classes today.",
  todayOpenOne: "{count} class from today still needs logging.",
  todayOpen: "{count} classes from today still need logging.",

  pillCompleted: "{done} of {total} logged",

  reviewTitle: "To review",
  reviewEmptyTitle: "Nothing open",
  reviewEmptyText: "Classes, contracts and credit notes are reviewed.",

  weekTitle: "This week",
  weekDone: "of {total} classes logged",
  legendCompleted: "Logged",
  legendOpen: "{count} still open",
  legendOverdue: "{count} overdue",
  legendCancelled: "{count} cancelled",
  overdueLabel: "Overdue",
  overdueNone: "Everything logged",
  overdueSome: "Past sessions without an entry",
  substitutionsLabel: "Substitutions",
  substitutionsHint: "Taught by other trainers",
  openSubsTitle: "Posted, nobody has taken over yet",
  openSubsBadge: "Open",

  todayTitle: "Today",
  allCourses: "All classes",
  todayNext: "Next: {course} at {time}, {studio}",
  todayOpenFootOne: "1 class from today still needs logging.",
  todayOpenFoot: "{count} classes from today still need logging.",
  todayAllDone: "All classes from today are logged.",
};
