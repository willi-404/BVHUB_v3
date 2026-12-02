import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { ClipboardList, ImagePlus, Trash2 } from "lucide-react";
import { Badge } from "../../../app/components/ui/badge";
import { Button } from "../../../app/components/ui/button";
import { Card, CardContent } from "../../../app/components/ui/card";
import { Separator } from "../../../app/components/ui/separator";
import { Icon, icons } from "../../../app/components/ui/LegacyIcons";
import { formatLocaleDate, useI18n } from "../../../i18n";
import { routes } from "../../../routes/paths";
import { getApplication } from "../../memberApplication/api";
import { useMyProfile, useUpdateMyAvatar, useUpdateMyProfile } from "../hooks/useProfile";
import { profileErrorStatus } from "../api/profileApi";
import { profilePatchFromDto } from "../profilePatch";
import type { ProfileDto, ProfilePatch } from "../types";
import UserAvatar from "./UserAvatar";

export function EditProfileOverlay({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { data, isLoading } = useMyProfile();
  const mutation = useUpdateMyProfile();
  const avatarMutation = useUpdateMyAvatar();
  const avatarInput = useRef<HTMLInputElement>(null);
  const [values, setValues] = useState<ProfilePatch>({});
  const [initialized, setInitialized] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const [avatarError, setAvatarError] = useState("");
  const [avatarStatus, setAvatarStatus] = useState("");
  useEffect(() => {
    if (!data || initialized) return;
    setValues(profilePatchFromDto(data));
    setInitialized(true);
  }, [data, initialized]);

  function close() {
    if (mutation.isPending || avatarMutation.isPending) return;
    if (saved || !data || JSON.stringify(values) === JSON.stringify(profilePatchFromDto(data)) || window.confirm(t("profile.discardChanges"))) onClose();
  }
  async function uploadAvatar(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setAvatarError("");
    setAvatarStatus("");
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) { setAvatarError(t("profile.avatarInvalidType")); return; }
    if (!file.size || file.size > 5 * 1024 * 1024) { setAvatarError(t("profile.avatarTooLarge")); return; }
    try { await avatarMutation.mutateAsync(file); setAvatarStatus(t("profile.avatarSaved")); }
    catch { setAvatarError(t("profile.avatarUploadFailed")); }
  }
  async function removeAvatar() {
    setAvatarError("");
    setAvatarStatus("");
    try { await avatarMutation.mutateAsync(null); setAvatarStatus(t("profile.avatarRemoved")); }
    catch { setAvatarError(t("profile.avatarUploadFailed")); }
  }
  async function save(event: React.FormEvent) {
    event.preventDefault();
    setError("");
    try { await mutation.mutateAsync(values); setSaved(true); setTimeout(onClose, 500); }
    catch (cause) {
      const status = profileErrorStatus(cause);
      setError(status === 409 ? t("profile.displayNameTaken") : status === 401 ? t("auth.sessionExpired") : status === 403 ? t("profile.updateForbidden") : status === 400 ? t("errors.invalid_request") : t("errors.network"));
    }
  }
  const field = (key: keyof ProfilePatch, label: string, type = "text") => (
    <label className="flex flex-col gap-1.5" key={key}>
      <span className="text-xs font-semibold text-[var(--muted-foreground)] uppercase tracking-wide">{label}</span>
      <input type={type} value={String(values[key] ?? "")} onChange={(event) => setValues((current) => ({ ...current, [key]: event.target.value }))} className="w-full h-11 min-w-0 px-3 rounded-lg border border-[var(--border)] bg-[var(--card)] text-base text-[var(--foreground)] outline-none focus:border-[var(--primary)] focus:ring-2 focus:ring-[var(--primary)]/20 transition-[border-color,box-shadow] md:text-sm" />
    </label>
  );

  return (
    <div className="fixed inset-0 z-[100] flex flex-col bg-[var(--background)]">
      {/* Header */}
      <div className="flex items-center justify-between px-4 py-4 border-b border-[var(--border)] bg-[var(--card)]">
        <button onClick={close} className="h-9 w-9 flex items-center justify-center text-[var(--muted-foreground)] hover:text-[var(--foreground)]" aria-label={t("common.close")}>
          <Icon d={icons.x} size={18} />
        </button>
        <span className="text-sm font-semibold">{t("profile.edit")}</span>
        <button
          onClick={save}
          disabled={mutation.isPending || avatarMutation.isPending || isLoading || !initialized}
          className="text-sm font-semibold text-[var(--primary)] px-2 py-1 rounded hover:bg-[var(--secondary)] transition-colors"
        >
          {mutation.isPending ? t("common.saving") : saved ? t("common.saved") : t("common.save")}
        </button>
      </div>

      <form onSubmit={save} className="flex-1 overflow-y-auto px-4 py-6 flex flex-col gap-6">
        {error && <p role="alert" className="text-sm text-red-600 bg-red-50 border border-red-200 rounded p-3">{error}</p>}
        {saved && <p role="status" className="text-sm text-green-700 bg-green-50 border border-green-200 rounded p-3">{t("profile.saved")}</p>}
        {!data && !isLoading && <p className="text-sm text-[var(--muted-foreground)]">{t("profile.incomplete")}</p>}
        {data && <>
          <div className="flex flex-wrap items-center gap-4">
            <UserAvatar avatar={data.user.avatar} fallback={data.user.displayName.slice(0, 2).toUpperCase()} thumb="160x160" className="size-16 text-lg" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-semibold">{t("profile.avatar")}</p>
              <p className="text-xs text-muted-foreground">{t("profile.avatarHelp")}</p>
              <div className="mt-2 flex flex-wrap gap-2">
                <input ref={avatarInput} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={uploadAvatar} />
                <Button type="button" variant="outline" disabled={avatarMutation.isPending} onClick={() => avatarInput.current?.click()}><ImagePlus size={16} />{avatarMutation.isPending ? t("profile.avatarUpdating") : data.user.avatar ? t("profile.avatarChange") : t("profile.avatarUpload")}</Button>
                {data.user.avatar && <Button type="button" variant="outline" disabled={avatarMutation.isPending} onClick={removeAvatar}><Trash2 size={16} />{t("profile.avatarRemove")}</Button>}
              </div>
              {avatarError && <p role="alert" className="mt-2 text-sm text-red-600">{avatarError}</p>}
              {avatarStatus && <p role="status" className="mt-2 text-sm text-green-700">{avatarStatus}</p>}
            </div>
          </div>
          <div className="flex flex-col gap-4">
            {field("displayName", t("profile.displayName"))}
            <div className="grid md:grid-cols-2 gap-4">{field("firstName", t("profile.firstName"))}{field("lastName", t("profile.lastName"))}</div>
            <div className="grid md:grid-cols-2 gap-4">{field("street", t("profile.street"))}{field("houseNumber", t("profile.houseNumber"))}{field("postalCode", t("profile.postalCode"))}{field("city", t("profile.city"))}</div>
            <div className="grid md:grid-cols-2 gap-4">{field("birthDate", t("profile.birthDate"), "date")}{field("phone", t("profile.phone"))}</div>
            {field("contactInfo", t("profile.contactInfo"))}
          </div>
          <div className="rounded-lg border border-[var(--border)] bg-[var(--muted)] divide-y divide-[var(--border)]">
            {[
              { label: t("profile.userId"), value: data.user.id },
              { label: t("auth.email"), value: data.user.email },
              { label: t("profile.role"), value: data.user.role },
              { label: t("profile.verified"), value: data.user.verified ? t("common.yes") : t("common.no") },
            ].map(({ label, value }) => (
              <div key={label} className="flex min-w-0 flex-wrap items-center justify-between gap-2 px-3 py-2.5">
                <span className="text-xs text-[var(--muted-foreground)]">{label}</span>
                <span className="min-w-0 break-words text-xs font-medium text-[var(--foreground)]">{value}</span>
              </div>
            ))}
          </div>
        </>}
      </form>
    </div>
  );
}

