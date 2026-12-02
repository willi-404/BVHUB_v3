const MANAGED_ROLES = ["GUEST", "MEMBER"];
const MANAGED_GROUPS = ["Member ER", "Member NUE", "Guest", "Blacklist"];

function pathId(e) {
  const value = e.request && typeof e.request.pathValue === "function" ? e.request.pathValue("id") : "";
  if (value) return value;
  const path = String(e.request && e.request.url && e.request.url.path || "");
  const parts = path.split("/").filter(Boolean);
  return parts.at(-2) || "";
}

function body(e) {
  const value = e.requestInfo().body;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestError("Ungültige Verwaltungsdaten");
  return value;
}

function actor(e, superOnly = false) {
  const record = e.auth;
  if (!record || record.getBool("active") !== true || record.getBool("verified") !== true) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
  const role = record.getString("role");
  if (superOnly ? role !== "SUPER_ADMIN" : !["ADMIN", "SUPER_ADMIN"].includes(role)) throw new ForbiddenError("Verwaltungszugriff nicht erlaubt");
  return record;
}

function findUser(app, id) {
  if (!id || !/^[a-z0-9]{15}$/.test(id)) throw new BadRequestError("Ungültige Benutzer-ID");
  try { return app.findRecordById("users", id); } catch (_) { throw new ApiError(404, "Benutzer nicht gefunden", {}); }
}

function groupRecords(app) {
  const managed = [];
  for (let offset = 0; ; offset += 100) {
    const page = app.findRecordsByFilter("groups", "active = true", "name", 100, offset);
    managed.push(...page.filter((group) => MANAGED_GROUPS.includes(group.getString("name"))));
    if (page.length < 100) return managed;
  }
}

function groupAssignments(app, userId) {
  const assignments = [];
  for (let offset = 0; ; offset += 100) {
    const page = app.findRecordsByFilter("user_groups", "user = {:user}", "id", 100, offset, { user: userId });
    assignments.push(...page);
    if (page.length < 100) return assignments;
  }
}

function groupsFor(app, userId) {
  const allowed = new Map(groupRecords(app).map((group) => [group.id, group]));
  // Legacy user_groups collections don't necessarily have created/updated
  // autodate fields. The unique (user, group) index makes ordering irrelevant.
  return groupAssignments(app, userId)
    .map((assignment) => {
      const group = allowed.get(assignment.getString("group"));
      if (!group) return null;
      return {
        membershipId: assignment.id,
        id: group.id,
        name: group.getString("name"),
        active: group.getBool("active"),
      };
    })
    .filter(Boolean);
}

function userDto(app, user) {
  return {
    id: user.id,
    username: user.getString("displayName"),
    displayName: user.getString("displayName"),
    firstName: user.getString("firstName"),
    lastName: user.getString("lastName"),
    email: user.getString("email"),
    role: user.getString("role"),
    active: user.getBool("active"),
    verified: user.getBool("verified"),
    created: user.getString("created"),
    updated: user.getString("updated"),
    avatar: require(`${__hooks}/profile-service.js`).avatarRef(app, user.id),
    groups: groupsFor(app, user.id),
  };
}

function createPayload(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new BadRequestError("Ungültige Verwaltungsdaten");
  const allowed = ["email", "displayName", "firstName", "lastName", "street", "houseNumber", "postalCode", "city", "birthDate", "phone", "contactInfo"];
  if (Object.keys(value).some((key) => !allowed.includes(key))) throw new BadRequestError("Nicht erlaubte Verwaltungsfelder");
  const email = typeof value.email === "string" ? value.email.trim().toLowerCase() : "";
  if (!email || email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new BadRequestError("Ungültige E-Mail-Adresse");
  const profile = require(`${__hooks}/profile-service.js`).validate({
    displayName: value.displayName,
    firstName: value.firstName,
    lastName: value.lastName,
    street: value.street,
    houseNumber: value.houseNumber,
    postalCode: value.postalCode,
    city: value.city,
    birthDate: value.birthDate,
    phone: value.phone || "",
    contactInfo: value.contactInfo || "",
  });
  return { email, ...profile };
}

function memberDetailDto(app, user) {
  const value = userDto(app, user);
  let profile = null;
  try {
    const record = app.findFirstRecordByData("user_profiles", "user", user.id);
    profile = {
      street: record.getString("street"),
      houseNumber: record.getString("houseNumber"),
      postalCode: record.getString("postalCode"),
      city: record.getString("city"),
      birthDate: record.getString("birthDate").slice(0, 10),
      phone: record.getString("phone"),
      contactInfo: record.getString("contactInfo"),
    };
  } catch (_) {}
  return {
    ...value,
    street: profile?.street || "",
    houseNumber: profile?.houseNumber || "",
    postalCode: profile?.postalCode || "",
    city: profile?.city || "",
    address: profile ? [profile.street, profile.houseNumber].filter(Boolean).join(" ") + (profile.postalCode || profile.city ? `, ${[profile.postalCode, profile.city].filter(Boolean).join(" ")}` : "") : "",
    birthDate: profile?.birthDate || "",
    phone: profile?.phone || "",
    contactInfo: profile?.contactInfo || "",
    memberSince: value.created,
  };
}

function memberCardDto(app, user) {
  const member = memberDetailDto(app, user);
  return {
    id: member.id,
    username: member.username,
    displayName: member.displayName,
    firstName: member.firstName,
    lastName: member.lastName,
    email: member.email,
    role: member.role,
    active: member.active,
    verified: member.verified,
    created: member.created,
    updated: member.updated,
    groups: member.groups,
    address: member.address,
    birthDate: member.birthDate,
    phone: member.phone,
    memberSince: member.memberSince,
  };
}

function audit(app, actorId, targetId, eventType, metadata, idempotencyKey) {
  if (eventType !== "USER_DELETION_REQUESTED") require(`${__hooks}/user-deletion-service.js`).assertNotDeleting(app, targetId);
  const collection = app.findCollectionByNameOrId("audit_events");
  const record = new Record(collection);
  record.set("eventType", eventType);
  record.set("actorUser", actorId);
  record.set("targetUser", targetId);
  if (metadata !== undefined) record.set("metadata", JSON.stringify(metadata));
  if (idempotencyKey) record.set("idempotencyKey", idempotencyKey);
  app.save(record);
  return record;
}

function targetGroupIds(app, value) {
  if (!Array.isArray(value) || value.length > MANAGED_GROUPS.length || value.some((id) => typeof id !== "string" || !/^[a-z0-9]{15}$/.test(id))) {
    throw new BadRequestError("Ungültige Gruppen");
  }
  const unique = new Set(value);
  if (unique.size !== value.length) throw new BadRequestError("Doppelte Gruppen sind nicht erlaubt");
  const allowed = new Map(groupRecords(app).map((group) => [group.id, group]));
  if (value.some((id) => !allowed.has(id))) throw new BadRequestError("Gruppe nicht erlaubt");
  return value;
}

module.exports = { MANAGED_GROUPS, MANAGED_ROLES, body, actor, findUser, groupRecords, groupAssignments, groupsFor, userDto, memberDetailDto, memberCardDto, audit, targetGroupIds, pathId, createPayload };
