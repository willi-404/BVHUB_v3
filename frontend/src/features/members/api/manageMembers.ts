import { pb } from "../../../lib/pocketbase"

export function getManagedGroups() {
  return pb.send<{ groups: { id: string; name: string }[] }>("/api/bvhub/admin/groups", { method: "GET" })
}

export function saveMemberGroups(userId: string, groups: string[], expectedGroups: string[], idempotencyKey: string) {
  return pb.send(`/api/bvhub/admin/users/${encodeURIComponent(userId)}/groups`, { method: "PUT", body: { groups, expectedGroups, idempotencyKey } })
}

export function requestMemberDeletion(userId: string, force = false) {
  return pb.send(`/api/bvhub/admin/users/${encodeURIComponent(userId)}/${force ? "force-delete" : "deletion"}`, {
    method: "POST",
    body: { confirmationId: userId },
  })
}
