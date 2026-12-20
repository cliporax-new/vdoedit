import { useQuery } from "@tanstack/react-query";
import { useServerFn } from "@tanstack/react-start";
import { adminAccess } from "@/lib/admin.functions";

export function useAdminAccess(userId: string | undefined) {
  const check = useServerFn(adminAccess);
  return useQuery({ queryKey: ["admin-access", userId], queryFn: () => check(), enabled: Boolean(userId), staleTime: 60000, retry: false });
}