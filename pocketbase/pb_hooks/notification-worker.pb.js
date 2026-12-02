/// <reference path="../pb_data/types.d.ts" />

cronAdd("role-upgrade-board-delivery", "* * * * *", () => {
  const service = require(`${__hooks}/notification-service.js`);
  try {
    const now = Date.now();
    const stale = now - 10 * 60 * 1000;
    $app.db().newQuery("UPDATE notification_outbox SET status = 'FAILED', lastError = 'Delivery lease expired after maximum attempts', processingStartedAt = '', leaseToken = '', nextAttemptAt = '' WHERE kind IN ('ROLE_UPGRADE_BOARD_SUMMARY', 'BLACKLIST_ADDED') AND status = 'PROCESSING' AND attempts >= {:max} AND processingStartedAt <= {:stale}")
      .bind({ max: service.MAX_ATTEMPTS, stale: new Date(stale).toISOString() }).execute();
    $app.findRecordsByFilter("notification_outbox", "(kind = 'ROLE_UPGRADE_BOARD_SUMMARY' || kind = 'BLACKLIST_ADDED') && attempts < {:max} && (((status = 'PENDING' || status = 'FAILED') && nextAttemptAt <= {:now}) || (status = 'PROCESSING' && processingStartedAt <= {:stale}))", "created", 100, 0, { max: service.MAX_ATTEMPTS, now: new Date(now).toISOString(), stale: new Date(stale).toISOString() }).forEach((entry) => {
      service.deliverBoard($app, entry.id);
    });
  } catch (error) { $app.logger().error("[bvhub notifications] board worker failed", "err", String(error)); }
});
