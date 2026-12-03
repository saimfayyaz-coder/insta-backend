// POST /api/posts/:postId/like, DELETE /api/posts/:postId/like, GET /api/posts/:postId/likes
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createPost, createUser, follow, like, minutesAgo, randomId } from "./helpers/factory.js";
import Post from "../src/models/Post.js";
import PostLike from "../src/models/PostLike.js";
import User from "../src/models/User.js";
import Notification from "../src/models/Notification.js";

// alice posts, bob and carol react; alice has a device so pushes are recorded
const setup = async () => {
  const L = createLabeler();
  const alice = await createUser("alice", { deviceToken: "alice-device" });
  const bob = await createUser("bob");
  const carol = await createUser("carol");
  const post = await createPost(alice.user);
  L.name(alice.user._id, "user:alice");
  L.name(bob.user._id, "user:bob");
  L.name(carol.user._id, "user:carol");
  L.name(post._id, "post");
  return { L, alice, bob, carol, post };
};

// What the like changed in the database
const likeState = async (L, post) => {
  const saved = await Post.findById(post._id).lean();
  const likes = await PostLike.find({ post: post._id }).sort({ createdAt: 1 }).lean();
  const notifications = await Notification.find().sort({ createdAt: 1 }).lean();
  return L.normalize({
    likeCount: saved.likeCount,
    likedBy: likes.map((item) => item.user.toString()),
    notifications: notifications.map(({ recipient, sender, type, title, body, data }) => ({
      recipient: recipient.toString(),
      sender: sender?.toString() ?? null,
      type,
      title,
      body,
      data,
    })),
    pushes: calls.pushes,
  });
};

describe("like post", () => {
  test("liking someone else's post saves the like, counts it and notifies the author", async (t) => {
    const { L, bob, post } = await setup();
    const res = await api().post(`/api/posts/${post._id}/like`).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
    // The notification is sent without waiting; give it a moment to land
    await new Promise((resolve) => setTimeout(resolve, 200));
    t.assert.snapshot(await likeState(L, post));
  });

  test("liking again returns the current state without a second like or notification", async (t) => {
    const { L, bob, post } = await setup();
    await api().post(`/api/posts/${post._id}/like`).set("Authorization", bob.auth);
    await new Promise((resolve) => setTimeout(resolve, 200));
    const res = await api().post(`/api/posts/${post._id}/like`).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
    await new Promise((resolve) => setTimeout(resolve, 200));
    t.assert.snapshot(await likeState(L, post));
  });

  test("like, unlike, like sends only one notification", async (t) => {
    const { L, bob, post } = await setup();
    const path = `/api/posts/${post._id}/like`;
    await api().post(path).set("Authorization", bob.auth);
    await new Promise((resolve) => setTimeout(resolve, 200));
    await api().delete(path).set("Authorization", bob.auth);
    const res = await api().post(path).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
    await new Promise((resolve) => setTimeout(resolve, 200));
    t.assert.snapshot(await likeState(L, post));
  });

  test("liking your own post does not notify you", async (t) => {
    const { L, alice, post } = await setup();
    const res = await api().post(`/api/posts/${post._id}/like`).set("Authorization", alice.auth);
    t.assert.snapshot(L.response(res));
    await new Promise((resolve) => setTimeout(resolve, 200));
    t.assert.snapshot(await likeState(L, post));
  });

  test("hidden like count: others see null, the author sees the number", async (t) => {
    const { L, alice, bob } = await setup();
    const hidden = await createPost(alice.user, { hideLikeCount: true });
    L.name(hidden._id, "post:hidden");
    const asBob = await api().post(`/api/posts/${hidden._id}/like`).set("Authorization", bob.auth);
    const asAlice = await api().post(`/api/posts/${hidden._id}/like`).set("Authorization", alice.auth);
    t.assert.snapshot([L.response(asBob), L.response(asAlice)]);
  });

  test("missing, malformed and orphaned posts are 404", async (t) => {
    const { L, alice, bob } = await setup();
    const orphan = await createPost(alice.user);
    await User.deleteOne({ _id: alice.user._id });
    const results = [];
    for (const id of [randomId(), "not-an-id", orphan._id]) {
      results.push(L.response(await api().post(`/api/posts/${id}/like`).set("Authorization", bob.auth)));
    }
    t.assert.snapshot(results);
  });

  test("too many like toggles in a minute are rate limited", async (t) => {
    const { L, bob, post } = await setup();
    const path = `/api/posts/${post._id}/like`;
    // The limit is 60 toggles per window
    for (let i = 0; i < 60; i += 1) {
      await api()[i % 2 ? "delete" : "post"](path).set("Authorization", bob.auth);
    }
    const res = await api().post(path).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
  });
});

