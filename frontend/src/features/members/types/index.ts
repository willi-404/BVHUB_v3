export interface MemberGroup { id: string; membershipId: string; name: string; active: boolean; }
export interface AdminMemberDto { id: string; displayName: string; role: "GUEST" | "MEMBER" | "ADMIN" | "SUPER_ADMIN"; active: boolean; groups?: MemberGroup[]; }
