import assert from "node:assert/strict";
import fs from "node:fs";
import net from "node:net";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const dashboardTime = require("../pocketbase/pb_hooks/dashboard-statistics-service.js");
const paymentService = require("../pocketbase/pb_hooks/payment-service.js");
const notificationService = require("../pocketbase/pb_hooks/notification-service.js");
const adminService = require("../pocketbase/pb_hooks/admin-service.js");
const announcementService = require("../pocketbase/pb_hooks/announcement-service.js");
globalThis.__hooks = new URL("../pocketbase/pb_hooks", import.meta.url).pathname;
const membershipUpgrade = require("../pocketbase/pb_hooks/membership-upgrade-service.js");
const manyGroups = [...Array.from({ length: 100 }, (_, index) => `A${String(index).padStart(3, "0")}`), "Blacklist"];
assert.deepEqual(adminService.groupRecords({ findRecordsByFilter: (_collection, _filter, _sort, limit, offset) => manyGroups.slice(offset, offset + limit).map((name) => ({ getString: () => name })) }).map((group) => group.getString("name")), ["Blacklist"], "managed groups remain visible after the first database page");
const escapedBlacklistMail = notificationService.renderHtml("BLACKLIST_ADDED", { displayName: "<script>alert(1)</script>", changedAt: "2026-12-01T12:00:00.000Z", items: [{ eventTitle: "<b>Unsafe</b>", eventStart: "2099-07-01T16:00:00.000Z" }] });
assert.match(escapedBlacklistMail, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
assert.match(escapedBlacklistMail, /&lt;b&gt;Unsafe&lt;\/b&gt;/);
assert.doesNotMatch(escapedBlacklistMail, /<script>|<b>Unsafe<\/b>/);
assert.deepEqual(membershipUpgrade.monthAt(new Date("2026-12-31T23:30:00.000Z")), { key: "2027-01", start: "2026-12-31T23:00:00.000Z", end: "2027-01-31T23:00:00.000Z" }, "Berlin month changes before UTC month on New Year's Eve");
assert.deepEqual(membershipUpgrade.monthAt(new Date("2024-03-15T12:00:00.000Z")), { key: "2024-03", start: "2024-02-29T23:00:00.000Z", end: "2024-03-31T22:00:00.000Z" }, "leap year and spring DST define left-closed right-open month");
assert.deepEqual(membershipUpgrade.monthAt(new Date("2024-10-27T01:30:00.000Z")), { key: "2024-10", start: "2024-09-30T22:00:00.000Z", end: "2024-10-31T23:00:00.000Z" }, "autumn DST preserves October month bounds");

assert.equal(
  announcementService.idOf({ request: { pathValue: () => "ny30ikx3qywkcw7", url: { path: "/api/bvhub/me/announcements/ny30ikx3qywkcw7/read" } } }),
  "ny30ikx3qywkcw7",
  "announcement read routes resolve the PocketBase path value",
);
const multilineAnnouncement = announcementService.parseAnnouncement({ zhTitle: "标题", zhContent: "第一行\n第二行", deTitle: "", deContent: "" });
assert.equal(multilineAnnouncement.zhContent, "第一行\n第二行", "announcement content accepts intentional line breaks");

const purposeEventId = "abc123def456ghi";
assert.equal(paymentService.paymentPurpose(purposeEventId, "\u0000 \t"), `EVT-${purposeEventId}-PAY-MEMBER`, "an empty normalized payment name has a stable fallback");
const normalizedPurpose = paymentService.paymentPurpose(purposeEventId, `${"A".repeat(200)}\nUnsafe[]`);
assert.equal(normalizedPurpose.length, 140, "normalized payment purposes fit the EPC message limit");
assert.match(normalizedPurpose, /^[A-Za-z0-9 /?:().,'+\-]+$/, "normalized payment purposes contain EPC-safe characters only");

assert.equal(dashboardTime.berlinMonthKey(new Date("2026-03-31T21:59:59.999Z")), "2026-03", "Berlin month remains March before local midnight");
assert.equal(dashboardTime.berlinMonthKey(new Date("2026-03-31T22:00:00.000Z")), "2026-04", "Berlin summer-time month starts at 22:00 UTC");
assert.equal(dashboardTime.berlinMonthKey(new Date("2026-10-31T22:59:59.999Z")), "2026-10", "Berlin month remains October after DST ends");
assert.equal(dashboardTime.berlinMonthKey(new Date("2026-10-31T23:00:00.000Z")), "2026-11", "Berlin winter-time month starts at 23:00 UTC");
assert.deepEqual(dashboardTime.recentMonths("2026-01", 6), ["2025-08", "2025-09", "2025-10", "2025-11", "2025-12", "2026-01"], "cross-year cron month sequence is stable");
assert.equal(dashboardTime.monthStartUtc("2026-04").toISOString(), "2026-03-31T22:00:00.000Z", "Berlin April starts at summer-time midnight");
assert.equal(dashboardTime.monthStartUtc("2026-11").toISOString(), "2026-10-31T23:00:00.000Z", "Berlin November starts at winter-time midnight");
globalThis.DynamicModel = class DynamicModel { constructor(shape) { Object.assign(this, shape); } };
const memberCountQueries = [];
const dashboardTestApp = { db: () => ({ newQuery(sql) {
  const query = {
    bind(params) { this.params = params; return this; },
    one(model) {
      if (sql.includes("FROM users")) {
        memberCountQueries.push({ sql, params: this.params });
        const value = memberCountQueries.length;
        model.registeredUsers = value === 1 ? 5 : value;
        model.members = value === 1 ? 1 : value;
      } else if (sql.includes("FROM events")) {
        model.total = 7;
      } else {
        model.total = 2;
      }
    },
  };
  return query;
} }) };
const serviceStatistics = dashboardTime.dashboardStatistics(dashboardTestApp, "user-id", new Date("2026-09-17T12:00:00.000Z"));
assert.equal(serviceStatistics.current.registeredUsers, 5, "all current user roles are registered users");
assert.equal(serviceStatistics.current.members, 1, "only current MEMBER roles are formal members");
assert.deepEqual(serviceStatistics.months.map((item) => item.month), ["2026-04", "2026-05", "2026-06", "2026-07", "2026-08", "2026-09"], "dashboard returns six Berlin calendar months");
assert.deepEqual(serviceStatistics.months.map((item) => item.registeredUsers), [2, 3, 4, 5, 6, 5], "each historical month has a cumulative registered-user count");
assert.deepEqual(serviceStatistics.months.map((item) => item.members), [2, 3, 4, 5, 6, 1], "historical member counts use the user's current role");
assert.deepEqual(memberCountQueries.slice(1).map((query) => query.params.createdBefore), [
  "2026-04-30T22:00:00.000Z",
  "2026-05-31T22:00:00.000Z",
  "2026-06-30T22:00:00.000Z",
  "2026-07-31T22:00:00.000Z",
  "2026-08-31T22:00:00.000Z",
], "historical counts end at the following Berlin month boundary");
assert.ok(memberCountQueries.every((query) => query.sql.includes("COUNT(*) AS registeredUsers")), "registered users include every role");
assert.ok(memberCountQueries.every((query) => query.sql.includes("role = 'MEMBER'")), "formal members are filtered by current MEMBER role");
assert.equal(serviceStatistics.trackingSince, "2026-04", "tracking starts at the first returned month");
assert.deepEqual(serviceStatistics.months.map((item) => item.complete), [true, true, true, true, true, false], "only the live month is incomplete");
delete globalThis.DynamicModel;

const baseUrl = process.env.PB_TEST_URL;
const superuserEmail = process.env.PB_TEST_SUPERUSER_EMAIL;
const superuserPassword = process.env.PB_TEST_SUPERUSER_PASSWORD;
const serverLogPath = process.env.PB_TEST_SERVER_LOG;
if (!baseUrl || !superuserEmail || !superuserPassword) throw new Error("Missing integration test configuration");

async function request(method, path, { token, body, form, headers } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      ...(token ? { Authorization: token } : {}),
      ...(body ? { "Content-Type": "application/json" } : {}),
      ...(headers || {}),
    },
    body: form ?? (body ? JSON.stringify(body) : undefined),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text; }
  return { status: response.status, data, text, headers: response.headers };
}

function expectStatus(result, expected, label) {
  assert.equal(result.status, expected, `${label}: ${result.status} ${result.text}`);
  return result.data;
}

async function upgradeMember(userId, token) {
  const preview = expectStatus(await request("GET", `/api/bvhub/admin/users/${userId}/role-change-preview?role=MEMBER`, { token }), 200, "preview member upgrade");
  return request("PATCH", `/api/bvhub/admin/users/${userId}/role`, { token, body: { role: "MEMBER", confirmation: "ROLE_CHANGE", month: preview.month, previewFingerprint: preview.previewFingerprint, idempotencyKey: randomUUID() } });
}

async function paymentsForRegistration(registrationId, rootToken) {
  return expectStatus(await request("GET", `/api/collections/payments/records?filter=${encodeURIComponent(`registration = "${registrationId}"`)}`, { token: rootToken }), 200, "read registration payments").items;
}

const userBody = (email, role, password = "Synthetic-password-12!") => ({
  email, password, passwordConfirm: password, displayName: `Test ${role}`,
  firstName: "Synthetic", lastName: "Account", role, active: true, verified: true,
});
const legacyMixedCaseEmail = "Legacy.MixedCase@Example.Test";

const auth = expectStatus(await request("POST", "/api/collections/_superusers/auth-with-password", {
  body: { identity: superuserEmail, password: superuserPassword },
}), 200, "superuser login");
const rootToken = auth.token;

if (process.env.PB_TEST_STAGE_LEGACY === "1") {
  const legacyEventSchema = expectStatus(await request("GET", "/api/collections/events", { token: rootToken }), 200, "read pre-payment event schema");
  assert.equal(legacyEventSchema.fields.some((field) => field.name === "guestFeeCents"), false, "guest fee migration is down before seeding legacy records");
  expectStatus(await request("GET", "/api/collections/payments", { token: rootToken }), 404, "payments collection is absent before migration");
  const legacyUser = expectStatus(await request("POST", "/api/collections/users/records", {
    token: rootToken,
    body: { ...userBody("legacy-payment-registration@example.test", "GUEST"), displayName: "Legacy Payment Guest" },
  }), 200, "seed pre-payment guest");
  const legacyMember = expectStatus(await request("POST", "/api/collections/users/records", {
    token: rootToken,
    body: { ...userBody("legacy-member-payment@example.test", "MEMBER"), displayName: "Legacy Payment Member" },
  }), 200, "seed pre-payment member");
  expectStatus(await request("POST", "/api/collections/users/records", {
    token: rootToken,
    body: { ...userBody(legacyMixedCaseEmail, "GUEST"), displayName: "Legacy Mixed Case Guest" },
  }), 200, "seed mixed-case email before normalization migration");
  const legacyVenue = expectStatus(await request("POST", "/api/collections/venues/records", {
    token: rootToken,
    body: { name: "Legacy Payment Migration Venue", address: "Migrationstrasse 1", description: "", checkoutRegion: "ER", active: true },
  }), 200, "seed pre-payment venue");
  const legacyEvent = expectStatus(await request("POST", "/api/collections/events/records", {
    token: rootToken,
    body: { title: "Legacy Payment Migration Event", description: "", venue: legacyVenue.id, start: "2098-01-01T18:00:00.000Z", end: "2098-01-01T20:00:00.000Z", abmeldefrist: "2097-12-31T18:00:00.000Z", capacity: 10, published: false, status: "OPEN_TO_ALL", createdBy: legacyUser.id },
  }), 200, "seed event before guest fee migration");
  expectStatus(await request("POST", "/api/collections/event_registrations/records", {
    token: rootToken,
    body: { event: legacyEvent.id, user: legacyUser.id, status: "REGISTERED", registeredAt: "2097-12-01T12:00:00.000Z", checkoutRegion: "ER", termsVersion: "LEGACY-PAYMENT-MIGRATION", termsAcceptedAt: "2097-12-01T12:00:00.000Z" },
  }), 200, "seed registered participant before payment migration");
  expectStatus(await request("POST", "/api/collections/event_registrations/records", {
    token: rootToken,
    body: { event: legacyEvent.id, user: legacyMember.id, status: "REGISTERED", registeredAt: "2097-12-01T12:00:00.000Z", checkoutRegion: "ER", termsVersion: "LEGACY-PAYMENT-MIGRATION-MEMBER", termsAcceptedAt: "2097-12-01T12:00:00.000Z" },
  }), 200, "seed registered member before payment migration");
  fs.writeSync(process.stdout.fd, "Legacy payment migration fixture seeded\n");
  process.exit(0);
}

const migratedEvents = expectStatus(await request("GET", `/api/collections/events/records?filter=${encodeURIComponent('title = "Legacy Payment Migration Event"')}`, { token: rootToken }), 200, "read migrated legacy event");
assert.equal(migratedEvents.items.length, 1, "legacy migration event remains present");
const normalizedLegacyEmail = expectStatus(await request("GET", `/api/collections/users/records?filter=${encodeURIComponent('displayName = "Legacy Mixed Case Guest"')}`, { token: rootToken }), 200, "read normalized legacy email");
assert.equal(normalizedLegacyEmail.items.length, 1, "legacy mixed-case user remains present");
assert.equal(normalizedLegacyEmail.items[0].email, legacyMixedCaseEmail.toLowerCase(), "migration lowercases existing email addresses");
assert.equal(migratedEvents.items[0].guestFeeCents, 380, "old events are backfilled to 380 cents");
const migratedRegistration = expectStatus(await request("GET", `/api/collections/event_registrations/records?filter=${encodeURIComponent('termsVersion = "LEGACY-PAYMENT-MIGRATION"')}`, { token: rootToken }), 200, "read migrated registration").items[0];
const migratedPayment = await paymentsForRegistration(migratedRegistration.id, rootToken);
assert.equal(migratedPayment.length, 1, "old registered participant is backfilled exactly once");
assert.equal(migratedPayment[0].roleSnapshot, "GUEST");
assert.equal(migratedPayment[0].paymentRequired, true);
assert.equal(migratedPayment[0].amountCents, 380);
assert.equal(migratedPayment[0].status, "UNPAID");
assert.equal(migratedPayment[0].active, true);
assert.match(migratedPayment[0].purpose, /^BVHUB-EVT-[a-z0-9]{15}-PAY-[a-z0-9]{15}$/, "legacy payment purpose remains unchanged");
const paymentSchema = expectStatus(await request("GET", "/api/collections/payments", { token: rootToken }), 200, "read migrated payment schema");
assert.equal(paymentSchema.fields.find((field) => field.name === "purpose").pattern, "", "new payment purposes are not constrained to the legacy format");
assert.equal(paymentSchema.indexes.some((index) => index.includes("idx_payments_purpose")), false, "payment purposes are not unique");
const migratedMemberRegistration = expectStatus(await request("GET", `/api/collections/event_registrations/records?filter=${encodeURIComponent('termsVersion = "LEGACY-PAYMENT-MIGRATION-MEMBER"')}`, { token: rootToken }), 200, "read migrated member registration").items[0];
const migratedMemberPayment = await paymentsForRegistration(migratedMemberRegistration.id, rootToken);
assert.equal(migratedMemberPayment.length, 1, "old registered member is backfilled exactly once");
assert.equal(migratedMemberPayment[0].roleSnapshot, "MEMBER");
assert.equal(migratedMemberPayment[0].paymentRequired, false);
assert.equal(migratedMemberPayment[0].amountCents, 0);
assert.equal(migratedMemberPayment[0].status, "PAID");

const initialSettings = expectStatus(await request("GET", "/api/settings", { token: rootToken }), 200, "read initial settings");
const registrationRateLimit = initialSettings.rateLimits.rules.find((rule) => rule.label === "POST /api/bvhub/register");
assert.equal(initialSettings.rateLimits.enabled, true, "rate limiting is enabled");
assert.ok(initialSettings.rateLimits.rules.some((rule) => rule.label === "POST /api/bvhub/me/member-application" && rule.maxRequests === 5), "member application submissions are rate limited");
assert.ok(initialSettings.rateLimits.rules.some((rule) => rule.label === "POST /api/bvhub/me/member-application/retry" && rule.maxRequests === 10), "member application retries are rate limited");
assert.deepEqual(registrationRateLimit, {
  label: "POST /api/bvhub/register",
  audience: "@guest",
  duration: 60,
  maxRequests: 5,
}, "guest registration has a dedicated rate limit");
expectStatus(await request("PATCH", "/api/settings", {
  token: rootToken,
  body: { ...initialSettings, rateLimits: { ...initialSettings.rateLimits, rules: [registrationRateLimit] } },
}), 200, "isolate registration rate limit test");

const smtpMessages = [];
const smtpEnvelopes = [];
const smtpServer = net.createServer((socket) => {
  socket.setEncoding("utf8");
  let smtpBuffer = "";
  let smtpDataMode = false;
  let smtpMessage = "";
  let recipients = [];
  socket.write("220 bvhub-integration.test ESMTP\r\n");
  socket.on("data", (chunk) => {
    smtpBuffer += chunk;
    const lines = smtpBuffer.split(/\r?\n/);
    smtpBuffer = lines.pop() || "";
    for (const line of lines) {
      if (smtpDataMode) {
        if (line === ".") {
          smtpMessages.push(smtpMessage);
          smtpEnvelopes.push(recipients);
          recipients = [];
          smtpMessage = "";
          smtpDataMode = false;
          socket.write("250 2.0.0 Accepted\r\n");
        } else {
          smtpMessage += `${line}\n`;
        }
        continue;
      }
      const command = line.toUpperCase();
      if (command.startsWith("RCPT TO:")) recipients.push(line.slice(8).replace(/[<>]/g, "").trim().toLowerCase());
      if (command.startsWith("DATA")) socket.write("354 End data with <CRLF>.<CRLF>\r\n");
      else if (command.startsWith("QUIT")) socket.write("221 2.0.0 Bye\r\n");
      else if (command.startsWith("EHLO") || command.startsWith("HELO")) socket.write("250-bvhub-integration.test\r\n250 OK\r\n");
      else socket.write("250 2.0.0 OK\r\n");
      if (command.startsWith("DATA")) smtpDataMode = true;
    }
  });
});
await new Promise((resolve) => smtpServer.listen(0, "127.0.0.1", resolve));
const smtpPort = smtpServer.address().port;
const settings = expectStatus(await request("GET", "/api/settings", { token: rootToken }), 200, "read settings");
expectStatus(await request("PATCH", "/api/settings", {
  token: rootToken,
  body: {
    ...settings,
    smtp: { ...settings.smtp, enabled: true, host: "127.0.0.1", port: smtpPort, username: "", password: "", authMethod: "", tls: false, localName: "bvhub-integration.test" },
    meta: { ...settings.meta, appURL: "https://portal.bv-erlangen2025.de", senderName: "bvHub Test", senderAddress: "test@example.test" },
  },
}), 200, "configure isolated SMTP sink");

async function waitForMail(previousCount) {
  for (let i = 0; i < 40; i += 1) {
    if (smtpMessages.length > previousCount) return smtpMessages.at(-1);
    await new Promise((resolve) => setTimeout(resolve, 25));
  }
  throw new Error("SMTP sink did not receive the expected message");
}

function otpCode(message) {
  const code = message.match(/\b\d{6}\b/);
  assert.ok(code, "OTP mail contains a six-digit code");
  return code[0];
}

const registrationEmail = "new-registration@example.test";
const registrationDisplayName = "New Registration";
const registrationBeforeMail = smtpMessages.length;
const registration = expectStatus(await request("POST", "/api/bvhub/register", {
  body: {
    displayName: registrationDisplayName,
    firstName: "New",
    lastName: "Registration",
    email: registrationEmail,
    street: "Teststrasse",
    houseNumber: "12a",
    postalCode: "91052",
    city: "Erlangen",
    birthDate: "2000-01-01",
    phone: "",
    contactInfo: "",
    role: "SUPER_ADMIN",
    active: true,
    verified: true,
    groups: ["forbidden"],
  },
}), 201, "guest registration");
assert.equal(registration.email, "ne***@example.test", "registration response masks email");
const registrationMessage = await waitForMail(registrationBeforeMail);
assert.match(registrationMessage, /https:\/\/portal\.bv-erlangen2025\.de\/verify-email\?token=/, "registration mail links to the production portal");

const registeredUsers = expectStatus(await request(
  "GET",
  `/api/collections/users/records?filter=${encodeURIComponent(`email = "${registrationEmail}"`)}`,
  { token: rootToken },
), 200, "find registered guest");
assert.equal(registeredUsers.items.length, 1, "registration creates one user");
const registeredUser = registeredUsers.items[0];
const registeredEmailStatus = expectStatus(await request("POST", "/api/bvhub/auth/account-status", { body: { email: registrationEmail } }), 200, "registered email status");
assert.equal(registeredEmailStatus.status, "pending_verification", "registered email awaits verification");
const unknownEmailStatus = expectStatus(await request("POST", "/api/bvhub/auth/account-status", { body: { email: "unknown@example.test" } }), 200, "unknown email status");
assert.equal(unknownEmailStatus.status, "not_found", "unknown email is reported as missing");
expectStatus(await request("POST", "/api/bvhub/auth/account-status", { body: { email: "not-an-email" } }), 400, "invalid email status request");
expectStatus(await request("POST", "/api/bvhub/auth/account-status", { body: { email: registrationEmail, role: "ADMIN" } }), 400, "account status rejects extra fields");
assert.equal(registeredUser.displayName, registrationDisplayName, "registration stores one public name");
assert.equal(registeredUser.role, "GUEST");
assert.equal(registeredUser.active, false);
assert.equal(registeredUser.emailVisibility, true, "registration forces email visibility");
const registeredGroups = expectStatus(await request("GET", `/api/collections/user_groups/records?filter=${encodeURIComponent(`user = "${registeredUser.id}"`)}`, { token: rootToken }), 200, "registration default group");
assert.equal(registeredGroups.items.length, 1, "new users receive one default group");
const registeredGuestGroup = expectStatus(await request("GET", `/api/collections/groups/records/${registeredGroups.items[0].group}`, { token: rootToken }), 200, "read registration default group");
assert.equal(registeredGuestGroup.name, "Guest");
const forcedVisibility = expectStatus(await request("PATCH", `/api/collections/users/records/${registeredUser.id}`, { token: rootToken, body: { emailVisibility: false } }), 200, "force email visibility on update");
assert.equal(forcedVisibility.emailVisibility, true);
assert.equal(registeredUser.verified, false);

const registeredProfiles = expectStatus(await request(
  "GET",
  `/api/collections/user_profiles/records?filter=${encodeURIComponent(`user = "${registeredUser.id}"`)}`,
  { token: rootToken },
), 200, "find registered profile");
assert.equal(registeredProfiles.items.length, 1, "registration creates one profile");
assert.equal(registeredProfiles.items[0].postalCode, "91052");
for (const [firstName, lastName] of [["É", "O'Neil"], ["张", "李"], ["Märie", "D'Angelo"]]) {
  const unicodeEmail = `${firstName.codePointAt(0)}-${Date.now()}@example.test`;
  const before = smtpMessages.length;
  const result = expectStatus(await request("POST", "/api/bvhub/register", { body: { displayName: `${firstName} ${lastName}`, firstName, lastName, email: unicodeEmail, street: "Teststrasse", houseNumber: "12-14", postalCode: "91052", city: "Erlangen", birthDate: "2000-01-01" } }), 201, `unicode registration ${firstName}`);
  await waitForMail(before);
  assert.equal(result.success, true);
}

expectStatus(await request("POST", "/api/bvhub/register", {
  body: {
    displayName: "",
    firstName: "New",
    lastName: "Registration",
    email: "invalid@example.test",
    street: "Teststrasse",
    houseNumber: "12a",
    postalCode: "91052",
    city: "Erlangen",
    birthDate: "2000-01-01",
  },
}), 400, "invalid registration");
expectStatus(await request("POST", "/api/bvhub/register", {
  body: {
    displayName: "Rate Limited Registration",
    firstName: "Rate",
    lastName: "Limited",
    email: "rate-limited@example.test",
    street: "Teststrasse",
    houseNumber: "12a",
    postalCode: "91052",
    city: "Erlangen",
    birthDate: "2000-01-01",
  },
}), 429, "registration rate limit");

expectStatus(await request("POST", "/api/bvhub/verify-email", { body: { token: "invalid-token" } }), 400, "invalid verification token");

for (const length of [8, 11]) {
  const password = "x".repeat(length);
  expectStatus(await request("POST", "/api/collections/users/records", {
    token: rootToken, body: userBody(`short-${length}@example.test`, "MEMBER", password),
  }), 400, `password length ${length}`);
}

const superAdmin = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: userBody("app-superadmin@example.test", "SUPER_ADMIN"),
}), 200, "create BVHUB superadmin");
const admin = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: userBody("admin@example.test", "ADMIN"),
}), 200, "create admin");
const inactiveAdmin = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: { ...userBody("inactive-admin@example.test", "ADMIN"), displayName: "Inactive Admin" },
}), 200, "create inactive admin");
const inactiveAdminSession = expectStatus(await request("POST", `/api/collections/users/impersonate/${inactiveAdmin.id}`, {
  token: rootToken, body: { duration: 300 },
}), 200, "create inactive admin session");
expectStatus(await request("PATCH", `/api/collections/users/records/${inactiveAdmin.id}`, {
  token: rootToken, body: { active: false },
}), 200, "deactivate admin test account");
const unverifiedAdmin = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: { ...userBody("unverified-admin@example.test", "ADMIN"), displayName: "Unverified Admin" },
}), 200, "create unverified admin");
const unverifiedAdminSession = expectStatus(await request("POST", `/api/collections/users/impersonate/${unverifiedAdmin.id}`, {
  token: rootToken, body: { duration: 300 },
}), 200, "create unverified admin session");
expectStatus(await request("PATCH", `/api/collections/users/records/${unverifiedAdmin.id}`, {
  token: rootToken, body: { verified: false },
}), 200, "unverify admin test account");
const member = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: userBody("member@example.test", "MEMBER"),
}), 200, "create member with 12+ password");
const guest = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: userBody("guest@example.test", "GUEST"),
}), 200, "create guest");
const paymentGuest = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: { ...userBody("payment-guest@example.test", "GUEST"), displayName: "Payment Guest" },
}), 200, "create second guest for payment snapshots");
const paymentGuestToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${paymentGuest.id}`, {
  token: rootToken, body: { duration: 300 },
}), 200, "impersonate second payment guest").token;

const inactiveGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("inactive-guest@example.test", "GUEST"), displayName: "Inactive Guest" } }), 200, "create inactive test user");
expectStatus(await request("PATCH", `/api/collections/users/records/${inactiveGuest.id}`, { token: rootToken, body: { active: false } }), 200, "deactivate guest");
const unverifiedGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("unverified-guest@example.test", "GUEST"), displayName: "Unverified Guest", verified: false } }), 200, "create unverified test user");

const activeEmailStatus = expectStatus(await request("POST", "/api/bvhub/auth/account-status", { body: { email: " MEMBER@EXAMPLE.TEST " } }), 200, "active email status");
assert.equal(activeEmailStatus.status, "active", "active email status is normalized and usable");
const inactiveEmailStatus = expectStatus(await request("POST", "/api/bvhub/auth/account-status", { body: { email: inactiveGuest.email } }), 200, "inactive email status");
assert.equal(inactiveEmailStatus.status, "inactive", "verified inactive account is reported as inactive");
const unverifiedEmailStatus = expectStatus(await request("POST", "/api/bvhub/auth/account-status", { body: { email: unverifiedGuest.email } }), 200, "unverified email status");
assert.equal(unverifiedEmailStatus.status, "pending_verification", "unverified account is not reported as inactive");

for (const account of [inactiveGuest, unverifiedGuest]) {
  const result = await request("POST", "/api/collections/users/request-otp", { body: { email: account.email } });
  assert.equal(result.status, 400, "inactive or unverified OTP request is rejected");
  assert.deepEqual(Object.keys(result.data || {}).sort(), ["data", "message", "status"]);
}

const otpRequests = [];
let memberLoginToken = "";
let guestLoginToken = "";
for (const account of [member, guest]) {
  const before = smtpMessages.length;
  const otpEmail = account === member ? account.email.toUpperCase() : account.email;
  const otp = expectStatus(await request("POST", "/api/collections/users/request-otp", { body: { email: otpEmail } }), 200, `request OTP for ${account.role}`);
  assert.equal(typeof otp.otpId, "string");
  const message = await waitForMail(before);
  const code = otpCode(message);
  otpRequests.push({ account, otpId: otp.otpId, code });
  const login = expectStatus(await request("POST", "/api/collections/users/auth-with-otp", { body: { otpId: otp.otpId, password: code } }), 200, `authenticate ${account.role} with OTP`);
  assert.equal(typeof login.token, "string");
  assert.equal(login.record.role, account.role);
  assert.equal(login.record.active, true);
  assert.equal(login.record.verified, true);
  if (account === member) memberLoginToken = login.token;
  if (account === guest) guestLoginToken = login.token;
}

const ownProfileResponse = await request("GET", "/api/bvhub/me/profile", { token: memberLoginToken });
const ownProfile = expectStatus(ownProfileResponse, 200, "member reads own profile");
assert.equal(ownProfileResponse.headers.get("cache-control"), "no-store", "profile response is not cacheable");
assert.equal(ownProfile.user.id, member.id);
assert.equal(ownProfile.profile, null, "missing profile is represented as null");
assert.equal(Object.hasOwn(ownProfile.user, "password"), false, "profile response excludes password");
const profilePatch = {
  displayName: "Updated Member",
  firstName: "Updated",
  lastName: "Member",
  street: "Teststrasse",
  houseNumber: "12a",
  postalCode: "91052",
  city: "Erlangen",
  birthDate: "2000-01-01",
  phone: "+49 911 123456",
  contactInfo: "Integration profile",
};
const savedProfile = expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: profilePatch }), 200, "member updates own profile");
assert.equal(savedProfile.user.displayName, profilePatch.displayName);
assert.equal(savedProfile.profile.birthDate, profilePatch.birthDate, "calendar date remains unchanged");
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: { birthDate: "2001-02-29" } }), 400, "invalid calendar date rejected");
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: { birthDate: "2999-01-01" } }), 400, "future birth date rejected");
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: { postalCode: "91A52" } }), 400, "invalid postal code rejected");
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: { displayName: "Rollback Candidate", postalCode: "invalid" } }), 400, "invalid transaction rejected");
const afterRollback = expectStatus(await request("GET", "/api/bvhub/me/profile", { token: memberLoginToken }), 200, "read profile after rollback");
assert.equal(afterRollback.user.displayName, profilePatch.displayName, "failed update changes no user fields");
const duplicateProfile = await request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: { displayName: "  test guest  " } });
assert.equal(duplicateProfile.status, 409, "duplicate displayName returns conflict");
const forbiddenFields = await request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: { role: "ADMIN" } });
assert.equal(forbiddenFields.status, 400, "privileged profile fields are rejected");
assert.equal(ownProfile.user.avatar, null, "new profiles have no avatar");
const avatarImage = fs.readFileSync(new URL("../frontend/public/favicon/android-chrome-512x512.png", import.meta.url));
function avatarForm(bytes, type, name) {
  const form = new FormData();
  form.append("avatar", new Blob([bytes], { type }), name);
  return form;
}
const firstAvatar = expectStatus(await request("PUT", "/api/bvhub/me/avatar", {
  token: memberLoginToken, form: avatarForm(avatarImage, "image/png", "portrait.png"),
}), 200, "member uploads avatar").user.avatar;
const uploadedAvatar = expectStatus(await request("PUT", "/api/bvhub/me/avatar", {
  token: memberLoginToken, form: avatarForm(avatarImage, "image/png", "replacement.png"),
}), 200, "member replaces avatar").user.avatar;
assert.equal(uploadedAvatar.id, firstAvatar.id, "replacement keeps one avatar record per user");
assert.notEqual(uploadedAvatar.filename, firstAvatar.filename, "replacement stores a new file");
assert.ok(uploadedAvatar.id && uploadedAvatar.filename, "profile returns a protected avatar reference");
expectStatus(await request("PUT", "/api/bvhub/me/avatar", {
  token: memberLoginToken, form: avatarForm(Buffer.from("<svg></svg>"), "image/svg+xml", "unsafe.svg"),
}), 400, "SVG avatars are rejected");
expectStatus(await request("PUT", "/api/bvhub/me/avatar", {
  token: memberLoginToken, form: avatarForm(Buffer.from("<svg></svg>"), "image/png", "spoofed.png"),
}), 400, "file validation rejects spoofed image content");
expectStatus(await request("PUT", "/api/bvhub/me/avatar", {
  token: memberLoginToken, form: avatarForm(Buffer.alloc(5 * 1024 * 1024 + 1), "image/png", "oversize.png"),
}), 400, "avatars over 5 MB are rejected");
assert.deepEqual(expectStatus(await request("GET", "/api/bvhub/me/profile", { token: memberLoginToken }), 200, "avatar survives invalid uploads").user.avatar, uploadedAvatar);
assert.notEqual((await request("POST", "/api/collections/user_avatars/records", { token: memberLoginToken, body: { user: guest.id } })).status, 200, "members cannot create arbitrary avatar records");
assert.notEqual((await request("PATCH", `/api/collections/user_avatars/records/${uploadedAvatar.id}`, { token: guestLoginToken, body: { user: guest.id } })).status, 200, "guests cannot reassign another member's avatar");
const avatarFilePath = `/api/files/user_avatars/${uploadedAvatar.id}/${uploadedAvatar.filename}?thumb=64x64`;
assert.notEqual((await fetch(`${baseUrl}${avatarFilePath}`)).status, 200, "protected avatar rejects anonymous reads");
const avatarFileToken = expectStatus(await request("POST", "/api/files/token", { token: guestLoginToken }), 200, "guest obtains protected file token").token;
const avatarThumb = await fetch(`${baseUrl}${avatarFilePath}&token=${encodeURIComponent(avatarFileToken)}`);
assert.equal(avatarThumb.status, 200, "verified guest can view participant avatar");
assert.match(avatarThumb.headers.get("content-type"), /^image\//, "avatar thumbnail is an image");
const avatarThumbBytes = Buffer.from(await avatarThumb.arrayBuffer());
assert.ok(avatarThumbBytes.byteLength < 1024 * 1024, "list thumbnail is below 1 MB");
assert.equal(avatarThumbBytes.readUInt32BE(16), 64, "list thumbnail is 64 pixels wide");
const cardThumb = await fetch(`${baseUrl}${avatarFilePath.replace("64x64", "160x160")}&token=${encodeURIComponent(avatarFileToken)}`);
assert.equal(cardThumb.status, 200, "member card thumbnail is accessible");
const cardThumbBytes = Buffer.from(await cardThumb.arrayBuffer());
assert.ok(cardThumbBytes.byteLength < 1024 * 1024, "member card thumbnail is below 1 MB");
assert.equal(cardThumbBytes.readUInt32BE(16), 160, "member card thumbnail is 160 pixels wide");
const guestProfile = expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: guestLoginToken, body: { displayName: "Updated Guest" } }), 200, "guest updates own profile");
assert.equal(guestProfile.user.displayName, "Updated Guest");
const refreshedGuestProfile = expectStatus(await request("GET", "/api/bvhub/me/profile", { token: guestLoginToken }), 200, "guest reloads updated profile");
assert.equal(refreshedGuestProfile.user.displayName, "Updated Guest");
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: guestLoginToken, body: { displayName: "Updated Guest", created: "forged" } }), 400, "profile metadata mass assignment rejected");
const memberProfileRecord = expectStatus(await request("GET", `/api/collections/user_profiles/records?filter=${encodeURIComponent(`user = "${member.id}"`)}`, { token: rootToken }), 200, "find member profile");
const relationAttempt = await request("PATCH", `/api/collections/user_profiles/records/${memberProfileRecord.items[0].id}`, { token: memberLoginToken, body: { user: guest.id } });
assert.notEqual(relationAttempt.status, 200, "profile user relation cannot be rebound");
assert.notEqual((await request("GET", "/api/bvhub/me/profile", { token: rootToken })).status, 200, "technical superuser cannot use application profile API");

const concurrentResults = await Promise.all([
  request("PATCH", "/api/bvhub/me/profile", { token: memberLoginToken, body: { displayName: "Concurrent Name" } }),
  request("PATCH", "/api/bvhub/me/profile", { token: guestLoginToken, body: { displayName: "Concurrent Name" } }),
]);
assert.deepEqual(concurrentResults.map((result) => result.status).sort((a, b) => a - b), [200, 409], "concurrent identical names have exactly one winner");

const tokenPayload = JSON.parse(Buffer.from(memberLoginToken.split(".")[1], "base64url").toString("utf8"));
assert.equal(typeof tokenPayload.iat, "undefined", "PocketBase auth token does not include iat");
assert.ok(Math.abs((tokenPayload.exp - Math.floor(Date.now() / 1000)) - 43200) <= 5, "fresh local auth token lasts twelve hours");
const stale = otpRequests[0];
const secondBefore = smtpMessages.length;
const secondOtp = expectStatus(await request("POST", "/api/collections/users/request-otp", { body: { email: stale.account.email } }), 200, "request replacement OTP");
const secondCode = otpCode(await waitForMail(secondBefore));
expectStatus(await request("POST", "/api/collections/users/auth-with-otp", { body: { otpId: stale.otpId, password: secondCode } }), 400, "mismatched OTP id and code rejected");
expectStatus(await request("POST", "/api/collections/users/auth-with-otp", { body: { otpId: stale.otpId, password: stale.code } }), 400, "reused OTP rejected");

const otpUnknown = await request("POST", "/api/collections/users/request-otp", { body: { email: "unknown@example.test" } });
for (const account of [admin, superAdmin]) {
  const result = await request("POST", "/api/collections/users/request-otp", { body: { email: account.email } });
  assert.equal(result.status, otpUnknown.status, "privileged OTP status must match unknown account");
  assert.deepEqual(Object.keys(result.data || {}).sort(), Object.keys(otpUnknown.data || {}).sort(), "privileged OTP response shape must not enumerate role");
}

const rateLimitSettings = expectStatus(await request("GET", "/api/settings", { token: rootToken }), 200, "read rate limit settings");
expectStatus(await request("PATCH", "/api/settings", {
  token: rootToken,
  body: { ...rateLimitSettings, rateLimits: { ...rateLimitSettings.rateLimits, enabled: true, rules: [{ label: "users:requestOTP", duration: 60, maxRequests: 1 }] } },
}), 200, "configure OTP rate limit test");
await request("POST", "/api/collections/users/request-otp", { body: { email: member.email } });
const rateLimited = await request("POST", "/api/collections/users/request-otp", { body: { email: member.email } });
assert.equal(rateLimited.status, 429, "OTP request rate limit is enforced");
assert.deepEqual(Object.keys(rateLimited.data || {}).sort(), ["data", "message", "status"]);

const superLogin = expectStatus(await request("POST", "/api/collections/users/auth-with-password", {
  body: { identity: superAdmin.email, password: "Synthetic-password-12!" },
  headers: { "CF-IPCity": "Erlangen", "CF-Region": "Bavaria", "CF-IPCountry": "DE" },
}), 200, "superadmin password login");
const adminLogin = expectStatus(await request("POST", "/api/collections/users/auth-with-password", {
  body: { identity: admin.email, password: "Synthetic-password-12!" },
}), 200, "admin password login");

expectStatus(await request("GET", "/api/bvhub/admin/news"), 401, "unauthenticated news management read");
expectStatus(await request("POST", "/api/bvhub/admin/news/refresh", { token: guestLoginToken, body: {} }), 403, "guest cannot refresh news");
const refreshedNews = expectStatus(await request("POST", "/api/bvhub/admin/news/refresh", { token: adminLogin.token, body: {} }), 200, "admin refreshes PaperMod news feeds");
for (const locale of ["zh", "de"]) {
  const feed = refreshedNews.locales.find((item) => item.locale === locale);
  assert.ok(feed && feed.posts.length > 0, `${locale} PaperMod feed returns posts`);
  assert.equal(feed.posts[0].slug, "integration-news", `${locale} refresh uses the local RSS fixture`);
  assert.equal(feed.posts[0].title, locale === "zh" ? "Integration Chinese News" : "Integration German News", `${locale} fixture content is parsed`);
  assert.ok(feed.posts.every((post) => post.link.startsWith(`https://bv-erlangen2025.de/${locale}/posts/`)), `${locale} feed links stay on the approved posts path`);
}
const configuredNews = expectStatus(await request("GET", "/api/bvhub/news?locale=de", { token: memberLoginToken }), 200, "member reads configured German news");
assert.equal(configuredNews.items.length, 0, "fresh feeds remain unselected until an admin saves slots");
expectStatus(await request("GET", "/api/bvhub/news?locale=fr", { token: memberLoginToken }), 400, "news rejects unsupported locale");
const selectedDe = refreshedNews.locales.find((item) => item.locale === "de").posts[0].slug;
const selectedZh = refreshedNews.locales.find((item) => item.locale === "zh").posts[0].slug;
expectStatus(await request("PUT", "/api/bvhub/admin/news", {
  token: adminLogin.token,
  body: { de: [{ position: 1, slug: selectedDe }, { position: 2, slug: "" }], zh: [{ position: 1, slug: selectedZh }, { position: 2, slug: "" }] },
}), 200, "admin saves independent news slots");
const selectedGermanNews = expectStatus(await request("GET", "/api/bvhub/news?locale=de", { token: memberLoginToken }), 200, "member reads selected German news");
assert.equal(selectedGermanNews.items[0].slug, selectedDe, "German slot order is applied");

