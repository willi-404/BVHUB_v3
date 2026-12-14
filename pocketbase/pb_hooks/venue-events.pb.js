/// <reference path="../pb_data/types.d.ts" />

// PocketBase dashboard/collection deletes do not pass through the custom
// bvHub route. Enforce the same safety policy there and remove audit rows for
// a genuine, never-published draft before the required relation is checked.
onRecordDeleteRequest((e) => {
  const record = e.record;
  if (!record || record.collection().name !== "events") return;
  const service = require(`${__hooks}/venue-event-service.js`);
  service.purgeEventDependencies($app, record.id);
  e.next();
}, "events");

routerAdd(
  "GET",
  "/api/bvhub/venues",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAuthenticatedReader(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    return e.json(200, service.listVenues($app, false));
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "GET",
  "/api/bvhub/admin/venues",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    return e.json(200, service.listVenues($app, true));
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "POST",
  "/api/bvhub/admin/venues",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    const data = service.parseVenue(
      service.payload(e, ["name", "address", "description", "checkoutRegion", "active"]),
    );
    const record = new Record($app.findCollectionByNameOrId("venues"));
    Object.keys(data).forEach((key) => record.set(key, data[key]));
    try {
      $app.save(record);
    } catch (_) {
      throw new ApiError(409, "Veranstaltungsort existiert bereits", {});
    }
    return e.json(201, service.venueDto(record));
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "PATCH",
  "/api/bvhub/admin/venues/{id}",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    const record = service.venue($app, service.idOf(e));
    const data = service.parseVenue(
      service.payload(e, ["name", "address", "description", "checkoutRegion", "active"]),
      record,
    );
    Object.keys(data).forEach((key) => record.set(key, data[key]));
    try {
      $app.save(record);
    } catch (_) {
      throw new ApiError(409, "Veranstaltungsort existiert bereits", {});
    }
    return e.json(200, service.venueDto(record));
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "DELETE",
  "/api/bvhub/admin/venues/{id}",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    const record = service.venue($app, service.idOf(e));
    const used = $app.findRecordsByFilter(
      "events",
      `venue = '${record.id}'`,
      "",
      1,
      0,
    );
    if (used.length)
      throw new ApiError(409, "Veranstaltungsort wird verwendet", {});
    $app.delete(record);
    return e.json(204, {});
  },
  $apis.requireAuth("users"),
);

