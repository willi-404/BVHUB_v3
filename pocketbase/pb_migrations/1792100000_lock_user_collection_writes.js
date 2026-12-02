/// <reference path="../pb_data/types.d.ts" />

migrate((app) => {
  const users = app.findCollectionByNameOrId("users");
  // Registration, profile changes and account management use audited routes.
  users.createRule = null;
  users.updateRule = null;
  users.deleteRule = null;
  app.save(users);
}, () => {});
