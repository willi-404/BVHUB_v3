import { Icon, icons } from "../components/ui/LegacyIcons";
import { EditProfileOverlay, ProfileView } from "../../features/profile/components/ProfileViews";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { Link, Outlet, useLocation, useNavigate, useOutletContext } from "react-router-dom";
import { FilePenLine } from "lucide-react";
import { Badge } from "../components/ui/badge";
import { Button } from "../components/ui/button";
import { Card, CardContent } from "../components/ui/card";
import UserAvatar from "../../features/profile/components/UserAvatar";
import { Progress } from "../components/ui/progress";
import { Separator } from "../components/ui/separator";
import { MemberCard, MemberCardFlip } from "../components/MemberCard";
import logoSrc from "../../imports/logo1-high-resolution.png";
import { useAuth, useAuthUser } from "../../features/auth/AuthProvider";
import { isAdminRole } from "../../features/auth/policy";
import { formatLocaleDate, formatLocaleDateTime, LanguageSwitcher, useI18n, type MessageKey } from "../../i18n";
import { useMyProfile } from "../../features/profile/hooks/useProfile";
import type { ProfileDto } from "../../features/profile/types";
import { primaryNavMessageKey, type PrimaryNavTab } from "./navigationLabels";
import { useEvents, useEventRealtime } from "../../features/events/hooks/useEvents";
import type { EventRecord } from "../../features/events/types";
import DashboardStatisticsPanel from "../../features/dashboard/components/DashboardStatisticsPanel";
import MemberQr from "../../features/memberCard/components/MemberQr";
import PaymentsView from "../../features/payments/components/PaymentsView";
import { useMyPayments, usePaymentRealtime } from "../../features/payments/hooks/usePayments";
import { primaryNavigation, primaryTabForPath, routes } from "../../routes/paths";
import EventListPage from "../../features/events/components/EventListView";
import { useNews } from "../../features/news/hooks/useNews";
import AnnouncementCenter, { NotificationButton } from "../../features/announcements/components/AnnouncementCenter";
import { useAnnouncements } from "../../features/announcements/hooks/useAnnouncements";

// ─── Icons ────────────────────────────────────────────────────────────────────

// ─── Data ─────────────────────────────────────────────────────────────────────

type NavTab = PrimaryNavTab;

export type MemberAppContext = {
  liveEvents: EventRecord[];
  openMemberCard: () => void;
  openProfileEditor: () => void;
  profile: ProfileDto | null;
  profileLoading: boolean;
  profileError: boolean;
  refetchProfile: () => unknown;
  logout: () => void;
  canAccessAdmin: boolean;
  openNotifications: () => void;
  openAuditLog: () => void;
  unreadNotificationCount: number;
};

// ─── Full-screen Member Card overlay ──────────────────────────────────────────

