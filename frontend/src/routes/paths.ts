import type { PrimaryNavTab } from "../app/layout/navigationLabels";

export const routes = {
  home: "/home",
  events: "/events",
  payments: "/payments",
  memberApplication: "/member-application",
  profile: "/profile",
  profileLog: "/profile/log",
  news: "/news",
  adminMembers: "/admin/members",
  adminEvents: "/admin/events",
  adminPayments: "/admin/payments",
  adminMemberCardScanner: "/admin/member-card-scanner",
  adminNews: "/admin/news",
} as const;

export const primaryNavigation: Readonly<Record<PrimaryNavTab, string>> = {
  dashboard: routes.home,
  events: routes.events,
  payments: routes.payments,
  memberApplication: routes.memberApplication,
  profile: routes.profile,
};

export function primaryTabForPath(pathname: string): PrimaryNavTab | undefined {
  if (pathname === routes.profileLog) return "profile";
  return (Object.entries(primaryNavigation) as Array<[PrimaryNavTab, string]>).find(
    ([, path]) => pathname === path,
  )?.[0];
}
