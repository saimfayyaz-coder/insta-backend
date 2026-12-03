// GET, POST /api/posts/:postId/comments and DELETE /api/posts/:postId/comments/:commentId
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { comment, createPost, createUser, minutesAgo, randomId, settle } from "./helpers/factory.js";
import Post from "../src/models/Post.js";
import User from "../src/models/User.js";
import Comment from "../src/models/Comment.js";
import Notification from "../src/models/Notification.js";

// alice owns the post and has a device; bob and carol comment
const setup = async (postOverrides = {}) => {
  const L = createLabeler();
  const alice = await createUser("alice", { deviceToken: "alice-device" });
  const bob = await createUser("bob");
  const carol = await createUser("carol");
  const post = await createPost(alice.user, postOverrides);
  L.name(alice.user._id, "user:alice");
  L.name(bob.user._id, "user:bob");
  L.name(carol.user._id, "user:carol");
  L.name(post._id, "post");
  return { L, alice, bob, carol, post };
};

const commentState = async (L, post) => {
  const saved = await Post.findById(post._id).lean();
  const comments = await Comment.find().sort({ createdAt: 1 }).lean();
  const notifications = await Notification.find().sort({ createdAt: 1 }).lean();
  return L.normalize({
    commentCount: saved.commentCount,
    comments: comments.map(({ author, text, mentions, clientRequestId }) => ({
      author: author.toString(),
      text,
      mentions,
      clientRequestId,
    })),
    notifications: notifications.map(({ recipient, sender, type, title, body, data }) => ({
      recipient: recipient.toString(),
      sender: sender.toString(),
      type,
      title,
      body,
      data,
    })),
    pushes: calls.pushes,
  });
};

describe("list comments", () => {
  // Oldest to newest: bob, carol, alice
  const setupList = async (postOverrides) => {
    const ctx = await setup(postOverrides);
    const c1 = await comment(ctx.bob.user, ctx.post, "first from bob", { createdAt: minutesAgo(3) });
    const c2 = await comment(ctx.carol.user, ctx.post, "then carol", { createdAt: minutesAgo(2) });
    const c3 = await comment(ctx.alice.user, ctx.post, "author reply", { createdAt: minutesAgo(1) });
    ctx.L.name(c1._id, "comment:bob");
    ctx.L.name(c2._id, "comment:carol");
    ctx.L.name(c3._id, "comment:alice");
    return ctx;
  };

  test("newest first with canDelete for commenter and post owner", async (t) => {
    const ctx = await setupList();
    const asBob = await api().get(`/api/posts/${ctx.post._id}/comments`).set("Authorization", ctx.bob.auth);
    const asAlice = await api().get(`/api/posts/${ctx.post._id}/comments`).set("Authorization", ctx.alice.auth);
    t.assert.snapshot([ctx.L.response(asBob), ctx.L.response(asAlice)]);
  });

  test("pages with limit and cursor; bad cursor is 400; missing post is 404", async (t) => {
    const ctx = await setupList();
    const path = `/api/posts/${ctx.post._id}/comments`;
    const first = await api().get(`${path}?limit=2`).set("Authorization", ctx.bob.auth);
    const second = await api()
      .get(`${path}?limit=2&cursor=${first.body.data.nextCursor}`)
      .set("Authorization", ctx.bob.auth);
    const bad = await api().get(`${path}?cursor=bad`).set("Authorization", ctx.bob.auth);
    const missing = await api().get(`/api/posts/${randomId()}/comments`).set("Authorization", ctx.bob.auth);
    t.assert.snapshot([first, second, bad, missing].map(ctx.L.response));
  });

  test("comments turned off: hidden from others, shown to the author", async (t) => {
    const ctx = await setupList({ commentsDisabled: true });
    const asBob = await api().get(`/api/posts/${ctx.post._id}/comments`).set("Authorization", ctx.bob.auth);
    const asAlice = await api().get(`/api/posts/${ctx.post._id}/comments`).set("Authorization", ctx.alice.auth);
    t.assert.snapshot([ctx.L.response(asBob), ctx.L.response(asAlice)]);
  });

  test("comments from deleted accounts are skipped", async (t) => {
    const ctx = await setupList();
    await User.deleteOne({ _id: ctx.carol.user._id });
    const res = await api().get(`/api/posts/${ctx.post._id}/comments`).set("Authorization", ctx.bob.auth);
    t.assert.snapshot(ctx.L.response(res));
  });
});