expectStatus(await request("GET", "/api/bvhub/admin/payment-settings"), 401, "unauthenticated payment settings read");
for (const [label, token] of [["guest", guestLoginToken], ["member", memberLoginToken]]) {
  expectStatus(await request("GET", "/api/bvhub/admin/payment-settings", { token }), 403, `${label} cannot read payment settings`);
  expectStatus(await request("PATCH", "/api/bvhub/admin/payment-settings", { token, body: { recipientName: "Forbidden" } }), 403, `${label} cannot update payment settings`);
}
const emptyPaymentSettings = expectStatus(await request("GET", "/api/bvhub/admin/payment-settings", { token: adminLogin.token }), 200, "admin reads empty payment settings");
assert.equal(emptyPaymentSettings.configured, false);
expectStatus(await request("PATCH", "/api/bvhub/admin/payment-settings", {
  token: adminLogin.token, body: { recipientName: "Badminton Verein Erlangen", iban: "DE00 0000 0000 0000 0000 00", bic: "COBADEFFXXX" },
}), 400, "payment settings reject invalid IBAN checksum");
const adminPaymentSettings = expectStatus(await request("PATCH", "/api/bvhub/admin/payment-settings", {
  token: adminLogin.token, body: { recipientName: "  Badminton Verein Erlangen  ", iban: "de89 3704 0044 0532 0130 00", bic: "cobadeffxxx" },
}), 200, "admin updates payment settings");
assert.deepEqual({ recipientName: adminPaymentSettings.recipientName, iban: adminPaymentSettings.iban, bic: adminPaymentSettings.bic, configured: adminPaymentSettings.configured }, {
  recipientName: "Badminton Verein Erlangen", iban: "DE89370400440532013000", bic: "COBADEFFXXX", configured: true,
});
const superPaymentSettings = expectStatus(await request("PATCH", "/api/bvhub/admin/payment-settings", {
  token: superLogin.token, body: { iban: "DE12500105170648489890" },
}), 200, "superadmin updates payment settings");
assert.equal(superPaymentSettings.iban, "DE12500105170648489890");

