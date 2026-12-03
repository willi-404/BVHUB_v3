/// <reference path="../pb_data/types.d.ts" />

routerAdd("GET", "/api/bvhub/events/{id}/registration", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const registrations = require(`${__hooks}/event-registration-service.js`);
  const user = api.requireAuthenticatedReader(e);
  if (!user) throw new ForbiddenError("Zugriff nicht erlaubt");
  const event = api.event($app, api.idOf(e));
  const mine = registrations.registrationFor($app, event, user);
  return e.json(200, mine ? registrations.registrationDto(mine) : { status: null });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/bvhub/events/{id}/registrations", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const registrations = require(`${__hooks}/event-registration-service.js`);
  const payments = require(`${__hooks}/payment-service.js`);
  const user = api.requireAuthenticatedReader(e);
  if (!user) throw new ForbiddenError("Zugriff nicht erlaubt");
  const event = api.event($app, api.idOf(e));
  const venue = api.venue($app, event.getString("venue"));
  const body = registrations.registrationPayload(e);
  if (!event.getBool("published") || !api.roleCanRegister(user.getString("role"), event.getString("status")) || ["CANCELLED", "COMPLETED"].includes(event.getString("status")) || Date.parse(event.getString("end")) <= Date.now() || !venue.getBool("active") || !venue.getString("checkoutRegion") || venue.getString("checkoutRegion") !== body.checkoutRegion) return e.json(409, { message: "Event ist nicht registrierbar" });
  let result;
  let blacklisted = false;
  const notificationIds = [];
  $app.runInTransaction((txApp) => {
    const txEvent = api.event(txApp, event.id);
    const txUser = api.userRecord(txApp, user.id);
    const txVenue = api.venue(txApp, txEvent.getString("venue"));
    const now = api.nowIso();
    require(`${__hooks}/user-deletion-service.js`).assertNotDeleting(txApp, txUser.id);
    if (!txUser.getBool("active") || !txUser.getBool("verified") || !txEvent.getBool("published") || !api.roleCanRegister(txUser.getString("role"), txEvent.getString("status")) || Date.parse(txEvent.getString("end")) <= Date.parse(now) || !txVenue.getBool("active") || txVenue.getString("checkoutRegion") !== body.checkoutRegion) throw new ApiError(409, "Event ist nicht registrierbar", {});
    if (registrations.isBlacklisted(txApp, txUser.id)) { blacklisted = true; return; }
    let promoted = false;
    while (api.registrationCount(txApp, txEvent.id) < txEvent.getInt("capacity") && registrations.waitingRegistrations(txApp, txEvent).length) {
      registrations.promoteNextWaiting(txApp, txEvent, now, notificationIds, false);
      promoted = true;
    }
    if (promoted) registrations.notifyWaitingPositions(txApp, txEvent, txVenue, now, notificationIds);
    const current = registrations.registrationFor(txApp, txEvent, txUser);
    if (current && ["REGISTERED", "WAITING"].includes(current.getString("status"))) {
      if (current.getString("status") === "REGISTERED") payments.ensurePaymentForRegistration(txApp, current, txUser, txEvent);
      result = current;
      return;
    }
    const previousStatus = current ? current.getString("status") : null;
    const count = api.registrationCount(txApp, txEvent.id);
    const record = current || new Record(txApp.findCollectionByNameOrId("event_registrations"));
    const status = count >= txEvent.getInt("capacity") ? "WAITING" : "REGISTERED";
    record.set("event", txEvent.id); record.set("user", txUser.id); record.set("checkoutRegion", body.checkoutRegion); record.set("termsVersion", body.termsVersion); record.set("termsAcceptedAt", now);
    registrations.setStatus(record, status, now);
    txApp.save(record); result = record;
    if (status === "REGISTERED") payments.ensurePaymentForRegistration(txApp, record, txUser, txEvent);
    if (!current || previousStatus === "CANCELLED") {
      const position = status === "WAITING" ? registrations.waitingRegistrations(txApp, txEvent).findIndex((waiting) => waiting.id === record.id) + 1 : null;
      registrations.queueNotification(txApp, record, txUser, txEvent, txVenue, status === "WAITING" ? "EVENT_WAITING_LIST_JOINED" : "EVENT_REGISTRATION_CONFIRMED", now, position ? { position } : {}, notificationIds);
      require(`${__hooks}/admin-service.js`).audit(txApp, txUser.id, txUser.id, "EVENT_REGISTERED", { eventId: txEvent.id, eventTitle: txEvent.getString("title"), status });
    }
  });
  if (blacklisted) return e.json(409, { message: "Benutzer ist für neue Anmeldungen gesperrt", data: { code: "USER_BLACKLISTED" } });
  registrations.deliverNotifications($app, notificationIds);
  return e.json(201, registrations.registrationDto(result));
}, $apis.requireAuth("users"));

