import { pb } from "../../../lib/pocketbase"
import type { Role } from "../../auth/policy"

export interface RoleUpgradeRow {
  paymentId: string
  registrationId: string
  eventId: string
  eventTitle: string
  eventStart: string
  registeredAt: string
  originalAmountCents: number
  originalStatus: "PAID" | "UNPAID"
  waived: boolean
}

export interface RoleUpgradePreview {
  userId: string
  month: string
  monthStart: string
  monthEnd: string
  items: RoleUpgradeRow[]
  waivedCount: number
  waivedAmountCents: number
  alreadyPaidCount: number
  alreadyPaidAmountCents: number
  previewFingerprint: string
}

export function getRoleUpgradePreview(userId: string): Promise<RoleUpgradePreview> {
  return pb.send<RoleUpgradePreview>(`/api/bvhub/admin/users/${encodeURIComponent(userId)}/role-change-preview?role=MEMBER`, { method: "GET" })
}

export function changeMemberRole(input: { userId: string; role: Role; preview?: RoleUpgradePreview; idempotencyKey?: string }) {
  return pb.send(`/api/bvhub/admin/users/${encodeURIComponent(input.userId)}/role`, {
    method: "PATCH",
    body: { role: input.role, confirmation: "ROLE_CHANGE", ...(input.preview ? { month: input.preview.month, previewFingerprint: input.preview.previewFingerprint, idempotencyKey: input.idempotencyKey } : {}) },
  })
}