expectStatus(await request("GET", "/api/bvhub/dashboard/statistics"), 401, "unauthenticated dashboard statistics");
expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: inactiveAdminSession.token }), 403, "inactive account cannot read dashboard statistics");
expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: unverifiedAdminSession.token }), 403, "unverified account cannot read dashboard statistics");
const allUsersForDashboard = expectStatus(await request("GET", "/api/collections/users/records?perPage=500", { token: rootToken }), 200, "read users for dashboard boundary assertions").items;
const expectedRegisteredUsers = allUsersForDashboard.length;
const expectedMembers = allUsersForDashboard.filter((user) => user.role === "MEMBER").length;
assert.ok(allUsersForDashboard.some((user) => user.role === "SUPER_ADMIN"), "dashboard fixture includes a superadmin");
assert.ok(allUsersForDashboard.some((user) => user.role === "ADMIN"), "dashboard fixture includes an admin");
for (const [label, token] of [["guest", guestLoginToken], ["member", memberLoginToken], ["admin", adminLogin.token], ["superadmin", superLogin.token]]) {
  const dashboard = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token }), 200, `${label} reads dashboard statistics`);
  assert.equal(dashboard.timezone, "Europe/Berlin");
  assert.equal(dashboard.current.registeredUsers, expectedRegisteredUsers, "every current user role is counted regardless of activation state");
  assert.equal(dashboard.current.members, expectedMembers, "only member roles are counted");
  assert.equal(dashboard.months.length, 6);
  assert.ok(dashboard.months.every((month) => Number.isInteger(month.registeredUsers) && Number.isInteger(month.members)), "all six dashboard months contain cumulative values");
  assert.equal(dashboard.months.at(-1).complete, false, "current month remains live rather than complete");
}
expectStatus(await request("GET", "/api/collections/dashboard_member_statistics/records", { token: memberLoginToken }), 403, "client cannot list private dashboard snapshots");
expectStatus(await request("POST", "/api/collections/dashboard_member_statistics/records", {
  token: memberLoginToken,
  body: { month: "2020-01", registeredUsers: 999, members: 999, capturedAt: new Date().toISOString() },
}), 403, "client cannot write private dashboard snapshots");

const transientDashboardGuest = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken,
  body: userBody("dashboard-delete@example.test", "GUEST"),
}), 200, "create dashboard deletion boundary user");
const dashboardAfterCreate = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: memberLoginToken }), 200, "dashboard refreshes after user create");
assert.equal(dashboardAfterCreate.current.registeredUsers, expectedRegisteredUsers + 1);
expectStatus(await request("DELETE", `/api/collections/users/records/${transientDashboardGuest.id}`, { token: rootToken }), 403, "generic user deletion is forbidden");

// WU-05 routes must load their authorization helpers explicitly in the hook module.
expectStatus(await request("GET", "/api/bvhub/admin/events"), 401, "unauthenticated admin event list");
expectStatus(await request("DELETE", "/api/bvhub/admin/events/not-an-id"), 401, "unauthenticated draft delete");
expectStatus(await request("GET", "/api/bvhub/admin/venues"), 401, "unauthenticated admin venue list");
for (const [label, token] of [["guest", guestLoginToken], ["member", memberLoginToken]]) {
  expectStatus(await request("GET", "/api/bvhub/admin/events", { token }), 403, `${label} cannot list admin events`);
  expectStatus(await request("GET", "/api/bvhub/admin/venues", { token }), 403, `${label} cannot list admin venues`);
  expectStatus(await request("POST", "/api/bvhub/admin/events", { token, body: {} }), 403, `${label} cannot create admin events`);
  expectStatus(await request("DELETE", "/api/bvhub/admin/events/not-an-id", { token }), 403, `${label} cannot delete events`);
  expectStatus(await request("POST", "/api/bvhub/admin/venues", { token, body: {} }), 403, `${label} cannot create admin venues`);
}
for (const [account, session] of [[inactiveAdmin, inactiveAdminSession], [unverifiedAdmin, unverifiedAdminSession]]) {
  expectStatus(await request("GET", "/api/bvhub/admin/events", { token: session.token }), 403, `${account.displayName} cannot list admin events`);
  expectStatus(await request("GET", "/api/bvhub/admin/venues", { token: session.token }), 403, `${account.displayName} cannot list admin venues`);
}
for (const [label, token] of [["admin", adminLogin.token], ["superadmin", superLogin.token]]) {
  expectStatus(await request("GET", "/api/bvhub/admin/events", { token }), 200, `${label} lists admin events`);
  expectStatus(await request("GET", "/api/bvhub/admin/venues", { token }), 200, `${label} lists admin venues`);
}
const searchByDisplayName = expectStatus(await request("GET", `/api/bvhub/admin/users?search=${encodeURIComponent("Test ADMIN")}`, { token: adminLogin.token }), 200, "search admin users by display name");
assert.ok(searchByDisplayName.items.some((item) => item.displayName === "Test ADMIN"));
const searchByEmail = expectStatus(await request("GET", `/api/bvhub/admin/users?search=${encodeURIComponent("admin@example.test")}`, { token: adminLogin.token }), 200, "search users by email");
assert.ok(searchByEmail.items.some((item) => item.email === admin.email));
const searchByFirstName = expectStatus(await request("GET", `/api/bvhub/admin/users?search=${encodeURIComponent("Synthetic")}`, { token: adminLogin.token }), 200, "search users by first name");
assert.ok(searchByFirstName.items.length > 0);
const venuePayload = {
  name: "  WU-05 Integration Venue  ",
  address: "Teststrasse 42, 91052 Erlangen",
  description: "Integration venue",
  checkoutRegion: "ER",
};
const createdVenue = expectStatus(await request("POST", "/api/bvhub/admin/venues", {
  token: adminLogin.token, body: venuePayload,
}), 201, "admin creates venue");
assert.equal(createdVenue.name, venuePayload.name.trim(), "venue name is normalized");
assert.equal(createdVenue.active, true, "new venue is active by default");
assert.equal(createdVenue.createdBy, undefined, "venue does not expose a client-controlled creator");
const unconfiguredVenue = expectStatus(await request("POST", "/api/bvhub/admin/venues", {
  token: adminLogin.token, body: { name: "WU-05 Unconfigured Venue", address: "No checkout region" },
}), 201, "admin creates venue without checkout region");
const unconfiguredEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { title: "Unconfigured publish test", description: "", venue: unconfiguredVenue.id, start: "2099-08-01T16:00:00.000Z", end: "2099-08-01T18:00:00.000Z", abmeldefrist: "2099-08-01T15:00:00.000Z", openToAllAt: "2099-07-01T12:00:00.000Z", capacity: 5, guestFeeCents: 380, published: false, status: "MEMBERS_ONLY" },
}), 201, "admin creates unpublished event with unconfigured venue");
const blockedPublish = await request("PATCH", `/api/bvhub/admin/events/${unconfiguredEvent.id}`, { token: adminLogin.token, body: { published: true } });
assert.notEqual(blockedPublish.status, 500, "publishing an unconfigured venue never returns 500");
assert.ok([400, 409].includes(blockedPublish.status), "publishing an unconfigured venue is rejected");
expectStatus(await request("GET", "/api/bvhub/venues", { token: memberLoginToken }), 200, "member reads active venues");
expectStatus(await request("POST", "/api/bvhub/admin/venues", {
  token: adminLogin.token, body: { ...venuePayload, name: "Invalid extra field venue", createdBy: superAdmin.id },
}), 400, "venue rejects protected payload fields");
const eventPayload = {
  title: "WU-05 Integration Event",
  description: "Plaintext integration event",
  venue: createdVenue.id,
  start: "2099-07-01T16:00:00.000Z",
  end: "2099-07-01T18:00:00.000Z",
  abmeldefrist: "2099-07-01T15:00:00.000Z",
  openToAllAt: "2099-06-01T12:00:00.000Z",
  capacity: 25,
  guestFeeCents: 380,
  published: false,
  status: "MEMBERS_ONLY",
};
const { guestFeeCents: _guestFee, ...eventWithoutGuestFee } = eventPayload;
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: eventWithoutGuestFee,
}), 400, "event requires guest fee");
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, createdBy: superAdmin.id },
}), 400, "event rejects client-controlled creator");
const validEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: eventPayload,
}), 201, "admin creates event");
assert.equal(validEvent.createdBy, admin.id, "event creator is set from authenticated actor");
assert.equal(validEvent.status, "MEMBERS_ONLY");
assert.equal(Date.parse(validEvent.openToAllAt), Date.parse(eventPayload.openToAllAt));
assert.equal(validEvent.guestFeeCents, 380, "event exposes the integer guest fee");
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, title: "Missing opening time", openToAllAt: undefined },
}), 400, "event requires scheduled opening time");
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, title: "Opening after start", openToAllAt: eventPayload.start },
}), 400, "opening time must precede event start");
const earlyOpenEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, title: "Early open event" },
}), 201, "create event for early opening");
const earlyOpenedEvent = expectStatus(await request("PATCH", `/api/bvhub/admin/events/${earlyOpenEvent.id}`, {
  token: adminLogin.token, body: { status: "OPEN_TO_ALL" },
}), 200, "admin opens event early");
assert.equal(earlyOpenedEvent.openToAllAt, null, "early opening clears the scheduled time");
const scheduledOpening = expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token,
  body: { ...eventPayload, title: "Scheduled opening integration", openToAllAt: new Date(Date.now() - 1000).toISOString(), published: true },
}), 201, "create event with due opening time");
let openedBySchedule = null;
for (let attempt = 0; attempt < 130; attempt++) {
  await new Promise((resolve) => setTimeout(resolve, 500));
  openedBySchedule = expectStatus(await request("GET", `/api/bvhub/admin/events`, { token: adminLogin.token }), 200, "check scheduled opening");
  const current = openedBySchedule.items.find((item) => item.id === scheduledOpening.id);
  if (current?.status === "OPEN_TO_ALL") {
    openedBySchedule = current;
    break;
  }
  openedBySchedule = null;
}
assert.ok(openedBySchedule, "scheduled opening changes the event status");
assert.ok(openedBySchedule.openToAllAt, "scheduled opening time remains available for event cards");
const scheduledRegistration = expectStatus(await request("POST", `/api/bvhub/events/${scheduledOpening.id}/registrations`, {
  token: guestLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" },
}), 201, "guest registers after scheduled opening");
const dashboardBeforePublish = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: memberLoginToken }), 200, "dashboard before event publish");
const initialChangelog = expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/changelog`, { token: adminLogin.token }), 200, "admin reads event changelog");
assert.equal(initialChangelog.items.length, 1, "event creation creates one changelog entry");
const editedFeeEvent = expectStatus(await request("PATCH", `/api/bvhub/admin/events/${validEvent.id}`, {
  token: adminLogin.token, body: { guestFeeCents: 500 },
}), 200, "admin edits event guest fee");
assert.equal(editedFeeEvent.guestFeeCents, 500);
expectStatus(await request("PATCH", `/api/bvhub/admin/events/${validEvent.id}`, {
  token: adminLogin.token, body: { guestFeeCents: 380 },
}), 200, "restore event guest fee for payment fixtures");
const changelogAfterFeeEdit = expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/changelog`, { token: adminLogin.token }), 200, "guest fee edits are in the changelog");
assert.equal(changelogAfterFeeEdit.items.length, initialChangelog.items.length + 2);

