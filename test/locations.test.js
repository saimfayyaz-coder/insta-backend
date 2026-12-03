// /api/location: my live location, everyone's locations, saved places
import { describe, test } from "node:test";

import { api } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createUser, minutesAgo } from "./helpers/factory.js";
import User from "../src/models/User.js";
import SavedLocation from "../src/models/SavedLocation.js";

const setup = async () => {
  const L = createLabeler();
  const alice = await createUser("alice");
  const bob = await createUser("bob");
  L.name(alice.user._id, "user:alice");
  L.name(bob.user._id, "user:bob");
  return { L, alice, bob };
};

describe("my location", () => {
  test("not set, set, moved, and everyone else's", async (t) => {
    const ctx = await setup();
    const carol = await createUser("carol");
    ctx.L.name(carol.user._id, "user:carol");
    const results = [];
    results.push(await api().get("/api/location/me").set("Authorization", ctx.alice.auth));
    results.push(await api().patch("/api/location/me").set("Authorization", ctx.alice.auth).send({ latitude: 31.5, longitude: 74.3 }));
    results.push(await api().patch("/api/location/me").set("Authorization", ctx.alice.auth).send({ latitude: 33.6, longitude: 73.1 }));
    results.push(await api().get("/api/location/me").set("Authorization", ctx.alice.auth));
    await api().patch("/api/location/me").set("Authorization", ctx.bob.auth).send({ latitude: 24.8, longitude: 67 });
    await api().patch("/api/location/me").set("Authorization", carol.auth).send({ latitude: 10, longitude: 10 });
    await User.deleteOne({ _id: carol.user._id });
    results.push(await api().get("/api/location/users").set("Authorization", ctx.alice.auth));
    t.assert.snapshot(results.map(ctx.L.response));
  });

  test("missing or zero coordinates are 400; out of range is a 500", async (t) => {
    const ctx = await setup();
    const results = [];
    for (const body of [{}, { latitude: 31.5 }, { latitude: 0, longitude: 74 }, { latitude: 200, longitude: 74 }]) {
      results.push(await api().patch("/api/location/me").set("Authorization", ctx.alice.auth).send(body));
    }
    t.assert.snapshot(results.map(ctx.L.response));
  });
});

describe("saved locations", () => {
  test("save, list mine newest first, delete", async (t) => {
    const ctx = await setup();
    const home = await api()
      .post("/api/location/saved")
      .set("Authorization", ctx.alice.auth)
      .send({ name: "  Home  ", description: "  my place ", latitude: 31.5, longitude: 74.3, category: "home" });
    const poi = await api()
      .post("/api/location/saved")
      .set("Authorization", ctx.alice.auth)
      .send({ name: "Cafe", latitude: 31.6, longitude: 74.4, placeId: "place-1", isPoi: true });
    // Saved a week ago, so the friendly date says so
    await SavedLocation.updateOne({ _id: poi.body.data.location.id }, { createdAt: new Date(Date.now() - 8 * 86400000) });
    const mine = await api().get("/api/location/saved").set("Authorization", ctx.alice.auth);
    const deleted = await api().delete(`/api/location/saved/${home.body.data.location.id}`).set("Authorization", ctx.alice.auth);
    const again = await api().delete(`/api/location/saved/${home.body.data.location.id}`).set("Authorization", ctx.alice.auth);
    const after = await api().get("/api/location/saved").set("Authorization", ctx.alice.auth);
    t.assert.snapshot([home, poi, mine, deleted, again, after].map(ctx.L.response));
  });

  test("validation, someone else's place, and a malformed id", async (t) => {
    const ctx = await setup();
    const results = {};
    results.empty = await api().post("/api/location/saved").set("Authorization", ctx.alice.auth).send({});
    results.blankName = await api()
      .post("/api/location/saved")
      .set("Authorization", ctx.alice.auth)
      .send({ name: "  ", latitude: 1, longitude: 1 });
    results.badCategory = await api()
      .post("/api/location/saved")
      .set("Authorization", ctx.alice.auth)
      .send({ name: "x", latitude: 1, longitude: 1, category: "moon" });
    const bobs = await api()
      .post("/api/location/saved")
      .set("Authorization", ctx.bob.auth)
      .send({ name: "Bob's", latitude: 1, longitude: 1 });
    results.othersPlace = await api()
      .delete(`/api/location/saved/${bobs.body.data.location.id}`)
      .set("Authorization", ctx.alice.auth);
    results.malformedId = await api().delete("/api/location/saved/nope").set("Authorization", ctx.alice.auth);
    t.assert.snapshot(Object.fromEntries(Object.entries(results).map(([key, res]) => [key, ctx.L.response(res)])));
  });

  test("another user's saved places, paged", async (t) => {
    const ctx = await setup();
    for (let i = 0; i < 4; i += 1) {
      await SavedLocation.create({
        userId: ctx.bob.user._id,
        name: `place ${i}`,
        latitude: i,
        longitude: i,
        createdAt: minutesAgo(10 - i),
      });
    }
    const results = [];
    for (const query of ["", "?limit=3", "?limit=3&page=2", "?page=abc&limit=0"]) {
      results.push(
        await api().get(`/api/location/users/${ctx.bob.user._id}/saved${query}`).set("Authorization", ctx.alice.auth),
      );
    }
    results.push(await api().get("/api/location/users/nope/saved").set("Authorization", ctx.alice.auth));
    // formattedDate depends on today's date, so it is left out of the comparison
    t.assert.snapshot(
      results.map((res) => {
        const snap = ctx.L.response(res);
        snap.body.data?.locations?.forEach((item) => {
          item.formattedDate = "<relative>";
        });
        return snap;
      }),
    );
  });
});