routerAdd(
  "GET",
  "/api/bvhub/events",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    const result = service.publicEvents($app, e);
    if (result.forbidden) throw new ForbiddenError("Zugriff nicht erlaubt");
    return e.json(200, result);
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "GET",
  "/api/bvhub/events/{id}",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    const result = service.publicEvents($app, e, service.idOf(e));
    if (result.forbidden) throw new ForbiddenError("Zugriff nicht erlaubt");
    return e.json(200, result);
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "GET",
  "/api/bvhub/admin/events",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    let records = [];
    ["MEMBERS_ONLY", "OPEN_TO_ALL", "CANCELLED", "COMPLETED"].forEach((status) => { records = records.concat($app.findRecordsByFilter("events", `status = '${status}'`, "", 100, 0)); });
    records.sort((a, b) => { const startDelta = Date.parse(b.getString("start")) - Date.parse(a.getString("start")); if (startDelta) return startDelta; return Date.parse(b.getString("created")) - Date.parse(a.getString("created")); });
    return e.json(200, {
      items: records.map((record) => service.eventDto($app, record)),
      totalItems: records.length,
    });
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "POST",
  "/api/bvhub/admin/events",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    const current = e.auth;
    const data = service.parseEvent(
      service.payload(e, [
        "title",
        "description",
        "venue",
        "start",
        "end",
        "abmeldefrist",
        "openToAllAt",
        "capacity",
        "guestFeeCents",
        "published",
        "status",
      ]),
    );
    const v = service.venue($app, data.venue);
    if (data.published && (!v.getBool("active") || !v.getString("checkoutRegion")))
      throw new ApiError(409, "Aktiver Veranstaltungsort erforderlich", {});
    const record = new Record($app.findCollectionByNameOrId("events"));
    Object.keys(data).forEach((key) => record.set(key, data[key]));
    record.set("createdBy", current.id);
    if (data.published) record.set("firstPublishedAt", service.nowIso());
    $app.save(record);
    service.appendChangelog($app, record, current, {
      title: { old: null, new: data.title }, description: { old: null, new: data.description }, venue: { old: null, new: data.venue }, start: { old: null, new: data.start }, end: { old: null, new: data.end }, abmeldefrist: { old: null, new: data.abmeldefrist }, openToAllAt: { old: null, new: data.openToAllAt }, capacity: { old: null, new: data.capacity }, guestFeeCents: { old: null, new: data.guestFeeCents }, status: { old: null, new: data.status }, published: { old: null, new: data.published },
    }, "CREATED");
    return e.json(201, service.eventDto($app, record));
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "PATCH",
  "/api/bvhub/admin/events/{id}",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    const record = service.event($app, service.idOf(e));
    const data = service.parseEvent(
      service.payload(e, [
        "title",
        "description",
        "venue",
        "start",
        "end",
        "abmeldefrist",
        "openToAllAt",
        "capacity",
        "guestFeeCents",
        "published",
        "status",
      ]),
      record,
    );
    if (!["CANCELLED", "COMPLETED"].includes(data.status) && $app.findRecordsByFilter("event_registrations", "event = {:event} && deletedParticipantName != ''", "", 1, 0, { event: record.id }).length) {
      throw new ApiError(409, "Events mit gelöschten Teilnehmern können nicht wieder geöffnet werden", {});
    }
    if (!["CANCELLED", "COMPLETED"].includes(data.status)) {
      const deletion = require(`${__hooks}/user-deletion-service.js`);
      const participants = $app.findRecordsByFilter("event_registrations", "event = {:event} && status = 'REGISTERED'", "", 10000, 0, { event: record.id });
      if (participants.some((participant) => {
        const request = deletion.requestFor($app, participant.getString("user"));
        return request && ["EMAIL_PENDING", "SCHEDULED"].includes(request.getString("status"));
      })) throw new ApiError(409, "Event mit ausstehender Benutzerlöschung kann nicht wieder geöffnet werden", {});
    }
    const v = service.venue($app, data.venue);
    if (data.published && (!v.getBool("active") || !v.getString("checkoutRegion")))
      throw new ApiError(409, "Aktiver Veranstaltungsort erforderlich", {});
    const changes = {};
    Object.keys(data).forEach((key) => { const old = key === "venue" ? record.getString(key) : key === "published" ? record.getBool(key) : ["capacity", "guestFeeCents"].includes(key) ? record.getInt(key) : record.getString(key); const equal = ["start", "end", "abmeldefrist", "openToAllAt"].includes(key) ? (!old && !data[key]) || Date.parse(old) === Date.parse(data[key]) : old === data[key]; if (!equal) changes[key] = { old, new: data[key] }; });
    const notificationIds = [];
    $app.runInTransaction((txApp) => {
      const txActor = service.userRecord(txApp, e.auth.id);
      if (!txActor.getBool("active") || !txActor.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(txActor.getString("role"))) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
      const txRecord = txApp.findRecordById("events", record.id);
      if (txRecord.getString("updated") !== record.getString("updated")) throw new ApiError(409, "Event wurde geändert", {});
      const txVenue = service.venue(txApp, data.venue);
      if (data.published && (!txVenue.getBool("active") || !txVenue.getString("checkoutRegion"))) throw new ApiError(409, "Aktiver Veranstaltungsort erforderlich", {});
      const previousCapacity = txRecord.getInt("capacity");
      Object.keys(data).forEach((key) => txRecord.set(key, data[key]));
      if (data.published && !txRecord.getString("firstPublishedAt")) txRecord.set("firstPublishedAt", service.nowIso());
      txApp.save(txRecord);
      if (data.capacity > previousCapacity && data.published && ["MEMBERS_ONLY", "OPEN_TO_ALL"].includes(data.status) && Date.parse(data.end) > Date.now()) {
        const registrations = require(`${__hooks}/event-registration-service.js`);
        const now = service.nowIso();
        let promoted = false;
        while (service.registrationCount(txApp, txRecord.id) < data.capacity && registrations.waitingRegistrations(txApp, txRecord).length) {
          registrations.promoteNextWaiting(txApp, txRecord, now, notificationIds, false);
          promoted = true;
        }
        if (promoted) registrations.notifyWaitingPositions(txApp, txRecord, service.venue(txApp, txRecord.getString("venue")), now, notificationIds);
      }
      service.appendChangelog(txApp, txRecord, txActor, changes);
    });
    require(`${__hooks}/event-registration-service.js`).deliverNotifications($app, notificationIds);
    return e.json(200, service.eventDto($app, service.event($app, record.id)));
  },
  $apis.requireAuth("users"),
);
routerAdd(
  "DELETE",
  "/api/bvhub/admin/events/{id}",
  (e) => {
    const service = require(`${__hooks}/venue-event-service.js`);
    if (!service.requireAdminActor(e)) throw new ForbiddenError("Zugriff nicht erlaubt");
    const id = service.validateEventId(service.idOf(e));
    const record = service.event($app, id);
    $app.runInTransaction((txApp) => {
      service.purgeEventDependencies(txApp, id);
      let txRecord;
      try { txRecord = txApp.findRecordById("events", id); } catch (_) { throw new ApiError(404, "Event nicht gefunden", {}); }
      txApp.delete(txRecord);
    });
    return e.noContent(204);
  },
  $apis.requireAuth("users"),
);
