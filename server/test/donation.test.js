const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const jwt = require("jsonwebtoken");
const Donation = require("../models/Donation");
const User = require("../models/User");

const originalNodeEnv = process.env.NODE_ENV;
const originalJwtSecret = process.env.JWT_SECRET;
process.env.NODE_ENV = "production";
process.env.JWT_SECRET = "test-only-donation-jwt-secret";

const app = require("../app");
const DONOR_ID = "507f1f77bcf86cd799439011";
const DONATION_ID = "507f1f77bcf86cd799439012";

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
    if (body !== undefined) {
      headers["content-type"] = "application/json";
    }
    if (token) {
      headers.cookie = `foodloop_token=${token}`;
    }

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
            resolve({
              status: res.statusCode,
              body: JSON.parse(responseBody),
            });
          } catch (error) {
            reject(error);
          }
        });
      }
    );

    req.on("error", reject);
    if (body !== undefined) {
      req.write(JSON.stringify(body));
    }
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

const userFixture = (role = "DONOR") => ({
  _id: DONOR_ID,
  role,
});

const tokenFor = (role = "DONOR") =>
  jwt.sign({ sub: DONOR_ID }, process.env.JWT_SECRET, { expiresIn: "1m" });

const validDonation = (overrides = {}) => ({
  title: "Fresh bread",
  description: "Freshly baked bread available for pickup.",
  foodCategory: "Bakery",
  quantity: 12,
  unit: "loaves",
  expiryDate: "2099-12-31T12:00:00.000Z",
  pickupAddress: "10 Market Street",
  ...overrides,
});

const withAuthStubs = (role, extraStubs, run) =>
  withStubs(
    [
      [User, { findById: async () => userFixture(role) }],
      ...extraStubs,
    ],
    run
  );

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

test("only authenticated donors may create donations", async () => {
  let created = false;
  for (const role of ["RECIPIENT", "ADMIN"]) {
    await withAuthStubs(
      role,
      [[Donation, { create: async () => (created = true) }]],
      async () => {
        const response = await request(appServer, "/api/donations", {
          method: "POST",
          token: tokenFor(role),
          body: validDonation(),
        });

        assert.equal(response.status, 403);
        assert.equal(created, false);
      }
    );
  }

  const unauthenticated = await request(appServer, "/api/donations", {
    method: "POST",
    body: validDonation(),
  });
  assert.equal(unauthenticated.status, 401);
});

test("donor creation assigns ownership and initializes donation state", async () => {
  await withAuthStubs(
    "DONOR",
    [
      [
        Donation,
        {
          create: async (input) => {
            assert.equal(String(input.donor), DONOR_ID);
            assert.equal(input.allocatedQuantity, 0);
            assert.equal(input.collectedQuantity, 0);
            assert.equal(input.status, "AVAILABLE");
            return { _id: DONATION_ID, ...input };
          },
        },
      ],
    ],
    async () => {
      const response = await request(appServer, "/api/donations", {
        method: "POST",
        token: tokenFor(),
        body: validDonation(),
      });

      assert.equal(response.status, 201);
      assert.equal(response.body.donation.status, "AVAILABLE");
      assert.equal(response.body.donation.allocatedQuantity, 0);
      assert.equal(response.body.donation.collectedQuantity, 0);
      assert.equal(String(response.body.donation.donor), DONOR_ID);
    }
  );
});

test("creation rejects invalid quantity, past expiry, and client-supplied ownership", async () => {
  let createCalls = 0;
  await withAuthStubs(
    "DONOR",
    [[Donation, { create: async () => createCalls++ }]],
    async () => {
      const invalidQuantity = await request(appServer, "/api/donations", {
        method: "POST",
        token: tokenFor(),
        body: validDonation({ quantity: 0 }),
      });
      const expired = await request(appServer, "/api/donations", {
        method: "POST",
        token: tokenFor(),
        body: validDonation({ expiryDate: "2020-01-01T00:00:00.000Z" }),
      });
      const missingTitle = await request(appServer, "/api/donations", {
        method: "POST",
        token: tokenFor(),
        body: validDonation({ title: undefined }),
      });
      const spoofedOwner = await request(appServer, "/api/donations", {
        method: "POST",
        token: tokenFor(),
        body: validDonation({ donor: "507f1f77bcf86cd799439099" }),
      });

      assert.equal(invalidQuantity.status, 400);
      assert.equal(expired.status, 400);
      assert.equal(missingTitle.status, 400);
      assert.equal(spoofedOwner.status, 400);
      assert.equal(createCalls, 0);
    }
  );
});

