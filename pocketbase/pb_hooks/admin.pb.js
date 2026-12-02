/// <reference path="../pb_data/types.d.ts" />

routerAdd("GET", "/api/bvhub/admin/groups", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  service.actor(e);
  return e.json(200, { groups: service.groupRecords($app).map((group) => ({ id: group.id, name: group.getString("name"), active: group.getBool("active") })) });
}, $apis.requireAuth("users"));

routerAdd("POST", "/api/bvhub/admin/users", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  const actor = service.actor(e);
  const value = service.createPayload(service.body(e));
  let user;
  try {
    $app.runInTransaction((txApp) => {
      const txActor = service.findUser(txApp, actor.id);
      if (!txActor.getBool("active") || !txActor.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(txActor.getString("role"))) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
      user = new Record(txApp.findCollectionByNameOrId("users"));
      user.set("email", value.email);
      user.set("displayName", value.displayName);
      user.set("firstName", value.firstName);
      user.set("lastName", value.lastName);
      user.set("role", "GUEST");
      user.set("active", true);
      user.set("emailVisibility", true);
      user.setVerified(true);
      user.setRandomPassword();
      txApp.save(user);

      const guest = txApp.findFirstRecordByData("groups", "name", "Guest");
      const assignment = new Record(txApp.findCollectionByNameOrId("user_groups"));
      assignment.set("user", user.id);
      assignment.set("group", guest.id);
      txApp.save(assignment);

      const profile = new Record(txApp.findCollectionByNameOrId("user_profiles"));
      profile.set("user", user.id);
      ["street", "houseNumber", "postalCode", "city", "birthDate", "phone", "contactInfo"].forEach((key) => {
        if (value[key] !== undefined && value[key] !== "") profile.set(key, value[key]);
      });
      txApp.save(profile);
      service.audit(txApp, txActor.id, user.id, "USER_CREATED", { role: "GUEST", group: "Guest" });
    });
  } catch (error) {
    if (error instanceof ApiError || error instanceof BadRequestError) throw error;
    throw new BadRequestError("Benutzer konnte nicht erstellt werden");
  }
  return e.json(201, service.memberDetailDto($app, user));
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/admin/users", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  service.actor(e);
  const query = e.requestInfo().query || {};
  const search = String(query.search || "").trim().toLocaleLowerCase();
  const page = Math.max(1, Number.parseInt(String(query.page || "1"), 10) || 1);
  const perPage = Math.min(100, Math.max(1, Number.parseInt(String(query.perPage || "50"), 10) || 50));
  let users = $app.findRecordsByFilter("users", "role != 'SUPER_ADMIN'", "displayName,firstName,lastName,email", 10000, 0);
  const scheduled = new Set($app.findRecordsByFilter("user_deletion_requests", "status = 'SCHEDULED'", "", 10000, 0).map((request) => request.getString("user")));
  users = users.filter((user) => !scheduled.has(user.id));
  if (search) users = users.filter((user) => ["email", "displayName", "firstName", "lastName"].some((field) => user.getString(field).toLocaleLowerCase().includes(search)));
  const totalItems = users.length;
  const items = users.slice((page - 1) * perPage, page * perPage).map((user) => service.userDto($app, user));
  return e.json(200, { items, page, perPage, totalItems, totalPages: Math.max(1, Math.ceil(totalItems / perPage)) });
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/admin/users/{id}", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  service.actor(e);
  const user = service.findUser($app, service.pathId(e));
  if (user.getString("role") === "SUPER_ADMIN") throw new ForbiddenError("Dieser Benutzer darf nicht verwaltet werden");
  return e.json(200, service.memberDetailDto($app, user));
}, $apis.requireAuth("users"));

