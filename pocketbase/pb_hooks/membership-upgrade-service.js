const BOARD_KIND = "ROLE_UPGRADE_BOARD_SUMMARY";
const BOARD_ADDRESS = "vorstand@bv-erlangen2025.de";

function monthAt(now) {
  const date = require(`${__hooks}/notification-service.js`).berlinDate(now);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const boundary = (y, m) => {
    const nominal = Date.UTC(y, m, 1);
    const offset = require(`${__hooks}/notification-service.js`).berlinDate(new Date(nominal)).getTime() - nominal;
    return new Date(nominal - offset).toISOString();
  };
  return { key: `${year}-${String(month + 1).padStart(2, "0")}`, start: boundary(year, month), end: boundary(year, month + 1) };
}

function eligibleRows(app, user, month) {
  const payments = app.findRecordsByFilter("payments", "user = {:user} && active = true && roleSnapshot = 'GUEST' && paymentRequired = true && amountCents = 380", "id", 100000, 0, { user: user.id });
  return payments.flatMap((payment) => {
    const status = payment.getString("status");
    if (!["UNPAID", "PAID"].includes(status)) return [];
    let registration, event;
    try {
      registration = app.findRecordById("event_registrations", payment.getString("registration"));
      event = app.findRecordById("events", payment.getString("event"));
    } catch (_) { return []; }
    if (registration.getString("user") !== user.id || registration.getString("event") !== event.id || registration.getString("status") !== "REGISTERED") return [];
    const purpose = payment.getString("purpose");
    if (!purpose.startsWith(`EVT-${event.id}-PAY-`) && !purpose.startsWith(`BVHUB-EVT-${event.id}-PAY-`)) return [];
    const start = event.getString("start");
    if (Date.parse(start) < Date.parse(month.start) || Date.parse(start) >= Date.parse(month.end)) return [];
    return [{ paymentId: payment.id, registrationId: registration.id, eventId: event.id, eventTitle: event.getString("title"), eventStart: start, registeredAt: registration.getString("registeredAt"), originalAmountCents: payment.getInt("amountCents"), originalStatus: status, paymentUpdated: payment.getString("updated"), waived: status === "UNPAID" }];
  }).sort((a, b) => a.eventStart.localeCompare(b.eventStart) || a.paymentId.localeCompare(b.paymentId));
}

function buildPreview(app, user, now) {
  const month = monthAt(now);
  const items = eligibleRows(app, user, month);
  const waived = items.filter((item) => item.waived);
  const paid = items.filter((item) => !item.waived);
  const fingerprint = $security.sha256(JSON.stringify({ userId: user.id, role: user.getString("role"), active: user.getBool("active"), month, items }));
  return { userId: user.id, month: month.key, monthStart: month.start, monthEnd: month.end, items, waivedCount: waived.length, waivedAmountCents: waived.reduce((sum, item) => sum + item.originalAmountCents, 0), alreadyPaidCount: paid.length, alreadyPaidAmountCents: paid.reduce((sum, item) => sum + item.originalAmountCents, 0), previewFingerprint: fingerprint };
}

function assertAllowed(app, actorId, targetId) {
  const service = require(`${__hooks}/admin-service.js`);
  const actor = service.findUser(app, actorId);
  const target = service.findUser(app, targetId);
  if (!actor.getBool("active") || !actor.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(actor.getString("role"))) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
  require(`${__hooks}/user-deletion-service.js`).assertNotDeleting(app, target.id);
  if (actor.id === target.id || target.getString("role") === "SUPER_ADMIN" || (actor.getString("role") === "ADMIN" && !service.MANAGED_ROLES.includes(target.getString("role")))) throw new ForbiddenError("Dieser Benutzer darf nicht verwaltet werden");
  return { actor, target };
}

function preview(app, actorId, targetId, now = new Date()) {
  const { target } = assertAllowed(app, actorId, targetId);
  if (target.getString("role") !== "GUEST" || !target.getBool("active") || !target.getBool("verified")) throw new ApiError(409, "Benutzer kann nicht hochgestuft werden", { code: "ROLE_CHANGED" });
  return buildPreview(app, target, now);
}

