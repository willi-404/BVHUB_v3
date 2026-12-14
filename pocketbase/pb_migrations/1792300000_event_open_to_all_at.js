/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const events = app.findCollectionByNameOrId("events");
  if (!events.fields.getByName("openToAllAt")) {
    events.fields.add(new DateField({ name: "openToAllAt", required: false }));
  }
  app.save(events);
}, (app) => {
  const events = app.findCollectionByNameOrId("events");
  events.fields.removeByName("openToAllAt");
  app.save(events);
});
