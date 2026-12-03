// /api/users: own profile, public profile, search, edit profile, avatar, links
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createUser, follow, imageFile } from "./helpers/factory.js";
import User from "../src/models/User.js";

const setup = async () => {
  const L = createLabeler();
  const alice = await createUser("alice", { bio: "hi there", website: "https://alice.dev" });
  const bob = await createUser("bob");
  L.name(alice.user._id, "user:alice");
  L.name(bob.user._id, "user:bob");
  return { L, alice, bob };
};

describe("profiles", () => {
  test("own profile, someone's public profile, your own public profile, missing user", async (t) => {
    const ctx = await setup();
    await follow(ctx.alice.user, ctx.bob.user);
    const results = [
      await api().get("/api/users/profile").set("Authorization", ctx.alice.auth),
      await api().get("/api/users/%20BOB%20").set("Authorization", ctx.alice.auth),
      await api().get("/api/users/alice").set("Authorization", ctx.bob.auth),
      await api().get("/api/users/alice").set("Authorization", ctx.alice.auth),
      await api().get("/api/users/nobody").set("Authorization", ctx.alice.auth),
    ];
    t.assert.snapshot(results.map(ctx.L.response));
  });
});

describe("search", () => {
  test("username prefix or name match, most followed first, never yourself", async (t) => {
    const ctx = await setup();
    const sam = await createUser("sam_one", { name: "Sam" });
    const samTwo = await createUser("sam_two", { name: "Samuel" });
    const named = await createUser("zed", { name: "Big Sam" });
    await createUser("samantha_self_test");
    ctx.L.name(sam.user._id, "user:sam_one");
    ctx.L.name(samTwo.user._id, "user:sam_two");
    ctx.L.name(named.user._id, "user:zed");
    await follow(ctx.alice.user, samTwo.user);
    await follow(ctx.bob.user, samTwo.user);
    const results = {};
    for (const [name, query] of Object.entries({
      none: "",
      blank: "?q=%20%20",
      sam: "?q=SAM",
      regexChars: "?q=.*",
      self: "?q=alice",
    })) {
      results[name] = ctx.L.response(await api().get(`/api/users/search${query}`).set("Authorization", ctx.alice.auth));
    }
    t.assert.snapshot(results);
  });
});

describe("update profile", () => {
  test("updates fields with PATCH and PUT", async (t) => {
    const ctx = await setup();
    const patch = await api()
      .patch("/api/users/profile")
      .set("Authorization", ctx.alice.auth)
      .send({ name: "  Alice A  ", username: " Alice.New ", bio: "new bio", website: "  site.dev  ", gender: "female" });
    const put = await api()
      .put("/api/users/profile")
      .set("Authorization", ctx.alice.auth)
      .send({ website: 5, username: "alice.new" });
    t.assert.snapshot([ctx.L.response(patch), ctx.L.response(put)]);
  });

  test("every validation rule; nothing is saved when one fails", async (t) => {
    const ctx = await setup();
    const results = {};
    for (const [name, body] of Object.entries({
      longName: { name: "x".repeat(51), bio: "saved?" },
      nameNotString: { name: 5 },
      blankUsername: { username: "  " },
      shortUsername: { username: "ab" },
      badUsername: { username: "bad name" },
      takenUsername: { username: "BOB" },
      longBio: { bio: "x".repeat(151) },
      badGender: { gender: "robot" },
      many: { name: "x".repeat(51), username: "ab", bio: "x".repeat(151), gender: "robot" },
    })) {
      results[name] = ctx.L.response(
        await api().patch("/api/users/profile").set("Authorization", ctx.alice.auth).send(body),
      );
    }
    results.saved = ctx.L.normalize((await api().get("/api/users/profile").set("Authorization", ctx.alice.auth)).body);
    t.assert.snapshot(results);
  });
});

describe("avatar", () => {
  test("upload, replace and remove; the old image is deleted from storage", async (t) => {
    const ctx = await setup();
    const image = await imageFile(800, 600, "jpeg");
    const first = await api()
      .post("/api/users/profile/avatar")
      .set("Authorization", ctx.alice.auth)
      .attach("avatar", image, { filename: "a.jpg", contentType: "image/jpeg" });
    const second = await api()
      .post("/api/users/profile/avatar")
      .set("Authorization", ctx.alice.auth)
      .attach("avatar", image, { filename: "b.jpg", contentType: "image/jpeg" });
    const removed = await api().delete("/api/users/profile/avatar").set("Authorization", ctx.alice.auth);
    t.assert.snapshot([
      ...[first, second, removed].map(ctx.L.response),
      { uploads: calls.uploads, deletes: calls.deletes },
    ]);
  });

  test("no file is 400; a wrong file type is refused", async (t) => {
    const ctx = await setup();
    const noFile = await api().post("/api/users/profile/avatar").set("Authorization", ctx.alice.auth);
    const wrongType = await api()
      .post("/api/users/profile/avatar")
      .set("Authorization", ctx.alice.auth)
      .attach("avatar", Buffer.from("hello"), { filename: "a.txt", contentType: "text/plain" });
    // Multer's error reaches Express's default handler (HTML), so only the status is compared
    t.assert.snapshot([ctx.L.response(noFile), { status: wrongType.status }]);
  });
});

describe("links", () => {
  test("add, edit and delete links", async (t) => {
    const ctx = await setup();
    const add = await api()
      .post("/api/users/profile/links")
      .set("Authorization", ctx.alice.auth)
      .send({ url: "  https://a.dev  ", title: "  Site  " });
    const linkId = add.body.data.user.links[0]._id;
    const addNoTitle = await api()
      .post("/api/users/profile/links")
      .set("Authorization", ctx.alice.auth)
      .send({ url: "https://b.dev", title: 5 });
    const edit = await api()
      .patch(`/api/users/profile/links/${linkId}`)
      .set("Authorization", ctx.alice.auth)
      .send({ url: " https://changed.dev ", title: 7 });
    const remove = await api().delete(`/api/users/profile/links/${linkId}`).set("Authorization", ctx.alice.auth);
    t.assert.snapshot([add, addNoTitle, edit, remove].map(ctx.L.response));
  });

  test("link errors and the five-link limit", async (t) => {
    const ctx = await setup();
    const results = {};
    results.noUrl = await api().post("/api/users/profile/links").set("Authorization", ctx.alice.auth).send({});
    results.blankUrl = await api()
      .post("/api/users/profile/links")
      .set("Authorization", ctx.alice.auth)
      .send({ url: "  " });
    for (let i = 0; i < 5; i += 1) {
      await api().post("/api/users/profile/links").set("Authorization", ctx.alice.auth).send({ url: `https://${i}.dev` });
    }
    results.sixth = await api()
      .post("/api/users/profile/links")
      .set("Authorization", ctx.alice.auth)
      .send({ url: "https://six.dev" });
    const user = await User.findById(ctx.alice.user._id);
    const linkId = user.links[0]._id;
    results.editEmpty = await api()
      .patch(`/api/users/profile/links/${linkId}`)
      .set("Authorization", ctx.alice.auth)
      .send({ url: " " });
    results.editMissing = await api()
      .patch("/api/users/profile/links/64b000000000000000000000")
      .set("Authorization", ctx.alice.auth)
      .send({ title: "x" });
    results.deleteMissing = await api()
      .delete("/api/users/profile/links/64b000000000000000000000")
      .set("Authorization", ctx.alice.auth);
    t.assert.snapshot(Object.fromEntries(Object.entries(results).map(([key, res]) => [key, ctx.L.response(res)])));
  });
});
