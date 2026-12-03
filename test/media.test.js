// POST /api/media/images: post image upload
import { describe, test } from "node:test";

import { api, calls } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createPendingMedia, createUser, imageFile } from "./helpers/factory.js";
import Media from "../src/models/Media.js";

const setup = async () => {
  const L = createLabeler();
  const alice = await createUser("alice");
  L.name(alice.user._id, "user:alice");
  return { L, alice };
};

const upload = (ctx, file, aspectRatio, { filename = "photo.png", contentType = "image/png" } = {}) => {
  const req = api().post("/api/media/images").set("Authorization", ctx.alice.auth);
  if (aspectRatio !== undefined) req.field("aspectRatio", aspectRatio);
  return file ? req.attach("image", file, { filename, contentType }) : req;
};

describe("upload post image", () => {
  test("stores a resized image and thumbnail as pending media", async (t) => {
    const ctx = await setup();
    const square = await upload(ctx, await imageFile(1500, 1200), "1");
    const portrait = await upload(ctx, await imageFile(900, 1400, "jpeg"), "0.8", {
      filename: "p.jpg",
      contentType: "image/jpeg",
    });
    const media = await Media.find().sort({ createdAt: 1 }).lean();
    t.assert.snapshot([
      ctx.L.response(square),
      ctx.L.response(portrait),
      ctx.L.normalize(media.map(({ owner, width, height, aspectRatio, status }) => ({ owner, width, height, aspectRatio, status }))),
      [...calls.uploads].sort(),
    ]);
  });

  test("missing file, bad shape, wrong type, broken image, too large", async (t) => {
    const ctx = await setup();
    const image = await imageFile(400, 400);
    const results = {
      noFile: await upload(ctx, null, "1"),
      noAspect: await upload(ctx, image),
      badAspect: await upload(ctx, image, "2"),
      wrongType: await upload(ctx, Buffer.from("hi"), "1", { filename: "a.txt", contentType: "text/plain" }),
      broken: await upload(ctx, Buffer.from("not really a png"), "1"),
      tooLarge: await upload(ctx, Buffer.alloc(8 * 1024 * 1024 + 1), "1"),
    };
    t.assert.snapshot(Object.fromEntries(Object.entries(results).map(([key, res]) => [key, ctx.L.response(res)])));
    t.assert.snapshot({ media: await Media.countDocuments(), uploads: calls.uploads.length });
  });

  test("images left unposted for a day are cleaned up on the next upload", async (t) => {
    const ctx = await setup();
    const stale = await createPendingMedia(ctx.alice.user);
    await Media.updateOne({ _id: stale._id }, { createdAt: new Date(Date.now() - 25 * 3600000) });
    await createPendingMedia(ctx.alice.user);
    const res = await upload(ctx, await imageFile(400, 400), "1");
    t.assert.snapshot([
      res.status,
      await Media.countDocuments(),
      await Media.exists({ _id: stale._id }).then(Boolean),
      [...calls.deletes].sort(),
    ]);
  });

  test("30 unposted images is the limit", async (t) => {
    const ctx = await setup();
    for (let i = 0; i < 30; i += 1) await createPendingMedia(ctx.alice.user);
    const res = await upload(ctx, await imageFile(400, 400), "1");
    t.assert.snapshot(ctx.L.response(res));
  });
});