// Regression: a never-published draft with its CREATED audit row is physically
// deletable. The venue and a control event must remain intact.
const draftEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token,
  body: { ...eventPayload, title: "WU-05 Draft Delete Regression" },
}), 201, "create real draft");
const draftChangelog = expectStatus(await request("GET", `/api/bvhub/admin/events/${draftEvent.id}/changelog`, { token: adminLogin.token }), 200, "draft changelog exists");
assert.equal(draftChangelog.items.length, 1);
assert.equal(draftEvent.canDelete, true);
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${draftEvent.id}`, { token: adminLogin.token }), 204, "delete real draft");
expectStatus(await request("GET", `/api/collections/events/records/${draftEvent.id}`, { token: rootToken }), 404, "deleted draft is gone");
const adminAfterDraftDelete = expectStatus(await request("GET", "/api/bvhub/admin/events", { token: adminLogin.token }), 200, "admin list after draft delete");
assert.equal(adminAfterDraftDelete.items.some((item) => item.id === draftEvent.id), false);
const orphanChangelog = expectStatus(await request("GET", `/api/collections/event_changelog/records?filter=${encodeURIComponent(`event = "${draftEvent.id}"`)}`, { token: rootToken }), 200, "draft changelog cleanup");
assert.equal(orphanChangelog.items.length, 0);
const superDraft = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: superLogin.token, body: { ...eventPayload, title: "WU-05 Superadmin Draft Delete" } }), 201, "superadmin creates draft");
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${superDraft.id}`, { token: superLogin.token }), 204, "superadmin deletes draft");
const dashboardDraft = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...eventPayload, title: "WU-05 Dashboard Draft Delete" } }), 201, "create dashboard draft");
const dashboardDelete = await request("DELETE", `/api/collections/events/records/${dashboardDraft.id}`, { token: rootToken });
assert.ok([200, 204].includes(dashboardDelete.status), `dashboard direct draft delete: ${dashboardDelete.status}`);
expectStatus(await request("GET", `/api/collections/events/records/${dashboardDraft.id}`, { token: rootToken }), 404, "dashboard draft is gone");
expectStatus(await request("GET", `/api/bvhub/admin/venues/${createdVenue.id}`, { token: adminLogin.token }), 404, "venue direct route unavailable");
const noOpEvent = expectStatus(await request("PATCH", `/api/bvhub/admin/events/${validEvent.id}`, { token: adminLogin.token, body: eventPayload }), 200, "no-op event patch");
assert.equal(noOpEvent.id, validEvent.id);
const noOpChangelog = expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/changelog`, { token: adminLogin.token }), 200, "read changelog after no-op");
assert.equal(noOpChangelog.items.length, changelogAfterFeeEdit.items.length, "no-op patch does not create changelog");
expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/changelog`, { token: memberLoginToken }), 403, "member cannot read event changelog");
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, title: "Invalid range", start: eventPayload.end, end: eventPayload.start },
}), 400, "event rejects invalid time range");
const { abmeldefrist: _deadline, ...eventWithoutDeadline } = eventPayload;
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: eventWithoutDeadline,
}), 400, "event requires cancellation deadline");
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, title: "Invalid cancellation deadline", abmeldefrist: eventPayload.end },
}), 400, "event rejects cancellation deadline after event start");
expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, title: "Unknown field", unexpected: true },
}), 400, "event rejects unknown fields");
const publishedEvent = expectStatus(await request("PATCH", `/api/bvhub/admin/events/${validEvent.id}`, {
  token: adminLogin.token, body: { published: true },
}), 200, "admin publishes event");
assert.equal(publishedEvent.published, true);
const dashboardAfterPublish = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: memberLoginToken }), 200, "dashboard after event publish");
assert.equal(dashboardAfterPublish.current.publishedEventsThisMonth, dashboardBeforePublish.current.publishedEventsThisMonth + 1, "first publication in the Berlin month is counted");
const activityEvents = await Promise.all([
  ["WU-05 Activity Members", "2099-08-01T16:00:00.000Z", "MEMBERS_ONLY"],
  ["WU-05 Activity Open", "2099-09-01T16:00:00.000Z", "OPEN_TO_ALL"],
  ["WU-05 Activity Cancelled", "2099-10-01T16:00:00.000Z", "CANCELLED"],
  ["WU-05 Activity Completed", "2099-11-01T16:00:00.000Z", "COMPLETED"],
].map(async ([title, start, status]) => expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token,
  body: { ...eventPayload, title, start, end: new Date(Date.parse(start) + 2 * 60 * 60 * 1000).toISOString(), abmeldefrist: new Date(Date.parse(start) - 60 * 60 * 1000).toISOString(), published: true, status },
}), 201, `create ${title}`)));
const defaultActivityList = expectStatus(await request("GET", "/api/bvhub/events", { token: memberLoginToken }), 200, "member reads default activity list");
assert.ok(defaultActivityList.items.every((item) => ["MEMBERS_ONLY", "OPEN_TO_ALL"].includes(item.status)), "default activity list hides cancelled and completed events");
assert.deepEqual(defaultActivityList.items.map((item) => item.start), [...defaultActivityList.items].map((item) => item.start).sort().reverse(), "default activity list is newest first");
const allActivityList = expectStatus(await request("GET", "/api/bvhub/events?showAll=true", { token: memberLoginToken }), 200, "member reads complete activity list");
assert.ok(allActivityList.items.some((item) => item.id === activityEvents[2].id && item.status === "CANCELLED"), "complete activity list includes cancelled events");
assert.ok(allActivityList.items.some((item) => item.id === activityEvents[3].id && item.status === "COMPLETED"), "complete activity list includes completed events");
assert.deepEqual(allActivityList.items.map((item) => item.start), [...allActivityList.items].map((item) => item.start).sort().reverse(), "complete activity list is newest first");
const adminAddMailBefore = smtpMessages.length;
const paymentPurposeNames = {
  guest: expectStatus(await request("GET", `/api/collections/users/records/${guest.id}`, { token: rootToken }), 200, "read guest payment display name").displayName,
  member: expectStatus(await request("GET", `/api/collections/users/records/${member.id}`, { token: rootToken }), 200, "read member payment display name").displayName,
  paymentGuest: expectStatus(await request("GET", `/api/collections/users/records/${paymentGuest.id}`, { token: rootToken }), 200, "read second guest payment display name").displayName,
};
const adminAdded = expectStatus(await request("POST", `/api/bvhub/admin/events/${validEvent.id}/participants`, { token: adminLogin.token, body: { userId: guest.id } }), 201, "admin add participant immediate mail");
assert.match(await waitForMail(adminAddMailBefore), /hinzugef/);
const adminGuestPayments = await paymentsForRegistration(adminAdded.registrationId, rootToken);
assert.equal(adminGuestPayments.length, 1, "admin manual add creates exactly one payment");
const adminGuestPayment = adminGuestPayments[0];
assert.equal(adminGuestPayment.user, guest.id);
assert.equal(adminGuestPayment.roleSnapshot, "GUEST");
assert.equal(adminGuestPayment.paymentRequired, true);
assert.equal(adminGuestPayment.amountCents, 380);
assert.equal(adminGuestPayment.status, "UNPAID");
assert.equal(adminGuestPayment.active, true);
assert.equal(adminGuestPayment.purpose, `EVT-${validEvent.id}-PAY-${paymentPurposeNames.guest}`, "admin-added participant uses the display name in its payment purpose");
assert.ok(adminGuestPayment.purpose.length <= 140, "payment purpose fits EPC message limit");
const guestOwnPayments = expectStatus(await request("GET", "/api/bvhub/me/payments", { token: guestLoginToken }), 200, "guest reads own payments");
assert.ok(guestOwnPayments.items.some((payment) => payment.id === adminGuestPayment.id));
const guestPaymentDetail = expectStatus(await request("GET", `/api/bvhub/me/payments/${adminGuestPayment.id}`, { token: guestLoginToken }), 200, "guest reads own payment detail");
assert.equal(guestPaymentDetail.paymentSettings.iban, "DE12500105170648489890", "payment detail uses current settings");
assert.equal(guestPaymentDetail.amountCents, 380);
expectStatus(await request("PATCH", "/api/bvhub/admin/payment-settings", {
  token: superLogin.token, body: { iban: "DE89370400440532013000" },
}), 200, "admin bank account can change after payment creation");
const detailAfterBankChange = expectStatus(await request("GET", `/api/bvhub/me/payments/${adminGuestPayment.id}`, { token: guestLoginToken }), 200, "payment detail reloads current bank settings");
assert.equal(detailAfterBankChange.paymentSettings.iban, "DE89370400440532013000");
assert.equal(detailAfterBankChange.amountCents, adminGuestPayment.amountCents, "bank setting changes do not alter amount snapshot");
assert.equal(detailAfterBankChange.purpose, adminGuestPayment.purpose, "bank setting changes do not alter purpose snapshot");
expectStatus(await request("GET", `/api/bvhub/me/payments/${adminGuestPayment.id}`, { token: memberLoginToken }), 404, "user cannot read another user's payment");
expectStatus(await request("GET", `/api/bvhub/me/payments/${adminGuestPayment.id}`, { token: paymentGuestToken }), 404, "second guest cannot read another guest payment");
expectStatus(await request("POST", "/api/collections/payments/records", { token: guestLoginToken, body: { registration: adminAdded.registrationId } }), 403, "guest cannot create payment directly");
expectStatus(await request("PATCH", `/api/collections/payments/records/${adminGuestPayment.id}`, { token: guestLoginToken, body: { status: "PAID" } }), 403, "guest cannot mutate payment collection directly");
expectStatus(await request("DELETE", `/api/collections/payments/records/${adminGuestPayment.id}`, { token: guestLoginToken }), 403, "guest cannot delete payment directly");
expectStatus(await request("POST", "/api/collections/event_registrations/records", { token: guestLoginToken, body: { event: validEvent.id, user: guest.id, status: "REGISTERED" } }), 403, "guest cannot create registration directly");
expectStatus(await request("PATCH", `/api/collections/event_registrations/records/${adminAdded.registrationId}`, { token: guestLoginToken, body: { status: "REGISTERED" } }), 403, "guest cannot edit registration directly");
expectStatus(await request("DELETE", `/api/collections/event_registrations/records/${adminAdded.registrationId}`, { token: guestLoginToken }), 403, "guest cannot delete registration directly");
for (const [label, token] of [["guest", guestLoginToken], ["member", memberLoginToken]]) {
  expectStatus(await request("PATCH", `/api/bvhub/admin/payments/${adminGuestPayment.id}/status`, { token, body: { status: "PAID" } }), 403, `${label} cannot change payment status`);
}
const paidGuestPayment = expectStatus(await request("PATCH", `/api/bvhub/admin/payments/${adminGuestPayment.id}/status`, {
  token: adminLogin.token, body: { status: "PAID" },
}), 200, "admin marks guest payment paid");
assert.equal(paidGuestPayment.status, "PAID");
assert.ok(paidGuestPayment.paidAt);
assert.equal(paidGuestPayment.paidBy.id, admin.id);
expectStatus(await request("PATCH", `/api/bvhub/admin/events/${validEvent.id}`, {
  token: adminLogin.token, body: { guestFeeCents: 500 },
}), 200, "change event fee after payment creation");
assert.equal((await paymentsForRegistration(adminAdded.registrationId, rootToken))[0].amountCents, 380, "existing payment keeps its amount snapshot");
const secondAdminAddMailBefore = smtpMessages.length;
const secondAdminAdded = expectStatus(await request("POST", `/api/bvhub/admin/events/${validEvent.id}/participants`, {
  token: adminLogin.token, body: { userId: paymentGuest.id },
}), 201, "admin adds guest after fee change");
await waitForMail(secondAdminAddMailBefore);
const secondGuestPayment = (await paymentsForRegistration(secondAdminAdded.registrationId, rootToken))[0];
assert.equal(secondGuestPayment.amountCents, 500, "new payment uses the updated event fee");
assert.equal(secondGuestPayment.status, "UNPAID");
assert.equal(secondGuestPayment.purpose, `EVT-${validEvent.id}-PAY-${paymentPurposeNames.paymentGuest}`, "later payments use the current display name format");
expectStatus(await upgradeMember(paymentGuest.id, superLogin.token), 200, "payment guest later becomes a member");
const paymentAfterRoleChange = (await paymentsForRegistration(secondAdminAdded.registrationId, rootToken))[0];
assert.equal(paymentAfterRoleChange.roleSnapshot, "GUEST", "role changes do not rewrite payment role snapshot");
assert.equal(paymentAfterRoleChange.amountCents, 500, "role changes do not rewrite payment amount snapshot");
assert.equal(paymentAfterRoleChange.status, "UNPAID", "role changes do not auto-settle an existing guest payment");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${paymentGuest.id}/role`, {
  token: superLogin.token, body: { role: "GUEST", confirmation: "ROLE_CHANGE" },
}), 200, "restore second payment guest role");
const adminRemoveMailBefore = smtpMessages.length;
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${validEvent.id}/participants/${guest.id}`, { token: adminLogin.token }), 200, "admin remove participant immediate mail");
assert.match(await waitForMail(adminRemoveMailBefore), /abgemeldet/);
const inactivePaidPayment = (await paymentsForRegistration(adminAdded.registrationId, rootToken))[0];
assert.equal(inactivePaidPayment.active, false, "cancellation deactivates payment without deleting it");
assert.equal(inactivePaidPayment.status, "PAID", "cancellation preserves paid status");
expectStatus(await request("GET", `/api/bvhub/me/payments/${inactivePaidPayment.id}`, { token: guestLoginToken }), 410, "cancelled payment link is unavailable");
expectStatus(await request("PATCH", `/api/bvhub/admin/payments/${inactivePaidPayment.id}/status`, { token: adminLogin.token, body: { status: "UNPAID" } }), 409, "admin cannot reopen cancelled payment");
const adminParticipantOutbox = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`registration = "${adminAdded.registrationId}"`)}`, { token: rootToken }), 200, "admin participant notification outbox");
assert.deepEqual(adminParticipantOutbox.items.map((item) => item.kind).sort(), ["EVENT_ADMIN_ADDED", "EVENT_ADMIN_REMOVED"].sort());
const adminReaddMailBefore = smtpMessages.length;
const adminReadded = expectStatus(await request("POST", `/api/bvhub/admin/events/${validEvent.id}/participants`, { token: adminLogin.token, body: { userId: guest.id } }), 201, "admin re-adds cancelled guest");
await waitForMail(adminReaddMailBefore);
assert.equal(adminReadded.registrationId, adminAdded.registrationId, "re-registration reuses the registration");
const reactivatedPayment = (await paymentsForRegistration(adminAdded.registrationId, rootToken))[0];
assert.equal(reactivatedPayment.id, adminGuestPayment.id, "re-registration reuses the payment");
assert.equal(reactivatedPayment.active, true);
assert.equal(reactivatedPayment.status, "PAID", "reactivation does not reset paid status");
assert.equal(reactivatedPayment.amountCents, 380, "reactivation does not update amount snapshot");
const paymentSummary = expectStatus(await request("GET", "/api/bvhub/admin/payment-summary", { token: adminLogin.token }), 200, "admin reads compact payment summary");
assert.ok(paymentSummary.items.some((item) => item.eventId === validEvent.id && item.totalPayments >= 2));

const upgradeGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("upgrade-guest@example.test", "GUEST"), displayName: "Upgrade Guest" } }), 200, "seed upgrade guest");
const upgradeGuestToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${upgradeGuest.id}`, { token: rootToken, body: { duration: 300 } }), 200, "authenticate upgrade guest").token;
const upgradeStart = new Date(Date.now() + 10 * 60 * 1000);
const upgradeEventBody = { ...eventPayload, title: "Member upgrade fee A", start: upgradeStart.toISOString(), end: new Date(upgradeStart.getTime() + 60 * 60 * 1000).toISOString(), abmeldefrist: new Date(upgradeStart.getTime() - 60 * 1000).toISOString(), guestFeeCents: 380, status: "OPEN_TO_ALL", published: true };
const upgradeEventA = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: upgradeEventBody }), 201, "create current-month upgrade event");
const upgradeRegistrationA = expectStatus(await request("POST", `/api/bvhub/events/${upgradeEventA.id}/registrations`, { token: upgradeGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "guest registers before upgrade");
const upgradePaymentA = (await paymentsForRegistration(upgradeRegistrationA.id, rootToken))[0];
assert.equal(upgradePaymentA.amountCents, 380);
assert.equal(upgradePaymentA.status, "UNPAID");
const staleUpgradePreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${upgradeGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "preview guest upgrade before another registration");
assert.equal(staleUpgradePreview.waivedCount, 1);
expectStatus(await request("GET", `/api/bvhub/admin/users/${upgradeGuest.id}/role-change-preview?role=MEMBER`, { token: upgradeGuestToken }), 403, "guest cannot preview upgrade");
const upgradeEventB = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...upgradeEventBody, title: "Member upgrade fee B" } }), 201, "create second current-month upgrade event");
const upgradeRegistrationB = expectStatus(await request("POST", `/api/bvhub/events/${upgradeEventB.id}/registrations`, { token: upgradeGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "guest registers second event");
const paidUpgradeEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...upgradeEventBody, title: "Already paid guest event" } }), 201, "create paid guest event");
const paidUpgradeRegistration = expectStatus(await request("POST", `/api/bvhub/events/${paidUpgradeEvent.id}/registrations`, { token: upgradeGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "guest registers paid event");
const paidUpgradePayment = (await paymentsForRegistration(paidUpgradeRegistration.id, rootToken))[0];
const confirmedPaidPayment = expectStatus(await request("PATCH", `/api/bvhub/admin/payments/${paidUpgradePayment.id}/status`, { token: adminLogin.token, body: { status: "PAID" } }), 200, "administrator confirms genuine payment");
const otherFeeEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...upgradeEventBody, title: "Other guest fee", guestFeeCents: 500 } }), 201, "create nonstandard fee event");
const otherFeeRegistration = expectStatus(await request("POST", `/api/bvhub/events/${otherFeeEvent.id}/registrations`, { token: upgradeGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "guest registers nonstandard fee event");
const nextMonthStart = new Date(Date.parse(membershipUpgrade.monthAt(new Date()).end) + 4 * 24 * 60 * 60 * 1000);
const nextMonthEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...upgradeEventBody, title: "Next month guest event", start: nextMonthStart.toISOString(), end: new Date(nextMonthStart.getTime() + 60 * 60 * 1000).toISOString(), abmeldefrist: new Date(nextMonthStart.getTime() - 60 * 1000).toISOString() } }), 201, "create next month fee event");
const nextMonthRegistration = expectStatus(await request("POST", `/api/bvhub/events/${nextMonthEvent.id}/registrations`, { token: upgradeGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "guest registers next month event before role change");
const upgradeBody = { role: "MEMBER", confirmation: "ROLE_CHANGE", month: staleUpgradePreview.month, previewFingerprint: staleUpgradePreview.previewFingerprint, idempotencyKey: randomUUID() };
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${upgradeGuest.id}/role`, { token: adminLogin.token, body: upgradeBody }), 409, "stale preview cannot silently add a fee");
assert.equal((await paymentsForRegistration(upgradeRegistrationA.id, rootToken))[0].status, "UNPAID", "stale preview leaves fee unchanged");
const currentUpgradePreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${upgradeGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "refresh member upgrade preview");
assert.equal(currentUpgradePreview.waivedCount, 2);
assert.equal(currentUpgradePreview.waivedAmountCents, 760);
assert.equal(currentUpgradePreview.alreadyPaidCount, 1, "preview lists a genuine receipt separately");
assert.equal(currentUpgradePreview.items.length, 3, "preview excludes nonstandard and next month fees");
const beforeBoardMail = smtpMessages.length;
const confirmedUpgradeBody = { ...upgradeBody, month: currentUpgradePreview.month, previewFingerprint: currentUpgradePreview.previewFingerprint };
const upgradedGuest = expectStatus(await request("PATCH", `/api/bvhub/admin/users/${upgradeGuest.id}/role`, { token: adminLogin.token, body: confirmedUpgradeBody }), 200, "upgrade guest and waive both fees atomically");
assert.equal(upgradedGuest.waivedCount, 2);
for (const registration of [upgradeRegistrationA, upgradeRegistrationB]) {
  const payment = (await paymentsForRegistration(registration.id, rootToken))[0];
  assert.equal(payment.status, "PAID");
  assert.equal(payment.amountCents, 0);
  assert.equal(payment.paymentRequired, false);
  assert.equal(payment.settlementReason, "MEMBER_WAIVER");
  assert.equal(payment.waiverOperationId, upgradedGuest.operationId);
  assert.ok(!payment.paidAt, "waiver does not invent a payment date");
  expectStatus(await request("PATCH", `/api/bvhub/admin/payments/${payment.id}/status`, { token: adminLogin.token, body: { status: "UNPAID" } }), 409, "admin cannot reopen waived fee");
}
const boardMail = await waitForMail(beforeBoardMail);
assert.match(boardMail, /vorstand@bv-erlangen2025.de/i, "board mail targets the fixed recipient");
assert.match(boardMail, /Member upgrade fee A/);
assert.match(boardMail, /Member upgrade fee B/);
assert.deepEqual(expectStatus(await request("PATCH", `/api/bvhub/admin/users/${upgradeGuest.id}/role`, { token: adminLogin.token, body: confirmedUpgradeBody }), 200, "lost response retry returns prior result"), upgradedGuest);
const boardTasks = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`operationId = "${upgradedGuest.operationId}"`)}`, { token: rootToken }), 200, "read board task");
assert.equal(boardTasks.totalItems, 1, "one role change creates one board task");
assert.equal(boardTasks.items[0].status, "SENT");
assert.equal((await paymentsForRegistration(upgradeRegistrationA.id, rootToken))[0].id, upgradePaymentA.id, "waiver preserves original payment link");
const paidAfterUpgrade = (await paymentsForRegistration(paidUpgradeRegistration.id, rootToken))[0];
assert.equal(paidAfterUpgrade.amountCents, 380, "real collected amount is preserved");
assert.equal(paidAfterUpgrade.paidAt, confirmedPaidPayment.paidAt, "actual paid timestamp remains unchanged");
assert.equal(paidAfterUpgrade.paidBy, confirmedPaidPayment.paidBy.id, "actual collector remains unchanged");
assert.equal((await paymentsForRegistration(otherFeeRegistration.id, rootToken))[0].amountCents, 500, "nonstandard fee is outside waiver scope");
assert.equal((await paymentsForRegistration(nextMonthRegistration.id, rootToken))[0].status, "UNPAID", "next month remains outside the Berlin role-change month");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${upgradeGuest.id}/role`, { token: adminLogin.token, body: { role: "GUEST", confirmation: "ROLE_CHANGE" } }), 200, "downgrade does not retroactively create guest debt");
assert.equal((await paymentsForRegistration(upgradeRegistrationA.id, rootToken))[0].amountCents, 0, "downgrade leaves prior waiver audit intact");
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${upgradeEventA.id}/participants/${upgradeGuest.id}`, { token: adminLogin.token }), 200, "cancel waived registration before a new attendance cycle");
const readdedUpgrade = expectStatus(await request("POST", `/api/bvhub/admin/events/${upgradeEventA.id}/participants`, { token: adminLogin.token, body: { userId: upgradeGuest.id } }), 201, "new guest attendance cycle recalculates fee");
assert.equal(readdedUpgrade.registrationId, upgradeRegistrationA.id);
const newCyclePayment = (await paymentsForRegistration(upgradeRegistrationA.id, rootToken))[0];
assert.equal(newCyclePayment.id, upgradePaymentA.id);
assert.equal(newCyclePayment.status, "UNPAID");
assert.equal(newCyclePayment.amountCents, 380);
const repeatPreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${upgradeGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "second upgrade previews the new guest cycle");
const repeatUpgrade = expectStatus(await request("PATCH", `/api/bvhub/admin/users/${upgradeGuest.id}/role`, { token: adminLogin.token, body: { role: "MEMBER", confirmation: "ROLE_CHANGE", month: repeatPreview.month, previewFingerprint: repeatPreview.previewFingerprint, idempotencyKey: randomUUID() } }), 200, "second upgrade waives new guest cycle once");
assert.equal(repeatUpgrade.waivedCount, 1);
assert.equal((await paymentsForRegistration(upgradeRegistrationA.id, rootToken))[0].amountCents, 0);

const zeroFeeGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("upgrade-zero@example.test", "GUEST"), displayName: "Zero Fee Upgrade Guest" } }), 200, "seed guest without payments");
const zeroPreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${zeroFeeGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "preview zero-fee upgrade");
assert.equal(zeroPreview.waivedCount, 0);
const zeroUpgrade = expectStatus(await request("PATCH", `/api/bvhub/admin/users/${zeroFeeGuest.id}/role`, { token: adminLogin.token, body: { role: "MEMBER", confirmation: "ROLE_CHANGE", month: zeroPreview.month, previewFingerprint: zeroPreview.previewFingerprint, idempotencyKey: randomUUID() } }), 200, "confirm zero-fee upgrade");
assert.equal(zeroUpgrade.waivedCount, 0);
const zeroTask = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`operationId = "${zeroUpgrade.operationId}"`)}`, { token: rootToken }), 200, "check zero-fee notification task");
assert.equal(zeroTask.totalItems, 0, "no board notice is created for zero waived fees");

const raceGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("upgrade-race@example.test", "GUEST"), displayName: "Race Upgrade Guest" } }), 200, "seed role and registration race guest");
const raceToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${raceGuest.id}`, { token: rootToken, body: { duration: 300 } }), 200, "authenticate race guest").token;
const raceEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...upgradeEventBody, title: "Role registration race" } }), 201, "create race event");
const racePreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${raceGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "preview role registration race");
const raceBody = { role: "MEMBER", confirmation: "ROLE_CHANGE", month: racePreview.month, previewFingerprint: racePreview.previewFingerprint, idempotencyKey: randomUUID() };
const [raceRegistrationResponse, raceUpgradeResponse] = await Promise.all([
  request("POST", `/api/bvhub/events/${raceEvent.id}/registrations`, { token: raceToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }),
  request("PATCH", `/api/bvhub/admin/users/${raceGuest.id}/role`, { token: adminLogin.token, body: raceBody }),
]);
assert.ok([201, 401].includes(raceRegistrationResponse.status), `race registration result: ${raceRegistrationResponse.status}`);
assert.ok([200, 409].includes(raceUpgradeResponse.status), `race upgrade result: ${raceUpgradeResponse.status}`);
if (raceUpgradeResponse.status === 409) {
  const fresh = expectStatus(await request("GET", `/api/bvhub/admin/users/${raceGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "refresh race preview");
  expectStatus(await request("PATCH", `/api/bvhub/admin/users/${raceGuest.id}/role`, { token: adminLogin.token, body: { ...raceBody, month: fresh.month, previewFingerprint: fresh.previewFingerprint } }), 200, "finish race upgrade with full preview");
}
const raceMemberToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${raceGuest.id}`, { token: rootToken, body: { duration: 300 } }), 200, "reauthenticate race member").token;
const finalRaceRegistration = expectStatus(await request("POST", `/api/bvhub/events/${raceEvent.id}/registrations`, { token: raceMemberToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "resolve role registration race");
const finalRacePayment = (await paymentsForRegistration(finalRaceRegistration.id, rootToken))[0];
assert.equal(finalRacePayment.amountCents, 0, "race cannot leave an unpaid Guest fee after membership");
assert.equal(finalRacePayment.status, "PAID");

const parallelGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("upgrade-parallel@example.test", "GUEST"), displayName: "Parallel Upgrade Guest" } }), 200, "seed two-administrator upgrade");
const parallelPreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${parallelGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "preview two-administrator upgrade");
const parallelBody = { role: "MEMBER", confirmation: "ROLE_CHANGE", month: parallelPreview.month, previewFingerprint: parallelPreview.previewFingerprint };
const parallelResults = await Promise.all([
  request("PATCH", `/api/bvhub/admin/users/${parallelGuest.id}/role`, { token: adminLogin.token, body: { ...parallelBody, idempotencyKey: randomUUID() } }),
  request("PATCH", `/api/bvhub/admin/users/${parallelGuest.id}/role`, { token: superLogin.token, body: { ...parallelBody, idempotencyKey: randomUUID() } }),
]);
assert.deepEqual(parallelResults.map((result) => result.status).sort((a, b) => a - b), [200, 409], "only one administrator can confirm a role change");
const parallelAudit = expectStatus(await request("GET", `/api/collections/audit_events/records?filter=${encodeURIComponent(`targetUser = "${parallelGuest.id}" && eventType = "USER_ROLE_CHANGED"`)}`, { token: rootToken }), 200, "read parallel role audit");
assert.equal(parallelAudit.totalItems, 1, "one successful parallel operation creates one audit");

const retryGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("upgrade-retry@example.test", "GUEST"), displayName: "Retry Upgrade Guest" } }), 200, "seed guest for SMTP recovery");
const retryGuestToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${retryGuest.id}`, { token: rootToken, body: { duration: 300 } }), 200, "authenticate SMTP recovery guest").token;
const retryEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...upgradeEventBody, title: "SMTP recovery event" } }), 201, "create SMTP recovery event");
const retryRegistration = expectStatus(await request("POST", `/api/bvhub/events/${retryEvent.id}/registrations`, { token: retryGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "register SMTP recovery guest");
const smtpSettings = expectStatus(await request("GET", "/api/settings", { token: rootToken }), 200, "read captured mail settings");
expectStatus(await request("PATCH", "/api/settings", { token: rootToken, body: { ...smtpSettings, smtp: { ...smtpSettings.smtp, enabled: false } } }), 200, "disable isolated SMTP transport");
const retryPreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${retryGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "preview SMTP failure upgrade");
const retryUpgrade = expectStatus(await request("PATCH", `/api/bvhub/admin/users/${retryGuest.id}/role`, { token: adminLogin.token, body: { role: "MEMBER", confirmation: "ROLE_CHANGE", month: retryPreview.month, previewFingerprint: retryPreview.previewFingerprint, idempotencyKey: randomUUID() } }), 200, "role and waiver commit despite SMTP failure");
assert.equal((await paymentsForRegistration(retryRegistration.id, rootToken))[0].amountCents, 0, "SMTP failure does not roll back waiver");
const retryTaskFilter = `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`operationId = "${retryUpgrade.operationId}"`)}`;
let retryTask = expectStatus(await request("GET", retryTaskFilter, { token: rootToken }), 200, "read failed board task").items[0];
assert.equal(retryTask.status, "FAILED", "SMTP error remains visible and persisted");
assert.equal(retryTask.attempts, 1);
expectStatus(await request("PATCH", "/api/settings", { token: rootToken, body: smtpSettings }), 200, "restore captured SMTP transport");
expectStatus(await request("PATCH", `/api/collections/notification_outbox/records/${retryTask.id}`, { token: rootToken, body: { nextAttemptAt: new Date(Date.now() - 60_000).toISOString() } }), 200, "make persisted retry due in isolated fixture");
const retryMailBefore = smtpMessages.length;
for (let attempt = 0; attempt < 85; attempt += 1) {
  retryTask = expectStatus(await request("GET", retryTaskFilter, { token: rootToken }), 200, "poll automatic board retry").items[0];
  if (retryTask.status === "SENT") break;
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
assert.equal(retryTask.status, "SENT", `cron must recover persisted failed board task: ${retryTask.lastError}`);
assert.equal(retryTask.attempts, 2, "retry is claimed once");
assert.match(await waitForMail(retryMailBefore), /vorstand@bv-erlangen2025.de/i, "automatic retry uses fixed board recipient");
const mailCountBeforeExhaustedLease = smtpMessages.length;
expectStatus(await request("PATCH", `/api/collections/notification_outbox/records/${retryTask.id}`, { token: rootToken, body: { status: "PROCESSING", attempts: 5, processingStartedAt: new Date(Date.now() - 11 * 60_000).toISOString(), leaseToken: "expired-test-lease" } }), 200, "simulate crashed final mail attempt");
for (let attempt = 0; attempt < 85; attempt += 1) {
  retryTask = expectStatus(await request("GET", retryTaskFilter, { token: rootToken }), 200, "poll exhausted mail lease").items[0];
  if (retryTask.status === "FAILED") break;
  await new Promise((resolve) => setTimeout(resolve, 1000));
}
assert.equal(retryTask.status, "FAILED", "expired final lease becomes visible as terminal failure");
assert.match(retryTask.lastError, /lease expired/i);
assert.equal(smtpMessages.length, mailCountBeforeExhaustedLease, "exhausted task is not resent");

const rollbackGuest = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("upgrade-rollback@example.test", "GUEST"), displayName: "Rollback Upgrade Guest" } }), 200, "seed transaction rollback guest");
const rollbackGuestToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${rollbackGuest.id}`, { token: rootToken, body: { duration: 300 } }), 200, "authenticate rollback guest").token;
const rollbackEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...upgradeEventBody, title: "Audit rollback event" } }), 201, "create transaction rollback event");
const rollbackRegistration = expectStatus(await request("POST", `/api/bvhub/events/${rollbackEvent.id}/registrations`, { token: rollbackGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "register rollback guest");
const rollbackPaymentId = (await paymentsForRegistration(rollbackRegistration.id, rootToken))[0].id;
const rollbackPreview = expectStatus(await request("GET", `/api/bvhub/admin/users/${rollbackGuest.id}/role-change-preview?role=MEMBER`, { token: adminLogin.token }), 200, "preview rollback guest");
const rollbackBody = { role: "MEMBER", confirmation: "ROLE_CHANGE", month: rollbackPreview.month, previewFingerprint: rollbackPreview.previewFingerprint, idempotencyKey: randomUUID() };
expectStatus(await request("POST", "/api/collections/audit_events/records", { token: rootToken, body: { eventType: "USER_ROLE_CHANGED", actorUser: admin.id, targetUser: rollbackGuest.id, metadata: "{}" } }), 200, "seed audit conflict");
const auditCollection = expectStatus(await request("GET", "/api/collections/audit_events", { token: rootToken }), 200, "read audit schema for rollback injection");
const rollbackIndex = `CREATE UNIQUE INDEX idx_upgrade_tx_rollback ON audit_events (targetUser, eventType) WHERE targetUser = '${rollbackGuest.id}' AND eventType = 'USER_ROLE_CHANGED'`;
expectStatus(await request("PATCH", "/api/collections/audit_events", { token: rootToken, body: { indexes: [...auditCollection.indexes, rollbackIndex] } }), 200, "inject isolated audit write failure");
const rejectedUpgrade = await request("PATCH", `/api/bvhub/admin/users/${rollbackGuest.id}/role`, { token: adminLogin.token, body: rollbackBody });
assert.ok(rejectedUpgrade.status >= 400, "audit failure rejects role transaction");
assert.equal(expectStatus(await request("GET", `/api/collections/users/records/${rollbackGuest.id}`, { token: rootToken }), 200, "read rolled back user").role, "GUEST", "role is rolled back");
assert.equal((await paymentsForRegistration(rollbackRegistration.id, rootToken))[0].amountCents, 380, "payment is rolled back");
expectStatus(await request("PATCH", "/api/collections/audit_events", { token: rootToken, body: { indexes: auditCollection.indexes } }), 200, "remove isolated audit failure constraint");
const recoveredUpgrade = expectStatus(await request("PATCH", `/api/bvhub/admin/users/${rollbackGuest.id}/role`, { token: adminLogin.token, body: rollbackBody }), 200, "retry upgrade after audit failure");
assert.equal(recoveredUpgrade.waivedCount, 1);
assert.equal((await paymentsForRegistration(rollbackRegistration.id, rootToken))[0].id, rollbackPaymentId, "retry preserves original payment ID");

const oldPaymentEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token,
  body: { ...eventPayload, title: "WU-05 Old Payment Event", start: "2020-01-01T16:00:00.000Z", end: "2020-01-01T18:00:00.000Z", abmeldefrist: "2019-12-31T16:00:00.000Z", published: true, status: "COMPLETED" },
}), 201, "create old event with payment history");
const oldRegistration = expectStatus(await request("POST", "/api/collections/event_registrations/records", {
  token: rootToken,
  body: { event: oldPaymentEvent.id, user: guest.id, status: "REGISTERED", registeredAt: "2019-12-01T12:00:00.000Z", checkoutRegion: "ER", termsVersion:
  "PAYMENT-SUMMARY-OLD-EVENT", termsAcceptedAt: "2019-12-01T12:00:00.000Z" },
}), 200, "create old event registration");
expectStatus(await request("POST", "/api/collections/event_registrations/records", {
  token: rootToken,
  body: { event: oldPaymentEvent.id, user: superAdmin.id, status: "REGISTERED", registeredAt: "2019-12-01T12:01:00.000Z", checkoutRegion: "ER", termsVersion: "EVENT-EXPORT-SUPERADMIN", termsAcceptedAt: "2019-12-01T12:01:00.000Z" },
}), 200, "create protected superadmin event registration");
const adminCompletedExport = expectStatus(await request("GET", `/api/bvhub/admin/events/${oldPaymentEvent.id}/participants/export`, { token: adminLogin.token }), 200, "admin exports completed event");
const protectedExportRow = adminCompletedExport.items.find((item) => item.id === superAdmin.id);
assert.equal(protectedExportRow.protected, true, "admin export protects superadmin details");
assert.equal(protectedExportRow.email, "", "admin export omits superadmin email");
const superCompletedExport = expectStatus(await request("GET", `/api/bvhub/admin/events/${oldPaymentEvent.id}/participants/export`, { token: superLogin.token }), 200, "superadmin exports completed event");
assert.equal(superCompletedExport.items.find((item) => item.id === superAdmin.id).email, superAdmin.email, "superadmin export includes protected account details");
expectStatus(await request("GET", `/api/bvhub/admin/events/${oldPaymentEvent.id}/participants/export`, { token: memberLoginToken }), 403, "member cannot export event details");
expectStatus(await request("GET", `/api/bvhub/admin/events/${oldPaymentEvent.id}/participants/${superAdmin.id}`, { token: adminLogin.token }), 403, "admin cannot read superadmin event details");
assert.equal(expectStatus(await request("GET", `/api/bvhub/admin/events/${oldPaymentEvent.id}/participants/${superAdmin.id}`, { token: superLogin.token }), 200, "superadmin reads protected event details").email, superAdmin.email);
const oldPaymentId = "oldpayment00001";
expectStatus(await request("POST", "/api/collections/payments/records", {
  token: rootToken,
  body: { id: oldPaymentId, registration: oldRegistration.id, event: oldPaymentEvent.id, user: guest.id, roleSnapshot: "GUEST", paymentRequired: true,
  amountCents: 380, status: "UNPAID", purpose: `BVHUB-EVT-${oldPaymentEvent.id}-PAY-${oldPaymentId}`, active: true },
}), 200, "create old event payment");

const duplicatePurposePayment = expectStatus(await request("PATCH", `/api/collections/payments/records/${secondGuestPayment.id}`, {
  token: rootToken,
  body: { purpose: adminGuestPayment.purpose },
}), 200, "duplicate payment purpose is accepted");
assert.equal(duplicatePurposePayment.purpose, adminGuestPayment.purpose);

const recentPaymentSummary = expectStatus(await request("GET", "/api/bvhub/admin/payment-summary", { token: adminLogin.token }), 200, "read recent payment summary");
assert.ok(recentPaymentSummary.items.some((item) => item.eventId === validEvent.id), "recent payment summary keeps future events");
assert.equal(recentPaymentSummary.items.some((item) => item.eventId === oldPaymentEvent.id), false, "recent payment summary hides events older than 30 days");
assert.deepEqual(recentPaymentSummary.items.map((item) => item.start), [...recentPaymentSummary.items].map((item) => item.start).sort().reverse(), "recent payment summary is newest first");

const allPaymentSummary = expectStatus(await request("GET", "/api/bvhub/admin/payment-summary?showAll=true", { token: adminLogin.token }), 200, "read complete payment summary");
assert.ok(allPaymentSummary.items.some((item) => item.eventId === oldPaymentEvent.id), "complete payment summary includes old events");
assert.deepEqual(allPaymentSummary.items.map((item) => item.start), [...allPaymentSummary.items].map((item) => item.start).sort().reverse(), "complete payment summary is newest first");

const eventPaymentDetails = expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/payments`, { token: superLogin.token }), 200, "superadmin lazily loads event payments");
assert.ok(eventPaymentDetails.items.some((payment) => payment.id === adminGuestPayment.id));
const publicEventList = expectStatus(await request("GET", "/api/bvhub/events", { token: memberLoginToken }), 200, "member reads published events");
assert.ok(publicEventList.items.some((item) => item.id === validEvent.id), "published future event appears in public event list");
expectStatus(await request("GET", `/api/bvhub/events/${validEvent.id}`, { token: guestLoginToken }), 200, "guest reads published event detail");
expectStatus(await request("POST", `/api/bvhub/events/${validEvent.id}/registrations`, {
  token: guestLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" },
}), 409, "guest cannot register for members-only event");
expectStatus(await request("POST", `/api/bvhub/events/${validEvent.id}/registrations`, {
  token: memberLoginToken, body: { checkoutRegion: "NUE", termsVersion: "NUE-v1" },
}), 409, "registration rejects wrong checkout region");
const eventRegistrationMailBefore = smtpMessages.length;
const wuRegistration = expectStatus(await request("POST", `/api/bvhub/events/${validEvent.id}/registrations`, {
  token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" },
}), 201, "member registers for event");
assert.equal(wuRegistration.status, "REGISTERED");
const avatarParticipants = expectStatus(await request("GET", `/api/bvhub/events/${validEvent.id}/participants`, { token: guestLoginToken }), 200, "guest reads participant avatars");
assert.deepEqual(avatarParticipants.items.find((item) => item.displayName === paymentPurposeNames.member)?.avatar, uploadedAvatar, "participant response includes the member avatar without exposing their user id");
assert.equal(avatarParticipants.items.find((item) => item.displayName === paymentPurposeNames.member)?.userId, undefined);
const eventMemberDetails = expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/participants/${member.id}`, { token: adminLogin.token }), 200, "admin reads registered participant details");
assert.equal(eventMemberDetails.email, member.email);
expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/participants/${member.id}`, { token: guestLoginToken }), 403, "guest cannot read participant details");
expectStatus(await request("GET", `/api/bvhub/admin/events/${validEvent.id}/participants/${admin.id}`, { token: adminLogin.token }), 404, "admin cannot read a user outside the event");
const removedAvatar = expectStatus(await request("DELETE", "/api/bvhub/me/avatar", { token: memberLoginToken }), 200, "member removes avatar");
assert.equal(removedAvatar.user.avatar, null);
assert.equal(expectStatus(await request("GET", `/api/bvhub/events/${validEvent.id}/participants`, { token: guestLoginToken }), 200, "participant avatar removed").items.find((item) => item.displayName === paymentPurposeNames.member)?.avatar, null);
const memberPayments = await paymentsForRegistration(wuRegistration.id, rootToken);
assert.equal(memberPayments.length, 1, "member registration creates one payment");
const memberPayment = memberPayments[0];
assert.equal(memberPayment.roleSnapshot, "MEMBER");
assert.equal(memberPayment.paymentRequired, false);
assert.equal(memberPayment.amountCents, 0);
assert.equal(memberPayment.status, "PAID");
assert.equal(memberPayment.purpose, `EVT-${validEvent.id}-PAY-${paymentPurposeNames.member}`, "self-registration uses the display name format");
const dashboardAfterRegistration = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: memberLoginToken }), 200, "dashboard after event registration");
assert.equal(dashboardAfterRegistration.current.myUpcomingRegistrations, 1, "only the member's future REGISTERED event is counted");
assert.match(await waitForMail(eventRegistrationMailBefore), /Anmeldung best/);
assert.match(smtpMessages.at(-1), /WU-05 Integration Event/);
assert.match(smtpMessages.at(-1), /Integration venue/);
assert.match(smtpMessages.at(-1), /01\.07\.2099/);
assert.match(smtpMessages.at(-1), /18:00 Uhr/);
const repeatedRegistration = expectStatus(await request("POST", `/api/bvhub/events/${validEvent.id}/registrations`, {
  token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" },
}), 201, "repeated registration is idempotent");
assert.equal(repeatedRegistration.id, wuRegistration.id);
assert.equal((await paymentsForRegistration(wuRegistration.id, rootToken)).length, 1, "duplicate registration does not duplicate payment");
expectStatus(await request("GET", `/api/bvhub/events/${validEvent.id}/registration`, { token: memberLoginToken }), 200, "member reads own registration");
const adminRemoveAgainMailBefore = smtpMessages.length;
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${validEvent.id}/participants/${member.id}`, { token: adminLogin.token }), 200, "admin removes participant immediate mail");
assert.match(await waitForMail(adminRemoveAgainMailBefore), /abgemeldet/);
assert.equal((await paymentsForRegistration(wuRegistration.id, rootToken))[0].active, false, "admin removal deactivates member payment");
const rejoinMailBefore = smtpMessages.length;
expectStatus(await request("POST", `/api/bvhub/events/${validEvent.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "member re-registers after admin remove");
assert.match(await waitForMail(rejoinMailBefore), /Anmeldung best/);
let reloadedMemberPayment = (await paymentsForRegistration(wuRegistration.id, rootToken))[0];
assert.equal(reloadedMemberPayment.id, memberPayment.id);
assert.equal(reloadedMemberPayment.active, true);
const cancellationMailBefore = smtpMessages.length;
expectStatus(await request("DELETE", `/api/bvhub/events/${validEvent.id}/registrations/me`, { token: memberLoginToken }), 200, "member cancels own registration");
assert.match(await waitForMail(cancellationMailBefore), /Anmeldung storniert/);
assert.equal((await paymentsForRegistration(wuRegistration.id, rootToken))[0].active, false, "self cancellation deactivates payment");
const reRegistrationMailBefore = smtpMessages.length;
expectStatus(await request("POST", `/api/bvhub/events/${validEvent.id}/registrations`, {
  token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" },
}), 201, "member registers again after cancellation");
assert.match(await waitForMail(reRegistrationMailBefore), /Anmeldung best/);
reloadedMemberPayment = (await paymentsForRegistration(wuRegistration.id, rootToken))[0];
assert.equal(reloadedMemberPayment.id, memberPayment.id);
assert.equal(reloadedMemberPayment.active, true);
assert.equal(reloadedMemberPayment.status, "PAID");
const outbox = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`registration = "${wuRegistration.id}"`)}`, { token: rootToken }), 200, "registration creates notification outbox");
assert.equal(outbox.items.length, 5, "each registration state transition creates one notification outbox item");
assert.deepEqual(outbox.items.map((item) => item.kind).sort(), [
  "EVENT_ADMIN_REMOVED",
  "EVENT_REGISTRATION_CANCELLED",
  "EVENT_REGISTRATION_CONFIRMED",
  "EVENT_REGISTRATION_CONFIRMED",
  "EVENT_REGISTRATION_CONFIRMED",
].sort(), "registration, cancellation, and re-registration are notified once each");

const waitingEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...eventPayload, title: "WU-05 Waiting Event", capacity: 1, published: true, status: "OPEN_TO_ALL" } }), 201, "create waiting-list event");
expectStatus(await request("POST", `/api/bvhub/events/${waitingEvent.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "fill waiting-list event");
const waitingMailBefore = smtpMessages.length;
const waitingRegistration = expectStatus(await request("POST", `/api/bvhub/events/${waitingEvent.id}/registrations`, { token: guestLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "join waiting list");
assert.equal(waitingRegistration.status, "WAITING");
assert.equal((await paymentsForRegistration(waitingRegistration.id, rootToken)).length, 0, "waiting registration has no payment");
assert.match(await waitForMail(waitingMailBefore), /Warteliste[\s\S]*Position auf der Warteliste: 1/);
const secondWaitingMailBefore = smtpMessages.length;
const currentPaymentGuestToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${paymentGuest.id}`, { token: rootToken, body: { duration: 300 } }), 200, "refresh second guest integration session").token;
const secondWaitingRegistration = expectStatus(await request("POST", `/api/bvhub/events/${waitingEvent.id}/registrations`, { token: currentPaymentGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "join waiting list in second place");
assert.equal(secondWaitingRegistration.status, "WAITING");
assert.match(await waitForMail(secondWaitingMailBefore), /Position auf der Warteliste: 2/);
const waitingParticipants = expectStatus(await request("GET", `/api/bvhub/events/${waitingEvent.id}/participants`, { token: guestLoginToken }), 200, "authenticated member reads waitlist");
assert.deepEqual(waitingParticipants.waitlist.map((item) => item.position), [1, 2]);
assert.equal(waitingParticipants.waitlist[0].userId, undefined, "public waitlist keeps participant ids private");
assert.equal(waitingParticipants.myWaitlistPosition, 1);
const promotionMailBefore = smtpMessages.length;
expectStatus(await request("DELETE", `/api/bvhub/events/${waitingEvent.id}/registrations/me`, { token: memberLoginToken }), 200, "cancel and promote waiting member");
await waitForMail(promotionMailBefore);
assert.match(smtpMessages.slice(promotionMailBefore).join("\n"), /nachger/);
assert.match(smtpMessages.slice(promotionMailBefore).join("\n"), /Position auf der Warteliste: 1/);
assert.match(smtpMessages.at(-1), /WU-05 Waiting Event/);
const promotedRegistration = expectStatus(await request("GET", `/api/bvhub/events/${waitingEvent.id}/registration`, { token: guestLoginToken }), 200, "read promoted registration");
assert.equal(promotedRegistration.status, "REGISTERED");
const promotedPayments = await paymentsForRegistration(waitingRegistration.id, rootToken);
assert.equal(promotedPayments.length, 1, "waiting-list promotion creates a payment atomically");
assert.equal(promotedPayments[0].roleSnapshot, "GUEST");
assert.equal(promotedPayments[0].amountCents, 380);
assert.equal(promotedPayments[0].status, "UNPAID");
assert.equal(promotedPayments[0].purpose, `EVT-${waitingEvent.id}-PAY-${paymentPurposeNames.guest}`, "waiting-list promotion uses the display name format");
const promotedOutbox = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`registration = "${waitingRegistration.id}"`)}`, { token: rootToken }), 200, "waiting-list outbox");
assert.deepEqual(promotedOutbox.items.map((item) => item.kind).sort(), ["EVENT_WAITING_LIST_JOINED", "EVENT_WAITING_LIST_PROMOTED"].sort());
const shiftedOutbox = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`registration = "${secondWaitingRegistration.id}"`)}`, { token: rootToken }), 200, "shifted waiting-list outbox");
assert.deepEqual(shiftedOutbox.items.map((item) => item.kind).sort(), ["EVENT_WAITING_LIST_JOINED", "EVENT_WAITING_LIST_POSITION_CHANGED"].sort());

const adminWaitingEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...eventPayload, title: "WU-05 Admin Waiting Event", capacity: 1, published: true, status: "OPEN_TO_ALL" } }), 201, "create admin-removal waitlist event");
await request("POST", `/api/bvhub/events/${adminWaitingEvent.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } });
expectStatus(await request("POST", `/api/bvhub/events/${adminWaitingEvent.id}/registrations`, { token: guestLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "join admin-removal waitlist");
const adminShiftedWaiter = expectStatus(await request("POST", `/api/bvhub/events/${adminWaitingEvent.id}/registrations`, { token: currentPaymentGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "join admin-removal waitlist second");
const adminPromotionMailBefore = smtpMessages.length;
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${adminWaitingEvent.id}/participants/${member.id}`, { token: adminLogin.token }), 200, "admin removal promotes and notifies waitlist");
await waitForMail(adminPromotionMailBefore);
assert.match(smtpMessages.slice(adminPromotionMailBefore).join("\n"), /nachger/);
assert.match(smtpMessages.slice(adminPromotionMailBefore).join("\n"), /Position auf der Warteliste: 1/);
assert.equal((await request("GET", `/api/bvhub/events/${adminWaitingEvent.id}/registration`, { token: guestLoginToken })).data.status, "REGISTERED");
const adminShiftedOutbox = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`registration = "${adminShiftedWaiter.id}"`)}`, { token: rootToken }), 200, "admin shifted waiter notification");
assert.deepEqual(adminShiftedOutbox.items.map((item) => item.kind).sort(), ["EVENT_WAITING_LIST_JOINED", "EVENT_WAITING_LIST_POSITION_CHANGED"].sort());

const voluntaryEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...eventPayload, title: "WU-05 Voluntary Waiting Event", capacity: 1, published: true, status: "OPEN_TO_ALL" } }), 201, "create voluntary waiting event");
expectStatus(await request("POST", `/api/bvhub/events/${voluntaryEvent.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "fill voluntary event");
const voluntary = expectStatus(await request("POST", `/api/bvhub/events/${voluntaryEvent.id}/registrations`, { token: guestLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "voluntarily join waiting list");
assert.equal((await paymentsForRegistration(voluntary.id, rootToken)).length, 0, "voluntary waiting registration has no payment");
const voluntaryMailBefore = smtpMessages.length;
expectStatus(await request("DELETE", `/api/bvhub/events/${voluntaryEvent.id}/registrations/me`, { token: guestLoginToken }), 200, "leave waiting list");
assert.match(await waitForMail(voluntaryMailBefore), /Warteliste verlassen/);
assert.equal((await paymentsForRegistration(voluntary.id, rootToken)).length, 0, "cancelled waiting registration remains without payment");

const expansionEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...eventPayload, title: "Waiting expansion priority", capacity: 1, published: true, status: "OPEN_TO_ALL" } }), 201, "create event for capacity expansion");
expectStatus(await request("POST", `/api/bvhub/events/${expansionEvent.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "fill expansion event");
const expansionFirst = expectStatus(await request("POST", `/api/bvhub/events/${expansionEvent.id}/registrations`, { token: guestLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "first expansion waiter");
const expansionSecond = expectStatus(await request("POST", `/api/bvhub/events/${expansionEvent.id}/registrations`, { token: currentPaymentGuestToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "second expansion waiter");
assert.equal(expansionFirst.status, "WAITING");
assert.equal(expansionSecond.status, "WAITING");
expectStatus(await request("PATCH", `/api/bvhub/admin/events/${expansionEvent.id}`, { token: adminLogin.token, body: { capacity: 3 } }), 200, "expansion promotes existing waiters");
assert.equal(expectStatus(await request("GET", `/api/bvhub/events/${expansionEvent.id}/registration`, { token: guestLoginToken }), 200, "first waiter after expansion").status, "REGISTERED");
assert.equal(expectStatus(await request("GET", `/api/bvhub/events/${expansionEvent.id}/registration`, { token: currentPaymentGuestToken }), 200, "second waiter after expansion").status, "REGISTERED");
assert.equal((await paymentsForRegistration(expansionFirst.id, rootToken)).length, 1);
assert.equal((await paymentsForRegistration(expansionSecond.id, rootToken)).length, 1);
const newcomer = expectStatus(await request("POST", `/api/bvhub/events/${expansionEvent.id}/registrations`, { token: adminLogin.token, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "new applicant cannot skip expanded waiters");
assert.equal(newcomer.status, "WAITING");

const freeEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", {
  token: adminLogin.token, body: { ...eventPayload, title: "WU-05 Free Guest Event", guestFeeCents: 0, published: true, status: "OPEN_TO_ALL" },
}), 201, "create zero-fee guest event");
const freeAddMailBefore = smtpMessages.length;
const freeRegistration = expectStatus(await request("POST", `/api/bvhub/admin/events/${freeEvent.id}/participants`, {
  token: adminLogin.token, body: { userId: paymentGuest.id },
}), 201, "admin adds guest to zero-fee event");
await waitForMail(freeAddMailBefore);
const freePayment = (await paymentsForRegistration(freeRegistration.registrationId, rootToken))[0];
assert.equal(freePayment.amountCents, 0);
assert.equal(freePayment.paymentRequired, false);
assert.equal(freePayment.status, "PAID");
expectStatus(await request("PATCH", `/api/bvhub/admin/events/${freeEvent.id}`, { token: adminLogin.token, body: { status: "CANCELLED" } }), 200, "cancel zero-fee event before deletion");
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${freeEvent.id}`, { token: adminLogin.token }), 204, "event deletion purges payment dependencies");
expectStatus(await request("GET", `/api/collections/payments/records/${freePayment.id}`, { token: rootToken }), 404, "event payment is purged during hard delete");

const closedCancellationEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...eventPayload, title: "WU-05 Closed Cancellation Event", status: "OPEN_TO_ALL", published: true, abmeldefrist: "2020-01-01T12:00:00.000Z" } }), 201, "create event with passed cancellation deadline");
const closedRegistration = expectStatus(await request("POST", `/api/bvhub/events/${closedCancellationEvent.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "register before testing closed cancellation");
const closedEventForMember = expectStatus(await request("GET", `/api/bvhub/events/${closedCancellationEvent.id}`, { token: memberLoginToken }), 200, "read event with passed cancellation deadline");
assert.equal(closedEventForMember.canCancel, false, "public event DTO disables self-cancellation after deadline");
const deniedCancellation = await request("DELETE", `/api/bvhub/events/${closedCancellationEvent.id}/registrations/me`, { token: memberLoginToken });
assert.equal(deniedCancellation.status, 409, "member cannot cancel after deadline");
assert.equal(deniedCancellation.data?.data?.code, "CANCELLATION_DEADLINE_PASSED");
const registrationAfterDenial = expectStatus(await request("GET", `/api/bvhub/events/${closedCancellationEvent.id}/registration`, { token: memberLoginToken }), 200, "read registration after denied cancellation");
assert.equal(registrationAfterDenial.status, "REGISTERED", "denied cancellation keeps registration active");
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${closedCancellationEvent.id}/participants/${member.id}`, { token: adminLogin.token }), 200, "admin removes participant after cancellation deadline");
expectStatus(await request("POST", `/api/bvhub/admin/events/${closedCancellationEvent.id}/participants`, { token: superLogin.token, body: { userId: member.id } }), 201, "superadmin adds participant after cancellation deadline");
assert.equal(closedRegistration.status, "REGISTERED");

const cancelledEvent = expectStatus(await request("PATCH", `/api/bvhub/admin/events/${validEvent.id}`, {
  token: adminLogin.token, body: { status: "CANCELLED" },
}), 200, "admin cancels published event");
assert.equal(cancelledEvent.status, "CANCELLED");
assert.equal(cancelledEvent.canDelete, true, "cancelled event can be explicitly hard deleted");
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${validEvent.id}`, { token: adminLogin.token }), 204, "registered event hard delete purges dependencies");
expectStatus(await request("GET", `/api/collections/events/records/${validEvent.id}`, { token: rootToken }), 404, "registered event is deleted");
expectStatus(await request("GET", `/api/collections/payments/records/${adminGuestPayment.id}`, { token: rootToken }), 404, "registered event payment is deleted with dependencies");
expectStatus(await request("DELETE", "/api/bvhub/admin/events/not-an-id", { token: adminLogin.token }), 400, "invalid event id");
expectStatus(await request("DELETE", `/api/bvhub/admin/events/zzzzzzzzzzzzzzz`, { token: adminLogin.token }), 404, "unknown event id");
for (const [label, token, displayName] of [["admin", adminLogin.token, "Updated Admin"], ["superadmin", superLogin.token, "Updated Superadmin"]]) {
  const updated = expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token, body: { displayName } }), 200, `${label} updates own profile`);
  assert.equal(updated.user.displayName, displayName, `${label} profile response contains updated name`);
  const reloaded = expectStatus(await request("GET", "/api/bvhub/me/profile", { token }), 200, `${label} reloads updated profile`);
  assert.equal(reloaded.user.displayName, displayName, `${label} profile reload contains updated name`);
}
expectStatus(await request("GET", "/api/bvhub/admin/users", { token: adminLogin.token }), 200, "admin lists users with legacy user_groups schema");
expectStatus(await request("GET", "/api/bvhub/admin/users", { token: superLogin.token }), 200, "superadmin lists users");
expectStatus(await request("GET", "/api/bvhub/admin/users", { token: memberLoginToken }), 403, "member cannot list users");
expectStatus(await request("GET", "/api/bvhub/admin/users", { token: guestLoginToken }), 403, "guest cannot list users");
expectStatus(await request("GET", "/api/bvhub/admin/groups", { token: memberLoginToken }), 403, "member cannot list managed groups");
const managed = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: { ...userBody("managed@example.test", "MEMBER"), displayName: "Managed Member" },
}), 200, "superuser seeds managed member");
expectStatus(await request("POST", "/api/collections/users/records", {
  token: adminLogin.token, body: userBody("bypass@example.test", "GUEST"),
}), 403, "admin cannot bypass audited account creation");
expectStatus(await request("POST", "/api/collections/users/records", {
  token: adminLogin.token, body: userBody("forbidden-admin@example.test", "ADMIN"),
}), 403, "admin cannot grant privileged role");
expectStatus(await request("PATCH", `/api/collections/users/records/${managed.id}`, {
  token: adminLogin.token, body: { role: "ADMIN" },
}), 403, "admin cannot promote member");
expectStatus(await request("PATCH", `/api/collections/users/records/${superAdmin.id}`, {
  token: adminLogin.token, body: { active: false },
}), 403, "admin cannot modify privileged account");
expectStatus(await request("PATCH", `/api/collections/users/records/${managed.id}`, {
  token: adminLogin.token, body: { active: false },
}), 403, "admin cannot bypass audited account status change");
expectStatus(await request("DELETE", `/api/collections/users/records/${managed.id}`, {
  token: adminLogin.token,
}), 403, "admin cannot bypass account deletion checks");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/status`, {
  token: adminLogin.token, body: { active: false },
}), 200, "admin deactivates member through audited route");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/status`, {
  token: adminLogin.token, body: { active: true },
}), 200, "admin reactivates member through audited route");

// Direct role mass-assignment is rejected; only the dedicated super-admin route may change roles.
expectStatus(await request("PATCH", `/api/collections/users/records/${managed.id}`, {
  token: superLogin.token, body: { role: "ADMIN" },
}), 403, "direct role update rejected");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: adminLogin.token, body: { role: "GUEST", confirmation: "ROLE_CHANGE" },
}), 200, "admin changes member to guest");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: adminLogin.token, body: { role: "ADMIN", confirmation: "ROLE_CHANGE" },
}), 403, "admin cannot grant admin role");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: superLogin.token, body: { role: "ADMIN", confirmation: "ROLE_CHANGE" },
}), 200, "superadmin promotes member");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: memberLoginToken, body: { role: "ADMIN", confirmation: "ROLE_CHANGE" },
}), 403, "member cannot change roles");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: superLogin.token, body: { role: "SUPER_ADMIN", confirmation: "ROLE_CHANGE" },
}), 400, "management route cannot grant superadmin");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: superLogin.token, body: { role: "ADMIN", confirmation: "ROLE_CHANGE", active: true },
}), 400, "role endpoint rejects mass assignment");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${superAdmin.id}/role`, {
  token: superLogin.token, body: { role: "MEMBER", confirmation: "ROLE_CHANGE" },
}), 403, "superadmin cannot modify own role");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: superLogin.token, body: { role: "MEMBER", confirmation: "ROLE_CHANGE" },
}), 200, "superadmin demotes admin");
const dashboardWithManagedMember = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: memberLoginToken }), 200, "dashboard with managed member");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${managed.id}/role`, {
  token: adminLogin.token, body: { role: "GUEST", confirmation: "ROLE_CHANGE" },
}), 200, "admin changes managed member to guest for dashboard statistics");
const dashboardAfterRoleChange = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: memberLoginToken }), 200, "dashboard reflects role change without a snapshot refresh");
assert.equal(dashboardAfterRoleChange.current.registeredUsers, dashboardWithManagedMember.current.registeredUsers, "role changes keep the registered-user total stable");
assert.equal(dashboardAfterRoleChange.current.members, dashboardWithManagedMember.current.members - 1, "role changes update formal-member totals on the next request");
expectStatus(await upgradeMember(managed.id, adminLogin.token), 200, "admin restores managed member after dashboard statistics test");
const dashboardAfterRoleRestore = expectStatus(await request("GET", "/api/bvhub/dashboard/statistics", { token: memberLoginToken }), 200, "dashboard reflects restored role without a snapshot refresh");
assert.equal(dashboardAfterRoleRestore.current.registeredUsers, dashboardWithManagedMember.current.registeredUsers);
assert.equal(dashboardAfterRoleRestore.current.members, dashboardWithManagedMember.current.members);
const roleSessionTarget = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: userBody("role-session@example.test", "MEMBER"),
}), 200, "create role session target");
const roleSession = expectStatus(await request("POST", `/api/collections/users/impersonate/${roleSessionTarget.id}`, {
  token: rootToken, body: { duration: 300 },
}), 200, "create target session before role change");
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${roleSessionTarget.id}/role`, {
  token: superLogin.token, body: { role: "ADMIN", confirmation: "ROLE_CHANGE" },
}), 200, "superadmin promotes active member");
assert.notEqual((await request("POST", "/api/collections/users/auth-refresh", { token: roleSession.token })).status, 200, "role change invalidates existing target sessions");

const managementGroups = expectStatus(await request("GET", "/api/bvhub/admin/groups", { token: adminLogin.token }), 200, "admin reads canonical groups");
assert.deepEqual(managementGroups.groups.map((group) => group.name).sort(), ["Blacklist", "Guest", "Member ER", "Member NUE"]);
const memberGroupIds = managementGroups.groups.filter((group) => ["Member ER", "Member NUE"].includes(group.name)).map((group) => group.id);
const guestGroupId = managementGroups.groups.find((group) => group.name === "Guest").id;
const groupIds = [guestGroupId, memberGroupIds[0]];
expectStatus(await request("POST", "/api/collections/user_groups/records", {
  token: adminLogin.token, body: { user: member.id, group: groupIds[0] },
}), 403, "direct group relation rejected");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: adminLogin.token, body: { groups: groupIds },
}), 200, "admin assigns member groups");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: adminLogin.token, body: { groups: [groupIds[0]] },
}), 200, "admin removes a member group");
const refreshedUsers = expectStatus(await request("GET", "/api/bvhub/admin/users", { token: adminLogin.token }), 200, "reload users after group removal");
assert.deepEqual(refreshedUsers.items.find((user) => user.id === member.id).groups.map((group) => group.id), [groupIds[0]], "reloaded user contains current groups");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: adminLogin.token, body: { groups: groupIds },
}), 200, "admin restores member groups");

// Dynamic member-card QR tokens are opaque, short-lived and validated against
// the current account and active member-group state on every scan.
const memberCardSettings = expectStatus(await request("GET", "/api/bvhub/admin/member-card-settings", { token: adminLogin.token }), 200, "admin reads member-card settings");
assert.deepEqual(memberCardSettings, { enabled: true, tokenTtlSeconds: 120, refreshLeadSeconds: 20 });
expectStatus(await request("GET", "/api/bvhub/admin/member-card-settings", { token: memberLoginToken }), 403, "member cannot read member-card settings");
expectStatus(await request("PATCH", "/api/bvhub/admin/member-card-settings", { token: adminLogin.token, body: { tokenTtlSeconds: 60 } }), 403, "admin cannot modify member-card settings");
expectStatus(await request("PATCH", "/api/bvhub/admin/member-card-settings", { token: superLogin.token, body: { tokenTtlSeconds: 120, refreshLeadSeconds: 20 } }), 200, "superadmin updates member-card settings");
expectStatus(await request("PATCH", "/api/bvhub/admin/member-card-settings", { token: superLogin.token, body: { tokenTtlSeconds: 29 } }), 400, "member-card settings reject short TTL");
expectStatus(await request("PATCH", "/api/bvhub/admin/member-card-settings", { token: superLogin.token, body: { tokenTtlSeconds: 60, refreshLeadSeconds: 60 } }), 400, "member-card settings reject refresh lead at TTL");

const memberCardIssued = expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: memberLoginToken, body: {} }), 200, "member issues member-card token");
const issuedRawMemberCardTokens = [memberCardIssued.token];
assert.match(memberCardIssued.token, /^[A-Za-z0-9]{48}$/);
assert.ok(Date.parse(memberCardIssued.expiresAt) > Date.now());
assert.ok(Date.parse(memberCardIssued.refreshAt) < Date.parse(memberCardIssued.expiresAt));
const memberCardRefreshLeadMs = Date.parse(memberCardIssued.expiresAt) - Date.parse(memberCardIssued.refreshAt);
assert.ok(memberCardRefreshLeadMs >= 19_999 && memberCardRefreshLeadMs <= 20_000, "member-card refresh lead matches settings within date serialization precision");
const storedMemberCardTokens = expectStatus(await request("GET", `/api/collections/member_card_tokens/records?filter=${encodeURIComponent(`user = "${member.id}"`)}`, { token: rootToken }), 200, "superuser reads member-card token records");
assert.equal(storedMemberCardTokens.items.length > 0, true);
assert.match(storedMemberCardTokens.items.at(-1).tokenHash, /^[a-f0-9]{64}$/);
assert.equal(storedMemberCardTokens.items.some((item) => item.tokenHash === memberCardIssued.token), false, "raw member-card token is never stored");
const validMemberCard = expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: memberCardIssued.token } }), 200, "member-card token verifies");
assert.equal(validMemberCard.valid, true);
assert.equal(validMemberCard.member.id, member.id);
assert.equal(Object.hasOwn(validMemberCard.member, "email"), false);
assert.deepEqual(Object.keys(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: "U".repeat(48) } }), 200, "unknown member-card token is generic")).sort(), ["valid"]);
for (const body of [{}, { token: "" }, { token: 12 }, { token: "x".repeat(257) }, { token: memberCardIssued.token, extra: true }]) {
  expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body }), 400, "malformed member-card verification request");
}
expectStatus(await request("GET", "/api/collections/member_card_tokens/records", { token: memberLoginToken }), 403, "member cannot directly list member-card tokens");

const guestCardIssuedAt = Date.now();
const guestCardResponse = await request("POST", "/api/bvhub/me/member-card-token", { token: guestLoginToken, body: {} });
const guestCardIssued = expectStatus(guestCardResponse, 200, "active verified guest issues member-card token");
issuedRawMemberCardTokens.push(guestCardIssued.token);
assert.match(guestCardIssued.token, /^[A-Za-z0-9]{48}$/);
assert.ok(Date.parse(guestCardIssued.expiresAt) >= guestCardIssuedAt + 119_000, "guest token uses the configured short TTL");
assert.ok(Date.parse(guestCardIssued.expiresAt) <= Date.now() + 121_000, "guest token expiry is bounded by the configured TTL");
const guestCardRefreshLeadMs = Date.parse(guestCardIssued.expiresAt) - Date.parse(guestCardIssued.refreshAt);
assert.ok(guestCardRefreshLeadMs >= 19_999 && guestCardRefreshLeadMs <= 20_000, "guest token uses the configured refresh lead within date serialization precision");
assert.equal(guestCardResponse.headers.get("cache-control"), "no-store", "guest token response is not cacheable");
const guestTokenRecords = expectStatus(await request("GET", `/api/collections/member_card_tokens/records?filter=${encodeURIComponent(`user = "${guest.id}"`)}`, { token: rootToken }), 200, "read guest member-card token record");
assert.ok(guestTokenRecords.items.length > 0, "guest token is persisted for verification");
assert.match(guestTokenRecords.items.at(-1).tokenHash, /^[a-f0-9]{64}$/);
assert.equal(guestTokenRecords.items.some((item) => item.tokenHash === guestCardIssued.token), false, "raw guest token is never stored");
const expectedGuestDetailKeys = ["active", "address", "birthDate", "created", "displayName", "email", "firstName", "groups", "id", "lastName", "memberSince", "phone", "role", "updated", "username", "verified"];
const guestAdminScan = expectStatus(await request("POST", "/api/bvhub/admin/member-card/verify", { token: adminLogin.token, body: { token: guestCardIssued.token } }), 200, "admin scans guest token");
assert.equal(guestAdminScan.status, "GUEST_NON_MEMBER");
assert.equal(guestAdminScan.reason, "GUEST_ACCOUNT");
assert.deepEqual(Object.keys(guestAdminScan.member).sort(), expectedGuestDetailKeys);
assert.equal(guestAdminScan.member.id, guest.id);
assert.equal(guestAdminScan.member.email, guest.email);
assert.equal(guestAdminScan.member.role, "GUEST");
assert.equal(guestAdminScan.member.active, true);
assert.equal(guestAdminScan.member.verified, true);
const guestSuperScan = expectStatus(await request("POST", "/api/bvhub/admin/member-card/verify", { token: superLogin.token, body: { token: guestCardIssued.token } }), 200, "superadmin scans guest token");
assert.equal(guestSuperScan.status, "GUEST_NON_MEMBER");
assert.equal(guestSuperScan.reason, "GUEST_ACCOUNT");
assert.deepEqual(guestSuperScan.member, guestAdminScan.member, "admin roles receive the same complete guest details");
assert.deepEqual(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: guestCardIssued.token } }), 200, "anonymous guest verification remains private"), { valid: false });

expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: inactiveAdminSession.token, body: {} }), 403, "inactive account cannot issue member-card token");
expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: unverifiedAdminSession.token, body: {} }), 403, "unverified account cannot issue member-card token");
await request("PATCH", `/api/collections/users/records/${member.id}`, { token: rootToken, body: { active: false } });
assert.equal(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: memberCardIssued.token } }), 200, "inactive member-card user returns generic invalid").valid, false);
await request("PATCH", `/api/collections/users/records/${member.id}`, { token: rootToken, body: { active: true } });
await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, { token: adminLogin.token, body: { groups: [guestGroupId] } });
assert.equal(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: memberCardIssued.token } }), 200, "removed member group invalidates token").valid, false);
const noGroupMemberCard = expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: memberLoginToken, body: {} }), 200, "active verified member without an active member group issues a token");
issuedRawMemberCardTokens.push(noGroupMemberCard.token);
const noGroupAdminScan = expectStatus(await request("POST", "/api/bvhub/admin/member-card/verify", { token: adminLogin.token, body: { token: noGroupMemberCard.token } }), 200, "admin scans token for member without active member group");
assert.equal(noGroupAdminScan.status, "GUEST_NON_MEMBER");
assert.equal(noGroupAdminScan.reason, "NO_ACTIVE_MEMBER_GROUP");
assert.equal(noGroupAdminScan.member.id, member.id);
assert.deepEqual(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: noGroupMemberCard.token } }), 200, "anonymous no-group verification remains private"), { valid: false });
await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, { token: adminLogin.token, body: { groups: groupIds } });
const expiringMemberCard = expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: memberLoginToken, body: {} }), 200, "member issues token for expiry test");
issuedRawMemberCardTokens.push(expiringMemberCard.token);
const latestMemberCardRecord = expectStatus(await request("GET", `/api/collections/member_card_tokens/records?filter=${encodeURIComponent(`user = "${member.id}"`)}&sort=-created`, { token: rootToken }), 200, "find latest member-card token").items[0];
expectStatus(await request("PATCH", `/api/collections/member_card_tokens/records/${latestMemberCardRecord.id}`, { token: rootToken, body: { expiresAt: "2020-01-01T00:00:00.000Z" } }), 200, "expire member-card token in test setup");
assert.equal(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: expiringMemberCard.token } }), 200, "expired member-card token is invalid").valid, false);
const unverifiedMemberCard = expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: memberLoginToken, body: {} }), 200, "member issues token for verification-state test");
issuedRawMemberCardTokens.push(unverifiedMemberCard.token);
expectStatus(await request("PATCH", `/api/collections/users/records/${member.id}`, { token: rootToken, body: { verified: false } }), 200, "test member becomes unverified");
assert.equal(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: unverifiedMemberCard.token } }), 200, "unverified member-card user is invalid").valid, false);
expectStatus(await request("PATCH", `/api/collections/users/records/${member.id}`, { token: rootToken, body: { verified: true } }), 200, "restore verified member");
const roleMemberCard = expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: memberLoginToken, body: {} }), 200, "member issues token for role test");
issuedRawMemberCardTokens.push(roleMemberCard.token);
expectStatus(await request("PATCH", `/api/bvhub/admin/users/${member.id}/role`, { token: adminLogin.token, body: { role: "GUEST", confirmation: "ROLE_CHANGE" } }), 200, "member becomes guest for QR test");
assert.equal(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: roleMemberCard.token } }), 200, "guest role invalidates member-card token").valid, false);
expectStatus(await upgradeMember(member.id, adminLogin.token), 200, "restore member role after QR test");
memberLoginToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${member.id}`, { token: rootToken, body: { duration: 300 } }), 200, "refresh member token after role test").token;
const inactiveGroupMemberCard = expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token: memberLoginToken, body: {} }), 200, "member issues token for group-state test");
issuedRawMemberCardTokens.push(inactiveGroupMemberCard.token);
expectStatus(await request("PATCH", `/api/collections/groups/records/${memberGroupIds[0]}`, { token: rootToken, body: { active: false } }), 200, "deactivate member group for QR test");
assert.equal(expectStatus(await request("POST", "/api/bvhub/member-card/verify", { body: { token: inactiveGroupMemberCard.token } }), 200, "inactive member group invalidates token").valid, false);
expectStatus(await request("PATCH", `/api/collections/groups/records/${memberGroupIds[0]}`, { token: rootToken, body: { active: true } }), 200, "restore member group after QR test");

expectStatus(await request("PATCH", "/api/bvhub/admin/member-card-settings", { token: superLogin.token, body: { enabled: false } }), 200, "superadmin disables member-card issuance");
for (const [label, token] of [["guest", guestLoginToken], ["member", memberLoginToken], ["admin", adminLogin.token], ["superadmin", superLogin.token]]) {
  expectStatus(await request("POST", "/api/bvhub/me/member-card-token", { token, body: {} }), 403, `${label} cannot issue member-card token while feature is disabled`);
}
expectStatus(await request("PATCH", "/api/bvhub/admin/member-card-settings", { token: superLogin.token, body: { enabled: true } }), 200, "superadmin restores member-card issuance");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${guest.id}/groups`, {
  token: superLogin.token, body: { groups: [groupIds[0]] },
}), 200, "superadmin assigns guest groups");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: memberLoginToken, body: { groups: [] },
}), 403, "member cannot change groups");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: guestLoginToken, body: { groups: [] },
}), 403, "guest cannot change groups");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: adminLogin.token, body: { groups: [groupIds[0], groupIds[0]] },
}), 400, "duplicate group ids rejected");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: adminLogin.token, body: { groups: ["invalid00000000"] },
}), 400, "unknown group id rejected");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${member.id}/groups`, {
  token: adminLogin.token, body: { groups: groupIds, role: "ADMIN" },
}), 400, "group endpoint rejects mass assignment");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${admin.id}/groups`, {
  token: adminLogin.token, body: { groups: groupIds },
}), 403, "admin cannot assign groups to admin");
expectStatus(await request("PUT", "/api/bvhub/admin/users/notavalidid/groups", {
  token: adminLogin.token, body: { groups: groupIds },
}), 400, "invalid target id is rejected");
const impersonation = expectStatus(await request("POST", `/api/collections/users/impersonate/${member.id}`, {
  token: rootToken, body: { duration: 300 },
}), 200, "member impersonation for rule test");
const ownGroups = expectStatus(await request("GET", "/api/collections/user_groups/records?perPage=50", {
  token: impersonation.token,
}), 200, "member reads own group relations");
assert.equal(ownGroups.items.length, 2, "member must see both own groups");
const foreignGroups = expectStatus(await request("GET", `/api/collections/user_groups/records?filter=${encodeURIComponent(`user = "${guest.id}"`)}`, {
  token: impersonation.token,
}), 200, "member attempts to read foreign group relations");
assert.equal(foreignGroups.items.length, 0, "member cannot read foreign group relations");
const audits = expectStatus(await request("GET", "/api/collections/audit_events/records?perPage=100", { token: rootToken }), 200, "read audit events");
assert.ok(audits.items.some((event) => event.eventType === "USER_ROLE_CHANGED"), "role changes are audited");
assert.ok(audits.items.some((event) => event.eventType === "USER_GROUPS_CHANGED"), "group changes are audited");
assert.ok(audits.items.some((event) => event.eventType === "MEMBER_CARD_SETTINGS_CHANGED"), "member-card settings changes are audited");
assert.ok(audits.items.some((event) => event.eventType === "PAYMENT_SETTINGS_CHANGED"), "payment settings changes are audited");
assert.ok(audits.items.some((event) => event.eventType === "PAYMENT_STATUS_CHANGED"), "payment status changes are audited");
const locatedLogin = audits.items.find((event) => {
  if (event.eventType !== "USER_LOGIN" || event.targetUser !== superAdmin.id) return false;
  const metadata = typeof event.metadata === "string" ? JSON.parse(event.metadata) : event.metadata;
  return metadata?.location?.city === "Erlangen";
});
assert.deepEqual(locatedLogin && (typeof locatedLogin.metadata === "string" ? JSON.parse(locatedLogin.metadata) : locatedLogin.metadata).location, {
  city: "Erlangen", region: "Bavaria", country: "DE", source: "cloudflare",
}, "login audit stores approximate Cloudflare location");
for (const iban of ["DE12500105170648489890", "DE89370400440532013000"]) {
  assert.ok(audits.items.every((event) => !String(event.metadata || "").includes(iban)), "audit metadata contains no full IBAN");
}
assert.ok(audits.items.every((event) => !Object.hasOwn(event, "email") && !Object.hasOwn(event, "token")), "audit events contain no token or email");
for (const rawToken of issuedRawMemberCardTokens) {
  assert.ok(audits.items.every((event) => !String(event.metadata || "").includes(rawToken)), "audit metadata contains no raw member-card token");
}
const allStoredMemberCardTokens = expectStatus(await request("GET", "/api/collections/member_card_tokens/records?perPage=100", { token: rootToken }), 200, "read all stored member-card token hashes");
assert.ok(allStoredMemberCardTokens.items.every((item) => /^[a-f0-9]{64}$/.test(item.tokenHash)), "only SHA-256 member-card token hashes are stored");
assert.ok(allStoredMemberCardTokens.items.every((item) => !issuedRawMemberCardTokens.includes(item.tokenHash)), "no raw member-card token is stored in the hash field");
if (serverLogPath) {
  const serverLog = fs.readFileSync(serverLogPath, "utf8");
  for (const rawToken of issuedRawMemberCardTokens) assert.equal(serverLog.includes(rawToken), false, "server logs contain no raw member-card token");
}

