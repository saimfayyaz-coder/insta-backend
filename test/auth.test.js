// Every /api/auth route: signup and OTP, login, tokens, device token, forgot and reset password
import { describe, test } from "node:test";
import jwt from "jsonwebtoken";

import { api } from "./setup/harness.js";
import { createLabeler } from "./helpers/snapshot.js";
import { TEST_PASSWORD, createUser } from "./helpers/factory.js";
import User from "../src/models/User.js";

// The OTP is only emailed; tests read it from the database like the email would show it
const otpFor = async (email) => (await User.findOne({ email }).lean()).otp.code;

const userState = async (L, email) => {
  const user = await User.findOne({ email }).select("+password +refreshToken").lean();
  if (!user) return null;
  return L.normalize({
    username: user.username,
    name: user.name,
    isVerified: user.isVerified,
    hasPassword: Boolean(user.password),
    otpPending: Boolean(user.otp?.code),
    hasRefreshToken: Boolean(user.refreshToken),
    deviceToken: user.deviceToken,
  });
};

describe("check username", () => {
  test("every answer", async (t) => {
    const L = createLabeler();
    await createUser("taken_name");
    const results = {};
    for (const [name, query] of Object.entries({
      missing: "",
      blank: "?username=%20%20",
      short: "?username=ab",
      long: `?username=${"a".repeat(31)}`,
      badChars: "?username=bad-name!",
      taken: "?username=Taken_Name",
      free: "?username=%20Fresh.Name%20",
    })) {
      results[name] = L.response(await api().get(`/api/auth/check-username${query}`));
    }
    t.assert.snapshot(results);
  });
});

describe("signup and verify", () => {
  test("signup, verify with the emailed code, then log in", async (t) => {
    const L = createLabeler();
    const signup = await api()
      .post("/api/auth/signup")
      .send({ username: " New.User ", email: "New@Test.dev", password: "secret1", name: " New Person " });
    const afterSignup = await userState(L, "new@test.dev");
    const code = await otpFor("new@test.dev");
    const wrong = await api().post("/api/auth/verify-otp").send({ email: "new@test.dev", otp: "000000" });
    const verify = await api().post("/api/auth/verify-otp").send({ email: "NEW@test.dev", otp: ` ${code} ` });
    const afterVerify = await userState(L, "new@test.dev");
    const login = await api().post("/api/auth/login").send({ identifier: "new.user", password: "secret1" });
    t.assert.snapshot([
      L.response(signup),
      afterSignup,
      L.response(wrong),
      L.response(verify),
      afterVerify,
      L.response(login),
    ]);
  });

  test("signup validation", async (t) => {
    const L = createLabeler();
    const results = {};
    for (const [name, body] of Object.entries({
      empty: {},
      shortUsername: { username: "ab", email: "a@b.co", password: "secret1" },
      badUsername: { username: "bad name", email: "nope", password: "123" },
      blankEmail: { username: "okname", email: "  ", password: "secret1" },
      spacedEmail: { username: "okname", email: " a@b.co ", password: "secret1" },
    })) {
      results[name] = L.response(await api().post("/api/auth/signup").send(body));
    }
    t.assert.snapshot(results);
  });

  test("taken email and username; an unfinished signup can be retried", async (t) => {
    const L = createLabeler();
    await createUser("verified");
    const takenEmail = await api()
      .post("/api/auth/signup")
      .send({ username: "someone", email: "verified@test.dev", password: "secret1" });
    const takenUsername = await api()
      .post("/api/auth/signup")
      .send({ username: "verified", email: "other@test.dev", password: "secret1" });
    const draft = await api()
      .post("/api/auth/signup")
      .send({ username: "draft_one", email: "draft@test.dev", password: "secret1" });
    const retry = await api()
      .post("/api/auth/signup")
      .send({ username: "draft_two", email: "draft@test.dev", password: "secret2", name: "Renamed" });
    t.assert.snapshot([
      L.response(takenEmail),
      L.response(takenUsername),
      L.response(draft),
      L.response(retry),
      await userState(L, "draft@test.dev"),
      await User.countDocuments(),
    ]);
  });

  test("verify-otp errors", async (t) => {
    const L = createLabeler();
    await createUser("nootp");
    await createUser("expired", {
      isVerified: false,
      otp: { code: "123456", expiresAt: new Date(Date.now() - 1000) },
    });
    const results = {};
    for (const [name, body] of Object.entries({
      missing: { email: "noone@test.dev" },
      unknown: { email: "noone@test.dev", otp: "123456" },
      noPending: { email: "nootp@test.dev", otp: "123456" },
      expired: { email: "expired@test.dev", otp: "123456" },
    })) {
      results[name] = L.response(await api().post("/api/auth/verify-otp").send(body));
    }
    t.assert.snapshot(results);
  });

  test("resend-otp", async (t) => {
    const L = createLabeler();
    await createUser("verified");
    await createUser("pending", { isVerified: false });
    const results = {};
    for (const [name, body] of Object.entries({
      missing: {},
      unknown: { email: "noone@test.dev" },
      alreadyVerified: { email: "verified@test.dev" },
      forReset: { email: "verified@test.dev", purpose: "forgot_password" },
      pending: { email: " Pending@test.dev " },
    })) {
      results[name] = L.response(await api().post("/api/auth/resend-otp").send(body));
    }
    results.pendingState = await userState(L, "pending@test.dev");
    t.assert.snapshot(results);
  });
});

