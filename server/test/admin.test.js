const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const mongoose = require("mongoose");
const Donation = require("../models/Donation");
const DonationRequest = require("../models/DonationRequest");
const User = require("../models/User");

const originalNodeEnv = process.env.NODE_ENV;
const originalJwtSecret = process.env.JWT_SECRET;
process.env.NODE_ENV = "production";
process.env.JWT_SECRET = "test-only-admin-jwt-secret";

const app = require("../app");
const ADMIN_ID = "507f1f77bcf86cd799439011";
const OTHER_USER_ID = "507f1f77bcf86cd799439012";
const DONATION_ID = "507f1f77bcf86cd799439013";
const REQUEST_ID_1 = "507f1f77bcf86cd799439014";
const REQUEST_ID_2 = "507f1f77bcf86cd799439015";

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

const request = (server, path, { method = "GET", token, body } = {}) =>
  new Promise((resolve, reject) => {
    const headers = {};
    if (body !== undefined) headers["content-type"] = "application/json";
    if (token) headers.cookie = `foodloop_token=${token}`;

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path,
        method,
        headers,
      },
      (res) => {
        let responseBody = "";
        res.setEncoding("utf8");
        res.on("data", (chunk) => {
          responseBody += chunk;
        });
        res.on("end", () => {
          try {
            resolve({ status: res.statusCode, body: JSON.parse(responseBody) });
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    req.on("error", reject);
    if (body !== undefined) req.write(JSON.stringify(body));
    req.end();
  });

const withStubs = async (stubs, run) => {
  const originals = [];

  for (const [model, methods] of stubs) {
    for (const [name, value] of Object.entries(methods)) {
      originals.push({
        model,
        name,
        descriptor: Object.getOwnPropertyDescriptor(model, name),
      });
      Object.defineProperty(model, name, {
        configurable: true,
        writable: true,
        value,
      });
    }
  }

  try {
    await run();
  } finally {
    for (const { model, name, descriptor } of originals.reverse()) {
      if (descriptor) {
        Object.defineProperty(model, name, descriptor);
      } else {
        delete model[name];
      }
    }
  }
};

const makeUser = (role = "ADMIN", id = ADMIN_ID, overrides = {}) => ({
  _id: id,
  name: "Admin User",
  email: "admin@example.com",
  phone: "1234567890",
  role,
  isVerified: false,
  verificationStatus: null,
  isActive: true,
  password: "private-password-hash",
  jwt: "private-token",
  ...overrides,
});

const tokenFor = () =>
  jwt.sign({ sub: ADMIN_ID }, process.env.JWT_SECRET, { expiresIn: "1m" });

const authStub = (role = "ADMIN", overrides = {}) => [
  User,
  { findById: async () => makeUser(role, ADMIN_ID, overrides) },
];

test.before(async () => {
  appServer = await listen(app);
});

test.after(async () => {
  try {
    if (appServer) await close(appServer);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
    if (originalJwtSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = originalJwtSecret;
  }
});

test("admin endpoints reject unauthenticated and non-admin users", async () => {
  const anonymous = await request(appServer, "/api/admin/users");
  assert.equal(anonymous.status, 401);

  await withStubs([authStub("DONOR")], async () => {
    const forbidden = await request(appServer, "/api/admin/users", {
      token: tokenFor(),
    });
    assert.equal(forbidden.status, 403);
  });
});

test("pending recipient list is restricted to pending recipient accounts and safe fields", async () => {
  let capturedFilter;
  await withStubs(
    [
      authStub(),
      [
        User,
        {
          find: (filter) => {
            capturedFilter = filter;
            return {
              select: (fields) => {
                assert.equal(fields.includes("password"), false);
                return {
                  sort: () => ({
                    lean: async () => [
                      makeUser("RECIPIENT", OTHER_USER_ID, {
                        isVerified: false,
                        verificationStatus: "PENDING",
                      }),
                    ],
                  }),
                };
              },
            };
          },
        },
      ],
    ],
    async () => {
      const response = await request(appServer, "/api/admin/recipients/pending", {
        token: tokenFor(),
      });

      assert.equal(response.status, 200);
      assert.equal(capturedFilter.role, "RECIPIENT");
      assert.deepEqual(capturedFilter.isVerified, { $ne: true });
      assert.equal(response.body.users.length, 1);
      assert.equal(JSON.stringify(response.body).includes("private-password-hash"), false);
      assert.equal(JSON.stringify(response.body).includes("private-token"), false);
    }
  );
});

test("admin verification approves recipients and rejects invalid roles", async () => {
  let capturedFilter;
  let capturedUpdate;
  let verificationCalls = 0;
  await withStubs(
    [
      authStub(),
      [
        User,
        {
          findOneAndUpdate: (filter, update) => {
            capturedFilter = filter;
            capturedUpdate = update;
            verificationCalls++;
            return {
              select: async () =>
                verificationCalls === 1
                  ? makeUser("RECIPIENT", OTHER_USER_ID, {
                      isVerified: true,
                      verificationStatus: "APPROVED",
                    })
                  : null,
            };
          },
        },
      ],
    ],
    async () => {
      const approved = await request(
        appServer,
        `/api/admin/recipients/${OTHER_USER_ID}/verification`,
        { method: "PATCH", token: tokenFor(), body: { status: "APPROVED" } }
      );
      assert.equal(approved.status, 200);
      assert.equal(capturedFilter.role, "RECIPIENT");
      assert.deepEqual(capturedUpdate.$set, {
        isVerified: true,
        verificationStatus: "APPROVED",
      });
      assert.equal(JSON.stringify(approved.body).includes("password"), false);

      const invalidRole = await request(
        appServer,
        `/api/admin/recipients/${OTHER_USER_ID}/verification`,
        { method: "PATCH", token: tokenFor(), body: { status: "REJECTED" } }
      );
      assert.equal(invalidRole.status, 404);
      assert.deepEqual(capturedUpdate.$set, {
        isVerified: false,
        verificationStatus: "REJECTED",
      });
    }
  );
});

test("admin user search paginates results and excludes credential fields", async () => {
  let capturedFilter;
  let capturedSkip;
  let capturedLimit;
  await withStubs(
    [
      authStub(),
      [
        User,
        {
          find: (filter) => {
            capturedFilter = filter;
            return {
              select: () => ({
                sort: () => ({
                  skip: (value) => {
                    capturedSkip = value;
                    return {
                      limit: (limit) => {
                        capturedLimit = limit;
                        return {
                          lean: async () => [
                            makeUser("RECIPIENT", OTHER_USER_ID, {
                              name: "Alice Recipient",
                            }),
                          ],
                        };
                      },
                    };
                  },
                }),
              }),
            };
          },
          countDocuments: async () => 11,
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        "/api/admin/users?q=Alice&page=2&limit=5&role=RECIPIENT&isActive=true",
        { token: tokenFor() }
      );

      assert.equal(response.status, 200);
      assert.equal(capturedFilter.role, "RECIPIENT");
      assert.equal(capturedFilter.isActive, true);
      assert.equal(capturedFilter.$or[0].name.test("Alice"), true);
      assert.equal(capturedSkip, 5);
      assert.equal(capturedLimit, 5);
      assert.equal(response.body.pagination.totalPages, 3);
      assert.equal(JSON.stringify(response.body).includes("private-password-hash"), false);
      assert.equal(JSON.stringify(response.body).includes("private-token"), false);
    }
  );
});

test("admin account status updates prevent self-deactivation", async () => {
  let updateCalls = 0;
  await withStubs(
    [
      authStub(),
      [
        User,
        {
          findOneAndUpdate: () => {
            updateCalls++;
            return {
              select: async () => makeUser("DONOR", OTHER_USER_ID, { isActive: false }),
            };
          },
        },
      ],
    ],
    async () => {
      const self = await request(appServer, `/api/admin/users/${ADMIN_ID}/status`, {
        method: "PATCH",
        token: tokenFor(),
        body: { isActive: false },
      });
      assert.equal(self.status, 400);
      assert.equal(updateCalls, 0);

      const other = await request(
        appServer,
        `/api/admin/users/${OTHER_USER_ID}/status`,
        { method: "PATCH", token: tokenFor(), body: { isActive: false } }
      );
      assert.equal(other.status, 200);
      assert.equal(other.body.user.isActive, false);
      assert.equal(JSON.stringify(other.body).includes("password"), false);
      assert.equal(updateCalls, 1);
    }
  );
});

test("deactivated users cannot use admin endpoints", async () => {
  await withStubs([authStub("ADMIN", { isActive: false })], async () => {
    const response = await request(appServer, "/api/admin/dashboard", {
      token: tokenFor(),
    });
    assert.equal(response.status, 403);
    assert.equal(response.body.message, "Account is inactive");
  });
});

test("admin donation listing filters and paginates results", async () => {
  let capturedFilter;
  let capturedSkip;
  await withStubs(
    [
      authStub(),
      [
        Donation,
        {
          find: (filter) => {
            capturedFilter = filter;
            return {
              sort: () => ({
                skip: (value) => {
                  capturedSkip = value;
                  return {
                    limit: (limit) => ({
                      populate: async (path, fields) => {
                        assert.equal(path, "donor");
                        assert.equal(fields, "name email");
                        assert.equal(limit, 10);
                        return [{ _id: DONATION_ID, title: "Bread" }];
                      },
                    }),
                  };
                },
              }),
            };
          },
          countDocuments: async () => 1,
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        "/api/admin/donations?q=bread&foodCategory=Bakery&status=AVAILABLE&page=2&limit=10",
        { token: tokenFor() }
      );

      assert.equal(response.status, 200);
      assert.equal(capturedFilter.status, "AVAILABLE");
      assert.equal(capturedFilter.foodCategory.test("bakery"), true);
      assert.equal(capturedFilter.$or[0].title.test("bread"), true);
      assert.equal(capturedSkip, 10);
      assert.equal(response.body.pagination.total, 1);
    }
  );
});

test("admin donation cancellation atomically cancels requests and releases allocations", async () => {
  const session = {
    withTransaction: async (operation) => operation(),
    endSession: async () => {},
  };
  const donation = {
    _id: DONATION_ID,
    status: "PARTIALLY_RESERVED",
    allocatedQuantity: 2,
    collectedQuantity: 0,
  };
  const requests = [
    {
      _id: REQUEST_ID_1,
      status: "ACCEPTED",
      allocationHeld: true,
      requestedQuantity: 2,
    },
    {
      _id: REQUEST_ID_2,
      status: "PENDING",
      allocationHeld: false,
      requestedQuantity: 1,
    },
  ];
  let donationUpdate;
  let requestUpdate;

  await withStubs(
    [
      authStub(),
      [
        mongoose,
        {
          startSession: async () => session,
        },
      ],
      [
        Donation,
        {
          findById: () => ({ session: async () => donation }),
          findOneAndUpdate: async (filter, update) => {
            assert.equal(filter.allocatedQuantity, 2);
            donationUpdate = update;
            return { ...donation, ...update.$set };
          },
        },
      ],
      [
        DonationRequest,
        {
          find: () => ({ session: async () => requests }),
          updateMany: async (filter, update) => {
            requestUpdate = { filter, update };
            return { modifiedCount: requests.length };
          },
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        `/api/admin/donations/${DONATION_ID}/cancel`,
        { method: "PATCH", token: tokenFor() }
      );

      assert.equal(response.status, 200);
      assert.deepEqual(donationUpdate.$set, {
        allocatedQuantity: 0,
        status: "CANCELLED",
      });
      assert.deepEqual(requestUpdate.update.$set, {
        status: "CANCELLED",
        allocationHeld: false,
      });
      assert.equal(response.body.cancelledRequests, 2);
    }
  );
});

test("admin donation cancellation is rejected after collection", async () => {
  const session = {
    withTransaction: async (operation) => operation(),
    endSession: async () => {},
  };
  await withStubs(
    [
      authStub(),
      [mongoose, { startSession: async () => session }],
      [
        Donation,
        {
          findById: () => ({
            session: async () => ({
              _id: DONATION_ID,
              status: "PARTIALLY_RESERVED",
              allocatedQuantity: 3,
              collectedQuantity: 1,
            }),
          }),
          findOneAndUpdate: async () =>
            assert.fail("Collected donations must not be changed"),
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        `/api/admin/donations/${DONATION_ID}/cancel`,
        { method: "PATCH", token: tokenFor() }
      );
      assert.equal(response.status, 409);
      assert.equal(response.body.stack, undefined);
    }
  );
});

test("admin dashboard returns user and donation aggregation statistics", async () => {
  let userPipeline;
  let donationPipeline;
  await withStubs(
    [
      authStub(),
      [
        User,
        {
          aggregate: async (pipeline) => {
            userPipeline = pipeline;
            return [
              {
                totalUsers: 12,
                totalDonors: 5,
                totalRecipients: 6,
                verifiedRecipients: 4,
                pendingRecipientVerifications: 2,
              },
            ];
          },
        },
      ],
      [
        Donation,
        {
          aggregate: async (pipeline) => {
            donationPipeline = pipeline;
            return [
              {
                totalDonations: 9,
                availableDonations: 3,
                completedDonations: 2,
                cancelledDonations: 1,
                totalFoodQuantity: 100,
                totalAllocatedQuantity: 25,
                totalCollectedQuantity: 20,
              },
            ];
          },
        },
      ],
    ],
    async () => {
      const response = await request(appServer, "/api/admin/dashboard", {
        token: tokenFor(),
      });

      assert.equal(response.status, 200);
      assert.equal(userPipeline[0].$group._id, null);
      assert.equal(donationPipeline[0].$group._id, null);
      assert.deepEqual(response.body.stats, {
        totalUsers: 12,
        totalDonors: 5,
        totalRecipients: 6,
        verifiedRecipients: 4,
        pendingRecipientVerifications: 2,
        totalDonations: 9,
        availableDonations: 3,
        completedDonations: 2,
        cancelledDonations: 1,
        totalFoodQuantity: 100,
        totalAllocatedQuantity: 25,
        totalCollectedQuantity: 20,
      });
    }
  );
});
