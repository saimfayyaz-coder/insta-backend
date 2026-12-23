// /api/notifications: list, unread count, mark one read, mark all read, test push
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { comment, createPost, createUser, follow, like, minutesAgo, notify, settle } from "./helpers/factory.js";
import { Messaging } from "firebase-admin/messaging";
import Notification from "../src/models/Notification.js";
import User from "../src/models/User.js";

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

// alice's screen: a live like, comment and follow, plus rows that must stay hidden
const setupScreen = async () => {
  const L = createLabeler();
  const alice = await createUser("alice");
  const names = ["bob", "carol", "dave", "erin", "frank", "gina"];
  const users = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await createUser(name)])));
  L.name(alice.user._id, "user:alice");
  names.forEach((name) => L.name(users[name].user._id, `user:${name}`));
  const post = await createPost(alice.user);
  const gone = await createPost(alice.user);
  L.name(post._id, "post:alice");
  L.name(gone._id, "post:deleted");
  const { bob, carol, dave, erin, frank, gina } = Object.fromEntries(names.map((name) => [name, users[name].user]));

  await like(bob, post);
  const nice = await comment(carol, post, "nice shot");
  L.name(nice._id, "comment:nice");
  await follow(dave, alice.user);
  await follow(alice.user, dave);
  await like(gina, gone);
  await gone.deleteOne();

  const rows = [
    [bob, { data: { postId: post._id.toString() } }],
    [carol, { type: "post_comment", data: { postId: post._id.toString(), commentId: nice._id.toString() } }],
    [dave, { type: "user_follow" }],
    [erin, { data: { postId: post._id.toString() } }],
    [frank, { type: "user_follow" }],
    [gina, { data: { postId: gone._id.toString() } }],
    [null, { type: "system", body: "welcome" }],
  ];
  for (const [index, [sender, overrides]] of rows.entries()) {
    const created = await notify(alice.user, sender, { createdAt: minutesAgo(rows.length - index), ...overrides });
    L.name(created._id, `notification:${index}`);
  }
  await notify(bob, alice.user);
  return { L, alice };
};

describe("notifications", () => {
  test("lists my live likes, comments and follows; hides undone, deleted and other types", async (t) => {
    const ctx = await setupScreen();
    const res = await api().get("/api/notifications").set("Authorization", ctx.alice.auth);
    t.assert.snapshot(ctx.L.response(res));
  });

  test("pages newest first, reading past hidden rows to fill a page", async (t) => {
    const ctx = await setupScreen();
    const get = (query) => api().get(`/api/notifications?${query}`).set("Authorization", ctx.alice.auth);
    const summary = (res) => ({
      ids: ctx.L.normalize(res.body.data.notifications.map((row) => row.id)),
      hasMore: Boolean(res.body.data.nextCursor),
    });
    const filled = await get("limit=2");
    const capped = await get("limit=1");
    const next = await get(`limit=1&cursor=${capped.body.data.nextCursor}`);
    const bad = await get("cursor=nope");
    t.assert.snapshot([summary(filled), summary(capped), summary(next), ctx.L.response(bad)]);
  });

  test("unread count covers only my listed types", async (t) => {
    const ctx = await setupScreen();
    const before = await api().get("/api/notifications/unread-count").set("Authorization", ctx.alice.auth);
    await api().patch("/api/notifications/read-all").set("Authorization", ctx.alice.auth);
    const after = await api().get("/api/notifications/unread-count").set("Authorization", ctx.alice.auth);
    t.assert.snapshot([ctx.L.response(before), ctx.L.response(after)]);
  });

  test("an unlike or unfollow marks its notification read", async (t) => {
    const ctx = await setup();
    const post = await createPost(ctx.alice.user);
    await api().post(`/api/posts/${post._id}/like`).set("Authorization", ctx.bob.auth);
    await api().post(`/api/users/${ctx.alice.user._id}/follow`).set("Authorization", ctx.bob.auth);
    await settle();
    const unread = async () =>
      (await api().get("/api/notifications/unread-count").set("Authorization", ctx.alice.auth)).body.data.count;
    const before = await unread();
    await api().delete(`/api/posts/${post._id}/like`).set("Authorization", ctx.bob.auth);
    await api().delete(`/api/users/${ctx.alice.user._id}/follow`).set("Authorization", ctx.bob.auth);
    t.assert.snapshot({ before, after: await unread() });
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

  test("test push needs a login, goes to the caller's own phone and saves nothing", async (t) => {
    const ctx = await setup();
    const anonymous = await api().post("/api/notifications/test");
    const noPhone = await api().post("/api/notifications/test").set("Authorization", ctx.alice.auth);
    await User.updateOne({ _id: ctx.alice.user._id }, { deviceToken: "alice-phone" });
    const sent = await api().post("/api/notifications/test").set("Authorization", ctx.alice.auth);
    t.assert.snapshot([
      ctx.L.response(anonymous),
      ctx.L.response(noPhone),
      ctx.L.response(sent),
      calls.pushes,
      await Notification.countDocuments(),
    ]);
  });

  test("a phone Firebase no longer knows is forgotten; other push errors keep it", async (t) => {
    const ctx = await setup();
    const originalSend = Messaging.prototype.send;
    const failWith = (code) => {
      Messaging.prototype.send = async () => {
        throw Object.assign(new Error("push failed"), { code });
      };
    };
    const tokenAfter = async (code) => {
      await User.updateOne({ _id: ctx.alice.user._id }, { deviceToken: "alice-phone" });
      failWith(code);
      const res = await api().post("/api/notifications/test").set("Authorization", ctx.alice.auth);
      return { status: res.status, deviceToken: (await User.findById(ctx.alice.user._id).lean()).deviceToken };
    };
    try {
      t.assert.snapshot({
        unregistered: await tokenAfter("messaging/registration-token-not-registered"),
        invalid: await tokenAfter("messaging/invalid-registration-token"),
        serverBusy: await tokenAfter("messaging/internal-error"),
      });
    } finally {
      Messaging.prototype.send = originalSend;
    }
  });

  test("routes need a login", async (t) => {
    const ctx = await setup();
    const res = await api().get("/api/notifications");
    t.assert.snapshot(ctx.L.response(res));
  });
});