describe("login and tokens", () => {
  test("login by username or email, and every failure", async (t) => {
    const L = createLabeler();
    const { user } = await createUser("alice");
    L.name(user._id, "user:alice");
    await createUser("unverified", { isVerified: false });
    const results = {};
    for (const [name, body] of Object.entries({
      empty: {},
      byUsername: { identifier: " ALICE ", password: TEST_PASSWORD },
      byEmail: { email: "alice@test.dev", password: TEST_PASSWORD },
      unknown: { identifier: "nobody", password: TEST_PASSWORD },
      wrongPassword: { identifier: "alice", password: "wrong" },
      unverified: { identifier: "unverified", password: TEST_PASSWORD },
    })) {
      results[name] = L.response(await api().post("/api/auth/login").send(body));
    }
    results.unverifiedState = await userState(L, "unverified@test.dev");
    t.assert.snapshot(results);
  });

  test("refresh works until logout", async (t) => {
    const L = createLabeler();
    await createUser("alice");
    const login = await api().post("/api/auth/login").send({ identifier: "alice", password: TEST_PASSWORD });
    const { refreshToken } = login.body.data;
    const refreshed = await api().post("/api/auth/refresh-token").send({ refreshToken });
    const logout = await api().post("/api/auth/logout").send({ refreshToken });
    const afterLogout = await api().post("/api/auth/refresh-token").send({ refreshToken });
    t.assert.snapshot([refreshed, logout, afterLogout].map(L.response));
  });

  test("refresh and logout with missing or bad tokens", async (t) => {
    const L = createLabeler();
    const results = {
      refreshMissing: L.response(await api().post("/api/auth/refresh-token").send({})),
      refreshGarbage: L.response(await api().post("/api/auth/refresh-token").send({ refreshToken: "garbage" })),
      logoutEmpty: L.response(await api().post("/api/auth/logout").send({})),
      logoutGarbage: L.response(await api().post("/api/auth/logout").send({ refreshToken: "garbage" })),
    };
    t.assert.snapshot(results);
  });

  test("current user and device token", async (t) => {
    const L = createLabeler();
    const alice = await createUser("alice");
    L.name(alice.user._id, "user:alice");
    const me = await api().get("/api/auth/me").set("Authorization", alice.auth);
    const noToken = await api().post("/api/auth/me/device-token").set("Authorization", alice.auth).send({});
    const saved = await api()
      .post("/api/auth/me/device-token")
      .set("Authorization", alice.auth)
      .send({ token: "device-123" });
    const anonymous = await api().get("/api/auth/me");
    t.assert.snapshot([
      L.response(me),
      L.response(noToken),
      L.response(saved),
      await userState(L, "alice@test.dev"),
      L.response(anonymous),
    ]);
  });

  test("a non-text device token is refused", async (t) => {
    const L = createLabeler();
    const alice = await createUser("alice");
    const results = [];
    for (const token of [123, "   ", { id: "x" }]) {
      results.push(L.response(await api().post("/api/auth/me/device-token").set("Authorization", alice.auth).send({ token })));
    }
    t.assert.snapshot(results);
  });

  test("a phone moves to the account that registers it last, and logout releases it", async (t) => {
    const L = createLabeler();
    await createUser("alice");
    const bob = await createUser("bob");
    const login = await api().post("/api/auth/login").send({ identifier: "alice", password: TEST_PASSWORD });
    const { accessToken, refreshToken } = login.body.data;
    await api().post("/api/auth/me/device-token").set("Authorization", `Bearer ${accessToken}`).send({ token: "phone-1" });
    const aliceRegistered = await userState(L, "alice@test.dev");

    await api().post("/api/auth/me/device-token").set("Authorization", bob.auth).send({ token: "phone-1" });
    const afterBob = [await userState(L, "alice@test.dev"), await userState(L, "bob@test.dev")];

    await api().post("/api/auth/me/device-token").set("Authorization", `Bearer ${accessToken}`).send({ token: "phone-2" });
    await api().post("/api/auth/logout").send({ refreshToken });
    const afterLogout = await userState(L, "alice@test.dev");

    t.assert.snapshot({ aliceRegistered, afterBob, afterLogout });
  });
});