describe("add comment", () => {
  const add = (ctx, who, body, postId = ctx.post._id) =>
    api().post(`/api/posts/${postId}/comments`).set("Authorization", who.auth).send(body);

  test("adds a comment, counts it and notifies the post owner", async (t) => {
    const ctx = await setup();
    const res = await add(ctx, ctx.bob, { text: "  Great shot @Alice @carol  " });
    t.assert.snapshot(ctx.L.response(res));
    await settle();
    t.assert.snapshot(await commentState(ctx.L, ctx.post));
  });

  test("long comments are shortened in the notification", async (t) => {
    const ctx = await setup();
    await add(ctx, ctx.bob, { text: `${"word ".repeat(30)}end` });
    await settle();
    t.assert.snapshot(await commentState(ctx.L, ctx.post));
  });

  test("commenting on your own post sends no notification", async (t) => {
    const ctx = await setup();
    const res = await add(ctx, ctx.alice, { text: "my own" });
    t.assert.snapshot(ctx.L.response(res));
    await settle();
    t.assert.snapshot(await commentState(ctx.L, ctx.post));
  });

  test("a retry with the same clientRequestId returns the first comment", async (t) => {
    const ctx = await setup();
    const first = await add(ctx, ctx.bob, { text: "once", clientRequestId: " req-1 " });
    // Even after comments are turned off, the retry still gets its comment back
    await Post.updateOne({ _id: ctx.post._id }, { commentsDisabled: true });
    const retry = await add(ctx, ctx.bob, { text: "different text", clientRequestId: "req-1" });
    t.assert.snapshot([ctx.L.response(first), ctx.L.response(retry)]);
    await settle();
    t.assert.snapshot(await commentState(ctx.L, ctx.post));
  });

  test("every validation rule", async (t) => {
    const ctx = await setup();
    const cases = {
      noBody: undefined,
      noText: {},
      textNotString: { text: 5 },
      blank: { text: "   " },
      invisibleOnly: { text: "​‍⁠﻿" },
      tooLong: { text: "x".repeat(2201) },
      tooManyMentions: { text: Array.from({ length: 21 }, (_, i) => `@u${i}`).join(" ") },
    };
    const results = {};
    for (const [name, body] of Object.entries(cases)) {
      results[name] = ctx.L.response(await add(ctx, ctx.bob, body));
    }
    t.assert.snapshot(results);
  });

  test("turned-off comments are 403; missing or orphaned posts are 404", async (t) => {
    const ctx = await setup();
    const closed = await createPost(ctx.alice.user, { commentsDisabled: true });
    const orphanAuthor = await createUser("gone");
    const orphan = await createPost(orphanAuthor.user);
    await User.deleteOne({ _id: orphanAuthor.user._id });
    const results = [];
    for (const postId of [closed._id, randomId(), "nope", orphan._id]) {
      results.push(ctx.L.response(await add(ctx, ctx.bob, { text: "hi" }, postId)));
    }
    t.assert.snapshot(results);
  });

  test("more than 20 comments a minute is rate limited", async (t) => {
    const ctx = await setup();
    for (let i = 0; i < 20; i += 1) {
      await add(ctx, ctx.bob, { text: `comment ${i}` });
    }
    const res = await add(ctx, ctx.bob, { text: "one too many" });
    t.assert.snapshot(ctx.L.response(res));
  });
});

describe("delete comment", () => {
  const setupDelete = async () => {
    const ctx = await setup();
    const res = await api()
      .post(`/api/posts/${ctx.post._id}/comments`)
      .set("Authorization", ctx.bob.auth)
      .send({ text: "from bob" });
    await settle();
    const bobComment = await Comment.findById(res.body.data.comment.id);
    ctx.L.name(bobComment._id, "comment:bob");
    return { ...ctx, bobComment };
  };

  const remove = (ctx, who, commentId, postId = ctx.post._id) =>
    api().delete(`/api/posts/${postId}/comments/${commentId}`).set("Authorization", who.auth);

  test("the commenter deletes it; the count drops and the notification goes", async (t) => {
    const ctx = await setupDelete();
    const res = await remove(ctx, ctx.bob, ctx.bobComment._id);
    t.assert.snapshot(ctx.L.response(res));
    await settle();
    t.assert.snapshot(await commentState(ctx.L, ctx.post));
  });

  test("the post owner may delete anyone's comment", async (t) => {
    const ctx = await setupDelete();
    const res = await remove(ctx, ctx.alice, ctx.bobComment._id);
    t.assert.snapshot(ctx.L.response(res));
  });

  test("someone else may not; deleting twice reports the current count", async (t) => {
    const ctx = await setupDelete();
    const forbidden = await remove(ctx, ctx.carol, ctx.bobComment._id);
    const first = await remove(ctx, ctx.bob, ctx.bobComment._id);
    const again = await remove(ctx, ctx.bob, ctx.bobComment._id);
    t.assert.snapshot([forbidden, first, again].map(ctx.L.response));
  });

  test("bad comment id, missing post and a drifted count", async (t) => {
    const ctx = await setupDelete();
    const badId = await remove(ctx, ctx.bob, "nope");
    const missingPost = await remove(ctx, ctx.bob, ctx.bobComment._id, randomId());
    await Post.updateOne({ _id: ctx.post._id }, { commentCount: 0 });
    const drifted = await remove(ctx, ctx.bob, ctx.bobComment._id);
    t.assert.snapshot([badId, missingPost, drifted].map(ctx.L.response));
  });
});