test("updates and cancellation require a valid donation id and owner", async () => {
  let lookupFilter;
  await withAuthStubs(
    "DONOR",
    [
      [
        Donation,
        {
          findOne: async (filter) => {
            lookupFilter = filter;
            return null;
          },
        },
      ],
    ],
    async () => {
      const invalidId = await request(appServer, "/api/donations/not-an-id", {
        method: "PATCH",
        token: tokenFor(),
        body: { title: "Updated title" },
      });
      const missingOwnerUpdate = await request(
        appServer,
        `/api/donations/${DONATION_ID}`,
        { method: "PATCH", token: tokenFor(), body: { title: "Updated title" } }
      );
      assert.equal(invalidId.status, 400);
      assert.equal(missingOwnerUpdate.status, 404);
      assert.equal(String(lookupFilter.donor), DONOR_ID);
      assert.equal(lookupFilter._id, DONATION_ID);

      const missingOwnerCancel = await request(
        appServer,
        `/api/donations/${DONATION_ID}`,
        { method: "DELETE", token: tokenFor() }
      );
      assert.equal(missingOwnerCancel.status, 404);
      assert.equal(String(lookupFilter.donor), DONOR_ID);
    }
  );
});

test("an update cannot reduce quantity below allocated or collected amounts", async () => {
  const donation = {
    status: "AVAILABLE",
    allocatedQuantity: 5,
    collectedQuantity: 3,
    save: async () => assert.fail("Invalid update must not be saved"),
  };

  await withAuthStubs(
    "DONOR",
    [[Donation, { findOne: async () => donation }]],
    async () => {
      const response = await request(
        appServer,
        `/api/donations/${DONATION_ID}`,
        {
          method: "PATCH",
          token: tokenFor(),
          body: { quantity: 4 },
        }
      );

      assert.equal(response.status, 400);
      assert.equal(response.body.message, "Quantity cannot be less than allocated or collected quantity");
    }
  );
});

