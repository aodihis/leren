import { playbooks, users } from "@leren/db";
import { createTestDatabase } from "@leren/db/testing";
import type { TestDatabase } from "@leren/db/testing";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";

import { countPlaybooks } from "./service";

describe("countPlaybooks", () => {
  let database: TestDatabase;
  let userId: string;
  let otherUserId: string;

  beforeAll(async () => {
    database = await createTestDatabase();
  });

  afterAll(async () => {
    await database.drop();
  });

  beforeEach(async () => {
    await database.db.delete(users);

    [{ id: userId }, { id: otherUserId }] = await database.db
      .insert(users)
      .values([{ email: "a@example.com" }, { email: "b@example.com" }])
      .returning({ id: users.id });
  });

  const addPlaybook = (owner: string, enabled = true) =>
    database.db
      .insert(playbooks)
      .values({ userId: owner, topic: "Parking", information: "Free", timezone: "UTC", enabled });

  it("is zero for a user without playbooks", async () => {
    await addPlaybook(otherUserId);

    expect(await countPlaybooks(database.db, userId)).toBe(0);
  });

  it("counts only the user's own playbooks, including the disabled ones", async () => {
    await addPlaybook(userId);
    await addPlaybook(userId, false);
    await addPlaybook(otherUserId);

    expect(await countPlaybooks(database.db, userId)).toBe(2);
  });
});
