export type Group = "MemberER" | "MemberNUE" | "guest" | "Admin" | "Blacklist";

export interface Member {
  id: string;
  displayName?: string;
  username: string;
  vorname: string;
  nachname: string;
  email: string;
  active?: boolean;
  verified?: boolean;
  gruppe: Group;
  memberSince: string;
  adresse: string;
  geburtstag: string;
  phone: string;
  instagram?: string;
  accountCreated: string;
  accountUpdated: string;
  avatarColor: string;
  role?: "GUEST" | "MEMBER" | "ADMIN" | "SUPER_ADMIN";
  groups?: { id: string; membershipId: string; name: string; active: boolean }[];
  avatar?: { id: string; filename: string } | null;
}

export const groupConfig: Record<Group, { label: string; color: string; bg: string }> = {
  MemberER:  { label: "MemberER",  color: "#15803d", bg: "#dcfce7" },
  MemberNUE: { label: "MemberNUE", color: "#1d4ed8", bg: "#dbeafe" },
  guest:     { label: "Guest",     color: "#b45309", bg: "#fef3c7" },
  Admin:     { label: "Admin",     color: "#7c3aed", bg: "#ede9fe" },
  Blacklist: { label: "Blacklist", color: "#be123c", bg: "#ffe4e6" },
};

export function initials(m: Member) {
  return (m.vorname[0] + m.nachname[0]).toUpperCase();
}
