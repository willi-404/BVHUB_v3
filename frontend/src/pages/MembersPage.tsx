import AdminMembersView from "../features/members/components/AdminMembersView";
export default function MembersPage() { return <AdminMembersView onBack={() => window.history.back()} />; }