routerAdd("PATCH", "/api/bvhub/admin/users/{id}/status", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  const actor = service.actor(e);
  const targetId = service.pathId(e);
  const payload = service.body(e);
  if (Object.keys(payload).length !== 1 || typeof payload.active !== "boolean") throw new BadRequestError("Ungültiger Kontostatus");
  $app.runInTransaction((txApp) => {
    const current = service.findUser(txApp, actor.id);
    const target = service.findUser(txApp, targetId);
    require(`${__hooks}/user-deletion-service.js`).assertNotDeleting(txApp, target.id);
    if (!current.getBool("active") || !current.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(current.getString("role"))) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
    if (target.id === current.id || target.getString("role") === "SUPER_ADMIN" || (current.getString("role") === "ADMIN" && !service.MANAGED_ROLES.includes(target.getString("role")))) throw new ForbiddenError("Dieser Benutzer darf nicht verwaltet werden");
    if (target.getBool("active") === payload.active) return;
    const previousActive = target.getBool("active");
    target.set("active", payload.active);
    if (!payload.active) target.refreshTokenKey();
    txApp.save(target);
    service.audit(txApp, current.id, target.id, "USER_STATUS_CHANGED", { previousActive, active: payload.active });
  });
  return e.json(200, service.userDto($app, service.findUser($app, targetId)));
}, $apis.requireAuth("users"));