function MemberCardOverlay({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const { data: profile } = useMyProfile();
  const displayName = profile?.user.displayName || t("profile.title");
  const memberId = profile?.user.id || "-";
  const group = profile?.groups.map((item) => item.name) ?? ["-"];
  const created = profile?.user.created ?? "";
  return (
    <div className="fixed inset-0 z-[100] flex flex-col overflow-y-auto bg-background text-foreground">
      {/* Top bar */}
      <div className="flex shrink-0 items-center justify-between px-5 pb-2 pt-12">
        <button
          onClick={onClose}
          aria-label={t("common.close")}
          className="flex size-9 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon d={icons.chevronLeft} size={20} />
        </button>
        <span className="text-sm font-medium text-muted-foreground">{t("profile.memberCard")}</span>
        <div className="size-9" />
      </div>

      <div className="flex flex-1 items-start justify-center px-4 py-5 sm:items-center">
        <MemberCardFlip
          name={displayName}
          memberId={memberId}
          created={created}
          group={group}
          role={profile?.user.role}
          active={profile?.user.active}
          avatar={profile?.user.avatar}
          qr={<MemberQr />}
        />
      </div>
    </div>
  );
}

// ─── Edit Profile overlay ──────────────────────────────────────────────────────

// ─── Sub-components ────────────────────────────────────────────────────────────

function QuickActions() {
  const { t, locale } = useI18n();
  const websiteLocale = locale === "zh-CN" ? "zh" : "de";
  const actions = [
    { label: t("dashboard.joinTraining"), icon: icons.calendar, color: "hsl(217,91%,60%)", bg: "hsl(217,91%,95%)", href: "/events" },
    { label: t("dashboard.viewRules"), icon: icons.shield, color: "hsl(271,81%,56%)", bg: "hsl(271,81%,95%)", href: `https://bv-erlangen2025.de/${websiteLocale}/dokumente/` },
    { label: t("dashboard.contactUs"), icon: icons.bell, color: "hsl(38,92%,50%)", bg: "hsl(38,92%,94%)", href: `https://bv-erlangen2025.de/${websiteLocale}/kontakt/` },
  ];
  return (
    <div data-responsive-grid="quick-actions" className="grid grid-cols-1 gap-2 md:grid-cols-3">
      {actions.map((a) => {
        const content = (
          <div className="h-11 w-11 rounded-full flex items-center justify-center" style={{ background: a.bg, color: a.color }}>
            <Icon d={a.icon} size={20} />
          </div>
        );
        const label = <span className="text-[11px] font-medium text-[var(--foreground)] text-center leading-tight">{a.label}</span>;
        const className = "flex flex-col items-center gap-2 p-3 rounded-lg bg-[var(--card)] border border-[var(--border)] active:scale-95 transition-all duration-150 cursor-pointer hover:border-[var(--primary)] hover:shadow-sm";
        return a.href === "/events" ? (
          <Link key={a.label} to={a.href} className={className}>
            {content}
            {label}
          </Link>
        ) : (
          <a key={a.label} href={a.href} className={className}>
            {content}
            {label}
          </a>
        );
      })}
    </div>
  );
}

function NewsSection() {
  const { t, locale } = useI18n();
  const query = useNews(locale === "zh-CN" ? "zh" : "de");
  const item = query.data?.[0];
  return (
    <div>
      <div className="flex items-center justify-between mb-3">
        <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("dashboard.news")}</h2>
        <Link to={routes.news} className="text-xs text-[var(--primary)] font-medium flex items-center gap-0.5">
          {t("common.seeAll")} <Icon d={icons.chevronRight} size={12} />
        </Link>
      </div>
      {query.isPending && <p className="text-sm text-[var(--muted-foreground)]">{t("common.loading")}</p>}
      {query.isError && <p role="alert" className="text-sm text-red-600">{t("news.loadError")}</p>}
      {!query.isPending && !query.isError && !item && <p className="text-sm text-[var(--muted-foreground)]">{t("news.empty")}</p>}
      {item && (
        <Card key={item.slug} className="overflow-hidden">
          <div className="p-4">
            <div className="flex items-center gap-2 mb-2">
              <Badge variant="success">{t("news.label")}</Badge>
              <span className="text-[10px] text-[var(--muted-foreground)]">{formatLocaleDate(item.publishedAt, locale)}</span>
            </div>
            <h3 className="font-semibold text-sm text-[var(--foreground)] leading-snug mb-1">{item.title}</h3>
            <p className="line-clamp-3 text-xs text-[var(--muted-foreground)] leading-relaxed">{item.excerpt}</p>
            <a href={item.link} target="_blank" rel="noopener noreferrer" className="mt-2 text-xs text-[var(--primary)] font-medium flex items-center gap-0.5">
              {t("common.readMore")} <Icon d={icons.chevronRight} size={11} />
            </a>
          </div>
        </Card>
      )}
    </div>
  );
}

// ─── Page views ────────────────────────────────────────────────────────────────

