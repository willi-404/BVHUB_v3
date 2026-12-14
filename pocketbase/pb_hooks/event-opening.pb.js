/// <reference path="../pb_data/types.d.ts" />

cronAdd("event-open-to-all", "* * * * *", () => {
  const now = new Date().toISOString();
  const due = $app.findRecordsByFilter(
    "events",
    "status = 'MEMBERS_ONLY' && openToAllAt != '' && openToAllAt <= {:now}",
    "openToAllAt",
    500,
    0,
    { now },
  );
  for (const event of due) {
    try {
      $app.runInTransaction((txApp) => {
        const current = txApp.findRecordById("events", event.id);
        if (current.getString("status") !== "MEMBERS_ONLY") return;
        if (!current.getString("openToAllAt") || current.getString("openToAllAt") > now) return;
        current.set("status", "OPEN_TO_ALL");
        txApp.save(current);
      });
    } catch (error) {
      $app.logger().error("[bvhub events] scheduled opening failed", "eventId", event.id, "err", error);
    }
  }
});
