# Frontend module boundaries

`pages/` owns URL parameters, route guards, and page composition. `features/<domain>/` owns business views, API calls, hooks, DTOs, and view mapping. `app/` owns application wiring, reusable layout, and common UI. Feature and app code must not import pages; feature code can import shared `app/components/ui`, but not business components from `app/components`. `corepack pnpm check:boundaries` enforces these two rules, including in CI. TanStack Query keys remain centralized in `src/lib/queryKeys.ts`.

| Prior location | Current owner | Compatibility |
| --- | --- | --- |
| `pages/LegacyShell.tsx` and `pages/navigationLabels.ts` | `app/layout/AppShell.tsx` and `app/layout/navigationLabels.ts` | Original modules re-export the layout and navigation helpers |
| Profile editor and profile view inside `LegacyShell` | `features/profile/components/ProfileViews.tsx` | Layout imports the feature view |
| `pages/EventListPage.tsx` | `features/events/components/EventListView.tsx` | Original page exports the feature view |
| `app/components/AdminMembersView.tsx`, `AdminMemberCreateDialog.tsx`, `shared/MemberDetailPopup.tsx` | `features/members/components/` | Original paths re-export the feature views |
| `app/components/shared/MemberTypes.ts` | `features/members/types/view.ts` | Original type module re-exports; `types/index.ts` names the server DTO shape `AdminMemberDto` |
| `app/components/AdminPaymentsView.tsx` | `features/payments/components/AdminPaymentsView.tsx` | Original path re-exports the feature view |
| `app/components/shared/MemberDetailContent.tsx` | `features/memberCardScanner/components/MemberDetailContent.tsx` | Original path re-exports the scanner view |
| Icons used by the former shell/profile view | `app/components/ui/LegacyIcons.tsx` | Common UI dependency, no route imports |

The shell's mock event cards and toggle state had no rendered caller. Removing them does not change live event cards, registration routes, the frame preview, URLs, navigation, theme, language switch, or responsive layout. Role-change network calls and cache invalidation now live under `features/members/api` and `hooks`; the popup displays the server preview and sends its opaque fingerprint back for confirmation.
