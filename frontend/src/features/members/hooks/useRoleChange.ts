import { useMutation, useQueryClient } from "@tanstack/react-query"
import { dashboardKeys, eventKeys, memberKeys, paymentKeys } from "../../../lib/queryKeys"
import { changeMemberRole } from "../api/roleChange"

export function useRoleChange() {
  const client = useQueryClient()
  return useMutation({
    mutationFn: changeMemberRole,
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: memberKeys.all })
      void client.invalidateQueries({ queryKey: paymentKeys.all })
      void client.invalidateQueries({ queryKey: eventKeys.all })
      void client.invalidateQueries({ queryKey: dashboardKeys.all })
    },
  })
}
