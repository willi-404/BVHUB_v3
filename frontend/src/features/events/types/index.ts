import type { AvatarRef } from "../../profile/types"
import type { AdminMemberDetails } from "../../memberCardScanner/types"

export type EventStatus = "MEMBERS_ONLY" | "OPEN_TO_ALL" | "CANCELLED" | "COMPLETED"
export interface Venue {
  id: string
  name: string
  address: string
  description: string
  checkoutRegion: "ER" | "NUE" | ""
  active: boolean
  created: string
  updated: string
}
export interface EventRecord {
  id: string
  title: string
  description: string
  venue: Venue
  start: string
  end: string
  abmeldefrist: string
  openToAllAt?: string | null
  capacity: number
  guestFeeCents: number
  registeredCount: number
  spotsLeft: number
  myRegistrationStatus: "REGISTERED" | "WAITING" | "CANCELLED" | null
  canRegister: boolean
  registrationBlockedReason?: "USER_BLACKLISTED" | null
  canCancel: boolean
  published: boolean
  firstPublishedAt: string | null
  canDelete: boolean
  status: EventStatus
  createdBy: string
  created: string
  updated: string
}
export interface EventParticipant {
  registrationId?: string
  userId?: string
  displayName: string
  avatar?: AvatarRef | null
  firstName?: string
  lastName?: string
  registeredAt?: string
  position?: number
}
export interface EventParticipants {
  items: EventParticipant[]
  totalItems: number
  waitlist: EventParticipant[]
  myWaitlistPosition: number | null
}
export interface AdminEventExportRow extends AdminMemberDetails {
  registrationId: string
  registrationStatus: "REGISTERED" | "WAITING"
  registeredAt: string
  waitlistPosition: number | null
  deleted: boolean
  protected: boolean
}
export interface AdminEventExport {
  event: Pick<EventRecord, "id" | "title">
  items: AdminEventExportRow[]
}
export interface EventInput {
  title: string
  description?: string
  venue: string
  start: string
  end: string
  abmeldefrist: string
  openToAllAt: string
  capacity: number
  guestFeeCents: number
  published: boolean
  status: EventStatus
}
