// /api/test: the test-data API the app's Detox tests use
import { describe, test } from "node:test";
import mongoose from "mongoose";

import { api } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createPost, createUser, follow, notify } from "./helpers/factory.js";
import User from "../src/models/User.js";
import Post from "../src/models/Post.js";
import Follow from "../src/models/Follow.js";
import Notification from "../src/models/Notification.js";

const TOKEN = { "x-e2e-token": "test-e2e-token" };

// The API refuses any database not named *_e2e; the test database is renamed for these tests
const asE2eDatabase = async (fn) => {
  const original = mongoose.connection.name;
  mongoose.connection.name = "instagram_e2e";
  try {
    return await fn();
  } finally {
    mongoose.connection.name = original;
  }
};

// Usernames and passwords are random, so only their shape is compared
const userShape = (L, body) =>
  L.normalize({
    ...body,
    data: body.data?.user
      ? {
          user: {
            ...body.data.user,
            username: /^e2e_run1_[a-f0-9]{6}$/.test(body.data.user.username) ? "<e2e_run1_*>" : body.data.user.username,
            email: /^e2e_run1_[a-f0-9]{6}@example\.com$/.test(body.data.user.email) ? "<e2e_run1_*@example.com>" : body.data.user.email,
            password: typeof body.data.user.password === "string" ? "<password>" : body.data.user.password,
          },
        }
      : body.data,
  });

describe("e2e test API", () => {
  test("needs the token and an *_e2e database", async (t) => {
    const L = createLabeler();
    const noToken = await api().post("/api/test/users").send({ runId: "run1" });
    const wrongToken = await api().post("/api/test/users").set({ "x-e2e-token": "nope" }).send({ runId: "run1" });
    const wrongDb = await api().post("/api/test/users").set(TOKEN).send({ runId: "run1" });
    t.assert.snapshot([noToken, wrongToken, wrongDb].map(L.response));
  });

  test("creates users, with and without a post, and logs in with the returned password", async (t) => {
    const L = createLabeler();
    await asE2eDatabase(async () => {
      const missing = await api().post("/api/test/users").set(TOKEN).send({ runId: "!!" });
      const plain = await api().post("/api/test/users").set(TOKEN).send({ runId: "Run-1" });
      const withPost = await api().post("/api/test/users").set(TOKEN).send({ runId: "run1", withPost: true });
      const login = await api()
        .post("/api/auth/login")
        .send({ identifier: plain.body.data.user.username, password: plain.body.data.user.password });
      t.assert.snapshot([
        L.response(missing),
        { status: plain.status, body: userShape(L, plain.body) },
        { status: withPost.status, body: userShape(L, withPost.body) },
        login.status,
        await Post.countDocuments(),
        (await User.findOne({ username: withPost.body.data.user.username })).postsCount,
      ]);
    });
  });

  test("deletes a run's users with their data, and stale runs", async (t) => {
    const L = createLabeler();
    await asE2eDatabase(async () => {
      const keeper = await createUser("keeper");
      const a = await createUser("e2e_run1_aaaaaa");
      const b = await createUser("e2e_run1_bbbbbb");
      await createUser("e2e_run2_cccccc");
      const old = await createUser("e2e_old_dddddd");
      await User.updateOne({ _id: old.user._id }, { createdAt: new Date(Date.now() - 25 * 3600000) });
      await createPost(a.user);
      await follow(a.user, keeper.user);
      await follow(keeper.user, b.user);
      await notify(keeper.user, a.user);
      await notify(b.user, keeper.user);
      await createPost(keeper.user);

      const deleted = await api().delete("/api/test/runs/RUN1").set(TOKEN);
      const empty = await api().delete("/api/test/runs/%21%21").set(TOKEN);
      const stale = await api().delete("/api/test/runs/stale").set(TOKEN);
      const users = (await User.find().sort({ username: 1 }).lean()).map((user) => user.username);
      t.assert.snapshot([
        ...[deleted, empty, stale].map(L.response),
        users,
        await Post.countDocuments(),
        await Follow.countDocuments(),
        await Notification.countDocuments(),
      ]);
    });
  });
});
