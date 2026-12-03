// /api/notifications: list, mark one read, mark all read, test push
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createUser, minutesAgo, notify } from "./helpers/factory.js";
import Notification from "../src/models/Notification.js";

const setup = async () => {
  const L = createLabeler();
  const alice = await createUser("alice");
  const bob = await createUser("bob");
  L.name(alice.user._id, "user:alice");
  L.name(bob.user._id, "user:bob");
  const older = await notify(alice.user, bob.user, { createdAt: minutesAgo(5), data: { postId: "p1" } });
  const newer = await notify(alice.user, null, { createdAt: minutesAgo(1), type: "system", body: "welcome" });
  const bobs = await notify(bob.user, alice.user);
  L.name(older._id, "notification:older");
  L.name(newer._id, "notification:newer");
  L.name(bobs._id, "notification:bobs");
  return { L, alice, bob, older, newer, bobs };
};

describe("notifications", () => {
  test("lists only mine, newest first, with the sender's name", async (t) => {
    const ctx = await setup();
    const res = await api().get("/api/notifications").set("Authorization", ctx.alice.auth);
    t.assert.snapshot(ctx.L.response(res));
  });

  test("mark one read: mine, someone else's, missing, malformed", async (t) => {
    const ctx = await setup();
    const results = [];
    for (const id of [ctx.older._id, ctx.bobs._id, "64b000000000000000000000", "nope"]) {
      results.push(await api().patch(`/api/notifications/${id}/read`).set("Authorization", ctx.alice.auth));
    }
    t.assert.snapshot(results.map(ctx.L.response));
  });

  test("mark all read touches only mine", async (t) => {
    const ctx = await setup();
    const res = await api().patch("/api/notifications/read-all").set("Authorization", ctx.alice.auth);
    const state = await Notification.find().sort({ _id: 1 }).lean();
    t.assert.snapshot([ctx.L.response(res), ctx.L.normalize(state.map(({ _id, isRead }) => ({ _id, isRead })))]);
  });

  test("test push endpoint needs no login and saves a notification", async (t) => {
    const ctx = await setup();
    const res = await api().post("/api/notifications/test");
    t.assert.snapshot([ctx.L.response(res), calls.pushes.length, await Notification.countDocuments()]);
  });

  test("routes need a login", async (t) => {
    const ctx = await setup();
    const res = await api().get("/api/notifications");
    t.assert.snapshot(ctx.L.response(res));
  });
});