routerAdd("PUT", "/api/bvhub/admin/users/{id}/groups", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  const current = service.actor(e);
  const targetId = service.pathId(e);
  const payload = service.body(e);
  if (!Object.hasOwn(payload, "groups") || Object.keys(payload).some((key) => !["groups", "expectedGroups", "idempotencyKey"].includes(key))) throw new BadRequestError("Ungültige Gruppenänderung");
  if (payload.expectedGroups !== undefined && (!Array.isArray(payload.expectedGroups) || payload.expectedGroups.some((id) => typeof id !== "string"))) throw new BadRequestError("Ungültiger Gruppenstand");
  if (payload.idempotencyKey !== undefined && (typeof payload.idempotencyKey !== "string" || !/^[a-zA-Z0-9_-]{16,80}$/.test(payload.idempotencyKey))) throw new BadRequestError("Ungültiger Idempotenzschlüssel");
  const target = service.findUser($app, targetId);
  if (target.id === current.id || !service.MANAGED_ROLES.includes(target.getString("role"))) throw new ForbiddenError("Dieser Benutzer darf nicht verwaltet werden");
  let noticeId;
  let conflict;
  $app.runInTransaction((txApp) => {
    const txActor = service.findUser(txApp, current.id);
    const txTarget = service.findUser(txApp, targetId);
    require(`${__hooks}/user-deletion-service.js`).assertNotDeleting(txApp, txTarget.id);
    if (!txActor.getBool("active") || !txActor.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(txActor.getString("role")) || txTarget.id === txActor.id || !service.MANAGED_ROLES.includes(txTarget.getString("role"))) throw new ForbiddenError("Dieser Benutzer darf nicht verwaltet werden");
    const ids = service.targetGroupIds(txApp, payload.groups);
    const requestHash = $security.sha256(JSON.stringify([...ids].sort()));
    if (payload.idempotencyKey) {
      const existing = txApp.findRecordsByFilter("audit_events", "idempotencyKey = {:key}", "", 1, 0, { key: payload.idempotencyKey })[0];
      if (existing) {
        let metadata = {};
        try { metadata = JSON.parse(existing.getString("metadata")); } catch (_) {}
        if (existing.getString("eventType") !== "USER_GROUPS_CHANGED" || existing.getString("actorUser") !== txActor.id || existing.getString("targetUser") !== txTarget.id || metadata.requestHash !== requestHash) conflict = "IDEMPOTENCY_CONFLICT";
        return;
      }
    }
    const managed = new Map(service.groupRecords(txApp).map((group) => [group.id, group]));
    const assignments = service.groupAssignments(txApp, txTarget.id);
    const previousIds = assignments.map((assignment) => assignment.getString("group")).filter((id) => managed.has(id));
    if (payload.expectedGroups && JSON.stringify([...payload.expectedGroups].sort()) !== JSON.stringify([...previousIds].sort())) { conflict = "GROUPS_STALE"; return; }
    if (JSON.stringify([...ids].sort()) === JSON.stringify([...previousIds].sort())) return;
    const blacklist = [...managed.values()].find((group) => group.getString("name") === "Blacklist");
    const added = blacklist && ids.includes(blacklist.id) && !previousIds.includes(blacklist.id);
    const removed = blacklist && !ids.includes(blacklist.id) && previousIds.includes(blacklist.id);
    if ((added || removed) && (!payload.idempotencyKey || !payload.expectedGroups)) throw new BadRequestError("Bestätigung der Gruppenänderung fehlt");
    const previousGroups = previousIds.map((id) => managed.get(id).getString("name"));
    assignments.filter((assignment) => managed.has(assignment.getString("group")) && !ids.includes(assignment.getString("group"))).forEach((assignment) => txApp.delete(assignment));
    ids.filter((id) => !previousIds.includes(id)).forEach((groupId) => {
      const assignment = new Record(txApp.findCollectionByNameOrId("user_groups"));
      assignment.set("user", txTarget.id);
      assignment.set("group", groupId);
      txApp.save(assignment);
    });
    const now = new Date().toISOString();
    const cancelledWaiting = [];
    if (added) {
      const registrations = require(`${__hooks}/event-registration-service.js`);
      for (;;) {
        const page = txApp.findRecordsByFilter("event_registrations", "user = {:user} && status = 'WAITING'", "waitingAt,created,id", 500, 0, { user: txTarget.id });
        if (!page.length) break;
        page.forEach((waiting) => {
          const event = txApp.findRecordById("events", waiting.getString("event"));
          registrations.setStatus(waiting, "CANCELLED", now);
          waiting.set("cancellationReason", "BLACKLIST");
          txApp.save(waiting);
          cancelledWaiting.push({ registrationId: waiting.id, eventTitle: event.getString("title"), eventStart: event.getString("start") });
        });
      }
    }
    const groups = service.groupsFor(txApp, txTarget.id).map((group) => group.name);
    const audit = service.audit(txApp, txActor.id, txTarget.id, "USER_GROUPS_CHANGED", { previousGroups, groups, blacklistChange: added ? "ADDED" : removed ? "REMOVED" : null, cancelledWaiting, changedAt: now, requestHash }, payload.idempotencyKey);
    if (added) {
      const notice = new Record(txApp.findCollectionByNameOrId("notification_outbox"));
      notice.set("kind", "BLACKLIST_ADDED");
      notice.set("operationId", audit.id);
      notice.set("recipient", "vorstand@bv-erlangen2025.de");
      notice.set("bccRecipient", txTarget.getString("email"));
      notice.set("payload", JSON.stringify({ displayName: txTarget.getString("displayName") || `${txTarget.getString("firstName")} ${txTarget.getString("lastName")}`.trim(), changedAt: now, items: cancelledWaiting }));
      notice.set("status", "PENDING");
      notice.set("attempts", 1);
      notice.set("dedupeKey", `blacklist:${audit.id}`);
      notice.set("nextAttemptAt", now);
      txApp.save(notice);
      noticeId = notice.id;
    }
  });
  if (conflict) return e.json(409, { message: conflict === "GROUPS_STALE" ? "Gruppen wurden geändert" : "Idempotenzschlüssel bereits verwendet", data: { code: conflict } });
  if (noticeId) require(`${__hooks}/notification-service.js`).deliverBoard($app, noticeId);
  return e.json(200, service.userDto($app, service.findUser($app, targetId)));
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/admin/users/{id}/role-change-preview", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  const actor = service.actor(e);
  if (String((e.requestInfo().query || {}).role || "") !== "MEMBER") throw new BadRequestError("Ungültige Zielrolle");
  e.response.header().set("Cache-Control", "no-store");
  return e.json(200, require(`${__hooks}/membership-upgrade-service.js`).preview($app, actor.id, service.pathId(e)));
}, $apis.requireAuth("users"));