function DashboardView({ liveEvents, onOpenCard, profile, onOpenNotifications, unreadNotificationCount }: { liveEvents: EventRecord[]; onOpenCard: () => void; profile: ProfileDto | null; onOpenNotifications: () => void; unreadNotificationCount: number }) {
  const { t, locale } = useI18n();
  const displayName = profile?.user.displayName || t("profile.title");
  const memberId = profile?.user.id || "-";
  const group = profile?.groups.map((item) => item.name) ?? ["-"];
  const accountSince = profile?.user.created ? formatLocaleDate(profile.user.created, locale) || "-" : "-";
  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between">
        <div className="min-w-0">
          <p className="text-xs text-[var(--muted-foreground)]">{t("dashboard.welcome")}</p>
          <h1 id="view-title-dashboard" tabIndex={-1} className="page-title text-[var(--foreground)]">{displayName}</h1>
        </div>
        <div className="flex items-center gap-2">
          <NotificationButton onClick={onOpenNotifications} count={unreadNotificationCount} />
          <UserAvatar avatar={profile?.user.avatar} fallback={displayName.slice(0, 2).toUpperCase()} />
        </div>
      </div>

      {/* Tappable card */}
      <button onClick={onOpenCard} className="text-left w-full active:scale-[0.98] transition-transform duration-150 cursor-pointer" aria-label={t("profile.openMemberCard")}>
        <MemberCard name={displayName} memberId={memberId} accountSince={accountSince} group={group} role={profile?.user.role} active={profile?.user.active} avatar={profile?.user.avatar} />
        <p className="text-[10px] text-[var(--muted-foreground)] text-center mt-2 flex items-center justify-center gap-1">
          <Icon d={icons.qrCode} size={10} /> {t("profile.openMemberCardHint")}
        </p>
      </button>

      <DashboardStatisticsPanel />

      <div>
        <h2 className="text-sm font-semibold text-[var(--foreground)] mb-3">{t("dashboard.quickActions")}</h2>
        <QuickActions />
      </div>

      <NewsSection />

      <div>
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-[var(--foreground)]">{t("dashboard.upcomingEvents")}</h2>
          <Link to={routes.events} className="text-xs text-[var(--primary)] font-medium flex items-center gap-0.5">
            {t("common.seeAll")} <Icon d={icons.chevronRight} size={12} />
          </Link>
        </div>
        <LiveEventCards events={liveEvents.slice(0, 3)} />
      </div>

    </div>
  );
}

function LiveEventCards({ events }: { events: EventRecord[] }) {
  const { t, locale } = useI18n();
  if (!events.length) return <p className="text-sm text-[var(--muted-foreground)]">{t("events.empty")}</p>;
  return <div className="flex max-h-[min(62vh,44rem)] flex-col gap-3 overflow-y-auto pr-1">{events.map((event) => <Card key={event.id} className="p-4"><div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="break-words font-bold text-[var(--foreground)]">{event.title}</h3><p className="mt-1 break-words text-xs text-[var(--muted-foreground)]">{event.venue.name}</p></div><Badge variant={event.status === "CANCELLED" || event.status === "COMPLETED" ? "destructive" : "success"}>{t(`events.status.${event.status}` as MessageKey)}</Badge></div><div className="mt-3 grid gap-1 text-xs text-[var(--muted-foreground)] md:grid-cols-2"><span>{formatLocaleDateTime(event.start, locale)} - {formatLocaleDateTime(event.end, locale)}</span><span>{t("events.capacity")}: {event.registeredCount}/{event.capacity} ({event.spotsLeft} {t("events.spotsLeftLabel")})</span></div>{event.openToAllAt && <p className="mt-2 text-xs text-[var(--muted-foreground)]">{t("events.openToAllAt")}: {formatLocaleDateTime(event.openToAllAt, locale)}</p>}<Progress label={t("events.participantCount", { registered: event.registeredCount, capacity: event.capacity })} value={event.registeredCount} max={event.capacity} color={event.spotsLeft <= 0 ? "hsl(0, 84%, 60%)" : event.spotsLeft <= 3 ? "hsl(38, 92%, 50%)" : "hsl(142, 71%, 45%)"} className="mt-3" /><Link className="mt-3 inline-flex text-xs font-semibold text-[var(--primary)] underline" to={`/events/${encodeURIComponent(event.id)}`}>{t("events.details")}</Link></Card>)}</div>;
}

// ─── Navigation ────────────────────────────────────────────────────────────────

const ADMIN_ITEMS = [
  { label: "Members", icon: icons.usersAdmin },
  { label: "Payments", icon: icons.creditCard },
  { label: "Event Manage", icon: icons.clipboardList },
  { label: "Scan Member Card", icon: icons.qrCode },
  { label: "News", icon: icons.newspaper },
];

const NAV_ITEMS: Array<{ key: NavTab; label: string; icon: string }> = [
  { key: "dashboard", label: "Home", icon: icons.home },
  { key: "events", label: "Events", icon: icons.calendar },
  { key: "payments", label: "Payments", icon: icons.creditCard },
  { key: "memberApplication", label: "Become a member", icon: icons.pencil },
  { key: "profile", label: "Profile", icon: icons.user },
];

const FOCUSABLE_DRAWER_ELEMENTS = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  '[tabindex]:not([tabindex="-1"])',
].join(",");

