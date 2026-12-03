import { useEffect, useRef, useState } from "react"
import { useQueryClient } from "@tanstack/react-query"
import { ArrowLeft, ClipboardList, Trash2 } from "lucide-react"
import { type Member, groupConfig, initials } from "../types/view"
import { Button } from "../../../app/components/ui/button"
import { Separator } from "../../../app/components/ui/separator"
import { Select } from "../../../app/components/ui/select"
import { Checkbox } from "../../../app/components/ui/checkbox"
import { Input } from "../../../app/components/ui/input"
import { useAuthUser } from "../../auth/AuthProvider"
import {
  canManageMemberGroups,
  canManageMemberRole,
} from "../policy"
import type { Role } from "../../auth/policy"
import { useI18n } from "../../../i18n"
import { AuditLogPanel } from "../../auditLog/components/AuditLogPanel"
import { getMemberDetails } from "../api/getMembers"
import { getManagedGroups, requestMemberDeletion, saveMemberGroups } from "../api/manageMembers"
import { getRoleUpgradePreview, type RoleUpgradePreview } from "../api/roleChange"
import { useRoleChange } from "../hooks/useRoleChange"
import { formatLocaleDateTime } from "../../../i18n"
import { formatMoney } from "../../payments/paymentUtils"
import UserAvatar from "../../profile/components/UserAvatar"
import type { AdminMemberDetails } from "../../memberCardScanner/types"
import { eventKeys, memberKeys } from "../../../lib/queryKeys"

function Icon({
  d,
  size = 18,
  className = "",
}: {
  d: string
  size?: number
  className?: string
}) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
    >
      <path d={d} />
    </svg>
  )
}

const ic = {
  x: "M18 6 6 18M6 6l12 12",
  shield: "M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z",
  mail: "M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2zM22 6l-10 7L2 6",
  phone:
    "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z",
  mapPin:
    "M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0zM12 13a3 3 0 1 0 0-6 3 3 0 0 0 0 6",
  calendar:
    "M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z",
  clock: "M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zM12 6v6l4 2",
  instagram:
    "M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37zM17.5 6.5h.01M7 2h10a5 5 0 0 1 5 5v10a5 5 0 0 1-5 5H7a5 5 0 0 1-5-5V7a5 5 0 0 1 5-5z",
  copy: "M8 4H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2h-2M8 4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2M8 4h8",
  checkCircle: "M22 11.08V12a10 10 0 1 1-5.93-9.14M22 4 12 14.01l-3-3",
}

function CopyButton({ text }: { text: string }) {
  const { t } = useI18n()
  const [copied, setCopied] = useState(false)
  function handleCopy() {
    navigator.clipboard.writeText(text).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1800)
    })
  }
  return (
    <button
      onClick={handleCopy}
      title={t("common.copy")}
      aria-label={t("common.copy")}
      className="shrink-0 h-6 w-6 flex items-center justify-center rounded-md hover:bg-[var(--muted)] transition-colors"
      style={{ color: copied ? "#15803d" : "var(--muted-foreground)" }}
    >
      <Icon d={copied ? ic.checkCircle : ic.copy} size={13} />
    </button>
  )
}

function Section({
  title,
  children,
}: {
  title: string
  children: React.ReactNode
}) {
  return (
    <div>
      <p className="text-[10px] font-bold text-[var(--muted-foreground)] uppercase tracking-widest mb-2">
        {title}
      </p>
      <div className="flex flex-col gap-2">{children}</div>
    </div>
  )
}

function Row({
  icon,
  label,
  value,
  mono = false,
  action,
}: {
  icon: string
  label: string
  value: string
  mono?: boolean
  action?: React.ReactNode
}) {
  return (
    <div className="flex items-start gap-2.5">
      <span className="text-[var(--muted-foreground)] mt-0.5 shrink-0">
        <Icon d={icon} size={13} />
      </span>
      <div className="min-w-0 flex-1">
        <p className="text-[10px] text-[var(--muted-foreground)]">{label}</p>
        <div className="flex items-center gap-1.5">
          <p
            className={`text-xs font-medium text-[var(--foreground)] break-all flex-1 ${
              mono ? "font-mono" : ""
            }`}
          >
            {value}
          </p>
          {action}
        </div>
      </div>
    </div>
  )
}

