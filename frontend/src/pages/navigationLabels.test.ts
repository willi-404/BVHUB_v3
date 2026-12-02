import { describe, expect, it } from "vitest";
import { primaryNavMessageKey } from "../app/layout/navigationLabels";
import type { PrimaryNavTab } from "../app/layout/navigationLabels";

describe("primary navigation labels", () => {
  it("maps each primary tab to its own navigation message", () => {
    expect(((["dashboard", "events", "payments", "memberApplication", "profile"] as PrimaryNavTab[]).map(primaryNavMessageKey))).toEqual([
      "nav.home",
      "nav.events",
      "nav.payments",
      "nav.memberApplication",
      "nav.profile",
    ]);
  });
});
