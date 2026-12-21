const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const express = require("express");
const jwt = require("jsonwebtoken");
const User = require("../models/User");
const app = require("../app");
const authorizeRoles = require("../middleware/roleMiddleware");
const { errorHandler } = require("../middleware/errorMiddleware");

const originalNodeEnv = process.env.NODE_ENV;
const originalJwtSecret = process.env.JWT_SECRET;
process.env.NODE_ENV = "production";
process.env.JWT_SECRET = "test-only-jwt-secret";

let appServer;

const listen = (expressApp) =>
  new Promise((resolve, reject) => {
    const server = expressApp.listen(0, "127.0.0.1", () => resolve(server));
    server.once("error", reject);
  });

const close = (server) =>
  new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });

const request = (server, path, { method = "GET", headers = {}, body } = {}) =>
  new Promise((resolve, reject) => {
    const requestHeaders = { ...headers };
    if (body !== undefined && !requestHeaders["content-type"]) {
      requestHeaders["content-type"] = "application/json";
    }

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path,
        method,
        headers: requestHeaders,
      },
      (res) => {
        let responseBody = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          responseBody += chunk;
        });
        res.on("end", () => {
          try {
            resolve({
              status: res.statusCode,
              body: JSON.parse(responseBody),
              headers: res.headers,
            });
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    req.on("error", reject);
    if (body !== undefined) {
      req.write(typeof body === "string" ? body : JSON.stringify(body));
    }
    req.end();
  });

const withUserStubs = async (stubs, run) => {
  const originals = new Map();

  for (const [name, value] of Object.entries(stubs)) {
    originals.set(name, Object.getOwnPropertyDescriptor(User, name));
    Object.defineProperty(User, name, {
      configurable: true,
      writable: true,
      value,
    });
  }

  try {
    await run();
  } finally {
    for (const name of Object.keys(stubs)) {
      const descriptor = originals.get(name);
      if (descriptor) {
        Object.defineProperty(User, name, descriptor);
      } else {
        delete User[name];
      }
    }
  }
};

const makeUser = (overrides = {}) => ({
  _id: "507f1f77bcf86cd799439011",
  name: "Sample User",
  email: "sample@example.com",
  phone: "1234567890",
  role: "DONOR",
  createdAt: new Date("2026-01-01T00:00:00.000Z"),
  updatedAt: new Date("2026-01-01T00:00:00.000Z"),
  password: "never-return-this-hash",
  comparePassword: async (candidate) => candidate === "correct-password",
  ...overrides,
});

const validRegistration = (overrides = {}) => ({
  name: "Sample User",
  email: "sample@example.com",
  password: "correct-password",
  phone: "1234567890",
  role: "DONOR",
  ...overrides,
});

test.before(async () => {
  appServer = await listen(app);
});

test.after(async () => {
  try {
    if (appServer) {
      await close(appServer);
    }
  } finally {
    if (originalNodeEnv === undefined) {
      delete process.env.NODE_ENV;
    } else {
      process.env.NODE_ENV = originalNodeEnv;
    }
    if (originalJwtSecret === undefined) {
      delete process.env.JWT_SECRET;
    } else {
      process.env.JWT_SECRET = originalJwtSecret;
    }
  }
});

test("registration creates a user and returns only safe user fields", async () => {
  const user = makeUser();

  await withUserStubs(
    {
      create: async (input) => {
        assert.equal(input.role, "DONOR");
        assert.equal(input.email, "sample@example.com");
        return user;
      },
    },
    async () => {
      const response = await request(appServer, "/api/auth/register", {
        method: "POST",
        body: validRegistration({ email: " Sample@Example.com " }),
      });

      assert.equal(response.status, 201);
      assert.deepEqual(response.body, {
        success: true,
        user: {
          id: "507f1f77bcf86cd799439011",
          name: "Sample User",
          email: "sample@example.com",
          phone: "1234567890",
          role: "DONOR",
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        },
      });
      assert.equal(JSON.stringify(response.body).includes("password"), false);
      assert.equal(response.headers["set-cookie"], undefined);
    }
  );
});

test("public registration rejects the ADMIN role", async () => {
  const response = await request(appServer, "/api/auth/register", {
    method: "POST",
    body: validRegistration({ role: "ADMIN" }),
  });

  assert.equal(response.status, 400);
  assert.equal(response.body.message, "Validation failed");
  assert.equal(JSON.stringify(response.body).includes("ADMIN"), false);
  assert.equal(response.body.stack, undefined);
});

test("registration rejects unsupported fields and invalid phone characters", async () => {
  const unsupported = await request(appServer, "/api/auth/register", {
    method: "POST",
    body: validRegistration({ isVerified: true }),
  });
  assert.equal(unsupported.status, 400);
  assert.equal(unsupported.body.message, "Validation failed");

  const invalidPhone = await request(appServer, "/api/auth/register", {
    method: "POST",
    body: validRegistration({ phone: "12345abc!" }),
  });
  assert.equal(invalidPhone.status, 400);
  assert.equal(invalidPhone.body.message, "Validation failed");
});

test("registration returns a safe conflict for duplicate email", async () => {
  await withUserStubs(
    {
      create: async () => {
        const error = new Error("duplicate key contains private data");
        error.code = 11000;
        error.keyValue = { email: "sample@example.com" };
        throw error;
      },
    },
    async () => {
      const response = await request(appServer, "/api/auth/register", {
        method: "POST",
        body: validRegistration(),
      });

      assert.equal(response.status, 409);
      assert.equal(response.body.message, "Duplicate value");
      assert.equal(JSON.stringify(response.body).includes("private data"), false);
      assert.equal(response.body.stack, undefined);
    }
  );
});

test("login verifies credentials, issues a secure HTTP-only cookie, and hides the hash", async () => {
  const user = makeUser();

  await withUserStubs(
    {
      findOne: () => ({
        select: async (fields) => {
          assert.equal(fields, "+password");
          return user;
        },
      }),
    },
    async () => {
      const response = await request(appServer, "/api/auth/login", {
        method: "POST",
        body: { email: "sample@example.com", password: "correct-password" },
      });
      const setCookie = response.headers["set-cookie"][0];

      assert.equal(response.status, 200);
      assert.equal(response.body.success, true);
      assert.equal(response.body.user.id, "507f1f77bcf86cd799439011");
      assert.equal(JSON.stringify(response.body).includes("password"), false);
      assert.match(setCookie, /^foodloop_token=/);
      assert.match(setCookie, /HttpOnly/i);
      assert.match(setCookie, /Secure/i);
      assert.match(setCookie, /SameSite=Lax/i);
      const token = setCookie.split(";")[0].slice("foodloop_token=".length);
      assert.equal(
        jwt.verify(token, process.env.JWT_SECRET).sub,
        "507f1f77bcf86cd799439011"
      );
    }
  );
});

test("login rejects invalid credentials with a generic response", async () => {
  await withUserStubs(
    {
      findOne: () => ({
        select: async () => makeUser({ comparePassword: async () => false }),
      }),
    },
    async () => {
      const response = await request(appServer, "/api/auth/login", {
        method: "POST",
        body: { email: "sample@example.com", password: "incorrect-password" },
      });

      assert.equal(response.status, 401);
      assert.deepEqual(response.body, {
        success: false,
        statusCode: 401,
        message: "Invalid email or password",
      });
    }
  );
});

test("logout clears the authentication cookie", async () => {
  const response = await request(appServer, "/api/auth/logout", {
    method: "POST",
  });
  const setCookie = response.headers["set-cookie"][0];

  assert.equal(response.status, 200);
  assert.match(setCookie, /^foodloop_token=;/);
  assert.match(setCookie, /HttpOnly/i);
  assert.match(setCookie, /Secure/i);
  assert.match(setCookie, /SameSite=Lax/i);
  assert.match(setCookie, /1970/);
});

test("GET /api/auth/me returns the authenticated user without password data", async () => {
  const token = jwt.sign(
    { sub: "507f1f77bcf86cd799439011" },
    process.env.JWT_SECRET,
    {
      expiresIn: "1m",
    }
  );

  await withUserStubs(
    { findById: async () => makeUser() },
    async () => {
      const response = await request(appServer, "/api/auth/me", {
        headers: { cookie: `foodloop_token=${token}` },
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.user.id, "507f1f77bcf86cd799439011");
      assert.equal(response.body.user.role, "DONOR");
      assert.equal(JSON.stringify(response.body).includes("password"), false);
    }
  );
});

test("GET /api/auth/me exposes recipient verification state", async () => {
  const token = jwt.sign(
    { sub: "507f1f77bcf86cd799439011" },
    process.env.JWT_SECRET,
    { expiresIn: "1m" }
  );

  await withUserStubs(
    {
      findById: async () =>
        makeUser({
          role: "RECIPIENT",
          isVerified: true,
          verificationStatus: "APPROVED",
        }),
    },
    async () => {
      const response = await request(appServer, "/api/auth/me", {
        headers: { cookie: `foodloop_token=${token}` },
      });

      assert.equal(response.status, 200);
      assert.equal(response.body.user.role, "RECIPIENT");
      assert.equal(response.body.user.isVerified, true);
      assert.equal(response.body.user.verificationStatus, "APPROVED");
      assert.equal(JSON.stringify(response.body).includes("password"), false);
    }
  );
});

test("GET /api/auth/me rejects requests without a valid cookie", async () => {
  const response = await request(appServer, "/api/auth/me");

  assert.equal(response.status, 401);
  assert.equal(response.body.message, "Authentication required");
  assert.equal(response.body.stack, undefined);
});

test("GET /api/auth/me rejects a signed token with a malformed user id", async () => {
  const token = jwt.sign({ sub: "not-an-object-id" }, process.env.JWT_SECRET, {
    expiresIn: "1m",
  });

  const response = await request(appServer, "/api/auth/me", {
    headers: { cookie: `foodloop_token=${token}` },
  });

  assert.equal(response.status, 401);
  assert.equal(response.body.message, "Invalid or expired authentication token");
  assert.equal(response.body.stack, undefined);
});

test("role middleware rejects users without the required role", async () => {
  const roleApp = express();
  roleApp.get(
    "/admin",
    (req, res, next) => {
      req.user = { role: "DONOR" };
      next();
    },
    authorizeRoles("ADMIN"),
    (req, res) => res.status(200).json({ success: true })
  );
  roleApp.use(errorHandler);
  const roleServer = await listen(roleApp);

  try {
    const response = await request(roleServer, "/admin");

    assert.equal(response.status, 403);
    assert.equal(response.body.message, "You are not authorized to access this resource");
    assert.equal(response.body.stack, undefined);
  } finally {
    await close(roleServer);
  }
});