export function ProfileView({ profile, onEditProfile, onLogout, onAdminMembers, canAccessAdmin, onOpenNotifications, onOpenAuditLog, unreadNotificationCount }: { profile: ProfileDto | null; onEditProfile: () => void; onLogout: () => void; onAdminMembers: () => void; canAccessAdmin: boolean; onOpenNotifications: () => void; onOpenAuditLog: () => void; unreadNotificationCount: number }) {
  const { t, locale } = useI18n();
  const navigate = useNavigate();
  const application = useQuery({ queryKey: ["member-application", profile?.user.id], queryFn: getApplication, enabled: profile?.user.role === "MEMBER", staleTime: 0 });

  if (!profile) return <div className="flex flex-col gap-4"><Card><CardContent className="p-5"><h1 id="view-title-profile" tabIndex={-1} className="page-title">{t("profile.title")}</h1><p className="text-sm text-[var(--muted-foreground)] mt-2">{t("profile.incompleteDetails")}</p><Button className="mt-4" onClick={onEditProfile}>{t("profile.edit")}</Button></CardContent></Card><Button variant="outline" className="justify-start gap-3" onClick={onOpenAuditLog}><ClipboardList size={16} />{t("audit.open")}</Button><Button variant="outline" className="text-red-600 border-red-200 hover:bg-red-50 gap-2" onClick={onLogout}><Icon d={icons.logout} size={15} /> {t("auth.signOut")}</Button></div>;
  const initials = `${profile.user.firstName[0] || ""}${profile.user.lastName[0] || ""}`.toUpperCase() || "?";
  const address = profile.profile ? `${profile.profile.street} ${profile.profile.houseNumber}, ${profile.profile.postalCode} ${profile.profile.city}` : t("profile.incomplete");
  const localizedBirthDate = profile.profile?.birthDate ? formatLocaleDate(`${profile.profile.birthDate}T12:00:00Z`, locale) : "-";

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col items-center pt-4 pb-2">
        <UserAvatar avatar={profile.user.avatar} fallback={initials} thumb="160x160" className="h-16 w-16 text-lg mb-3" />
        <h1 id="view-title-profile" tabIndex={-1} className="page-title max-w-full break-words text-center">{profile.user.displayName}</h1>
        <p className="max-w-full break-words text-center text-xs text-[var(--muted-foreground)]">{profile.user.email}</p>
        <Badge variant={profile.user.active ? "success" : "outline"} className="mt-2">{profile.user.role === "SUPER_ADMIN" ? t("roles.superAdmin") : profile.user.role === "ADMIN" ? t("roles.admin") : profile.user.role === "MEMBER" ? t("roles.member") : t("roles.guest")}</Badge>
      </div>

      <Card><CardContent className="flex min-w-0 flex-col gap-2 break-words p-4 text-sm"><div><span className="text-[var(--muted-foreground)]">{t("profile.name")}: </span>{profile.user.firstName} {profile.user.lastName}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.address")}: </span>{address}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.birthDate")}: </span>{localizedBirthDate}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.phone")}: </span>{profile.profile?.phone || "-"}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.contactInfo")}: </span>{profile.profile?.contactInfo || "-"}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.groups")}: </span>{profile.groups.length ? profile.groups.map((group) => group.name).join(", ") : "-"}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.userId")}: </span>{profile.user.id}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.status")}: </span>{profile.user.active ? t("profile.active") : t("profile.inactive")} / {profile.user.verified ? t("profile.verified") : t("profile.unverified")}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.createdAt")}: </span>{profile.user.created}</div><div><span className="text-[var(--muted-foreground)]">{t("profile.updatedAt")}: </span>{profile.user.updated}</div></CardContent></Card>

      <Card>
        <CardContent className="p-0">
          {[
            { label: t("profile.edit"), icon: icons.pencil, action: onEditProfile },
            ...(application.data?.application ? [{ label: t("profile.signedApplication"), icon: icons.pencil, action: () => navigate(routes.memberApplication) }] : []),
            { label: t("common.notifications"), icon: icons.bell, action: onOpenNotifications },
            { label: t("audit.open"), icon: icons.clipboardList, action: onOpenAuditLog },
          ].map((item, i, arr) => (
            <div key={item.label}>
              <button onClick={item.action} className="w-full flex items-center gap-3 px-4 py-3.5 hover:bg-[var(--muted)] text-left transition-colors">
                <span className="text-[var(--muted-foreground)]"><Icon d={item.icon} size={16} /></span>
                <span className="flex-1 text-sm font-medium">{item.label}</span>
                {item.label === t("common.notifications") && unreadNotificationCount > 0 && <span className="rounded-full bg-red-500 px-2 py-0.5 text-[10px] font-bold text-white">{unreadNotificationCount > 99 ? "99+" : unreadNotificationCount}</span>}
                <span className="text-[var(--muted-foreground)]"><Icon d={icons.chevronRight} size={14} /></span>
              </button>
              {i < arr.length - 1 && <Separator />}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* The admin entry is a regular route so it can be bookmarked and guarded. */}
      {canAccessAdmin && (
        <Button
          className="gap-2 bg-amber-500 hover:bg-amber-600 text-white"
          onClick={onAdminMembers}
        >
          <Icon d={icons.shieldAdmin} size={15} />
          {t("admin.enterView")}
        </Button>
      )}

      <Button variant="outline" className="text-red-600 border-red-200 hover:bg-red-50 gap-2" onClick={onLogout}>
        <Icon d={icons.logout} size={15} /> {t("auth.signOut")}
      </Button>
    </div>
  );
}