routerAdd("GET", "/api/bvhub/admin/role-upgrade-notifications/{operationId}", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  service.actor(e);
  const operationId = e.request.pathValue("operationId");
  if (!/^[a-z0-9]{15}$/.test(operationId)) throw new BadRequestError("Ungültige Vorgangs-ID");
  let audit;
  try { audit = $app.findRecordById("audit_events", operationId); } catch (_) { throw new ApiError(404, "Vorgang nicht gefunden", {}); }
  if (audit.getString("eventType") !== "USER_ROLE_CHANGED") throw new ApiError(404, "Vorgang nicht gefunden", {});
  const task = $app.findRecordsByFilter("notification_outbox", "operationId = {:id}", "", 1, 0, { id: operationId })[0];
  e.response.header().set("Cache-Control", "no-store");
  return e.json(200, { operationId, status: task ? task.getString("status") : "NONE", attempts: task ? task.getInt("attempts") : 0, lastError: task ? task.getString("lastError") : "" });
}, $apis.requireAuth("users"));

routerAdd("PATCH", "/api/bvhub/admin/users/{id}/role", (e) => {
  const service = require(`${__hooks}/admin-service.js`);
  const current = service.actor(e);
  const actorRole = current.getString("role");
  const targetId = service.pathId(e);
  const payload = service.body(e);
  if (payload.confirmation !== "ROLE_CHANGE" || !["ADMIN", "MEMBER", "GUEST"].includes(payload.role)) throw new BadRequestError("Bestätigung oder Zielrolle ungültig");
  const target = service.findUser($app, targetId);
  const previousRole = target.getString("role");
  if (payload.role === "MEMBER" && (previousRole === "GUEST" || payload.idempotencyKey)) {
    if (Object.keys(payload).some((key) => !["role", "confirmation", "month", "previewFingerprint", "idempotencyKey"].includes(key))) throw new BadRequestError("Ungültige Rollenbestätigung");
    e.response.header().set("Cache-Control", "no-store");
    return e.json(200, require(`${__hooks}/membership-upgrade-service.js`).execute($app, current.id, targetId, payload));
  }
  if (Object.keys(payload).length !== 2) throw new BadRequestError("Ungültige Rollenbestätigung");
  require(`${__hooks}/user-deletion-service.js`).assertNotDeleting($app, target.id);
  if (target.id === current.id || previousRole === "SUPER_ADMIN") throw new ForbiddenError("Dieser Benutzer darf nicht verwaltet werden");
  if (actorRole === "ADMIN" && (!service.MANAGED_ROLES.includes(previousRole) || !service.MANAGED_ROLES.includes(payload.role))) throw new ForbiddenError("Admins dürfen nur Gäste und Mitglieder verwalten");
  if (actorRole === "SUPER_ADMIN" && ![...service.MANAGED_ROLES, "ADMIN"].includes(previousRole)) throw new ForbiddenError("Diese Zielrolle darf nicht verwaltet werden");
  if (payload.role === previousRole) throw new BadRequestError("Die Rolle ist bereits gesetzt");

  $app.runInTransaction((txApp) => {
    const txActor = service.findUser(txApp, current.id);
    const txTarget = service.findUser(txApp, targetId);
    require(`${__hooks}/user-deletion-service.js`).assertNotDeleting(txApp, txTarget.id);
    if (!txActor.getBool("active") || !txActor.getBool("verified") || !["ADMIN", "SUPER_ADMIN"].includes(txActor.getString("role"))) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
    if (txActor.id === txTarget.id || txTarget.getString("role") !== previousRole || (txActor.getString("role") === "ADMIN" && (!service.MANAGED_ROLES.includes(previousRole) || !service.MANAGED_ROLES.includes(payload.role)))) throw new ApiError(409, "Benutzerrolle wurde geändert", {});
    txTarget.set("role", payload.role);
    txTarget.refreshTokenKey();
    txApp.save(txTarget);
    service.audit(txApp, txActor.id, targetId, "USER_ROLE_CHANGED", { previousRole, role: payload.role });
  });
  return e.json(200, service.userDto($app, service.findUser($app, targetId)));
}, $apis.requireAuth("users"));
