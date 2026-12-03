/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const payments = app.findCollectionByNameOrId("payments");
  payments.fields.add(new TextField({ name: "settlementReason", required: false, max: 40 }));
  payments.fields.add(new TextField({ name: "waiverOperationId", required: false, max: 15 }));
  payments.fields.add(new DateField({ name: "waivedAt", required: false }));
  app.save(payments);

  const audit = app.findCollectionByNameOrId("audit_events");
  audit.fields.add(new TextField({ name: "idempotencyKey", required: false, max: 80 }));
  audit.indexes.push("CREATE UNIQUE INDEX IF NOT EXISTS idx_audit_idempotency_key ON audit_events (idempotencyKey) WHERE idempotencyKey != ''");
  app.save(audit);

  const outbox = app.findCollectionByNameOrId("notification_outbox");
  outbox.fields.getByName("registration").required = false;
  outbox.fields.getByName("registration").minSelect = 0;
  outbox.fields.add(new TextField({ name: "operationId", required: false, max: 15 }));
  outbox.fields.add(new TextField({ name: "leaseToken", required: false, max: 32 }));
  app.save(outbox);
}, () => {});