routerAdd("DELETE", "/api/bvhub/events/{id}/registrations/me", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const registrations = require(`${__hooks}/event-registration-service.js`);
  const user = api.requireAuthenticatedReader(e);
  if (!user) throw new ForbiddenError("Zugriff nicht erlaubt");
  const event = api.event($app, api.idOf(e));
  const existingRegistration = registrations.registrationFor($app, event, user);
  if (existingRegistration && ["REGISTERED", "WAITING"].includes(existingRegistration.getString("status")) && Date.parse(event.getString("abmeldefrist")) <= Date.now()) {
    return e.json(409, {
      code: 409,
      message: "Abmeldefrist ist abgelaufen",
      data: { code: "CANCELLATION_DEADLINE_PASSED" },
    });
  }
  let result;
  const notificationIds = [];
  $app.runInTransaction((txApp) => {
    const txEvent = api.event(txApp, event.id);
    const txUser = api.userRecord(txApp, user.id);
    const record = registrations.registrationFor(txApp, txEvent, txUser);
    const now = api.nowIso();
    if (record && ["REGISTERED", "WAITING"].includes(record.getString("status")) && Date.parse(txEvent.getString("abmeldefrist")) <= Date.parse(now)) throw new ApiError(409, "Abmeldefrist ist abgelaufen", { code: "CANCELLATION_DEADLINE_PASSED" });
    const cancelled = registrations.cancelRegistration(txApp, txEvent, txUser, record, now, notificationIds);
    result = cancelled.record;
    if (cancelled.previous) require(`${__hooks}/admin-service.js`).audit(txApp, txUser.id, txUser.id, "EVENT_CANCELLED", { eventId: txEvent.id, eventTitle: txEvent.getString("title"), previousStatus: cancelled.previous });
  });
  registrations.deliverNotifications($app, notificationIds);
  return e.json(200, result ? registrations.registrationDto(result) : { status: "CANCELLED" });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/events/{id}/participants", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const profile = require(`${__hooks}/profile-service.js`);
  const registrations = require(`${__hooks}/event-registration-service.js`);
  const user = api.requireAuthenticatedReader(e);
  if (!user) throw new ForbiddenError("Zugriff nicht erlaubt");
  const event = api.event($app, api.idOf(e));
  const isAdmin = ["ADMIN", "SUPER_ADMIN"].includes(user.getString("role"));
  if (!isAdmin && !event.getBool("published")) throw new ApiError(404, "Event nicht gefunden", {});
  const records = $app.findRecordsByFilter("event_registrations", `event = '${event.id}' && status = 'REGISTERED'`, "registeredAt", 10000, 0);
  const items = records.map((registration) => {
    if (!registration.getString("user")) {
      if (!isAdmin) return { displayName: registration.getString("deletedParticipantPublicName"), avatar: null };
      return { registrationId: registration.id, userId: null, displayName: registration.getString("deletedParticipantName"), firstName: "", lastName: "", registeredAt: registration.getString("registeredAt"), avatar: null };
    }
    const target = api.userRecord($app, registration.getString("user"));
    // ponytail: one indexed avatar lookup per participant; batch when event lists become large.
    const avatar = profile.avatarRef($app, target.id);
    if (!isAdmin) return { displayName: target.getString("displayName"), avatar };
    return { registrationId: registration.id, userId: target.id, displayName: target.getString("displayName"), firstName: target.getString("firstName"), lastName: target.getString("lastName"), registeredAt: registration.getString("registeredAt"), avatar };
  });
  const waiting = registrations.waitingRegistrations($app, event);
  const waitlist = waiting.map((registration, index) => {
    const target = api.userRecord($app, registration.getString("user"));
    const avatar = profile.avatarRef($app, target.id);
    if (!isAdmin) return { displayName: target.getString("displayName"), avatar, position: index + 1 };
    return { registrationId: registration.id, userId: target.id, displayName: target.getString("displayName"), firstName: target.getString("firstName"), lastName: target.getString("lastName"), registeredAt: registration.getString("waitingAt"), avatar, position: index + 1 };
  });
  const myWaitlistPosition = waiting.findIndex((registration) => registration.getString("user") === user.id) + 1;
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Pragma", "no-cache");
  return e.json(200, { items, totalItems: items.length, waitlist, myWaitlistPosition: myWaitlistPosition || null });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/admin/events/{id}/participants/export", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const adminService = require(`${__hooks}/admin-service.js`);
  const registrations = require(`${__hooks}/event-registration-service.js`);
  const admin = adminService.actor(e);
  const eventId = api.validateEventId(api.idOf(e));
  const event = api.event($app, eventId);
  const waitlistPositions = new Map(
    registrations.waitingRegistrations($app, event).map((record, index) => [record.id, index + 1]),
  );
  const records = $app.findRecordsByFilter(
    "event_registrations",
    "event = {:event} && (status = 'REGISTERED' || status = 'WAITING')",
    "status,registeredAt,waitingAt,created,id",
    100000,
    0,
    { event: event.id },
  );
  const items = records.map((registration) => {
    const status = registration.getString("status");
    const base = {
      registrationId: registration.id,
      registrationStatus: status,
      registeredAt: status === "REGISTERED" ? registration.getString("registeredAt") : registration.getString("waitingAt"),
      waitlistPosition: waitlistPositions.get(registration.id) || null,
      deleted: false,
      protected: false,
    };
    const userId = registration.getString("user");
    if (!userId) {
      return {
        ...base,
        id: "",
        username: registration.getString("deletedParticipantPublicName"),
        displayName: registration.getString("deletedParticipantName"),
        firstName: "",
        lastName: "",
        email: "",
        role: "",
        active: false,
        verified: false,
        created: "",
        updated: "",
        memberSince: "",
        groups: [],
        address: "",
        street: "",
        houseNumber: "",
        postalCode: "",
        city: "",
        birthDate: "",
        phone: "",
        contactInfo: "",
        deleted: true,
      };
    }
    const target = adminService.findUser($app, userId);
    if (target.getString("role") === "SUPER_ADMIN" && admin.getString("role") !== "SUPER_ADMIN") {
      return {
        ...base,
        id: target.id,
        username: target.getString("displayName"),
        displayName: target.getString("displayName"),
        firstName: target.getString("firstName"),
        lastName: target.getString("lastName"),
        email: "",
        role: "SUPER_ADMIN",
        active: target.getBool("active"),
        verified: target.getBool("verified"),
        created: "",
        updated: "",
        memberSince: "",
        groups: [],
        address: "",
        street: "",
        houseNumber: "",
        postalCode: "",
        city: "",
        birthDate: "",
        phone: "",
        contactInfo: "",
        protected: true,
      };
    }
    return { ...adminService.memberDetailDto($app, target), ...base };
  });
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Pragma", "no-cache");
  return e.json(200, { event: { id: event.id, title: event.getString("title") }, items });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/admin/events/{id}/participants/{userId}", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const adminService = require(`${__hooks}/admin-service.js`);
  const admin = adminService.actor(e);
  const eventId = api.validateEventId(api.idOf(e));
  const event = api.event($app, eventId);
  const userId = e.request && typeof e.request.pathValue === "function" ? e.request.pathValue("userId") : "";
  if (!/^[a-z0-9]{15}$/.test(userId)) throw new BadRequestError("Ungültige Benutzer-ID");
  const registration = $app.findRecordsByFilter(
    "event_registrations",
    "event = {:event} && user = {:user} && (status = 'REGISTERED' || status = 'WAITING')",
    "",
    1,
    0,
    { event: event.id, user: userId },
  )[0];
  if (!registration) throw new ApiError(404, "Teilnehmer nicht gefunden", {});
  const target = adminService.findUser($app, userId);
  if (target.getString("role") === "SUPER_ADMIN" && admin.getString("role") !== "SUPER_ADMIN") {
    throw new ForbiddenError("Dieser Benutzer darf nicht angezeigt werden");
  }
  e.response.header().set("Cache-Control", "no-store");
  e.response.header().set("Pragma", "no-cache");
  return e.json(200, adminService.memberDetailDto($app, target));
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/bvhub/admin/events/{id}/participants", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const registrations = require(`${__hooks}/event-registration-service.js`);
  const payments = require(`${__hooks}/payment-service.js`);
  const admin = api.requireAdminActor(e);
  if (!admin) throw new ForbiddenError("Zugriff nicht erlaubt");
  const event = api.event($app, api.idOf(e));
  const body = api.payload(e, ["userId"]);
  if (Object.keys(body).length !== 1 || typeof body.userId !== "string") throw new BadRequestError("Ungültiger Teilnehmer");
  const target = api.userRecord($app, body.userId);
  if (!target.getBool("active") || !target.getBool("verified")) throw new ForbiddenError("Benutzer nicht aktiv");
  // Admin participant management is an explicit override of the public
  // registration gates (publication state, audience, and target role). It
  // still cannot mutate terminal or already-ended events.
  if (["CANCELLED", "COMPLETED"].includes(event.getString("status")) || Date.parse(event.getString("end")) <= Date.now()) throw new ApiError(409, "Event ist nicht registrierbar", {});
  const venue = api.venue($app, event.getString("venue"));
  if (!venue.getBool("active") || !venue.getString("checkoutRegion")) throw new ApiError(409, "Veranstaltungsort ist nicht konfiguriert", {});
  let result;
  let blacklisted = false;
  const notificationIds = [];
  $app.runInTransaction((txApp) => {
    const txAdmin = api.userRecord(txApp, admin.id);
    const txEvent = api.event(txApp, event.id);
    const txTarget = api.userRecord(txApp, target.id);
    const txVenue = api.venue(txApp, txEvent.getString("venue"));
    require(`${__hooks}/user-deletion-service.js`).assertNotDeleting(txApp, txTarget.id);
    if (!txAdmin.getBool("active") || !txAdmin.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(txAdmin.getString("role")) || !txTarget.getBool("active") || !txTarget.getBool("verified")) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
    if (registrations.isBlacklisted(txApp, txTarget.id)) { blacklisted = true; return; }
    if (["CANCELLED", "COMPLETED"].includes(txEvent.getString("status")) || Date.parse(txEvent.getString("end")) <= Date.now() || !txVenue.getBool("active") || !txVenue.getString("checkoutRegion")) throw new ApiError(409, "Event ist nicht registrierbar", {});
    const current = txApp.findRecordsByFilter("event_registrations", `event = '${txEvent.id}' && user = '${txTarget.id}'`, "", 1, 0)[0] || null;
    if (current && current.getString("status") === "REGISTERED") {
      payments.ensurePaymentForRegistration(txApp, current, txTarget, txEvent);
      result = current;
      return;
    }
    if (api.registrationCount(txApp, txEvent.id) >= txEvent.getInt("capacity")) throw new ApiError(409, "Event ist ausgebucht", {});
    const registration = current || new Record(txApp.findCollectionByNameOrId("event_registrations"));
    const now = api.nowIso();
    registration.set("event", txEvent.id); registration.set("user", txTarget.id); registration.set("checkoutRegion", txVenue.getString("checkoutRegion")); registration.set("termsVersion", "ADMIN-MANUAL"); registration.set("termsAcceptedAt", now);
    registrations.setStatus(registration, "REGISTERED", now);
    txApp.save(registration); result = registration;
    payments.ensurePaymentForRegistration(txApp, registration, txTarget, txEvent);
    registrations.queueNotification(txApp, registration, txTarget, txEvent, txVenue, "EVENT_ADMIN_ADDED", now, {}, notificationIds);
    require(`${__hooks}/admin-service.js`).audit(txApp, txAdmin.id, txTarget.id, "PARTICIPANT_ADDED", { eventId: txEvent.id, eventTitle: txEvent.getString("title") });
  });
  if (blacklisted) return e.json(409, { message: "Benutzer ist für neue Anmeldungen gesperrt", data: { code: "USER_BLACKLISTED" } });
  registrations.deliverNotifications($app, notificationIds);
  return e.json(201, { registrationId: result.id, userId: target.id, status: result.getString("status") });
}, $apis.requireAuth("users"));