function MobileNavigationDrawer({
  open,
  onOpenChange,
  active,
  onSelect,
  unpaidCount,
  canAccessAdmin,
  canApply,
  onAdminMembers,
  onAdminPayments,
  onAdminEvents,
  onAdminScanner,
  onAdminNews,
  onLogout,
  triggerRef,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  active: NavTab;
  onSelect: (tab: NavTab) => void;
  unpaidCount: number;
  canAccessAdmin: boolean;
  canApply: boolean;
  onAdminMembers: () => void;
  onAdminPayments: () => void;
  onAdminEvents: () => void;
  onAdminScanner: () => void;
  onAdminNews: () => void;
  onLogout: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
}) {
  const { t } = useI18n();
  const drawerRef = useRef<HTMLDivElement>(null);
  const wasOpen = useRef(false);

  useEffect(() => {
    if (!open) {
      if (wasOpen.current) triggerRef.current?.focus();
      wasOpen.current = false;
      return;
    }

    wasOpen.current = true;
    const scrollY = window.scrollY;
    const previous = {
      overflow: document.body.style.overflow,
      position: document.body.style.position,
      top: document.body.style.top,
      width: document.body.style.width,
    };
    document.body.style.overflow = "hidden";
    document.body.style.position = "fixed";
    document.body.style.top = `-${scrollY}px`;
    document.body.style.width = "100%";

    const frame = window.requestAnimationFrame(() => {
      const focusable = drawerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_DRAWER_ELEMENTS);
      focusable?.[0]?.focus();
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        onOpenChange(false);
        return;
      }
      if (event.key !== "Tab") return;
      const focusable = Array.from(drawerRef.current?.querySelectorAll<HTMLElement>(FOCUSABLE_DRAWER_ELEMENTS) ?? []);
      if (!focusable.length) return;
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener("keydown", handleKeyDown);
      document.body.style.overflow = previous.overflow;
      document.body.style.position = previous.position;
      document.body.style.top = previous.top;
      document.body.style.width = previous.width;
      window.scrollTo({ top: scrollY, behavior: "instant" });
    };
  }, [onOpenChange, open, triggerRef]);

  const runAdminAction = (action: () => void) => {
    onOpenChange(false);
    action();
  };

  return (
    <div className="md:hidden">
      <div
        aria-hidden="true"
        className="mobile-drawer-backdrop fixed inset-0 z-[70] bg-black/45"
        data-open={open}
        onClick={() => onOpenChange(false)}
      />
      <div
        ref={drawerRef}
        id="mobile-navigation-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="mobile-navigation-title"
        aria-hidden={!open}
        inert={!open}
        data-open={open}
        className="mobile-drawer-panel fixed inset-y-0 right-0 z-[71] flex w-[min(88vw,22rem)] max-w-full flex-col overscroll-contain border-l border-[var(--border)] bg-[var(--card)] shadow-2xl"
      >
        <div className="flex min-h-16 items-center justify-between gap-3 border-b border-[var(--border)] px-4">
          <h2 id="mobile-navigation-title" className="text-base font-bold text-[var(--foreground)]">
            {t("navigation.menu")}
          </h2>
          <button
            type="button"
            onClick={() => onOpenChange(false)}
            aria-label={t("common.close")}
            className="flex size-11 items-center justify-center rounded-lg text-[var(--muted-foreground)] transition-colors hover:bg-[var(--muted)] hover:text-[var(--foreground)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            <Icon d={icons.x} size={20} />
          </button>
        </div>

        <nav aria-label={t("navigation.primary")} className="flex flex-1 flex-col gap-1 overflow-y-auto p-4">
          {NAV_ITEMS.filter((item) => item.key !== "memberApplication" || canApply).map((item) => {
            const isActive = active === item.key;
            const showCount = item.key === "payments" && unpaidCount > 0;
            return (
              <button
                key={item.key}
                type="button"
                aria-current={isActive ? "page" : undefined}
                onClick={() => onSelect(item.key)}
                className={`flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)] ${isActive ? "bg-[var(--secondary)] text-[var(--primary)]" : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"}`}
              >
                {item.key === "memberApplication" ? <FilePenLine size={18} /> : <Icon d={item.icon} size={18} />}
                <span className="min-w-0 flex-1 break-words">{t(primaryNavMessageKey(item.key))}</span>
                {showCount && (
                  <span className="flex min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white">
                    {unpaidCount}
                  </span>
                )}
              </button>
            );
          })}

          {canAccessAdmin && (
            <div className="mt-4 border-t border-[var(--border)] pt-4">
              <p className="mb-2 px-3 text-xs font-semibold uppercase tracking-wide text-[var(--muted-foreground)]">
                {t("admin.management")}
              </p>
              {ADMIN_ITEMS.map((item) => {
                const action = item.label === "Members" ? onAdminMembers : item.label === "Payments" ? onAdminPayments : item.label === "Event Manage" ? onAdminEvents : item.label === "Scan Member Card" ? onAdminScanner : onAdminNews;
                return (
                  <button
                    key={item.label}
                    type="button"
                    onClick={() => runAdminAction(action)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-[var(--muted-foreground)] transition-colors hover:bg-amber-50 hover:text-amber-800 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
                  >
                    <Icon d={item.icon} size={18} />
                    <span className="min-w-0 flex-1 break-words">
                      {t(item.label === "Members" ? "admin.members.title" : item.label === "Payments" ? "admin.payments.title" : item.label === "Event Manage" ? "admin.events.title" : item.label === "Scan Member Card" ? "admin.scanMemberCard" : "admin.news.title")}
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </nav>

        <div className="border-t border-[var(--border)] p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button
            type="button"
            onClick={() => runAdminAction(onLogout)}
            className="flex min-h-11 w-full items-center gap-3 rounded-lg px-3 py-2 text-left text-sm font-medium text-red-600 transition-colors hover:bg-red-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
          >
            <Icon d={icons.logout} size={18} />
            {t("auth.signOut")}
          </button>
        </div>
      </div>
    </div>
  );
}

function Sidebar({
  active,
  onChange,
  unpaidCount,
  onLogout,
  onAdminMembers,
  onAdminPayments,
  onAdminEvents,
  onAdminScanner,
  onAdminNews,
  canAccessAdmin,
  canApply,
  profile,
  onOpenNotifications,
  unreadNotificationCount,
}: {
  active: NavTab;
  onChange: (t: NavTab) => void;
  unpaidCount: number;
  onLogout: () => void;
  onAdminMembers: () => void;
  onAdminPayments: () => void;
  onAdminEvents: () => void;
  onAdminScanner: () => void;
  onAdminNews: () => void;
  canAccessAdmin: boolean;
  canApply: boolean;
  profile: ProfileDto | null;
  onOpenNotifications: () => void;
  unreadNotificationCount: number;
}) {
  const { t } = useI18n();
  const displayName = profile?.user.displayName || t("profile.title");
  const groups = profile?.groups.map((item) => item.name) ?? [];
  const role = profile?.user.role === "SUPER_ADMIN" ? t("roles.superAdmin") : profile?.user.role === "ADMIN" ? t("roles.admin") : profile?.user.role === "MEMBER" ? t("roles.member") : t("roles.guest");
  return (
    <aside className="hidden lg:flex flex-col w-[var(--sidebar-width)] shrink-0 bg-[var(--card)] border-r border-[var(--border)] h-full">
      {/* Logo */}
      <div className="p-4 border-b border-[var(--border)]">
        <div className="flex items-center gap-3">
          <div className="h-10 w-10 rounded-xl overflow-hidden bg-[var(--secondary)] shrink-0 flex items-center justify-center">
          <img src={logoSrc} alt={t("brand.logoAlt")} className="h-full w-full object-contain p-0.5" />
          </div>
          <div className="min-w-0">
            <p className="font-bold text-xs leading-tight truncate">{t("brand.name")}</p>
            <p className="text-[10px] text-[var(--muted-foreground)] truncate">{t("brand.legalSuffix")}</p>
          </div>
        </div>
      </div>

      {/* User */}
      <div className="p-4 border-b border-[var(--border)]">
        <div className="flex items-center gap-3">
          <UserAvatar avatar={profile?.user.avatar} fallback={displayName.slice(0, 2).toUpperCase()} />
          <div className="min-w-0">
            <p className="text-sm font-semibold truncate">{displayName}</p>
            <p className="text-[10px] text-[var(--muted-foreground)]">{role}</p>
            <div className="text-[10px] text-[var(--muted-foreground)]/75 leading-tight">{groups.length ? groups.map((group) => <p key={group} className="truncate">{group}</p>) : <p>-</p>}</div>
          </div>
          <NotificationButton onClick={onOpenNotifications} count={unreadNotificationCount} className="ml-auto h-8 w-8" />
        </div>
      </div>

      {/* Nav */}
      <nav className="flex-1 p-3 flex flex-col gap-1">
        {NAV_ITEMS.filter((item) => item.key !== "memberApplication" || canApply).map((item) => {
          const isActive = active === item.key;
          const showDot = item.key === "payments" && unpaidCount > 0;
          return (
            <button
              key={item.key}
              onClick={() => onChange(item.key)}
              aria-current={isActive ? "page" : undefined}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all duration-150 w-full ${isActive ? "bg-[var(--secondary)] text-[var(--primary)]" : "text-[var(--muted-foreground)] hover:bg-[var(--muted)] hover:text-[var(--foreground)]"}`}
            >
              <div className="relative">
                {item.key === "memberApplication" ? <FilePenLine size={17} /> : <Icon d={item.icon} size={17} />}
                {showDot && (
                  <span className="absolute -top-1.5 -right-1.5 h-3.5 w-3.5 rounded-full bg-red-500 text-white text-[8px] font-bold flex items-center justify-center">
                    {unpaidCount}
                  </span>
                )}
              </div>
              {t(primaryNavMessageKey(item.key))}
              {isActive && <div className="ml-auto h-1.5 w-1.5 rounded-full bg-[var(--primary)]" />}
            </button>
          );
        })}
      </nav>

      {/* Admin section — desktop only */}
      {canAccessAdmin && <div className="px-3 pb-2 pt-3 border-t border-[var(--border)]">
        <div className="flex items-center gap-2 px-3 mb-2">
          <div className="h-px flex-1 bg-[var(--border)]" />
          <span className="text-[10px] font-semibold text-[var(--muted-foreground)] uppercase tracking-widest">{t("admin.title")}</span>
          <div className="h-px flex-1 bg-[var(--border)]" />
        </div>
        {ADMIN_ITEMS.map((item) => (
          <button
            key={item.label}
            onClick={item.label === "Members" ? onAdminMembers : item.label === "Payments" ? onAdminPayments : item.label === "Event Manage" ? onAdminEvents : item.label === "Scan Member Card" ? onAdminScanner : onAdminNews}
            className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium w-full text-[var(--muted-foreground)] hover:bg-amber-50 hover:text-amber-700 transition-all duration-150"
          >
            <Icon d={item.icon} size={17} />
            {t(item.label === "Members" ? "admin.members.title" : item.label === "Payments" ? "admin.payments.title" : item.label === "Event Manage" ? "admin.events.title" : item.label === "Scan Member Card" ? "admin.scanMemberCard" : "admin.news.title")}
          </button>
        ))}
      </div>}

      {/* Bottom */}
      <div className="p-3 border-t border-[var(--border)] flex flex-col gap-1">
        <button onClick={onLogout} className="flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium text-red-500 hover:bg-red-50 transition-colors w-full">
          <Icon d={icons.logout} size={17} />
          {t("auth.signOut")}
        </button>
      </div>
    </aside>
  );
}

// ─── AppShell (dashboard without login gate, used by FramePreview) ────────────

export function AppShell({ initialTab = "dashboard", onLogout, routeContent = false }: { initialTab?: NavTab; onLogout?: () => void; routeContent?: boolean }) {
  const navigate = useNavigate();
  const location = useLocation();
  const { logout: authLogout } = useAuth();
  const { data: user } = useAuthUser();
  const { t, locale } = useI18n();
  const liveEvents = useEvents();
  useEventRealtime();
  usePaymentRealtime();
  const myPayments = useMyPayments();
  const announcementLocale = locale === "zh-CN" ? "zh" : "de";
  const announcements = useAnnouncements(announcementLocale);
  const { data: profile, isLoading: profileLoading, isError: profileError, refetch: refetchProfile } = useMyProfile();
  const canAccessAdmin = isAdminRole(user?.role);
  const canApply = user?.role === "GUEST";
  const [cardOpen, setCardOpen] = useState(false);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [mobileNavigationOpen, setMobileNavigationOpen] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const mobileNavigationTrigger = useRef<HTMLButtonElement>(null);
  const mainRef = useRef<HTMLElement>(null);
  const pendingNavigationFocus = useRef<NavTab | null>(null);

  const unpaidCount = myPayments.data?.filter((payment) => payment.status === "UNPAID").length ?? 0;
  const tab = primaryTabForPath(location.pathname) ?? initialTab;

  const tabLabel: Record<NavTab, string> = {
    dashboard: t(primaryNavMessageKey("dashboard")),
    events: t(primaryNavMessageKey("events")),
    payments: t(primaryNavMessageKey("payments")),
    memberApplication: t(primaryNavMessageKey("memberApplication")),
    profile: t(primaryNavMessageKey("profile")),
  };

  const logout = onLogout ?? authLogout;
  const outletContext: MemberAppContext = {
    liveEvents: liveEvents.data ?? [],
    openMemberCard: () => setCardOpen(true),
    openProfileEditor: () => setEditProfileOpen(true),
    profile: profile ?? null,
    profileLoading,
    profileError,
    refetchProfile,
    logout,
    canAccessAdmin,
    openNotifications: () => setNotificationsOpen(true),
    openAuditLog: () => navigate(routes.profileLog),
    unreadNotificationCount: announcements.data?.unreadCount ?? 0,
  };

  function selectNavigation(nextTab: NavTab) {
    pendingNavigationFocus.current = nextTab;
    navigate(primaryNavigation[nextTab]);
    setMobileNavigationOpen(false);
  }

  useEffect(() => {
    if (pendingNavigationFocus.current !== tab) return;
    pendingNavigationFocus.current = null;
    window.requestAnimationFrame(() => {
      const target = document.getElementById(`app-view-${tab}`);
      const heading = document.getElementById(`view-title-${tab}`);
      (heading ?? target)?.focus({ preventScroll: true });
      target?.scrollIntoView({
        block: "start",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      });
    });
  }, [tab]);

  function renderView() {
    switch (tab) {
      case "dashboard":
        return <DashboardView liveEvents={liveEvents.data ?? []} onOpenCard={() => setCardOpen(true)} profile={profile || null} onOpenNotifications={() => setNotificationsOpen(true)} unreadNotificationCount={announcements.data?.unreadCount ?? 0} />;
      case "events":
        return <EventListPage />;
      case "payments":
        return <PaymentsView />;
      case "profile":
        if (profileLoading) return <div><h1 id="view-title-profile" tabIndex={-1} className="page-title">{t("profile.title")}</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("profile.loading")}</p></div>;
        if (profileError) return <Card><CardContent className="p-5"><h1 id="view-title-profile" tabIndex={-1} className="page-title">{t("profile.title")}</h1><p role="alert" className="mt-2 text-sm text-red-600">{t("profile.loadError")}</p><Button className="mt-4" onClick={() => void refetchProfile()}>{t("common.retry")}</Button></CardContent></Card>;
        return <ProfileView profile={profile || null} onEditProfile={() => setEditProfileOpen(true)} onLogout={logout} onAdminMembers={() => navigate(routes.adminMembers)} canAccessAdmin={canAccessAdmin} onOpenNotifications={() => setNotificationsOpen(true)} onOpenAuditLog={() => navigate(routes.profileLog)} unreadNotificationCount={announcements.data?.unreadCount ?? 0} />;
    }
  }

  return (
    <div className="relative h-full bg-[var(--background)]" style={{ fontFamily: "var(--font-sans)" }}>
      <div className="app-shell-background flex h-full" data-drawer-open={mobileNavigationOpen} inert={mobileNavigationOpen ? true : undefined}>
        <Sidebar active={tab} onChange={selectNavigation} unpaidCount={unpaidCount} onLogout={logout} onAdminMembers={() => navigate(routes.adminMembers)} onAdminPayments={() => navigate(routes.adminPayments)} onAdminEvents={() => navigate(routes.adminEvents)} onAdminScanner={() => navigate(routes.adminMemberCardScanner)} onAdminNews={() => navigate(routes.adminNews)} canAccessAdmin={canAccessAdmin} canApply={canApply} profile={profile || null} onOpenNotifications={() => setNotificationsOpen(true)} unreadNotificationCount={announcements.data?.unreadCount ?? 0} />

        <main ref={mainRef} id="app-main-content" className="min-w-0 w-full max-w-full flex-1 overflow-x-hidden overflow-y-auto">
        <div className="hidden lg:flex items-center justify-between px-8 py-5 border-b border-[var(--border)] bg-[var(--card)] sticky top-0 z-10">
          <span className="text-base font-semibold text-[var(--foreground)]">{tabLabel[tab]}</span>
          <div className="flex items-center gap-3">
            <LanguageSwitcher className="text-[var(--foreground)]" />
            <NotificationButton onClick={() => setNotificationsOpen(true)} count={announcements.data?.unreadCount ?? 0} />
            <UserAvatar avatar={profile?.user.avatar} fallback={(profile?.user.displayName || "?").slice(0, 2).toUpperCase()} />
          </div>
        </div>

        <div className="sticky top-0 z-10 flex min-h-16 items-center justify-between gap-3 border-b border-[var(--border)] bg-[var(--card)] px-4 md:hidden">
          <span className="text-sm font-semibold text-[var(--foreground)]">{tabLabel[tab]}</span>
          <div className="flex shrink-0 items-center gap-1">
            <LanguageSwitcher className="text-[var(--foreground)]" />
            <button
              ref={mobileNavigationTrigger}
              type="button"
              aria-label={t("navigation.openMenu")}
              aria-expanded={mobileNavigationOpen}
              aria-controls="mobile-navigation-drawer"
              onClick={() => setMobileNavigationOpen(true)}
              className="flex size-11 items-center justify-center rounded-lg text-[var(--foreground)] transition-colors hover:bg-[var(--muted)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[var(--ring)]"
            >
              <Icon d={icons.menu} size={22} />
            </button>
          </div>
        </div>
        <div className="sticky top-0 z-10 hidden items-center justify-between border-b border-[var(--border)] bg-[var(--card)] px-4 py-3 md:flex lg:hidden">
          <span className="text-sm font-semibold text-[var(--foreground)]">{tabLabel[tab]}</span>
          <LanguageSwitcher className="text-[var(--foreground)]" />
        </div>
        <div className="min-w-0 w-full max-w-2xl px-4 py-5 lg:max-w-none lg:px-8 lg:py-7">
          <section id={`app-view-${tab}`} tabIndex={-1} aria-label={tabLabel[tab]} className="min-w-0 scroll-mt-20">
            {routeContent ? <Outlet context={outletContext} /> : renderView()}
          </section>
        </div>
        </main>

        {cardOpen && <MemberCardOverlay onClose={() => setCardOpen(false)} />}
        {editProfileOpen && <EditProfileOverlay onClose={() => setEditProfileOpen(false)} />}
        <AnnouncementCenter open={notificationsOpen} onClose={() => setNotificationsOpen(false)} />

      </div>

      <MobileNavigationDrawer
        open={mobileNavigationOpen}
        onOpenChange={setMobileNavigationOpen}
        active={tab}
        onSelect={selectNavigation}
        unpaidCount={unpaidCount}
        canAccessAdmin={canAccessAdmin}
        canApply={canApply}
        onAdminMembers={() => navigate(routes.adminMembers)}
        onAdminPayments={() => navigate(routes.adminPayments)}
        onAdminEvents={() => navigate(routes.adminEvents)}
        onAdminScanner={() => navigate(routes.adminMemberCardScanner)}
        onAdminNews={() => navigate(routes.adminNews)}
        onLogout={logout}
        triggerRef={mobileNavigationTrigger}
      />
    </div>
  );
}

export function HomePageContent() {
  const { liveEvents, openMemberCard, profile, openNotifications, unreadNotificationCount } = useOutletContext<MemberAppContext>();
  return <DashboardView liveEvents={liveEvents} onOpenCard={openMemberCard} profile={profile} onOpenNotifications={openNotifications} unreadNotificationCount={unreadNotificationCount} />;
}

export function ProfilePageContent() {
  const { profile, profileLoading, profileError, refetchProfile, logout, canAccessAdmin, openProfileEditor, openNotifications, openAuditLog, unreadNotificationCount } = useOutletContext<MemberAppContext>();
  const { t } = useI18n();
  const navigate = useNavigate();

  if (profileLoading) return <div><h1 id="view-title-profile" tabIndex={-1} className="page-title">{t("profile.title")}</h1><p className="mt-2 text-sm text-[var(--muted-foreground)]">{t("profile.loading")}</p></div>;
  if (profileError) return <Card><CardContent className="p-5"><h1 id="view-title-profile" tabIndex={-1} className="page-title">{t("profile.title")}</h1><p role="alert" className="mt-2 text-sm text-red-600">{t("profile.loadError")}</p><Button className="mt-4" onClick={() => void refetchProfile()}>{t("common.retry")}</Button></CardContent></Card>;
  return <ProfileView profile={profile} onEditProfile={openProfileEditor} onLogout={logout} onAdminMembers={() => navigate(routes.adminMembers)} canAccessAdmin={canAccessAdmin} onOpenNotifications={openNotifications} onOpenAuditLog={openAuditLog} unreadNotificationCount={unreadNotificationCount} />;
}