describe("forgot and reset password", () => {
  test("forgot, verify the code, reset, then log in with the new password", async (t) => {
    const L = createLabeler();
    const { user } = await createUser("alice");
    L.name(user._id, "user:alice");
    const forgot = await api().post("/api/auth/forgot-password").send({ identifier: "Alice" });
    const code = await otpFor("alice@test.dev");
    const verify = await api()
      .post("/api/auth/verify-otp")
      .send({ email: "alice@test.dev", otp: code, purpose: "forgot_password" });
    const reset = await api().post("/api/auth/reset-password").send({
      email: "alice@test.dev",
      resetToken: verify.body.data.resetToken,
      newPassword: "brandnew1",
    });
    const oldLogin = await api().post("/api/auth/login").send({ identifier: "alice", password: TEST_PASSWORD });
    const newLogin = await api().post("/api/auth/login").send({ identifier: "alice", password: "brandnew1" });
    t.assert.snapshot([forgot, verify, reset, oldLogin, newLogin].map(L.response));
  });

  test("forgot-password errors and lookup by email", async (t) => {
    const L = createLabeler();
    await createUser("alice");
    const results = {
      missing: L.response(await api().post("/api/auth/forgot-password").send({})),
      unknown: L.response(await api().post("/api/auth/forgot-password").send({ identifier: "nobody" })),
      byEmail: L.response(await api().post("/api/auth/forgot-password").send({ identifier: "ALICE@test.dev" })),
    };
    t.assert.snapshot(results);
  });

  test("reset-password errors", async (t) => {
    const L = createLabeler();
    const { user } = await createUser("alice");
    const secret = process.env.RESET_TOKEN_SECRET;
    const sign = (payload) => jwt.sign(payload, secret, { expiresIn: "15m" });
    const valid = sign({ userId: user._id, email: "alice@test.dev", purpose: "reset_password" });
    const results = {};
    for (const [name, body] of Object.entries({
      empty: {},
      shortPassword: { email: "a@b.co", resetToken: "x", newPassword: "123" },
      badToken: { email: "alice@test.dev", resetToken: "garbage", newPassword: "secret1" },
      wrongPurpose: {
        email: "alice@test.dev",
        resetToken: sign({ userId: user._id, email: "alice@test.dev", purpose: "other" }),
        newPassword: "secret1",
      },
      otherEmail: { email: "bob@test.dev", resetToken: valid, newPassword: "secret1" },
      deletedUser: {
        email: "ghost@test.dev",
        resetToken: sign({ userId: "64b000000000000000000000", email: "ghost@test.dev", purpose: "reset_password" }),
        newPassword: "secret1",
      },
    })) {
      results[name] = L.response(await api().post("/api/auth/reset-password").send(body));
    }
    t.assert.snapshot(results);
  });
});