routerAdd("DELETE", "/api/bvhub/admin/events/{id}/participants/{userId}", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  const registrations = require(`${__hooks}/event-registration-service.js`);
  const admin = api.requireAdminActor(e);
  if (!admin) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
  const event = api.event($app, api.idOf(e));
  const pathValue = e.request && typeof e.request.pathValue === "function" ? e.request.pathValue("userId") : "";
  const path = String(e.request && e.request.url && e.request.url.path || "");
  const userId = pathValue || path.split("/").filter(Boolean).at(-1) || "";
  const target = api.userRecord($app, userId);
  let result = null;
  const notificationIds = [];
  $app.runInTransaction((txApp) => {
    const txAdmin = api.userRecord(txApp, admin.id);
    const txEvent = api.event(txApp, event.id);
    const txTarget = api.userRecord(txApp, target.id);
    if (!txAdmin.getBool("active") || !txAdmin.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(txAdmin.getString("role"))) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
    const current = txApp.findRecordsByFilter("event_registrations", `event = '${txEvent.id}' && user = '${txTarget.id}'`, "", 1, 0)[0] || null;
    if (!current || current.getString("status") !== "REGISTERED") { result = current; return; }
    const now = api.nowIso();
    result = registrations.cancelRegistration(txApp, txEvent, txTarget, current, now, notificationIds, "EVENT_ADMIN_REMOVED").record;
    require(`${__hooks}/admin-service.js`).audit(txApp, txAdmin.id, txTarget.id, "PARTICIPANT_REMOVED", { eventId: txEvent.id, eventTitle: txEvent.getString("title") });
  });
  registrations.deliverNotifications($app, notificationIds);
  return e.json(200, { status: result ? result.getString("status") : "CANCELLED" });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/admin/events/{id}/changelog", (e) => {
  const api = require(`${__hooks}/venue-event-service.js`);
  if (!api.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
  const items = $app.findRecordsByFilter("event_changelog", `event = '${api.idOf(e)}'`, "-created", 100, 0).map((record) => ({ id: record.id, action: record.getString("action"), actorName: record.getString("actorName"), actorRole: record.getString("actorRole"), changes: record.get("changes"), correlationId: record.getString("correlationId"), created: record.getString("created") }));
  return e.json(200, { items, totalItems: items.length });
}, $apis.requireAuth("users"));
