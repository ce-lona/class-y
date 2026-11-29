"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useLogCourseSession, useTrainerStudios, useTrainerStudioSlots } from "@/hooks/useCourseSessions";
import { useMySubstitutions } from "@/hooks/useSubstitutions";
import { formatTimeShort } from "@/lib/format";
import { t } from "@/i18n/de";

/**
 * Ziel der Push-Aktionen „Gegeben“ / „Ausgefallen“: erfasst den Kurs mit der Sitzung der Person
 * und springt zurück zu „Meine Kurse“. Ohne status-Parameter nur zu „Meine Kurse“.
 */
function ConfirmContent() {
  const router = useRouter();
  const params = useSearchParams();
  const slotId = params.get("slot");
  const date = params.get("date");
  const status = params.get("status");
  const { data: slots, isLoading } = useTrainerStudioSlots();
  const { data: studios, isLoading: studiosLoading } = useTrainerStudios();
  const { data: subs } = useMySubstitutions();
  const logSession = useLogCourseSession();
  const started = useRef(false);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (status !== "completed" && status !== "cancelled") {
      router.replace("/courses");
      return;
    }
    if (isLoading || studiosLoading || started.current) return;
    const slot = (slots ?? []).find((s) => s.slot_id === slotId);
    if (!slot || !date) {
      router.replace("/courses");
      return;
    }
    // Teilnehmerzahl als Pflichtfeld oder Kursspecial ohne Format: Angaben in „Meine Kurse“ ergänzen.
    const mode = (studios ?? []).find((st) => st.studio_id === slot.studio_id)?.participants_mode ?? "off";
    if (status === "completed" && (mode === "required" || !slot.course_type_id)) {
      router.replace("/courses");
      return;
    }
    started.current = true;
    const isSubstitute = (subs ?? []).some(
      (s) => s.direction === "incoming" && s.status === "accepted" && s.course_plan_slot_id === slotId && s.date === date
    );
    logSession
      .mutateAsync({
        studio_id: slot.studio_id,
        course_plan_slot_id: slot.slot_id,
        course_type_id: slot.course_type_id,
        date,
        start_time: formatTimeShort(slot.start_time),
        end_time: formatTimeShort(slot.end_time),
        is_substitution: isSubstitute,
        status,
        notes: null,
      })
      .then(() => router.replace("/courses"))
      .catch((e) => {
        console.error(e);
        setError(true);
      });
  }, [status, isLoading, studiosLoading, slots, studios, subs, slotId, date, logSession, router]);

  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center">
      <p className="text-muted-foreground">{error ? t.push.confirmError : t.common.loading}</p>
      {error && (
        <Link href="/courses" className="font-semibold text-primary hover:underline">
          {t.trainer.backToCourses}
        </Link>
      )}
    </div>
  );
}

export default function ConfirmCoursePage() {
  return (
    <Suspense fallback={<p className="p-8 text-center text-muted-foreground">{t.common.loading}</p>}>
      <ConfirmContent />
    </Suspense>
  );
}
