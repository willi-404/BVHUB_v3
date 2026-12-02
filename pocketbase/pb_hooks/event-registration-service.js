function registrationFor(app, event, user) {
  return app.findRecordsByFilter("event_registrations", `event = '${event.id}' && user = '${user.id}'`, "", 1, 0)[0] || null;
}

function registrationDto(record) {
  return { id: record.id, event: record.getString("event"), user: record.getString("user"), status: record.getString("status"), registeredAt: record.getString("registeredAt"), waitingAt: record.getString("waitingAt"), cancelledAt: record.getString("cancelledAt"), cancellationReason: record.getString("cancellationReason"), checkoutRegion: record.getString("checkoutRegion"), termsVersion: record.getString("termsVersion"), termsAcceptedAt: record.getString("termsAcceptedAt"), created: record.getString("created"), updated: record.getString("updated") };
}

function isBlacklisted(app, userId) {
  const group = app.findRecordsByFilter("groups", "name = 'Blacklist'", "", 1, 0)[0];
  return Boolean(group && app.findRecordsByFilter("user_groups", "user = {:user} && group = {:group}", "", 1, 0, { user: userId, group: group.id }).length);
}

function registrationPayload(e) {
  const value = e.requestInfo().body;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).some((key) => !["checkoutRegion", "termsVersion"].includes(key))) throw new BadRequestError("Ungültige Registrierungsdaten");
  if (!["ER", "NUE"].includes(value.checkoutRegion) || typeof value.termsVersion !== "string" || !value.termsVersion.trim()) throw new BadRequestError("Checkout-Zustimmung erforderlich");
  return { checkoutRegion: value.checkoutRegion, termsVersion: value.termsVersion.trim().slice(0, 80) };
}

function queueNotification(app, registration, user, event, venue, kind, now, extra, deliveryIds) {
  const stateAt = now || new Date().toISOString();
  const dedupeKey = `${registration.id}:${kind}:${stateAt}`;
  const existing = app.findRecordsByFilter("notification_outbox", `dedupeKey = '${dedupeKey}'`, "", 1, 0)[0];
  if (existing) return existing;
  const record = new Record(app.findCollectionByNameOrId("notification_outbox"));
  record.set("kind", kind); record.set("registration", registration.id); record.set("recipient", user.getString("email"));
  const payload = { eventTitle: event.getString("title"), venue: venue.getString("name"), venueDescription: venue.getString("description"), address: venue.getString("address"), start: event.getString("start"), end: event.getString("end"), displayName: user.getString("displayName") || user.getString("firstName"), locale: "de", ...(extra || {}) };
  record.set("payload", JSON.stringify(payload));
  record.set("status", "PENDING"); record.set("attempts", 1); record.set("dedupeKey", dedupeKey); record.set("nextAttemptAt", stateAt); record.set("lastError", ""); record.set("processingStartedAt", "");
  app.save(record);
  if (Array.isArray(deliveryIds)) deliveryIds.push(record.id);
  return record;
}

function waitingRegistrations(app, event) {
  return app.findRecordsByFilter("event_registrations", `event = '${event.id}' && status = 'WAITING'`, "waitingAt,created,id", 10000, 0);
}

function setStatus(record, status, now, waiting) {
  record.set("status", status);
  if (status === "REGISTERED") { record.set("registeredAt", now); record.set("waitingAt", ""); record.set("cancelledAt", ""); record.set("cancellationReason", ""); }
  else if (status === "WAITING") { record.set("waitingAt", waiting || now); record.set("registeredAt", ""); record.set("cancelledAt", ""); record.set("cancellationReason", ""); }
  else record.set("cancelledAt", now);
}

function notifyWaitingPositions(app, event, venue, now, deliveryIds) {
  waitingRegistrations(app, event).forEach((registration, index) => {
    const waitingUser = app.findRecordById("users", registration.getString("user"));
    queueNotification(app, registration, waitingUser, event, venue, "EVENT_WAITING_LIST_POSITION_CHANGED", now, { position: index + 1 }, deliveryIds);
  });
}

function promoteNextWaiting(app, event, now, deliveryIds, notifyPositions = true) {
  let waiting = waitingRegistrations(app, event)[0] || null;
  while (waiting && isBlacklisted(app, waiting.getString("user"))) {
    setStatus(waiting, "CANCELLED", now);
    waiting.set("cancellationReason", "BLACKLIST");
    app.save(waiting);
    waiting = waitingRegistrations(app, event)[0] || null;
  }
  if (!waiting) {
    if (notifyPositions) notifyWaitingPositions(app, event, app.findRecordById("venues", event.getString("venue")), now, deliveryIds);
    return null;
  }
  const user = app.findRecordById("users", waiting.getString("user"));
  const venue = app.findRecordById("venues", event.getString("venue"));
  setStatus(waiting, "REGISTERED", now); app.save(waiting);
  require(`${__hooks}/payment-service.js`).ensurePaymentForRegistration(app, waiting, user, event);
  queueNotification(app, waiting, user, event, venue, "EVENT_WAITING_LIST_PROMOTED", now, {}, deliveryIds);
  if (notifyPositions) notifyWaitingPositions(app, event, venue, now, deliveryIds);
  return waiting;
}

function cancelRegistration(app, event, user, record, now, deliveryIds, notificationKind) {
  const previous = record ? record.getString("status") : null;
  if (!record || !["REGISTERED", "WAITING"].includes(previous)) return { record, previous, promoted: null };
  record.set("status", "CANCELLED"); record.set("cancelledAt", now); app.save(record);
  require(`${__hooks}/payment-service.js`).deactivatePaymentForRegistration(app, record);
  const venue = app.findRecordById("venues", event.getString("venue"));
  queueNotification(app, record, user, event, venue, notificationKind || (previous === "WAITING" ? "EVENT_WAITING_LIST_LEFT" : "EVENT_REGISTRATION_CANCELLED"), now, {}, deliveryIds);
  const promoted = previous === "REGISTERED" ? promoteNextWaiting(app, event, now, deliveryIds) : null;
  return { record, previous, promoted };
}

function deliverNotifications(app, ids) {
  if (!Array.isArray(ids) || !ids.length) return;
  const service = require(`${__hooks}/notification-service.js`);
  ids.forEach((id) => service.deliver(app, id));
}

module.exports = { registrationFor, registrationDto, registrationPayload, queueNotification, setStatus, isBlacklisted, waitingRegistrations, notifyWaitingPositions, promoteNextWaiting, cancelRegistration, deliverNotifications };
