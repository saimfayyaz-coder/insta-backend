// Every route that reads a body, called with no body at all (no JSON, no content type).
// Express 5 leaves req.body undefined then, so this pins down how each route copes.
import { test } from "node:test";

import { api } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { createPost, createUser } from "./helpers/factory.js";

// Only status, message and code: an HTML error page has no JSON body to compare
const summary = (res) => ({ status: res.status, message: res.body?.message, code: res.body?.code });

test("routes called with no body", async (t) => {
  const L = createLabeler();
  const alice = await createUser("alice", { links: [{ url: "https://a.dev" }] });
  const post = await createPost(alice.user);
  const linkId = alice.user.links[0]._id;

  const routes = [
    ["post", "/api/auth/signup"],
    ["post", "/api/auth/verify-otp"],
    ["post", "/api/auth/resend-otp"],
    ["post", "/api/auth/forgot-password"],
    ["post", "/api/auth/reset-password"],
    ["post", "/api/auth/login"],
    ["post", "/api/auth/refresh-token"],
    ["post", "/api/auth/logout"],
    ["post", "/api/auth/me/device-token", true],
    ["post", "/api/posts", true],
    ["post", `/api/posts/${post._id}/comments`, true],
    ["patch", "/api/users/profile", true],
    ["post", "/api/users/profile/links", true],
    ["patch", `/api/users/profile/links/${linkId}`, true],
    ["patch", "/api/location/me", true],
    ["post", "/api/location/saved", true],
    ["put", "/api/todos/t1", true],
    ["post", "/api/media/images", true],
  ];

  const results = {};
  for (const [method, path, needsLogin] of routes) {
    const req = api()[method](path);
    if (needsLogin) req.set("Authorization", alice.auth);
    results[`${method.toUpperCase()} ${path.replace(/[a-f0-9]{24}/g, ":id")}`] = summary(await req);
  }
  t.assert.snapshot(L.normalize(results));
});
