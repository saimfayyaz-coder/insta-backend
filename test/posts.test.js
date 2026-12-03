// POST /api/posts, GET /api/posts/feed, GET /api/posts/:postId, DELETE /api/posts/:postId,
// GET /api/users/:userId/posts
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import {
  comment,
  createPendingMedia,
  createPost,
  createUser,
  follow,
  like,
  minutesAgo,
  randomId,
} from "./helpers/factory.js";
import Post from "../src/models/Post.js";
import Media from "../src/models/Media.js";
import User from "../src/models/User.js";
import PostLike from "../src/models/PostLike.js";
import Comment from "../src/models/Comment.js";
import Notification from "../src/models/Notification.js";

const setup = async () => {
  const L = createLabeler();
  const alice = await createUser("alice");
  const bob = await createUser("bob");
  L.name(alice.user._id, "user:alice");
  L.name(bob.user._id, "user:bob");
  return { L, alice, bob };
};

describe("create post", () => {
  const createWith = async (ctx, body) =>
    api().post("/api/posts").set("Authorization", ctx.alice.auth).send(body);

  test("creates a post from pending images, attaches them and counts it", async (t) => {
    const ctx = await setup();
    const one = await createPendingMedia(ctx.alice.user);
    const two = await createPendingMedia(ctx.alice.user);
    ctx.L.name(one._id, "media:1");
    ctx.L.name(two._id, "media:2");
    const res = await createWith(ctx, {
      mediaIds: [two._id.toString(), one._id.toString()],
      aspectRatio: "1",
      caption: "  Hello #World #world @Bob and @carol  ",
      location: " Lahore ",
      altTexts: [" second first ", ""],
    });
    t.assert.snapshot(ctx.L.response(res));

    const saved = await Post.findById(res.body.data.post.id).lean();
    const media = await Media.find().sort({ _id: 1 }).lean();
    const author = await User.findById(ctx.alice.user._id).lean();
    t.assert.snapshot(
      ctx.L.normalize({
        hashtags: saved.hashtags,
        mentions: saved.mentions,
        caption: saved.caption,
        location: saved.location,
        clientRequestId: saved.clientRequestId,
        mediaStatus: media.map((item) => item.status),
        postsCount: author.postsCount,
      }),
    );
  });

  test("every validation rule", async (t) => {
    const ctx = await setup();
    const media = await createPendingMedia(ctx.alice.user);
    const id = media._id.toString();
    const cases = {
      noMedia: { aspectRatio: 1 },
      emptyMedia: { mediaIds: [], aspectRatio: 1 },
      tooManyMedia: { mediaIds: Array.from({ length: 11 }, () => randomId()), aspectRatio: 1 },
      badMediaId: { mediaIds: ["nope"], aspectRatio: 1 },
      duplicateMedia: { mediaIds: [id, id], aspectRatio: 1 },
      badAspect: { mediaIds: [id], aspectRatio: 2 },
      captionNotString: { mediaIds: [id], aspectRatio: 1, caption: 5 },
      captionTooLong: { mediaIds: [id], aspectRatio: 1, caption: "x".repeat(2201) },
      tooManyHashtags: {
        mediaIds: [id],
        aspectRatio: 1,
        caption: Array.from({ length: 31 }, (_, i) => `#t${i}`).join(" "),
      },
      tooManyMentions: {
        mediaIds: [id],
        aspectRatio: 1,
        caption: Array.from({ length: 21 }, (_, i) => `@u${i}`).join(" "),
      },
      locationTooLong: { mediaIds: [id], aspectRatio: 1, location: "x".repeat(101) },
      altTextsNotArray: { mediaIds: [id], aspectRatio: 1, altTexts: "x" },
      altTextTooLong: { mediaIds: [id], aspectRatio: 1, altTexts: ["x".repeat(301)] },
    };
    const results = {};
    for (const [name, body] of Object.entries(cases)) {
      results[name] = ctx.L.response(await createWith(ctx, body));
    }
    t.assert.snapshot(results);
  });

  test("images that are missing, someone else's, already used or a different shape", async (t) => {
    const ctx = await setup();
    const bobs = await createPendingMedia(ctx.bob.user);
    const used = await createPendingMedia(ctx.alice.user);
    await Media.updateOne({ _id: used._id }, { status: "attached" });
    const portrait = await createPendingMedia(ctx.alice.user);
    await Media.updateOne({ _id: portrait._id }, { aspectRatio: 0.8 });
    const results = [];
    for (const mediaId of [randomId(), bobs._id, used._id, portrait._id]) {
      results.push(ctx.L.response(await createWith(ctx, { mediaIds: [mediaId.toString()], aspectRatio: 1 })));
    }
    t.assert.snapshot(results);
  });

  test("a retried create with the same clientRequestId returns the first post", async (t) => {
    const ctx = await setup();
    const first = await createPendingMedia(ctx.alice.user);
    const second = await createPendingMedia(ctx.alice.user);
    const created = await createWith(ctx, {
      mediaIds: [first._id.toString()],
      aspectRatio: 1,
      clientRequestId: "req-1",
    });
    await like(ctx.alice.user, { _id: created.body.data.post.id });
    const retried = await createWith(ctx, {
      mediaIds: [second._id.toString()],
      aspectRatio: 1,
      clientRequestId: "req-1",
    });
    t.assert.snapshot([ctx.L.response(created), ctx.L.response(retried)]);
    t.assert.snapshot({ posts: await Post.countDocuments(), postsCount: (await User.findById(ctx.alice.user._id)).postsCount });
  });

  test("more than 25 posts in an hour is rate limited", async (t) => {
    const ctx = await setup();
    for (let i = 0; i < 25; i += 1) {
      await createPost(ctx.alice.user, { createdAt: new Date() });
    }
    const media = await createPendingMedia(ctx.alice.user);
    const res = await createWith(ctx, { mediaIds: [media._id.toString()], aspectRatio: 1 });
    t.assert.snapshot(ctx.L.response(res));
  });
});

