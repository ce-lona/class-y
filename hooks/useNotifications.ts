import { useEffect, useRef } from "react";
import { useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMyContracts } from "@/hooks/useContracts";
import { useTrainerStudios } from "@/hooks/useCourseSessions";
import { useContractFormats } from "@/hooks/useCourseTypeGroups";
import { getCourseTypes, isCourseTypeApproved, type CourseType } from "@/lib/courseTypes";
import { allowedCourseTypeIds, getCourseTypeGroups, type CourseTypeGroup } from "@/lib/courseTypeGroups";
import { useActingUserId } from "@/hooks/useViewAs";
import {
  getMyNotifications,
  getMyNotificationSettings,
  getMyOpenSubFilter,
  getNotificationDeliveryLive,
  markMyNotificationsRead,
  previewOpenSubFilter,
  saveMyNotificationSettings,
  saveMyOpenSubFilter,
  subscribeMyNotifications,
  type AppNotification,
  type NotificationSettings,
  type NotificationSettingsPatch,
  type OpenSubFilter,
} from "@/lib/notifications";

export function useMyNotificationSettings(enabled = true) {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["notification-settings", userId],
    queryFn: getMyNotificationSettings,
    enabled: enabled && !!userId,
  });
}

/** Versand von Push/Mail eingeschaltet? Ändert sich selten (nur durch jd), daher lange gültig. */
export function useNotificationDeliveryLive(enabled = true) {
  return useQuery({
    queryKey: ["notification-delivery-live"],
    queryFn: getNotificationDeliveryLive,
    enabled,
    staleTime: 10 * 60_000,
  });
}

export function useSaveMyNotificationSettings() {
  const queryClient = useQueryClient();
  const userId = useActingUserId();
  return useMutation({
    mutationFn: (patch: NotificationSettingsPatch) => saveMyNotificationSettings(patch),
    onMutate: (patch) => {
      // Sofort anzeigen, was angeklickt wurde.
      const { setup_done: _setupDone, ...rest } = patch;
      void _setupDone;
      queryClient.setQueryData<NotificationSettings>(["notification-settings", userId], (old) =>
        old ? { ...old, ...rest } : old
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["notification-settings"] }),
  });
}

export function useMyOpenSubFilter(enabled = true) {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["open-sub-filter", userId],
    queryFn: getMyOpenSubFilter,
    enabled: enabled && !!userId,
  });
}

export function useSaveMyOpenSubFilter() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (filter: OpenSubFilter) => saveMyOpenSubFilter(filter),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["open-sub-filter"] }),
        // Was in den offenen Vertretungen als passend gilt, hängt am Filter.
        queryClient.invalidateQueries({ queryKey: ["substitutions", "open"] }),
      ]);
    },
  });
}

/** Vorschau „hätte dich im Vormonat N-mal benachrichtigt“ für den Filter im Entwurf. */
export function useOpenSubFilterPreview(filter: OpenSubFilter | null) {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["open-sub-filter-preview", userId, filter],
    queryFn: () => previewOpenSubFilter(filter!),
    enabled: !!userId && !!filter,
    placeholderData: (prev) => prev,
  });
}

export function useMyNotifications(enabled = true) {
  const userId = useActingUserId();
  return useQuery({
    queryKey: ["app-notifications", userId],
    queryFn: getMyNotifications,
    enabled: enabled && !!userId,
    // Falls Realtime nicht durchkommt.
    refetchInterval: 120_000,
  });
}

export function useMarkNotificationsRead() {
  const queryClient = useQueryClient();
  const userId = useActingUserId();
  return useMutation({
    mutationFn: (ids?: string[]) => markMyNotificationsRead(ids),
    onMutate: (ids) => {
      const now = new Date().toISOString();
      queryClient.setQueryData<AppNotification[]>(["app-notifications", userId], (old) =>
        old?.map((n) => (!n.read_at && (!ids || ids.includes(n.id)) ? { ...n, read_at: now } : n))
      );
    },
    onSettled: () => queryClient.invalidateQueries({ queryKey: ["app-notifications"] }),
  });
}

/**
 * Neue Nachrichten live: Liste neu laden und den Aufrufer informieren (Hinweis unten rechts).
 * Nur für die eigene Sitzung, nicht bei „Als Person ansehen“.
 */
export function useNotificationStream(userId: string | null | undefined, onNew: (n: AppNotification) => void) {
  const queryClient = useQueryClient();
  const onNewRef = useRef(onNew);
  useEffect(() => {
    onNewRef.current = onNew;
  }, [onNew]);
  useEffect(() => {
    if (!userId) return;
    return subscribeMyNotifications(userId, (n) => {
      void queryClient.invalidateQueries({ queryKey: ["app-notifications"] });
      // Ausschreibungen und Anfragen ändern auch die Listen in „Meine Kurse“.
      if (n.category === "sub_direct" || n.category === "sub_open") {
        void queryClient.invalidateQueries({ queryKey: ["substitutions"] });
      }
      onNewRef.current(n);
    });
  }, [userId, queryClient]);
}

/** Auswahl für den Filter je Firma mit aktiver Vereinbarung: Studios, Formate, Gruppen. */
export interface FilterCompanyOptions {
  companyId: string;
  companyName: string;
  studios: { id: string; name: string }[];
  types: CourseType[];
  groups: CourseTypeGroup[];
  /** Formate aus der Vereinbarung; null = alle. */
  allowed: Set<string> | null;
}

export function useOpenSubFilterOptions(enabled = true): { companies: FilterCompanyOptions[]; isLoading: boolean } {
  const { data: contracts, isLoading: contractsLoading } = useMyContracts();
  const { data: studios, isLoading: studiosLoading } = useTrainerStudios();
  const active = useMemo(() => (contracts ?? []).filter((c) => c.status === "active"), [contracts]);
  const companyIds = useMemo(() => [...new Set(active.map((c) => c.company_id))], [active]);
  const { data: formats } = useContractFormats(enabled ? active.map((c) => c.id) : []);
  const types = useQueries({
    queries: companyIds.map((id) => ({
      queryKey: ["course-types", id],
      queryFn: () => getCourseTypes(id),
      enabled,
    })),
  });
  const groups = useQueries({
    queries: companyIds.map((id) => ({
      queryKey: ["course-type-groups", id],
      queryFn: () => getCourseTypeGroups(id),
      enabled,
    })),
  });

  const companies = companyIds.map((companyId, i) => {
    const companyGroups = groups[i]?.data ?? [];
    const contractsHere = active.filter((c) => c.company_id === companyId);
    // Mehrere Vereinbarungen bei einer Firma: zusammen; eine ohne Einschränkung = alle.
    let allowed: Set<string> | null = new Set();
    for (const c of contractsHere) {
      const f = formats?.find((x) => x.contract_id === c.id);
      const set = allowedCourseTypeIds(f, companyGroups);
      if (!set) {
        allowed = null;
        break;
      }
      set.forEach((id) => allowed!.add(id));
    }
    return {
      companyId,
      companyName: contractsHere[0]?.company_name ?? "",
      studios: (studios ?? [])
        .filter((s) => s.company_id === companyId)
        .map((s) => ({ id: s.studio_id, name: s.studio_name })),
      types: (types[i]?.data ?? []).filter(isCourseTypeApproved),
      groups: companyGroups,
      allowed,
    };
  });
  return {
    companies,
    isLoading: contractsLoading || studiosLoading || types.some((q) => q.isLoading) || groups.some((q) => q.isLoading),
  };
}