function execute(app, actorId, targetId, payload, now) {
  if (typeof payload.idempotencyKey !== "string" || !/^[a-zA-Z0-9_-]{16,80}$/.test(payload.idempotencyKey) || typeof payload.previewFingerprint !== "string" || !/^[a-fA-F0-9]{64}$/.test(payload.previewFingerprint) || typeof payload.month !== "string" || !/^\d{4}-(0[1-9]|1[0-2])$/.test(payload.month)) throw new BadRequestError("Ungültige Rollenbestätigung");
  let result, noticeId;
  app.runInTransaction((txApp) => {
    const changedAt = now || new Date();
    const { actor, target } = assertAllowed(txApp, actorId, targetId);
    const existing = txApp.findRecordsByFilter("audit_events", "idempotencyKey = {:key}", "", 1, 0, { key: payload.idempotencyKey })[0];
    if (existing) {
      if (existing.getString("actorUser") !== actorId || existing.getString("targetUser") !== targetId || existing.getString("eventType") !== "USER_ROLE_CHANGED") throw new ApiError(409, "Idempotenzschlüssel bereits verwendet", { code: "IDEMPOTENCY_CONFLICT" });
      result = JSON.parse(existing.getString("metadata")).result;
      return;
    }
    if (target.getString("role") !== "GUEST" || !target.getBool("active") || !target.getBool("verified")) throw new ApiError(409, "Benutzerrolle wurde geändert", { code: "PREVIEW_STALE" });
    const current = buildPreview(txApp, target, changedAt);
    if (payload.month !== current.month || payload.previewFingerprint !== current.previewFingerprint) throw new ApiError(409, "Vorschau ist veraltet", { code: "PREVIEW_STALE", preview: current });
    target.set("role", "MEMBER");
    target.refreshTokenKey();
    txApp.save(target);
    const operationId = $security.randomStringWithAlphabet(15, "abcdefghijklmnopqrstuvwxyz0123456789");
    const service = require(`${__hooks}/admin-service.js`);
    result = { ...service.userDto(txApp, target), operationId, waivedCount: current.waivedCount, waivedAmountCents: current.waivedAmountCents };
    const audit = new Record(txApp.findCollectionByNameOrId("audit_events"));
    audit.id = operationId;
    audit.set("eventType", "USER_ROLE_CHANGED");
    audit.set("actorUser", actor.id);
    audit.set("targetUser", target.id);
    audit.set("idempotencyKey", payload.idempotencyKey);
    audit.set("metadata", JSON.stringify({ previousRole: "GUEST", role: "MEMBER", month: current.month, monthStart: current.monthStart, monthEnd: current.monthEnd, items: current.items, result }));
    txApp.save(audit);
    current.items.filter((item) => item.waived).forEach((item) => {
      const payment = txApp.findRecordById("payments", item.paymentId);
      payment.set("status", "PAID");
      payment.set("paymentRequired", false);
      payment.set("amountCents", 0);
      payment.set("settlementReason", "MEMBER_WAIVER");
      payment.set("waiverOperationId", operationId);
      payment.set("waivedAt", changedAt.toISOString());
      txApp.save(payment);
    });
    if (current.waivedCount) {
      const notice = new Record(txApp.findCollectionByNameOrId("notification_outbox"));
      notice.set("kind", BOARD_KIND);
      notice.set("operationId", operationId);
      notice.set("recipient", BOARD_ADDRESS);
      notice.set("payload", JSON.stringify({ operationId, userId: target.id, displayName: target.getString("displayName"), administratorId: actor.id, administratorName: actor.getString("displayName"), previousRole: "GUEST", role: "MEMBER", changedAt: changedAt.toISOString(), month: current.month, monthStart: current.monthStart, monthEnd: current.monthEnd, items: current.items, waivedCount: current.waivedCount, waivedAmountCents: current.waivedAmountCents }));
      notice.set("status", "PENDING");
      notice.set("attempts", 1);
      notice.set("dedupeKey", `role-upgrade:${operationId}`);
      notice.set("nextAttemptAt", changedAt.toISOString());
      txApp.save(notice);
      noticeId = notice.id;
    }
  });
  if (noticeId) require(`${__hooks}/notification-service.js`).deliverBoard(app, noticeId);
  return result;
}

module.exports = { BOARD_KIND, BOARD_ADDRESS, monthAt, buildPreview, preview, execute, assertAllowed };