const deletionGuest = expectStatus(await request("POST", "/api/collections/users/records", {
  token: rootToken, body: { ...userBody("deletion-guest@example.test", "GUEST"), displayName: "Delete Guest", firstName: "Delete", lastName: "Guest" },
}), 200, "create deletion guest");
expectStatus(await request("POST", "/api/collections/user_profiles/records", {
  token: rootToken,
  body: { user: deletionGuest.id, street: "Audit Street", houseNumber: "7", postalCode: "91052", city: "Erlangen", birthDate: "2000-01-01", phone: "123456", contactInfo: "Audit contact" },
}), 200, "create deletion guest profile");
const deletionEvent = expectStatus(await request("POST", "/api/collections/events/records", {
  token: rootToken,
  body: { title: "Deletion history event", description: "", venue: createdVenue.id, start: "2099-08-01T18:00:00.000Z", end: "2099-08-01T20:00:00.000Z", abmeldefrist: "2099-08-01T17:00:00.000Z", capacity: 10, guestFeeCents: 380, published: true, status: "OPEN_TO_ALL", createdBy: deletionGuest.id },
}), 200, "create deletion history event");
const deletionChangelog = expectStatus(await request("POST", "/api/collections/event_changelog/records", {
  token: rootToken, body: { event: deletionEvent.id, action: "CREATED", actor: deletionGuest.id, actorName: "Delete Guest", actorRole: "GUEST", changes: { title: "Deletion history event" }, correlationId: "deletion-fixture" },
}), 200, "create historical guest changelog");
const deletionRegistration = expectStatus(await request("POST", "/api/collections/event_registrations/records", {
  token: rootToken,
  body: { event: deletionEvent.id, user: deletionGuest.id, status: "REGISTERED", registeredAt: "2099-07-01T12:00:00.000Z", checkoutRegion: "ER", termsVersion: "TEST", termsAcceptedAt: "2099-07-01T12:00:00.000Z" },
}), 200, "create deletion registration");
const deletionPayment = expectStatus(await request("POST", "/api/collections/payments/records", {
  token: rootToken,
  body: { registration: deletionRegistration.id, event: deletionEvent.id, user: deletionGuest.id, roleSnapshot: "GUEST", paymentRequired: true, amountCents: 380, status: "UNPAID", purpose: `DELETION-${deletionGuest.id}`, active: true },
}), 200, "create unpaid deletion payment");
expectStatus(await request("POST", "/api/collections/audit_events/records", {
  token: rootToken, body: { actorUser: deletionGuest.id, targetUser: deletionGuest.id, eventType: "DELETION_FIXTURE", metadata: { detail: "complete-log-marker" } },
}), 200, "create deletion audit entry");
const deletionPath = `/api/bvhub/admin/users/${deletionGuest.id}/deletion`;
expectStatus(await request("POST", deletionPath, { token: guestLoginToken, body: { confirmationId: deletionGuest.id } }), 403, "guest cannot delete accounts");
expectStatus(await request("POST", deletionPath, { token: adminLogin.token, body: { confirmationId: "wrong-id" } }), 400, "incorrect confirmation ID is rejected");
expectStatus(await request("POST", `/api/bvhub/admin/users/${member.id}/deletion`, { token: adminLogin.token, body: { confirmationId: member.id } }), 409, "member role is not deletable");
expectStatus(await request("POST", deletionPath, { token: adminLogin.token, body: { confirmationId: deletionGuest.id } }), 409, "unpaid payment blocks deletion");
expectStatus(await request("PATCH", `/api/collections/payments/records/${deletionPayment.id}`, { token: rootToken, body: { active: false } }), 200, "deactivate unpaid deletion payment");
expectStatus(await request("POST", deletionPath, { token: adminLogin.token, body: { confirmationId: deletionGuest.id } }), 409, "inactive unpaid payment still blocks deletion");
expectStatus(await request("PATCH", `/api/collections/payments/records/${deletionPayment.id}`, { token: rootToken, body: { status: "PAID" } }), 200, "mark deletion payment paid");
expectStatus(await request("POST", deletionPath, { token: adminLogin.token, body: { confirmationId: deletionGuest.id } }), 409, "open event registration blocks deletion");
expectStatus(await request("PATCH", `/api/collections/events/records/${deletionEvent.id}`, { token: rootToken, body: { status: "COMPLETED" } }), 200, "complete deletion event");
expectStatus(await request("POST", deletionPath, { token: adminLogin.token, body: { confirmationId: deletionGuest.id } }), 503, "sender mismatch blocks deletion");
const failedDeletion = expectStatus(await request("GET", `/api/collections/user_deletion_requests/records?filter=${encodeURIComponent(`user = "${deletionGuest.id}"`)}`, { token: rootToken }), 200, "read failed deletion request").items[0];
assert.equal(failedDeletion.status, "EMAIL_FAILED");
assert.equal(expectStatus(await request("GET", `/api/collections/users/records/${deletionGuest.id}`, { token: rootToken }), 200, "failed deletion keeps account").active, true);
const deletionMailSettings = expectStatus(await request("GET", "/api/settings", { token: rootToken }), 200, "read deletion mail settings");
expectStatus(await request("PATCH", "/api/settings", {
  token: rootToken, body: { ...deletionMailSettings, meta: { ...deletionMailSettings.meta, senderAddress: "noreply@bv-erlangen2025.de" } },
}), 200, "configure required deletion sender");
const deletionMailBefore = smtpMessages.length;
const deletionStarted = expectStatus(await request("POST", deletionPath, { token: superLogin.token, body: { confirmationId: deletionGuest.id } }), 202, "superadmin starts deletion");
assert.equal(deletionStarted.status, "SCHEDULED");
assert.ok(Date.parse(deletionStarted.deleteAfter) - Date.now() > 23 * 60 * 60 * 1000, "deadline starts after accepted email");
const deletionMail = await waitForMail(deletionMailBefore);
assert.match(deletionMail, /audit-log-.*\.txt/, "audit log is attached as TXT");
const attachmentSection = deletionMail.split(/Content-Disposition: attachment/i)[1];
assert.ok(attachmentSection, "audit log has an attachment MIME part");
const attachmentPayload = attachmentSection.split(/\n\n/)[1]?.split(/\n--/)[0].replace(/\s/g, "") || "";
assert.match(Buffer.from(attachmentPayload, "base64").toString("utf8"), /complete-log-marker/, "TXT attachment contains the full audit record");
assert.match(Buffer.from(attachmentPayload, "base64").toString("utf8"), /USER_DELETION_REQUESTED/, "TXT attachment includes the deletion request audit event");
assert.match(deletionMail, /systeminfo: deleted user Delete Guest Delete Guest/, "deletion subject identifies the user");
assert.match(deletionMail, /vorstand@bv-erlangen2025.de/, "deletion mail goes to the board");
assert.match(deletionMail, /Audit Street/, "deletion mail includes the address");
assert.match(deletionMail, new RegExp(superAdmin.id), "deletion mail identifies the requesting administrator");
assert.equal(expectStatus(await request("GET", `/api/collections/users/records/${deletionGuest.id}`, { token: rootToken }), 200, "scheduled guest remains until deadline").active, false);
expectStatus(await request("POST", deletionPath, { token: adminLogin.token, body: { confirmationId: deletionGuest.id } }), 409, "duplicate deletion request is rejected");
expectStatus(await request("PATCH", `/api/collections/users/records/${deletionGuest.id}`, { token: rootToken, body: { active: true } }), 409, "scheduled account cannot be reactivated through API");
expectStatus(await request("PATCH", `/api/bvhub/admin/payments/${deletionPayment.id}/status`, { token: adminLogin.token, body: { status: "UNPAID" } }), 409, "scheduled account payment is frozen");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${deletionGuest.id}/groups`, { token: adminLogin.token, body: { groups: [] } }), 409, "scheduled account groups are frozen");
expectStatus(await request("DELETE", `/api/bvhub/admin/events/${deletionEvent.id}/participants/${deletionGuest.id}`, { token: adminLogin.token }), 409, "scheduled participant cannot be removed");
expectStatus(await request("PATCH", `/api/bvhub/admin/events/${deletionEvent.id}`, { token: adminLogin.token, body: { status: "OPEN_TO_ALL" } }), 409, "event with scheduled participant cannot reopen");
assert.equal(expectStatus(await request("GET", `/api/collections/payments/records/${deletionPayment.id}`, { token: rootToken }), 200, "read frozen payment").status, "PAID");
assert.equal(expectStatus(await request("GET", `/api/collections/event_registrations/records/${deletionRegistration.id}`, { token: rootToken }), 200, "read frozen registration").status, "REGISTERED");
const visibleMembers = expectStatus(await request("GET", "/api/bvhub/admin/users?perPage=100", { token: adminLogin.token }), 200, "read members after scheduling");
assert.ok(!visibleMembers.items.some((user) => user.id === deletionGuest.id), "scheduled account is hidden from member list");
const scheduledRequest = expectStatus(await request("GET", `/api/collections/user_deletion_requests/records/${failedDeletion.id}`, { token: rootToken }), 200, "read scheduled deletion request");
expectStatus(await request("PATCH", `/api/collections/user_deletion_requests/records/${scheduledRequest.id}`, {
  token: rootToken, body: { deleteAfter: new Date(Date.now() - 1000).toISOString() },
}), 200, "advance deletion deadline in isolated integration database");
let deleted = false;
for (let attempt = 0; attempt < 70; attempt += 1) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  if ((await request("GET", `/api/collections/users/records/${deletionGuest.id}`, { token: rootToken })).status === 404) { deleted = true; break; }
}
if (!deleted) {
  const blocked = await request("GET", `/api/collections/user_deletion_requests/records/${scheduledRequest.id}`, { token: rootToken });
  assert.equal(deleted, true, `scheduled cleanup physically deletes the account: ${JSON.stringify(blocked.data)}`);
}
const preserved = expectStatus(await request("GET", `/api/bvhub/events/${deletionEvent.id}/participants`, { token: adminLogin.token }), 200, "historical participant list still loads");
assert.equal(preserved.items.length, 1);
assert.equal(preserved.items[0].userId, null);
assert.match(preserved.items[0].displayName, /此用户已于\d{4}-\d{2}-\d{2} 已删除/);
const publicPreserved = expectStatus(await request("GET", `/api/bvhub/events/${deletionEvent.id}/participants`, { token: memberLoginToken }), 200, "public historical participant list still loads");
assert.equal(publicPreserved.items[0].displayName.includes("Delete Guest)"), false, "public historical participant hides private names");
assert.match(publicPreserved.items[0].displayName, /^Delete Guest（此用户已于\d{4}-\d{2}-\d{2} 已删除）$/);
assert.equal(expectStatus(await request("GET", `/api/collections/events/records/${deletionEvent.id}`, { token: rootToken }), 200, "read event after guest deletion").createdBy, "", "creator relation is cleared");
const anonymizedChangelog = expectStatus(await request("GET", `/api/collections/event_changelog/records/${deletionChangelog.id}`, { token: rootToken }), 200, "read guest changelog after deletion");
assert.equal(anonymizedChangelog.actor, "");
assert.equal(anonymizedChangelog.actorName, "Deleted user");
expectStatus(await request("PATCH", `/api/bvhub/admin/events/${deletionEvent.id}`, { token: adminLogin.token, body: { status: "OPEN_TO_ALL" } }), 409, "historical event with deleted participant cannot reopen");
assert.equal(expectStatus(await request("GET", `/api/collections/payments/records?filter=${encodeURIComponent(`user = "${deletionGuest.id}"`)}`, { token: rootToken }), 200, "read deleted guest payments").items.length, 0);
assert.equal(expectStatus(await request("GET", `/api/collections/audit_events/records?filter=${encodeURIComponent(`actorUser = "${deletionGuest.id}" || targetUser = "${deletionGuest.id}"`)}`, { token: rootToken }), 200, "read deleted guest audits").items.length, 0);
expectStatus(await request("GET", `/api/collections/user_deletion_requests/records/${scheduledRequest.id}`, { token: rootToken }), 404, "deletion request removed after purge");

const applicationPath = "/api/bvhub/me/member-application";
const applicationProfile = { street: "Teststrasse", houseNumber: "12", postalCode: "91052", city: "Erlangen", birthDate: "1990-04-12" };
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: guestLoginToken, body: applicationProfile }), 200, "complete applicant profile");
const applicationToday = expectStatus(await request("GET", applicationPath, { token: guestLoginToken }), 200, "read applicant status").today;
const applicationMonth = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"][Number(applicationToday.slice(5, 7)) - 1];
const applicationFileName = `Aufnahmeantrag_Synthetic_Account_${applicationMonth}_${applicationToday.slice(0, 4)}.pdf`;
const applicationPdf = fs.readFileSync(new URL("../frontend/public/Aufnahmeantrag_muster_15Okt2026.pdf", import.meta.url));
const applicationForm = () => {
  const form = new FormData();
  form.set("pdf", new Blob([applicationPdf], { type: "application/pdf" }), applicationFileName);
  form.set("signedDate", applicationToday);
  return form;
};
expectStatus(await request("POST", applicationPath, { token: memberLoginToken, form: applicationForm() }), 403, "member cannot submit application");
expectStatus(await request("POST", applicationPath, { token: adminLogin.token, form: applicationForm() }), 403, "admin cannot submit application");
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: guestLoginToken, body: { birthDate: "2020-04-12" } }), 200, "set underage applicant date");
expectStatus(await request("POST", applicationPath, { token: guestLoginToken, form: applicationForm() }), 403, "underage guest cannot submit application");
expectStatus(await request("PATCH", "/api/bvhub/me/profile", { token: guestLoginToken, body: { birthDate: applicationProfile.birthDate } }), 200, "restore adult applicant date");
const applicationSettings = expectStatus(await request("GET", "/api/settings", { token: rootToken }), 200, "read application mail settings");
expectStatus(await request("PATCH", "/api/settings", { token: rootToken, body: { ...applicationSettings, smtp: { ...applicationSettings.smtp, enabled: false } } }), 200, "disable SMTP for application retry test");
expectStatus(await request("POST", applicationPath, { token: guestLoginToken, form: applicationForm() }), 503, "failed application email reports failure");
const failedApplication = expectStatus(await request("GET", applicationPath, { token: guestLoginToken }), 200, "read failed application").application;
assert.equal(failedApplication.status, "FAILED", "failed email retains the PDF");
assert.ok(failedApplication.pdf, "failed email leaves a downloadable PDF");
assert.equal(failedApplication.fileName, applicationFileName, "failed application keeps the visible filename");
expectStatus(await request("PATCH", `/api/collections/member_applications/records/${failedApplication.id}`, { token: rootToken, body: { fileName: "" } }), 200, "simulate an application created before filename migration");
assert.equal(expectStatus(await request("GET", applicationPath, { token: guestLoginToken }), 200, "read legacy application").application.fileName, applicationFileName, "legacy application derives its visible filename");
expectStatus(await request("POST", `${applicationPath}/retry`, { token: guestLoginToken }), 503, "retry reports SMTP failure");
expectStatus(await request("PATCH", "/api/settings", { token: rootToken, body: applicationSettings }), 200, "restore application SMTP");
const applicationMailBefore = smtpMessages.length;
const sentApplication = expectStatus(await request("POST", `${applicationPath}/retry`, { token: guestLoginToken }), 200, "retry sends existing application").application;
assert.equal(sentApplication.status, "SENT");
const applicationMail = await waitForMail(applicationMailBefore);
assert.match(applicationMail, /Noreply BV Portal new Member/, "application mail uses the requested sender name");
assert.match(applicationMail, /noreply@bv-erlangen2025.de/, "application mail uses the requested sender address");
assert.match(applicationMail, /vorstand@bv-erlangen2025.de/, "application mail goes to the board");
assert.ok(applicationMail.includes(applicationFileName), "application mail uses the expected subject and attachment name");
const guestFileToken = expectStatus(await request("POST", "/api/files/token", { token: guestLoginToken }), 200, "create applicant file token").token;
const memberFileToken = expectStatus(await request("POST", "/api/files/token", { token: memberLoginToken }), 200, "create other-user file token").token;
const applicationFile = `/api/files/member_applications/${sentApplication.id}/${sentApplication.pdf}`;
assert.equal((await request("GET", `${applicationFile}?token=${encodeURIComponent(guestFileToken)}`)).status, 200, "applicant downloads saved PDF");
assert.notEqual((await request("GET", `${applicationFile}?token=${encodeURIComponent(memberFileToken)}`)).status, 200, "another user cannot download applicant PDF");
const secondMailBefore = smtpMessages.length;
const replacedApplication = expectStatus(await request("POST", applicationPath, { token: guestLoginToken, form: applicationForm() }), 200, "guest replaces latest application").application;
assert.equal(replacedApplication.id, sentApplication.id, "resubmission replaces the existing record");
assert.equal(replacedApplication.status, "SENT");
await waitForMail(secondMailBefore);
assert.notEqual(replacedApplication.pdf, sentApplication.pdf, "resubmission replaces the signed PDF");

const blacklistId = managementGroups.groups.find((group) => group.name === "Blacklist").id;
const blacklistUser = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("blacklist-target@example.test", "GUEST"), displayName: "Blacklist Target" } }), 200, "seed blacklist target");
const blacklistToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${blacklistUser.id}`, { token: rootToken, body: { duration: 300 } }), 200, "authenticate blacklist target").token;
expectStatus(await request("PUT", `/api/bvhub/admin/users/${blacklistUser.id}/groups`, { token: adminLogin.token, body: { groups: [guestGroupId] } }), 200, "assign original guest group");
const blacklistEventBody = { ...eventPayload, published: true, status: "OPEN_TO_ALL", capacity: 1 };
const blacklistRegisteredEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...blacklistEventBody, title: "Blacklist confirmed event", capacity: 2 } }), 201, "create retained registration event");
const blacklistWaitingEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...blacklistEventBody, title: "Blacklist waiting event" } }), 201, "create first blacklist waiting event");
const blacklistLateEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...blacklistEventBody, title: "Blacklist late waiting event", abmeldefrist: "2020-01-01T00:00:00.000Z" } }), 201, "create expired cancellation deadline event");
for (const event of [blacklistWaitingEvent, blacklistLateEvent]) expectStatus(await request("POST", `/api/bvhub/events/${event.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "fill blacklist test event");
const retainedRegistration = expectStatus(await request("POST", `/api/bvhub/events/${blacklistRegisteredEvent.id}/registrations`, { token: blacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "create retained registration");
const retainedPayment = (await paymentsForRegistration(retainedRegistration.id, rootToken))[0];
const firstWaiting = expectStatus(await request("POST", `/api/bvhub/events/${blacklistWaitingEvent.id}/registrations`, { token: blacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "join first waiting list");
const lateWaiting = expectStatus(await request("POST", `/api/bvhub/events/${blacklistLateEvent.id}/registrations`, { token: blacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "join waiting list after cancellation deadline");
assert.equal(firstWaiting.status, "WAITING");
assert.equal(lateWaiting.status, "WAITING");
const blacklistPath = `/api/bvhub/admin/users/${blacklistUser.id}/groups`;
const addBlacklistBody = { groups: [guestGroupId, blacklistId], expectedGroups: [guestGroupId], idempotencyKey: randomUUID() };
expectStatus(await request("PUT", blacklistPath, { token: adminLogin.token, body: { groups: addBlacklistBody.groups } }), 400, "Blacklist transition requires snapshot and idempotency key");
expectStatus(await request("PUT", blacklistPath, { token: memberLoginToken, body: addBlacklistBody }), 403, "member cannot assign Blacklist");
expectStatus(await request("POST", "/api/collections/user_groups/records", { token: adminLogin.token, body: { user: blacklistUser.id, group: blacklistId } }), 403, "generic relation cannot bypass Blacklist transaction");
expectStatus(await request("PATCH", `/api/collections/groups/records/${blacklistId}`, { token: adminLogin.token, body: { active: false } }), 403, "generic group update cannot disable Blacklist");
const blacklistMailBefore = smtpMessages.length;
const blacklistResult = expectStatus(await request("PUT", blacklistPath, { token: adminLogin.token, body: addBlacklistBody }), 200, "add Blacklist and exit all waiting lists");
assert.deepEqual(blacklistResult.groups.map((group) => group.name).sort(), ["Blacklist", "Guest"]);
assert.equal(blacklistResult.role, "GUEST");
assert.equal(blacklistResult.active, true);
const blacklistMail = await waitForMail(blacklistMailBefore);
assert.deepEqual(smtpEnvelopes.at(-1).sort(), ["blacklist-target@example.test", "vorstand@bv-erlangen2025.de"], "one SMTP envelope has board To and member BCC");
assert.match(blacklistMail.match(/^To:.*$/mi)?.[0] || "", /vorstand@bv-erlangen2025\.de/i);
assert.doesNotMatch(blacklistMail.match(/^To:.*$/mi)?.[0] || "", /blacklist-target@example\.test/i);
assert.doesNotMatch(blacklistMail.match(/^Cc:.*$/mi)?.[0] || "", /blacklist-target@example\.test/i);
assert.match(blacklistMail, /Blacklist waiting event/);
assert.match(blacklistMail, /Blacklist late waiting event/);
assert.match(blacklistMail, /Bereits best=C3=A4tigt/);
for (const registration of [firstWaiting, lateWaiting]) {
  const stored = expectStatus(await request("GET", `/api/collections/event_registrations/records/${registration.id}`, { token: rootToken }), 200, "read blacklisted waiting history");
  assert.equal(stored.status, "CANCELLED");
  assert.equal(stored.cancellationReason, "BLACKLIST");
  assert.ok(stored.cancelledAt);
  assert.equal((await paymentsForRegistration(registration.id, rootToken)).length, 0);
}
assert.equal(expectStatus(await request("GET", `/api/collections/event_registrations/records/${retainedRegistration.id}`, { token: rootToken }), 200, "read retained registration").status, "REGISTERED");
assert.deepEqual((await paymentsForRegistration(retainedRegistration.id, rootToken))[0], retainedPayment, "confirmed payment is unchanged");
assert.equal(expectStatus(await request("GET", `/api/bvhub/events/${blacklistWaitingEvent.id}`, { token: blacklistToken }), 200, "read blocked event").registrationBlockedReason, "USER_BLACKLISTED");
for (const event of [blacklistWaitingEvent, blacklistLateEvent]) {
  const blocked = await request("POST", `/api/bvhub/events/${event.id}/registrations`, { token: blacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } });
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.data?.code, "USER_BLACKLISTED");
  const adminBlocked = await request("POST", `/api/bvhub/admin/events/${event.id}/participants`, { token: adminLogin.token, body: { userId: blacklistUser.id } });
  assert.equal(adminBlocked.status, 409);
  assert.equal(adminBlocked.data.data?.code, "USER_BLACKLISTED");
}
const blacklistTasks = () => request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`kind = "BLACKLIST_ADDED" && bccRecipient = "${blacklistUser.email}"`)}`, { token: rootToken });
assert.equal(expectStatus(await blacklistTasks(), 200, "read blacklist task").items.length, 1);
expectStatus(await request("PUT", blacklistPath, { token: adminLogin.token, body: addBlacklistBody }), 200, "retry successful blacklist save");
expectStatus(await request("PUT", blacklistPath, { token: adminLogin.token, body: { groups: [guestGroupId, blacklistId], expectedGroups: [guestGroupId, blacklistId], idempotencyKey: randomUUID() } }), 200, "no-op group save");
assert.equal(expectStatus(await blacklistTasks(), 200, "read deduplicated blacklist task").items.length, 1);
assert.equal(smtpMessages.length, blacklistMailBefore + 1, "retry and no-op do not send extra mail");
expectStatus(await request("PUT", blacklistPath, { token: adminLogin.token, body: { groups: [guestGroupId], expectedGroups: [guestGroupId, blacklistId], idempotencyKey: randomUUID() } }), 200, "remove Blacklist");
assert.equal(expectStatus(await request("GET", `/api/collections/event_registrations/records/${firstWaiting.id}`, { token: rootToken }), 200, "read old waiting history").status, "CANCELLED");
expectStatus(await request("POST", `/api/bvhub/events/${blacklistWaitingEvent.id}/registrations`, { token: blacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "unblocked user joins waiting list afresh");
const readdMailBefore = smtpMessages.length;
expectStatus(await request("PUT", blacklistPath, { token: superLogin.token, body: { groups: [guestGroupId, blacklistId], expectedGroups: [guestGroupId], idempotencyKey: randomUUID() } }), 200, "superadmin re-adds Blacklist");
assert.match(await waitForMail(readdMailBefore), /Blacklist waiting event/);
assert.equal(expectStatus(await blacklistTasks(), 200, "read second blacklist task").items.length, 2, "new transition creates a second task");

const rollbackBlacklistUser = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("blacklist-rollback@example.test", "GUEST"), displayName: "Blacklist Rollback" } }), 200, "seed blacklist rollback target");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${rollbackBlacklistUser.id}/groups`, { token: adminLogin.token, body: { groups: [guestGroupId] } }), 200, "seed audit row for blacklist rollback");
const rollbackBlacklistToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${rollbackBlacklistUser.id}`, { token: rootToken, body: { duration: 300 } }), 200, "authenticate blacklist rollback target").token;
const rollbackWaiting = expectStatus(await request("POST", `/api/bvhub/events/${blacklistWaitingEvent.id}/registrations`, { token: rollbackBlacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "seed rollback waiting registration");
assert.equal(rollbackWaiting.status, "WAITING");
const auditSchema = expectStatus(await request("GET", "/api/collections/audit_events", { token: rootToken }), 200, "read audit schema before blacklist rollback");
const blacklistRollbackIndex = `CREATE UNIQUE INDEX idx_blacklist_tx_rollback ON audit_events (targetUser, eventType) WHERE targetUser = '${rollbackBlacklistUser.id}' AND eventType = 'USER_GROUPS_CHANGED'`;
expectStatus(await request("PATCH", "/api/collections/audit_events", { token: rootToken, body: { indexes: [...auditSchema.indexes, blacklistRollbackIndex] } }), 200, "inject blacklist audit failure");
const failedBlacklistMailBefore = smtpMessages.length;
const failedBlacklist = await request("PUT", `/api/bvhub/admin/users/${rollbackBlacklistUser.id}/groups`, { token: adminLogin.token, body: { groups: [guestGroupId, blacklistId], expectedGroups: [guestGroupId], idempotencyKey: randomUUID() } });
assert.ok(failedBlacklist.status >= 400, "audit failure rejects blacklist transaction");
assert.deepEqual(expectStatus(await request("GET", `/api/bvhub/admin/users/${rollbackBlacklistUser.id}`, { token: adminLogin.token }), 200, "read rollback target").groups.map((group) => group.name), ["Guest"]);
assert.equal(expectStatus(await request("GET", `/api/collections/event_registrations/records/${rollbackWaiting.id}`, { token: rootToken }), 200, "read rolled back waiting").status, "WAITING");
assert.equal(smtpMessages.length, failedBlacklistMailBefore, "failed transaction sends no blacklist email");
expectStatus(await request("PATCH", "/api/collections/audit_events", { token: rootToken, body: { indexes: auditSchema.indexes } }), 200, "remove blacklist audit failure constraint");

const noWaitingUser = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("blacklist-no-waiting@example.test", "GUEST"), displayName: "Blacklist Zero Waiting" } }), 200, "seed zero-waiting target");
const isolatedSmtp = expectStatus(await request("GET", "/api/settings", { token: rootToken }), 200, "read isolated SMTP before blacklist failure");
expectStatus(await request("PATCH", "/api/settings", { token: rootToken, body: { ...isolatedSmtp, smtp: { ...isolatedSmtp.smtp, enabled: false } } }), 200, "disable isolated SMTP for blacklist retry");
expectStatus(await request("PUT", `/api/bvhub/admin/users/${noWaitingUser.id}/groups`, { token: adminLogin.token, body: { groups: [blacklistId], expectedGroups: [], idempotencyKey: randomUUID() } }), 200, "blacklist commit survives SMTP failure without waiting registrations");
const noWaitingTask = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`kind = "BLACKLIST_ADDED" && bccRecipient = "${noWaitingUser.email}"`)}`, { token: rootToken }), 200, "read zero-waiting failed task").items[0];
assert.equal(noWaitingTask.status, "FAILED");
assert.equal((typeof noWaitingTask.payload === "string" ? JSON.parse(noWaitingTask.payload) : noWaitingTask.payload).items.length, 0);
expectStatus(await request("PATCH", "/api/settings", { token: rootToken, body: isolatedSmtp }), 200, "restore isolated SMTP after blacklist failure");
expectStatus(await request("PATCH", `/api/collections/notification_outbox/records/${noWaitingTask.id}`, { token: rootToken, body: { nextAttemptAt: new Date(Date.now() - 1000).toISOString() } }), 200, "make blacklist retry due now");
const retryBlacklistMailBefore = smtpMessages.length;
let recoveredBlacklistTask = noWaitingTask;
for (let i = 0; i < 75 && recoveredBlacklistTask.status !== "SENT"; i += 1) {
  await new Promise((resolve) => setTimeout(resolve, 1000));
  recoveredBlacklistTask = expectStatus(await request("GET", `/api/collections/notification_outbox/records/${noWaitingTask.id}`, { token: rootToken }), 200, "poll blacklist retry");
}
assert.equal(recoveredBlacklistTask.status, "SENT", "blacklist worker retries only its persisted task");
assert.match(await waitForMail(retryBlacklistMailBefore), /Es bestanden keine Wartelistenpl/);
assert.deepEqual(smtpEnvelopes.at(-1).sort(), ["blacklist-no-waiting@example.test", "vorstand@bv-erlangen2025.de"]);

const raceBlacklistUser = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("blacklist-race@example.test", "GUEST"), displayName: "Blacklist Race" } }), 200, "seed blacklist race target");
const raceBlacklistToken = expectStatus(await request("POST", `/api/collections/users/impersonate/${raceBlacklistUser.id}`, { token: rootToken, body: { duration: 300 } }), 200, "authenticate blacklist race target").token;
const blacklistRaceEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...blacklistEventBody, title: "Blacklist race event", capacity: 2 } }), 201, "create blacklist race event");
const [raceAdd, raceRegistration] = await Promise.all([
  request("PUT", `/api/bvhub/admin/users/${raceBlacklistUser.id}/groups`, { token: adminLogin.token, body: { groups: [blacklistId], expectedGroups: [], idempotencyKey: randomUUID() } }),
  request("POST", `/api/bvhub/events/${blacklistRaceEvent.id}/registrations`, { token: raceBlacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }),
]);
assert.equal(raceAdd.status, 200, "blacklist transition wins or follows the registration transaction");
assert.ok([201, 409].includes(raceRegistration.status), "concurrent registration has a deterministic business outcome");
const raceRows = expectStatus(await request("GET", `/api/collections/event_registrations/records?filter=${encodeURIComponent(`event = "${blacklistRaceEvent.id}" && user = "${raceBlacklistUser.id}"`)}`, { token: rootToken }), 200, "read blacklist race result").items;
assert.equal(raceRows.some((row) => row.status === "WAITING"), false);
assert.equal(raceRows.some((row) => row.status === "REGISTERED"), raceRegistration.status === 201);

const staleWaitEvent = expectStatus(await request("POST", "/api/bvhub/admin/events", { token: adminLogin.token, body: { ...blacklistEventBody, title: "Blacklist promotion guard event" } }), 201, "create promotion guard event");
expectStatus(await request("POST", `/api/bvhub/events/${staleWaitEvent.id}/registrations`, { token: memberLoginToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "fill promotion guard event");
const staleBlacklistedWaiting = expectStatus(await request("POST", "/api/collections/event_registrations/records", { token: rootToken, body: { event: staleWaitEvent.id, user: blacklistUser.id, status: "WAITING", waitingAt: new Date(Date.now() - 60_000).toISOString(), checkoutRegion: "ER", termsVersion: "TEST-STALE-WAITING", termsAcceptedAt: new Date().toISOString() } }), 200, "simulate stale waiting record inserted by technical superuser");
const eligibleWaiting = expectStatus(await request("POST", `/api/bvhub/events/${staleWaitEvent.id}/registrations`, { token: rollbackBlacklistToken, body: { checkoutRegion: "ER", termsVersion: "ER-v1" } }), 201, "queue eligible user behind stale Blacklist record");
assert.equal(eligibleWaiting.status, "WAITING");
expectStatus(await request("DELETE", `/api/bvhub/events/${staleWaitEvent.id}/registrations/me`, { token: memberLoginToken }), 200, "cancel filled place and promote next eligible user");
const skippedWaiting = expectStatus(await request("GET", `/api/collections/event_registrations/records/${staleBlacklistedWaiting.id}`, { token: rootToken }), 200, "read skipped blacklist waiter");
assert.equal(skippedWaiting.status, "CANCELLED");
assert.equal(skippedWaiting.cancellationReason, "BLACKLIST");
assert.equal((await paymentsForRegistration(staleBlacklistedWaiting.id, rootToken)).length, 0);
assert.equal(expectStatus(await request("GET", `/api/collections/event_registrations/records/${eligibleWaiting.id}`, { token: rootToken }), 200, "read promoted eligible waiter").status, "REGISTERED");

const dualBlacklistUser = expectStatus(await request("POST", "/api/collections/users/records", { token: rootToken, body: { ...userBody("blacklist-dual@example.test", "GUEST"), displayName: "Blacklist Dual Admin" } }), 200, "seed dual administrator target");
const dualPath = `/api/bvhub/admin/users/${dualBlacklistUser.id}/groups`;
const dualBodies = [randomUUID(), randomUUID()].map((idempotencyKey) => ({ groups: [blacklistId], expectedGroups: [], idempotencyKey }));
const dualResults = await Promise.all([
  request("PUT", dualPath, { token: adminLogin.token, body: dualBodies[0] }),
  request("PUT", dualPath, { token: superLogin.token, body: dualBodies[1] }),
]);
assert.deepEqual(dualResults.map((result) => result.status).sort(), [200, 409], "two administrators cannot apply the same stale Blacklist transition twice");
assert.equal(dualResults.find((result) => result.status === 409).data.data?.code, "GROUPS_STALE");
const dualTasks = expectStatus(await request("GET", `/api/collections/notification_outbox/records?filter=${encodeURIComponent(`kind = "BLACKLIST_ADDED" && bccRecipient = "${dualBlacklistUser.email}"`)}`, { token: rootToken }), 200, "read dual-admin tasks");
assert.equal(dualTasks.items.length, 1, "dual-admin race creates one notification task");

expectStatus(await request("PATCH", `/api/collections/users/records/${admin.id}`, {
  token: rootToken, body: { active: false },
}), 200, "deactivate admin");
expectStatus(await request("POST", "/api/collections/users/auth-with-password", {
  body: { identity: admin.email, password: "Synthetic-password-12!" },
}), 400, "inactive admin login");
assert.notEqual((await request("POST", "/api/collections/users/auth-refresh", { token: adminLogin.token })).status, 200, "inactive token refresh must fail");
const inactiveRead = await request("GET", "/api/collections/groups/records", { token: adminLogin.token });
assert.equal(inactiveRead.status, 200, "list rules return an empty result when denied");
assert.equal(inactiveRead.data.items.length, 0, "inactive token must not read protected data");

fs.writeSync(process.stdout.fd, "PocketBase RBAC integration matrix passed\n");
smtpServer.close();
