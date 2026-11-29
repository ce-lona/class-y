import { useQuery } from "@tanstack/react-query";
import { getPlatformCompanyOverview } from "@/lib/platformOverview";

export function usePlatformCompanyOverview(enabled = true) {
  return useQuery({
    queryKey: ["platform-company-overview"],
    queryFn: getPlatformCompanyOverview,
    enabled,
  });
}
