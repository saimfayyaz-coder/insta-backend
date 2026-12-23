// POST, DELETE /api/users/:userId/follow and GET /api/users/:userId/followers, /following
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createUser, follow, minutesAgo, randomId, settle } from "./helpers/factory.js";
import User from "../src/models/User.js";
import Follow from "../src/models/Follow.js";
import Notification from "../src/models/Notification.js";

const setup = async () => {
  const L = createLabeler();
  const alice = await createUser("alice");
  const bob = await createUser("bob");
  const carol = await createUser("carol");
  L.name(alice.user._id, "user:alice");
  L.name(bob.user._id, "user:bob");
  L.name(carol.user._id, "user:carol");
  return { L, alice, bob, carol };
};

const counts = async (L) => {
  const users = await User.find().sort({ username: 1 }).lean();
  const follows = await Follow.find().sort({ createdAt: 1 }).lean();
  return L.normalize({
    users: users.map(({ username, followersCount, followingCount }) => ({ username, followersCount, followingCount })),
    follows: follows.map(({ follower, following }) => `${follower} -> ${following}`),
  });
};

describe("follow and unfollow", () => {
  test("a new follower is notified once per hour, and the notification stays after an unfollow", async (t) => {
    const ctx = await setup();
    await User.updateOne({ _id: ctx.bob.user._id }, { deviceToken: "bob-phone" });
    const path = `/api/users/${ctx.bob.user._id}/follow`;

    await api().post(path).set("Authorization", ctx.alice.auth);
    await settle();
    await api().delete(path).set("Authorization", ctx.alice.auth);
    await api().post(path).set("Authorization", ctx.alice.auth);
    await settle();
    await api().post(path).set("Authorization", ctx.carol.auth);
    await settle();

    const notifications = await Notification.find().sort({ createdAt: 1 }).lean();
    t.assert.snapshot(
      ctx.L.normalize({
        pushes: calls.pushes,
        notifications: notifications.map(({ recipient, sender, type, title, body, data }) => ({
          recipient,
          sender,
          type,
          title,
          body,
          data,
        })),
      }),
    );
  });

  test("follow, follow again, unfollow, unfollow again", async (t) => {
    const ctx = await setup();
    const path = `/api/users/${ctx.bob.user._id}/follow`;
    const results = [];
    results.push(ctx.L.response(await api().post(path).set("Authorization", ctx.alice.auth)));
    results.push(await counts(ctx.L));
    results.push(ctx.L.response(await api().post(path).set("Authorization", ctx.alice.auth)));
    results.push(ctx.L.response(await api().delete(path).set("Authorization", ctx.alice.auth)));
    results.push(await counts(ctx.L));
    results.push(ctx.L.response(await api().delete(path).set("Authorization", ctx.alice.auth)));
    t.assert.snapshot(results);
  });

  test("yourself is 400; bad id and missing user are 404", async (t) => {
    const ctx = await setup();
    const results = [];
    for (const id of [ctx.alice.user._id, "nope", randomId()]) {
      results.push(ctx.L.response(await api().post(`/api/users/${id}/follow`).set("Authorization", ctx.alice.auth)));
    }
    for (const id of ["nope", randomId()]) {
      results.push(ctx.L.response(await api().delete(`/api/users/${id}/follow`).set("Authorization", ctx.alice.auth)));
    }
    t.assert.snapshot(results);
  });

  test("drifted counts never go below zero", async (t) => {
    const ctx = await setup();
    await follow(ctx.alice.user, ctx.bob.user);
    await User.updateMany({}, { followersCount: 0, followingCount: 0 });
    const res = await api().delete(`/api/users/${ctx.bob.user._id}/follow`).set("Authorization", ctx.alice.auth);
    t.assert.snapshot([ctx.L.response(res), await counts(ctx.L)]);
  });
});

describe("followers and following lists", () => {
  // bob is followed by alice, carol, dave (oldest to newest); bob follows carol and dave. alice follows carol.
  const setupLists = async () => {
    const ctx = await setup();
    const dave = await createUser("dave", { avatar: { url: "https://cdn.test/dave.webp", publicId: "dave" } });
    ctx.L.name(dave.user._id, "user:dave");
    for (const [index, user] of [ctx.alice.user, ctx.carol.user, dave.user].entries()) {
      await Follow.create({ follower: user._id, following: ctx.bob.user._id, createdAt: minutesAgo(10 - index) });
    }
    for (const [index, user] of [ctx.carol.user, dave.user].entries()) {
      await Follow.create({ follower: ctx.bob.user._id, following: user._id, createdAt: minutesAgo(5 - index) });
    }
    await follow(ctx.alice.user, ctx.carol.user);
    return { ...ctx, dave };
  };

  test("followers and following, newest first, with the viewer's follow state", async (t) => {
    const ctx = await setupLists();
    const followers = await api().get(`/api/users/${ctx.bob.user._id}/followers`).set("Authorization", ctx.alice.auth);
    const following = await api().get(`/api/users/${ctx.bob.user._id}/following`).set("Authorization", ctx.alice.auth);
    t.assert.snapshot([ctx.L.response(followers), ctx.L.response(following)]);
  });

  test("pages, skips deleted accounts, and rejects bad input", async (t) => {
    const ctx = await setupLists();
    const base = `/api/users/${ctx.bob.user._id}/followers`;
    const first = await api().get(`${base}?limit=2`).set("Authorization", ctx.alice.auth);
    const second = await api()
      .get(`${base}?limit=2&cursor=${first.body.data.nextCursor}`)
      .set("Authorization", ctx.alice.auth);
    const bad = await api().get(`${base}?cursor=bad`).set("Authorization", ctx.alice.auth);
    const badId = await api().get("/api/users/nope/following").set("Authorization", ctx.alice.auth);
    const missing = await api().get(`/api/users/${randomId()}/followers`).set("Authorization", ctx.alice.auth);
    await User.deleteOne({ _id: ctx.carol.user._id });
    const skipped = await api().get(base).set("Authorization", ctx.alice.auth);
    t.assert.snapshot([first, second, bad, badId, missing, skipped].map(ctx.L.response));
  });
});
