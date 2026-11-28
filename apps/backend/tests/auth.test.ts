import request from "supertest";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { prisma } from "../src/database/prisma.js";
import { resetAndSeedTestBase } from "./helpers/testSetup.js";

const app = createApp();

describe("Authentication, Token Rotation, Revocation & CSRF", () => {
  beforeEach(async () => {
    await resetAndSeedTestBase();
  });

  afterAll(async () => {
    await prisma.$disconnect();
  });

  it("registers a new learner, prevents duplicate email, and validates login/logout", async () => {
    const reg = await request(app).post("/api/v1/auth/register").send({
      email: "new.learner@test.local",
      password: "Password123",
      fullName: "New Learner"
    });
    expect(reg.status).toBe(201);
    expect(reg.body.data.user.roles).toEqual(["LEARNER"]);
    expect(reg.body.data.accessToken).toBeTruthy();
    expect(reg.body.data.refreshToken).toBeTruthy();

    const dup = await request(app).post("/api/v1/auth/register").send({
      email: "new.learner@test.local",
      password: "Password123",
      fullName: "Dup"
    });
    expect(dup.status).toBe(409);

    const badLogin = await request(app).post("/api/v1/auth/login").send({
      email: "new.learner@test.local",
      password: "WrongPassword1"
    });
    expect(badLogin.status).toBe(401);

    const me = await request(app)
      .get("/api/v1/users/me")
      .set("Authorization", `Bearer ${reg.body.data.accessToken}`);
    expect(me.status).toBe(200);
    expect(me.body.data.email).toBe("new.learner@test.local");

    const logout = await request(app)
      .post("/api/v1/auth/logout")
      .set("Authorization", `Bearer ${reg.body.data.accessToken}`);
    expect(logout.status).toBe(200);

    const meAfterLogout = await request(app)
      .get("/api/v1/users/me")
      .set("Authorization", `Bearer ${reg.body.data.accessToken}`);
    expect(meAfterLogout.status).toBe(401);
  });

  it("rotates refresh tokens and revokes entire token family upon replay detection", async () => {
    const login = await request(app).post("/api/v1/auth/login").send({
      email: "learner@test.local",
      password: "TestPass@123"
    });
    expect(login.status).toBe(200);
    const refresh1 = login.body.data.refreshToken as string;

    const rotated = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: refresh1 });
    expect(rotated.status).toBe(200);
    const refresh2 = rotated.body.data.refreshToken as string;
    const access2 = rotated.body.data.accessToken as string;
    expect(refresh2).not.toBe(refresh1);

    // Replay old refresh1 -> triggers family revocation!
    const replay = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: refresh1 });
    expect(replay.status).toBe(401);
    expect(replay.body.error.code).toBe("REFRESH_TOKEN_REUSE_DETECTED");

    // Subsequent refresh with refresh2 and access2 must also be rejected!
    const afterRevokeRefresh = await request(app)
      .post("/api/v1/auth/refresh")
      .send({ refreshToken: refresh2 });
    expect(afterRevokeRefresh.status).toBe(401);

    const afterRevokeMe = await request(app)
      .get("/api/v1/users/me")
      .set("Authorization", `Bearer ${access2}`);
    expect(afterRevokeMe.status).toBe(401);
  });

  it("enforces CSRF double-submit header on cookie-authenticated mutations", async () => {
    const agent = request.agent(app);
    const login = await agent.post("/api/v1/auth/login").send({
      email: "learner@test.local",
      password: "TestPass@123"
    });
    expect(login.status).toBe(200);
    const csrfToken = login.body.data.csrfToken as string;

    const noCsrf = await agent.patch("/api/v1/users/me").send({ fullName: "Updated Name" });
    expect(noCsrf.status).toBe(403);
    expect(noCsrf.body.error.code).toBe("CSRF_INVALID");

    const withCsrf = await agent
      .patch("/api/v1/users/me")
      .set("X-CSRF-Token", csrfToken)
      .send({ fullName: "Updated Name" });
    expect(withCsrf.status).toBe(200);
    expect(withCsrf.body.data.fullName).toBe("Updated Name");
  });

  it("supports forgot-password and single-use reset-password invalidating active sessions", async () => {
    const login = await request(app).post("/api/v1/auth/login").send({
      email: "learner@test.local",
      password: "TestPass@123"
    });
    const oldAccess = login.body.data.accessToken as string;

    const forgot = await request(app)
      .post("/api/v1/auth/forgot-password")
      .send({ email: "learner@test.local" });
    expect(forgot.status).toBe(200);
    const resetToken = forgot.body.data.devResetToken as string;
    expect(resetToken).toBeTruthy();

    const reset = await request(app).post("/api/v1/auth/reset-password").send({
      token: resetToken,
      newPassword: "NewStrongPass@2026"
    });
    expect(reset.status).toBe(200);

    // Old session revoked
    const meOld = await request(app)
      .get("/api/v1/users/me")
      .set("Authorization", `Bearer ${oldAccess}`);
    expect(meOld.status).toBe(401);

    // New password works
    const newLogin = await request(app).post("/api/v1/auth/login").send({
      email: "learner@test.local",
      password: "NewStrongPass@2026"
    });
    expect(newLogin.status).toBe(200);
  });
});