describe("feed", () => {
  // alice follows bob; carol is a stranger. Posts newest first: bob2, alice1, carol1, bob1
  const setupFeed = async () => {
    const ctx = await setup();
    const carol = await createUser("carol");
    ctx.L.name(carol.user._id, "user:carol");
    await follow(ctx.alice.user, ctx.bob.user);
    const bob1 = await createPost(ctx.bob.user, { createdAt: minutesAgo(40), caption: "bob 1" });
    const carol1 = await createPost(carol.user, { createdAt: minutesAgo(30), caption: "carol 1" });
    const alice1 = await createPost(ctx.alice.user, { createdAt: minutesAgo(20), caption: "alice 1" });
    const bob2 = await createPost(ctx.bob.user, {
      createdAt: minutesAgo(10),
      caption: "bob 2",
      hideLikeCount: true,
      commentsDisabled: true,
    });
    for (const [post, name] of [[bob1, "bob1"], [carol1, "carol1"], [alice1, "alice1"], [bob2, "bob2"]]) {
      ctx.L.name(post._id, `post:${name}`);
    }
    await like(ctx.alice.user, bob1);
    await like(ctx.bob.user, bob2);
    return { ...ctx, carol, bob1, bob2, alice1, carol1 };
  };

  test("own and followed users' posts, newest first, with like state", async (t) => {
    const ctx = await setupFeed();
    const res = await api().get("/api/posts/feed").set("Authorization", ctx.alice.auth);
    t.assert.snapshot(ctx.L.response(res));
  });

  test("pages with limit and cursor; a bad cursor is 400", async (t) => {
    const ctx = await setupFeed();
    const first = await api().get("/api/posts/feed?limit=2").set("Authorization", ctx.alice.auth);
    const second = await api()
      .get(`/api/posts/feed?limit=2&cursor=${first.body.data.nextCursor}`)
      .set("Authorization", ctx.alice.auth);
    const bad = await api().get("/api/posts/feed?cursor=bad").set("Authorization", ctx.alice.auth);
    t.assert.snapshot([ctx.L.response(first), ctx.L.response(second), ctx.L.response(bad)]);
  });

  test("posts of deleted accounts are skipped; an empty feed is fine", async (t) => {
    const ctx = await setupFeed();
    await User.deleteOne({ _id: ctx.bob.user._id });
    const res = await api().get("/api/posts/feed").set("Authorization", ctx.alice.auth);
    const loner = await createUser("loner");
    const empty = await api().get("/api/posts/feed").set("Authorization", loner.auth);
    t.assert.snapshot([ctx.L.response(res), ctx.L.response(empty)]);
  });
});