export function MemberDetailPopup({
  member,
  onClose,
  onReload,
  onDeleted,
  initialDetails,
  readOnly = false,
}: {
  member: Member
  onClose: () => void
  onReload?: () => Promise<void>
  onDeleted?: () => Promise<void>
  initialDetails?: AdminMemberDetails
  readOnly?: boolean
}) {
  const { t, locale } = useI18n()
  const queryClient = useQueryClient()
  const groupSaveKey = useRef("")
  const cfg = groupConfig[member.gruppe]
  const initialRole = member.role ?? "GUEST"
  const { data: currentUser } = useAuthUser()
  const [groups, setGroups] = useState(member.groups ?? [])
  const [role, setRole] = useState<Role>(initialRole)
  const [roleDraft, setRoleDraft] = useState<Role>(initialRole)
  const [available, setAvailable] = useState<{ id: string; name: string }[]>([])
  const [saving, setSaving] = useState(false)
  const [previewing, setPreviewing] = useState(false)
  const [upgradePreview, setUpgradePreview] = useState<RoleUpgradePreview | null>(null)
  const [upgradeKey, setUpgradeKey] = useState("")
  const [upgradeError, setUpgradeError] = useState("")
  const changeRole = useRoleChange()
  const [message, setMessage] = useState<string | null>(null)
  const [showAuditLog, setShowAuditLog] = useState(false)
  const [confirmDelete, setConfirmDelete] = useState(false)
  const [confirmationId, setConfirmationId] = useState("")
  const [deletionError, setDeletionError] = useState("")
  const [deleting, setDeleting] = useState(false)
  const [details, setDetails] = useState<AdminMemberDetails | null>(initialDetails ?? null)
  const canDelete =
    !readOnly &&
    (currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN") &&
    role === "GUEST" &&
    member.active === true &&
    member.verified === true
  const canForceDelete =
    !readOnly &&
    (currentUser?.role === "ADMIN" || currentUser?.role === "SUPER_ADMIN") &&
    (role === "GUEST" || role === "MEMBER") &&
    (member.active === false || member.verified === false)
  const canManageGroups = !readOnly && canManageMemberGroups(currentUser?.role, role)
  const canManageRole = !readOnly && canManageMemberRole(currentUser?.role, role)
  const localizedRole =
    role === "SUPER_ADMIN"
      ? t("roles.superAdmin")
      : role === "ADMIN"
        ? t("roles.admin")
        : role === "MEMBER"
          ? t("roles.member")
          : t("roles.guest")
  useEffect(() => {
    let current = true
    setGroups(member.groups ?? [])
    setRole(member.role ?? "GUEST")
    setRoleDraft(member.role ?? "GUEST")
    setDetails(initialDetails ?? null)
    if (initialDetails) return () => { current = false }
    void getMemberDetails(member.id)
      .then((value) => { if (current) setDetails(value) })
      .catch(() => undefined)
    return () => { current = false }
  }, [initialDetails, member])
  useEffect(() => {
    if (!canManageGroups) return
    void getManagedGroups()
      .then((result) => setAvailable(result.groups))
      .catch(() => setMessage(t("admin.groups.loadError")))
  }, [canManageGroups, t])
  async function saveGroups() {
    if (saving) return
    setSaving(true)
    setMessage(null)
    try {
      groupSaveKey.current ||= crypto.randomUUID()
      await saveMemberGroups(member.id, groups.map((group) => group.id), (member.groups ?? []).map((group) => group.id), groupSaveKey.current)
      groupSaveKey.current = ""
      await onReload?.()
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: memberKeys.all }),
        queryClient.invalidateQueries({ queryKey: eventKeys.all }),
      ])
      setMessage(t("admin.groups.saved"))
    } catch (error) {
      const code = (error as { response?: { data?: { code?: string } } })?.response?.data?.code
      if (code === "GROUPS_STALE") {
        groupSaveKey.current = ""
        await onReload?.()
      }
      setMessage(t(code === "GROUPS_STALE" ? "admin.groups.stale" : "admin.groups.saveError"))
    } finally {
      setSaving(false)
    }
  }
  async function saveRole() {
    if (roleDraft === role) return
    if (role === "GUEST" && roleDraft === "MEMBER") {
      setPreviewing(true)
      setMessage(null)
      try {
        setUpgradePreview(await getRoleUpgradePreview(member.id))
        setUpgradeKey(crypto.randomUUID())
        setUpgradeError("")
      } catch (_) { setMessage(t("admin.role.previewError")) }
      finally { setPreviewing(false) }
      return
    }
    if (!window.confirm(`${t("admin.role.confirm")} ${roleDraft}?`)) return
    setSaving(true)
    setMessage(null)
    try {
      await changeRole.mutateAsync({ userId: member.id, role: roleDraft })
      setRole(roleDraft)
      await onReload?.()
      setMessage(t("admin.role.saved"))
    } catch (_) {
      setMessage(t("admin.role.saveError"))
    } finally {
      setSaving(false)
    }
  }
  async function confirmUpgrade() {
    if (!upgradePreview || !upgradeKey || saving) return
    setSaving(true)
    setUpgradeError("")
    try {
      await changeRole.mutateAsync({ userId: member.id, role: "MEMBER", preview: upgradePreview, idempotencyKey: upgradeKey })
      setUpgradePreview(null)
      setUpgradeKey("")
      setRole("MEMBER")
      await onReload?.()
      setMessage(t("admin.role.saved"))
    } catch (error) {
      if (error && typeof error === "object" && "status" in error && error.status === 409) {
        try {
          setUpgradePreview(await getRoleUpgradePreview(member.id))
          setUpgradeKey(crypto.randomUUID())
          setUpgradeError(t("admin.role.previewStale"))
        } catch (_) { setUpgradePreview(null); setUpgradeError(t("admin.role.previewError")) }
      } else setUpgradeError(t("admin.role.saveError"))
    } finally { setSaving(false) }
  }
  async function deleteUser() {
    if (confirmationId !== member.id || deleting) return
    setDeleting(true)
    setDeletionError("")
    try {
      await requestMemberDeletion(member.id)
      if (onDeleted) await onDeleted().catch(() => undefined)
      onClose()
    } catch (error) {
      const code = (error as { response?: { data?: { code?: string } } })
        ?.response?.data?.code
      const messages = {
        DELETION_ROLE: "admin.members.deleteRoleBlocked",
        DELETION_UNPAID: "admin.members.deleteUnpaidBlocked",
        DELETION_ACTIVE_EVENT: "admin.members.deleteEventBlocked",
        DELETION_PENDING: "admin.members.deletePending",
        DELETION_MAIL_FAILED: "admin.members.deleteMailFailed",
      } as const
      setDeletionError(
        t(
          code && code in messages
            ? messages[(code as keyof typeof messages)]
            : "admin.members.deleteError",
        ),
      )
    } finally {
      setDeleting(false)
    }
  }
  async function forceDeleteUser() {
    if (confirmationId !== member.id || deleting) return
    setDeleting(true)
    setDeletionError("")
    try {
      await requestMemberDeletion(member.id, true)
      if (onDeleted) await onDeleted().catch(() => undefined)
      onClose()
    } catch (error) {
      const code = (error as { response?: { data?: { code?: string } } })
        ?.response?.data?.code
      const messages = {
        DELETION_FORCE_ACTIVE: "admin.members.deleteForceActive",
      } as const
      setDeletionError(
        t(
          code && code in messages
            ? messages[(code as keyof typeof messages)]
            : "admin.members.deleteError",
        ),
      )
    } finally {
      setDeleting(false)
    }
  }
  const detailAddress =
    details?.address ||
    [details?.street, details?.houseNumber].filter(Boolean).join(" ") ||
    member.adresse ||
    "-"
  const detailBirthDate = details?.birthDate || member.geburtstag || "-"
  const detailPhone = details?.phone || member.phone || "-"
  const detailContactInfo = details?.contactInfo || "-"
  const detailUsername = details?.username || member.username
  return (
    <>
      <div
        className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-sm"
        onClick={onClose}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={`${member.vorname} ${member.nachname}`.trim()}
        className="fixed inset-x-4 top-1/2 z-[111] mx-auto flex max-h-[90vh] max-w-md -translate-y-1/2 flex-col overflow-hidden rounded-xl border bg-card text-card-foreground shadow-2xl"
      >
        {/* Header band */}
        <div
          className="relative h-20 shrink-0"
          style={{
            background: `linear-gradient(135deg, ${cfg.color}dd, ${cfg.color}88)`,
          }}
        >
          <button
            onClick={onClose}
            aria-label={t("common.close")}
            className="absolute top-3 right-3 h-8 w-8 rounded-full bg-white/20 hover:bg-white/30 flex items-center justify-center text-white transition-colors"
          >
            <Icon d={ic.x} size={15} />
          </button>
        </div>

        {/* Avatar */}
        <div className="flex flex-col items-center -mt-9 px-5 shrink-0">
          <div
            className="h-18 w-18 rounded-full border-4 border-[var(--card)] flex items-center justify-center text-white text-xl font-bold shadow-lg"
            style={{ background: member.avatarColor, height: 72, width: 72 }}
          >
            <UserAvatar
              avatar={details?.avatar ?? member.avatar}
              fallback={initials(member)}
              alt={`${member.vorname} ${member.nachname}`}
              className="size-18 text-xl"
            />
          </div>
          <div className="mt-2 text-center">
            <p className="font-bold text-base">
              {member.vorname} {member.nachname}
            </p>
            <p className="text-xs text-[var(--muted-foreground)]">
              @{detailUsername}
            </p>
            <span
              className="inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold mt-1.5"
              style={{ background: cfg.bg, color: cfg.color }}
            >
              {t("profile.role")}: {localizedRole}
            </span>
          </div>
        </div>

        {/* Body */}
        <div className="overflow-y-auto flex-1 px-5 py-4">
          {!readOnly && showAuditLog ? (
            <div className="flex flex-col gap-3">
              <h2 className="text-sm font-semibold">{t("audit.title")}</h2>
              <AuditLogPanel memberId={member.id} />
            </div>
          ) : (
            <div className="flex flex-col gap-4">
              <Section title={t("profile.identity")}>
                <Row
                  icon={ic.shield}
                  label={t("admin.members.memberId")}
                  value={member.id}
                  mono
                />
                <Row
                  icon={ic.user}
                  label={t("admin.members.username")}
                  value={`@${detailUsername}`}
                />
                <Row
                  icon={ic.calendar}
                  label={t("admin.members.memberSince")}
                  value={member.memberSince}
                />
                <Row
                  icon={ic.calendar}
                  label={t("profile.birthDate")}
                  value={detailBirthDate}
                  action={<CopyButton text={detailBirthDate} />}
                />
              </Section>
              <Separator />
              <Section title={t("profile.contact")}>
                <Row
                  icon={ic.mail}
                  label={t("auth.email")}
                  value={member.email}
                  action={<CopyButton text={member.email} />}
                />
                <Row
                  icon={ic.phone}
                  label={t("profile.phone")}
                  value={detailPhone}
                  action={<CopyButton text={detailPhone} />}
                />
                <Row
                  icon={ic.mapPin}
                  label={t("profile.address")}
                  value={detailAddress}
                  action={<CopyButton text={detailAddress} />}
                />
                <Row
                  icon={ic.user}
                  label={t("profile.contactInfo")}
                  value={detailContactInfo}
                  action={
                    detailContactInfo !== "-" ? (
                      <CopyButton text={detailContactInfo} />
                    ) : undefined
                  }
                />
                {member.instagram && (
                  <Row
                    icon={ic.instagram}
                    label={t("profile.instagram")}
                    value={member.instagram}
                  />
                )}
              </Section>
              <Separator />
              <Section title={t("profile.account")}>
                <Row
                  icon={ic.shield}
                  label={t("profile.role")}
                  value={localizedRole}
                />
                <Row
                  icon={ic.shield}
                  label={t("profile.groups")}
                  value={
                    member.groups?.map((group) => group.name).join(", ") || "-"
                  }
                />
                <Row
                  icon={ic.clock}
                  label={t("profile.createdAt")}
                  value={member.accountCreated}
                />
                <Row
                  icon={ic.clock}
                  label={t("profile.updatedAt")}
                  value={member.accountUpdated}
                />
              </Section>
              {(canManageGroups || canManageRole) && (
                <>
                  <Separator />
                  <Section title={t("admin.management")}>
                    <div className="flex flex-col gap-2">
                      {canManageGroups &&
                        available.map((group) => {
                          const checked = groups.some(
                            (item) => item.id === group.id,
                          )
                          return (
                            <label
                              key={group.id}
                              className="flex items-center gap-2 text-xs"
                            >
                              <Checkbox
                                checked={checked}
                                onChange={() => {
                                  groupSaveKey.current = ""
                                  setGroups((current) =>
                                    checked
                                      ? current.filter(
                                          (item) => item.id !== group.id,
                                        )
                                      : [
                                          ...current,
                                          {
                                            id: group.id,
                                            membershipId: "",
                                            name: group.name,
                                            active: true,
                                          },
                                        ],
                                  )
                                }}
                              />
                              {group.name}
                            </label>
                          )
                        })}
                      {canManageGroups && (
                        <Button
                          size="sm"
                          onClick={() => void saveGroups()}
                          disabled={saving}
                        >
                          {saving ? t("common.saving") : t("admin.groups.save")}
                        </Button>
                      )}
                      {canManageRole && (
                        <>
                          <label
                            className="text-xs font-semibold"
                            htmlFor="member-role"
                          >
                            {t("profile.role")}
                          </label>
                          <Select
                            id="member-role"
                            value={roleDraft}
                            onChange={(event) =>
                              setRoleDraft(event.target.value as Role)
                            }
                            disabled={saving}
                            className="h-9"
                          >
                            <option value="GUEST">{t("roles.guest")}</option>
                            <option value="MEMBER">{t("roles.member")}</option>
                            {currentUser?.role === "SUPER_ADMIN" && (
                              <option value="ADMIN">{t("roles.admin")}</option>
                            )}
                          </Select>
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => void saveRole()}
                            disabled={saving || previewing || roleDraft === role}
                          >
                            {saving || previewing ? t("common.loading") : t("admin.role.save")}
                          </Button>
                        </>
                      )}
                      {message && (
                        <p
                          role="status"
                          className="text-xs text-[var(--muted-foreground)]"
                        >
                          {message}
                        </p>
                      )}
                    </div>
                  </Section>
                </>
              )}
            </div>
          )}
        </div>

        <div className="px-5 py-3 border-t border-[var(--border)] shrink-0">
          {showAuditLog ? (
            <Button variant="outline" className="mb-2 w-full" onClick={onClose}>
              <ArrowLeft size={16} />
              {t("audit.backToMembers")}
            </Button>
          ) : !readOnly ? (
            <Button
              variant="outline"
              className="mb-2 w-full"
              onClick={() => setShowAuditLog(true)}
            >
              <ClipboardList size={16} />
              {t("audit.open")}
            </Button>
          ) : null}
          {(canDelete || canForceDelete) && !showAuditLog && (
            <Button
              variant="destructive"
              className="mb-2 w-full"
              onClick={() => {
                setConfirmationId("")
                setDeletionError("")
                setConfirmDelete(true)
              }}
            >
              <Trash2 size={16} />
              {canForceDelete
                ? t("admin.members.forceDeleteUser")
                : t("admin.members.deleteUser")}
            </Button>
          )}
          <Button variant="outline" className="w-full" onClick={onClose}>
            {t("common.close")}
          </Button>
        </div>
      </div>
      {upgradePreview && (
        <div className="fixed inset-0 z-[113] flex items-center justify-center bg-black/60 p-4" role="presentation">
          <div role="alertdialog" aria-modal="true" aria-labelledby="upgrade-title" aria-describedby="upgrade-description" className="max-h-[90vh] w-full max-w-3xl overflow-y-auto rounded-lg border bg-card p-5 shadow-2xl">
            <h2 id="upgrade-title" className="text-lg font-semibold">{t("admin.role.previewTitle")}</h2>
            <p id="upgrade-description" className="mt-2 text-sm text-muted-foreground">{t("admin.role.previewDescription", { month: upgradePreview.month })}</p>
            <div className="mt-4 overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead><tr className="border-b"><th className="p-2">{t("admin.role.event")}</th><th className="p-2">{t("admin.role.eventDate")}</th><th className="p-2">{t("admin.role.registeredAt")}</th><th className="p-2">{t("admin.role.original")}</th><th className="p-2">{t("admin.role.result")}</th></tr></thead>
                <tbody>{upgradePreview.items.map((item) => <tr key={item.paymentId} className="border-b"><td className="p-2">{item.eventTitle}</td><td className="p-2">{formatLocaleDateTime(item.eventStart, locale)}</td><td className="p-2">{formatLocaleDateTime(item.registeredAt, locale)}</td><td className="p-2">{formatMoney(item.originalAmountCents, locale)} / {item.originalStatus}</td><td className="p-2">{item.waived ? t("admin.role.waived") : t("admin.role.alreadyPaid")}</td></tr>)}</tbody>
              </table>
            </div>
            <p className="mt-4 text-sm font-medium">{t("admin.role.previewTotal", { count: upgradePreview.waivedCount, amount: formatMoney(upgradePreview.waivedAmountCents, locale) })}</p>
            {upgradePreview.alreadyPaidCount > 0 && <p className="mt-1 text-sm text-muted-foreground">{t("admin.role.paidPreserved", { count: upgradePreview.alreadyPaidCount, amount: formatMoney(upgradePreview.alreadyPaidAmountCents, locale) })}</p>}
            {upgradePreview.waivedCount > 0 && <p className="mt-2 text-sm">{t("admin.role.boardNotice")}</p>}
            {upgradeError && <p role="alert" className="mt-2 text-sm text-destructive">{upgradeError}</p>}
            <div className="mt-5 flex justify-end gap-2"><Button type="button" variant="outline" disabled={saving} onClick={() => { setUpgradePreview(null); setUpgradeKey(""); setUpgradeError("") }}>{t("admin.role.cancel")}</Button><Button type="button" disabled={saving} onClick={() => void confirmUpgrade()}>{saving ? t("common.saving") : t("admin.role.confirmUpgrade")}</Button></div>
          </div>
        </div>
      )}
      {confirmDelete && (
        <div
          className="fixed inset-0 z-[112] flex items-center justify-center bg-black/60 p-4"
          role="presentation"
        >
          <form
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-user-title"
            aria-describedby="delete-user-description"
            className="w-full max-w-sm rounded-lg border bg-card p-5 shadow-2xl"
            onSubmit={(event) => {
              event.preventDefault()
              void deleteUser()
            }}
          >
            <h2
              id="delete-user-title"
              className="text-base font-semibold text-red-700"
            >
              {t("admin.members.deleteUser")}
            </h2>
            <p
              id="delete-user-description"
              className="mt-2 text-sm text-muted-foreground"
            >
              {t("admin.members.deleteDescription")}
            </p>
            <label
              htmlFor="delete-user-id"
              className="mt-4 block text-xs font-semibold"
            >
              {t("admin.members.deleteConfirmId", { id: member.id })}
            </label>
            <Input
              id="delete-user-id"
              autoFocus
              autoComplete="off"
              spellCheck={false}
              value={confirmationId}
              onChange={(event) => setConfirmationId(event.target.value)}
              disabled={deleting}
              className="mt-2 font-mono"
            />
            {confirmationId && confirmationId !== member.id && (
              <p role="alert" className="mt-2 text-xs text-red-700">
                {t("admin.members.deleteIdMismatch")}
              </p>
            )}
            {deletionError && (
              <p role="alert" className="mt-2 text-xs text-red-700">
                {deletionError}
              </p>
            )}
            <div className="mt-5 flex flex-wrap justify-end gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={deleting}
                onClick={() => setConfirmDelete(false)}
                className="w-full sm:w-auto"
              >
                {t("admin.members.cancelDeletion")}
              </Button>
              <Button
                type="submit"
                variant="destructive"
                disabled={deleting || confirmationId !== member.id}
                className="w-full sm:w-auto"
                onClick={(event) => {
                  if (canForceDelete) {
                    event.preventDefault()
                    void forceDeleteUser()
                  }
                }}
              >
                <Trash2 size={16} />
                {deleting
                  ? t("admin.members.deletingUser")
                  : canForceDelete
                    ? t("admin.members.forceDeleteUser")
                    : t("admin.members.deleteUser")}
              </Button>
            </div>
          </form>
        </div>
      )}
    </>
  )
}