test("quantity updates include an atomic allocation guard", async () => {
  let capturedFilter;
  await withAuthStubs(
    "DONOR",
    [
      [
        Donation,
        {
          findOne: async () => ({
            status: "AVAILABLE",
            allocatedQuantity: 0,
            collectedQuantity: 0,
          }),
          findOneAndUpdate: async (filter) => {
            capturedFilter = filter;
            return null;
          },
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        `/api/donations/${DONATION_ID}`,
        {
          method: "PATCH",
          token: tokenFor(),
          body: { quantity: 5 },
        }
      );

      assert.equal(response.status, 409);
      assert.deepEqual(capturedFilter.status, {
        $nin: ["COMPLETED", "CANCELLED"],
      });
      assert.equal(capturedFilter.$expr.$and.length, 2);
    }
  );
});

test("completed and cancelled donations cannot be edited", async () => {
  for (const status of ["COMPLETED", "CANCELLED"]) {
    await withAuthStubs(
      "DONOR",
      [
        [
          Donation,
          {
            findOne: async () => ({
              status,
              allocatedQuantity: 0,
              collectedQuantity: 0,
              save: async () => assert.fail("Terminal donation must not be saved"),
            }),
          },
        ],
      ],
      async () => {
        const response = await request(
          appServer,
          `/api/donations/${DONATION_ID}`,
          { method: "PATCH", token: tokenFor(), body: { title: "Another title" } }
        );

        assert.equal(response.status, 409);
      }
    );
  }
});

test("cancellation marks an uncollected donation CANCELLED without deleting it", async () => {
  const donation = {
    status: "AVAILABLE",
    collectedQuantity: 0,
    save: async () => {},
  };
  let deleteCalls = 0;

  await withAuthStubs(
    "DONOR",
    [
      [
        Donation,
        {
          findOne: async (filter) => {
            assert.equal(String(filter.donor), DONOR_ID);
            return donation;
          },
          findOneAndUpdate: async (filter, update) => {
            assert.equal(filter.status, "AVAILABLE");
            assert.equal(filter.allocatedQuantity, 0);
            assert.equal(filter.collectedQuantity, 0);
            donation.status = update.$set.status;
            return donation;
          },
          deleteOne: async () => deleteCalls++,
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        `/api/donations/${DONATION_ID}`,
        { method: "DELETE", token: tokenFor() }
      );

      assert.equal(response.status, 200);
      assert.equal(donation.status, "CANCELLED");
      assert.equal(response.body.donation.status, "CANCELLED");
      assert.equal(deleteCalls, 0);
    }
  );
});

test("cancellation is rejected after any food has been collected", async () => {
  const donation = {
    status: "AVAILABLE",
    collectedQuantity: 1,
    save: async () => assert.fail("Collected donation must not be saved"),
  };

  await withAuthStubs(
    "DONOR",
    [[Donation, { findOne: async () => donation }]],
    async () => {
      const response = await request(
        appServer,
        `/api/donations/${DONATION_ID}`,
        { method: "DELETE", token: tokenFor() }
      );

      assert.equal(response.status, 409);
    }
  );
});

test("public browse enforces available/unexpired filters and paginates search results", async () => {
  let capturedFilter;
  let capturedProjection;
  let capturedSkip;
  let capturedLimit;
  const rows = [{ _id: DONATION_ID, title: "Fresh bread" }];

  await withStubs(
    [
      [
        Donation,
        {
          find: (filter) => {
            capturedFilter = filter;
            return {
              select: (projection) => {
                capturedProjection = projection;
                return {
                  sort: (sort) => {
                    assert.deepEqual(sort, { expiryDate: 1 });
                    return {
                      skip: (value) => {
                        capturedSkip = value;
                        return {
                          limit: (limit) => {
                            capturedLimit = limit;
                            return Promise.resolve(rows);
                          },
                        };
                      },
                    };
                  },
                };
              },
            };
          },
          countDocuments: async () => 11,
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        "/api/donations?q=bread.*&foodCategory=Bakery&status=AVAILABLE&expiresAfter=2099-01-01T00%3A00%3A00.000Z&expiresBefore=2099-12-31T00%3A00%3A00.000Z&page=2&limit=5"
      );

      assert.equal(response.status, 200);
      assert.equal(capturedFilter.status, "AVAILABLE");
      assert.equal(capturedProjection, "-pickupAddress");
      assert.ok(capturedFilter.expiryDate.$gt > new Date());
      assert.equal(
        capturedFilter.expiryDate.$lt.toISOString(),
        "2099-12-31T00:00:00.000Z"
      );
      assert.equal(capturedFilter.foodCategory.test("bakery"), true);
      assert.equal(capturedFilter.$or[0].title.test("bread.*"), true);
      assert.equal(capturedSkip, 5);
      assert.equal(capturedLimit, 5);
      assert.equal(response.body.donations.length, 1);
      assert.deepEqual(response.body.pagination, {
        page: 2,
        limit: 5,
        total: 11,
        totalPages: 3,
      });
    }
  );
});

test("public browse never exposes non-available donations", async () => {
  let findCalls = 0;
  await withStubs(
    [
      [
        Donation,
        {
          find: async () => {
            findCalls++;
            return [];
          },
          countDocuments: async () => {
            findCalls++;
            return 0;
          },
        },
      ],
    ],
    async () => {
      const response = await request(
        appServer,
        "/api/donations?status=COMPLETED"
      );

      assert.equal(response.status, 200);
      assert.deepEqual(response.body.donations, []);
      assert.equal(response.body.pagination.total, 0);
      assert.equal(findCalls, 0);
    }
  );
});

test("donors can list only their own donations with pagination", async () => {
  let capturedFilter;
  let capturedSkip;
  await withAuthStubs(
    "DONOR",
    [
      [
        Donation,
        {
          find: (filter) => {
            capturedFilter = filter;
            return {
              sort: () => ({
                skip: (value) => {
                  capturedSkip = value;
                  return { limit: async () => [{ _id: DONATION_ID }] };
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
        "/api/donations/mine?page=3&limit=10",
        { token: tokenFor() }
      );

      assert.equal(response.status, 200);
      assert.equal(String(capturedFilter.donor), DONOR_ID);
      assert.equal(capturedSkip, 20);
      assert.deepEqual(response.body.pagination, {
        page: 3,
        limit: 10,
        total: 1,
        totalPages: 1,
      });
    }
  );
});
