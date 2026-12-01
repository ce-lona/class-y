import type { MonitoringRow, MonitoringStatus } from "@/lib/monitoring";

/** Eine Person in einer Kurszeile der Admin-Kursliste. */
export interface CourseGroupPerson {
  /** Zugehörige Monitoring-Zeile (bei der Team-Teach-Partner:in aus dem Plan die Zeile der ersten Person). */
  row: MonitoringRow;
  trainerId: string | null;
  name: string | null;
  email: string | null;
  /** Hat „nicht gegeben“ eingetragen, der Kurs fand aber mit der anderen Person statt. */
  absent: boolean;
}

/**
 * Ein Kurs in der Admin-Kursliste: eine Zeile pro Termin, auch bei Team Teach. Bei Team Teach hat
 * jede Person ihren eigenen Eintrag (bzw. der offene Plan-Termin trägt die Partner:in mit); diese
 * Einträge werden hier zu einem Kurs zusammengefasst, alle Personen gleichwertig.
 */
export interface CourseGroup {
  key: string;
  rows: MonitoringRow[];
  /** Zeile für Datum, Kurs, Studio (erste Person, die nicht „nicht gegeben“ hat). */
  main: MonitoringRow;
  people: CourseGroupPerson[];
  status: MonitoringStatus;
  isTeamTeach: boolean;
}

// Welcher Status für den ganzen Kurs gilt, wenn die Personen verschiedene haben.
const STATUS_PRIORITY: MonitoringStatus[] = ["overdue", "completed", "planned", "cancelled", "not_given"];

function groupKey(row: MonitoringRow): string {
  if (row.course_plan_slot_id) return `slot:${row.course_plan_slot_id}:${row.course_date}`;
  // Ad-hoc-Team-Teach (Anfrage bestätigt): beide Einträge haben Datum, Zeit, Studio und Kurstyp gemeinsam.
  return `adhoc:${row.course_date}:${row.start_time}:${row.studio_id}:${row.course_type_id ?? row.row_key}`;
}

/** Fasst Monitoring-Zeilen zu Kursen zusammen; Reihenfolge wie die erste Zeile jedes Kurses. */
export function groupMonitoringRows(rows: MonitoringRow[]): CourseGroup[] {
  const byKey = new Map<string, MonitoringRow[]>();
  for (const row of rows) {
    const key = groupKey(row);
    const list = byKey.get(key);
    if (list) list.push(row);
    else byKey.set(key, [row]);
  }

  return [...byKey.entries()].map(([key, groupRows]) => {
    const people: CourseGroupPerson[] = [];
    for (const row of groupRows) {
      people.push({
        row,
        trainerId: row.trainer_id,
        name: row.trainer_name,
        email: row.trainer_email,
        absent: row.status === "not_given",
      });
      if (row.team_teach_partner_name) {
        people.push({
          row,
          trainerId: row.team_teach_partner_id ?? null,
          name: row.team_teach_partner_name,
          email: null,
          absent: false,
        });
      }
    }
    // Wer dabei war, zuerst.
    people.sort((a, b) => Number(a.absent) - Number(b.absent));

    const present = groupRows.filter((r) => r.status !== "not_given");
    const main = present[0] ?? groupRows[0];
    const statuses = new Set(groupRows.map((r) => r.status));
    const status = STATUS_PRIORITY.find((s) => statuses.has(s)) ?? main.status;

    return { key, rows: groupRows, main, people, status, isTeamTeach: people.length > 1 };
  });
}