describe("unlike post", () => {
  test("unliking removes the like and lowers the count", async (t) => {
    const { L, bob, post } = await setup();
    await like(bob.user, post);
    const res = await api().delete(`/api/posts/${post._id}/like`).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
    t.assert.snapshot(await likeState(L, post));
  });

  test("unliking a post you don't like returns the current state", async (t) => {
    const { L, bob, carol, post } = await setup();
    await like(carol.user, post);
    const res = await api().delete(`/api/posts/${post._id}/like`).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
    t.assert.snapshot(await likeState(L, post));
  });

  test("a drifted count never goes below zero", async (t) => {
    const { L, bob, post } = await setup();
    await like(bob.user, post);
    await Post.updateOne({ _id: post._id }, { likeCount: 0 });
    const res = await api().delete(`/api/posts/${post._id}/like`).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
    t.assert.snapshot(await likeState(L, post));
  });

  test("missing post is 404", async (t) => {
    const { L, bob } = await setup();
    const res = await api().delete(`/api/posts/${randomId()}/like`).set("Authorization", bob.auth);
    t.assert.snapshot(L.response(res));
  });
});

describe("post likers", () => {
  // Four likers, oldest to newest: bob, carol, dave, erin; alice follows carol and erin
  const setupLikers = async () => {
    const ctx = await setup();
    const dave = await createUser("dave");
    const erin = await createUser("erin", { avatar: { url: "https://cdn.test/erin.webp", publicId: "erin" } });
    ctx.L.name(dave.user._id, "user:dave");
    ctx.L.name(erin.user._id, "user:erin");
    const likers = [ctx.bob.user, ctx.carol.user, dave.user, erin.user];
    for (const [index, user] of likers.entries()) {
      await PostLike.create({ post: ctx.post._id, user: user._id, createdAt: minutesAgo(10 - index) });
    }
    await Post.updateOne({ _id: ctx.post._id }, { likeCount: likers.length });
    await follow(ctx.alice.user, ctx.carol.user);
    await follow(ctx.alice.user, erin.user);
    return { ...ctx, dave, erin };
  };

  test("lists likers newest first with the viewer's follow state", async (t) => {
    const { L, alice, post } = await setupLikers();
    const res = await api().get(`/api/posts/${post._id}/likes`).set("Authorization", alice.auth);
    t.assert.snapshot(L.response(res));
  });

  test("pages through likers with limit and cursor", async (t) => {
    const { L, alice, post } = await setupLikers();
    const first = await api().get(`/api/posts/${post._id}/likes?limit=3`).set("Authorization", alice.auth);
    const second = await api()
      .get(`/api/posts/${post._id}/likes?limit=3&cursor=${first.body.data.nextCursor}`)
      .set("Authorization", alice.auth);
    t.assert.snapshot([L.response(first), L.response(second)]);
  });

  test("out-of-range limits are clamped", async (t) => {
    const { L, alice, post } = await setupLikers();
    const results = [];
    for (const limit of ["0", "-5", "abc", "999", "1"]) {
      const res = await api().get(`/api/posts/${post._id}/likes?limit=${limit}`).set("Authorization", alice.auth);
      results.push({ limit, count: res.body.data.users.length, hasMore: res.body.data.nextCursor !== null });
    }
    t.assert.snapshot(L.normalize(results));
  });

  test("likes from deleted accounts are skipped", async (t) => {
    const { L, alice, dave, post } = await setupLikers();
    await User.deleteOne({ _id: dave.user._id });
    const res = await api().get(`/api/posts/${post._id}/likes`).set("Authorization", alice.auth);
    t.assert.snapshot(L.response(res));
  });

  test("an invalid cursor is 400 and a missing post is 404", async (t) => {
    const { L, alice, post } = await setupLikers();
    const badCursor = await api().get(`/api/posts/${post._id}/likes?cursor=garbage`).set("Authorization", alice.auth);
    const missing = await api().get(`/api/posts/${randomId()}/likes`).set("Authorization", alice.auth);
    t.assert.snapshot([L.response(badCursor), L.response(missing)]);
  });
});

describe("auth on like routes", () => {
  test("no token, a bad token and a deleted user are 401", async (t) => {
    const { L, bob, post } = await setup();
    const path = `/api/posts/${post._id}/like`;
    const none = await api().post(path);
    const bad = await api().post(path).set("Authorization", "Bearer nope");
    await User.deleteOne({ _id: bob.user._id });
    const gone = await api().post(path).set("Authorization", bob.auth);
    t.assert.snapshot([L.response(none), L.response(bad), L.response(gone)]);
  });
});