describe("user posts", () => {
  test("a user's posts newest first, paged, with like state", async (t) => {
    const ctx = await setup();
    const posts = [];
    for (let i = 0; i < 3; i += 1) {
      const post = await createPost(ctx.bob.user, { createdAt: minutesAgo(30 - i), caption: `bob ${i}` });
      ctx.L.name(post._id, `post:bob${i}`);
      posts.push(post);
    }
    await like(ctx.alice.user, posts[1]);
    const all = await api().get(`/api/users/${ctx.bob.user._id}/posts`).set("Authorization", ctx.alice.auth);
    const first = await api().get(`/api/users/${ctx.bob.user._id}/posts?limit=2`).set("Authorization", ctx.alice.auth);
    const second = await api()
      .get(`/api/users/${ctx.bob.user._id}/posts?limit=2&cursor=${first.body.data.nextCursor}`)
      .set("Authorization", ctx.alice.auth);
    t.assert.snapshot([ctx.L.response(all), ctx.L.response(first), ctx.L.response(second)]);
  });

  test("bad id, missing user and bad cursor", async (t) => {
    const ctx = await setup();
    const results = [];
    for (const path of [
      "/api/users/nope/posts",
      `/api/users/${randomId()}/posts`,
      `/api/users/${ctx.bob.user._id}/posts?cursor=bad`,
    ]) {
      results.push(ctx.L.response(await api().get(path).set("Authorization", ctx.alice.auth)));
    }
    t.assert.snapshot(results);
  });
});

describe("get post", () => {
  test("one post with like state; hidden counts only for the author", async (t) => {
    const ctx = await setup();
    const post = await createPost(ctx.bob.user, { hideLikeCount: true });
    ctx.L.name(post._id, "post");
    await like(ctx.alice.user, post);
    const asAlice = await api().get(`/api/posts/${post._id}`).set("Authorization", ctx.alice.auth);
    const asBob = await api().get(`/api/posts/${post._id}`).set("Authorization", ctx.bob.auth);
    t.assert.snapshot([ctx.L.response(asAlice), ctx.L.response(asBob)]);
  });

  test("bad id, missing post and deleted author are 404", async (t) => {
    const ctx = await setup();
    const orphan = await createPost(ctx.bob.user);
    await User.deleteOne({ _id: ctx.bob.user._id });
    const results = [];
    for (const id of ["nope", randomId(), orphan._id]) {
      results.push(ctx.L.response(await api().get(`/api/posts/${id}`).set("Authorization", ctx.alice.auth)));
    }
    t.assert.snapshot(results);
  });
});

describe("delete post", () => {
  test("removes the post and everything attached to it", async (t) => {
    const ctx = await setup();
    const post = await createPost(ctx.alice.user);
    const other = await createPost(ctx.alice.user);
    ctx.L.name(post._id, "post");
    await like(ctx.bob.user, post);
    await like(ctx.bob.user, other);
    await comment(ctx.bob.user, post, "nice");
    await comment(ctx.bob.user, other, "also nice");
    await Notification.create([
      { recipient: ctx.alice.user._id, sender: ctx.bob.user._id, type: "post_like", title: "t", body: "b", data: { postId: post._id.toString() } },
      { recipient: ctx.alice.user._id, sender: ctx.bob.user._id, type: "post_comment", title: "t", body: "b", data: { postId: post._id.toString() } },
      { recipient: ctx.alice.user._id, sender: ctx.bob.user._id, type: "post_like", title: "t", body: "b", data: { postId: other._id.toString() } },
    ]);

    const res = await api().delete(`/api/posts/${post._id}`).set("Authorization", ctx.alice.auth);
    t.assert.snapshot(ctx.L.response(res));
    t.assert.snapshot(
      ctx.L.normalize({
        posts: await Post.countDocuments(),
        media: await Media.countDocuments(),
        likes: await PostLike.countDocuments(),
        comments: await Comment.countDocuments(),
        notifications: (await Notification.find().lean()).map((item) => item.data.postId),
        postsCount: (await User.findById(ctx.alice.user._id)).postsCount,
        cloudinaryDeletes: calls.deletes,
      }),
    );
  });

  test("someone else's post is 403; bad id and missing post are 404", async (t) => {
    const ctx = await setup();
    const post = await createPost(ctx.alice.user);
    const results = [];
    results.push(ctx.L.response(await api().delete(`/api/posts/${post._id}`).set("Authorization", ctx.bob.auth)));
    for (const id of ["nope", randomId()]) {
      results.push(ctx.L.response(await api().delete(`/api/posts/${id}`).set("Authorization", ctx.alice.auth)));
    }
    t.assert.snapshot(results);
    t.assert.snapshot({ posts: await Post.countDocuments() });
  });
});
