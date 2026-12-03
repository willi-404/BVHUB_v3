/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const groups = app.findCollectionByNameOrId("groups");
  let blacklist;
  try { blacklist = app.findFirstRecordByData("groups", "name", "Blacklist"); } catch (_) {}
  if (blacklist && !blacklist.getBool("active")) throw new Error("Existing Blacklist group is inactive; review it before migrating");
  if (blacklist) {
    const assignments = app.findRecordsByFilter("user_groups", "group = {:group}", "", 100000, 0, { group: blacklist.id });
    for (const assignment of assignments) {
      if (app.findRecordsByFilter("event_registrations", "user = {:user} && status = 'WAITING'", "", 1, 0, { user: assignment.getString("user") }).length) {
        throw new Error("Existing Blacklist member has a waiting registration; review it before migrating");
      }
    }
  } else {
    blacklist = new Record(groups);
    blacklist.set("name", "Blacklist");
    blacklist.set("active", true);
    app.save(blacklist);
  }
  groups.createRule = null;
  groups.updateRule = null;
  groups.deleteRule = null;
  app.save(groups);

  const registrations = app.findCollectionByNameOrId("event_registrations");
  if (!registrations.fields.getByName("cancellationReason")) registrations.fields.add(new TextField({ name: "cancellationReason", required: false, max: 40 }));
  app.save(registrations);

  const outbox = app.findCollectionByNameOrId("notification_outbox");
  if (!outbox.fields.getByName("bccRecipient")) outbox.fields.add(new TextField({ name: "bccRecipient", required: false, max: 320 }));
  app.save(outbox);
}, () => {});
