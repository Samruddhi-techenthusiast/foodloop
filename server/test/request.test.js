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
process.env.JWT_SECRET = "test-only-request-jwt-secret";

const app = require("../app");
const DONOR_ID = "507f1f77bcf86cd799439011";
const RECIPIENT_ID = "507f1f77bcf86cd799439013";
const OTHER_DONOR_ID = "507f1f77bcf86cd799439014";
const DONATION_ID = "507f1f77bcf86cd799439012";
const REQUEST_ONE_ID = "507f1f77bcf86cd799439015";
const REQUEST_TWO_ID = "507f1f77bcf86cd799439016";
const FUTURE_EXPIRY = new Date("2099-12-31T12:00:00.000Z");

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

  for (const [object, properties] of stubs) {
    for (const [name, value] of Object.entries(properties)) {
      originals.push({
        object,
        name,
        descriptor: Object.getOwnPropertyDescriptor(object, name),
      });
      Object.defineProperty(object, name, {
        configurable: true,
        writable: true,
        value,
      });
    }
  }

  try {
    return await run();
  } finally {
    for (const { object, name, descriptor } of originals.reverse()) {
      if (descriptor) {
        Object.defineProperty(object, name, descriptor);
      } else {
        delete object[name];
      }
    }
  }
};

const tokenFor = (id) =>
  jwt.sign({ sub: id }, process.env.JWT_SECRET, { expiresIn: "1m" });

const makeDonation = (overrides = {}) => ({
  _id: DONATION_ID,
  donor: DONOR_ID,
  quantity: 10,
  allocatedQuantity: 0,
  collectedQuantity: 0,
  expiryDate: FUTURE_EXPIRY,
  status: "AVAILABLE",
  ...overrides,
});

const makeRequest = (overrides = {}) => ({
  _id: REQUEST_ONE_ID,
  donation: DONATION_ID,
  recipient: RECIPIENT_ID,
  requestedQuantity: 4,
  status: "PENDING",
  allocationHeld: false,
  ...overrides,
});

const queryFor = (resolveValue) => ({
  session: async () => resolveValue(),
  sort() {
    return this;
  },
  populate() {
    return this;
  },
  then(resolve, reject) {
    return Promise.resolve(resolveValue()).then(resolve, reject);
  },
});

const statusFor = (donation) => {
  if (donation.collectedQuantity >= donation.quantity) {
    return "COMPLETED";
  }
  if (donation.expiryDate <= new Date()) {
    return "EXPIRED";
  }
  if (donation.allocatedQuantity >= donation.quantity) {
    return "FULLY_RESERVED";
  }
  if (donation.allocatedQuantity > 0) {
    return "PARTIALLY_RESERVED";
  }
  return "AVAILABLE";
};

const matchesRequest = (requestDoc, filter) => {
  if (filter._id && String(requestDoc._id) !== String(filter._id)) {
    return false;
  }
  if (
    filter.recipient &&
    String(requestDoc.recipient) !== String(filter.recipient)
  ) {
    return false;
  }
  if (
    filter.donation &&
    String(requestDoc.donation) !== String(filter.donation)
  ) {
    return false;
  }
  if (
    filter.status &&
    filter.status.$in &&
    !filter.status.$in.includes(requestDoc.status)
  ) {
    return false;
  }
  return true;
};

const withHarness = async (
  {
    actor = { _id: RECIPIENT_ID, role: "RECIPIENT", isVerified: true },
    recipientUser = {
      _id: RECIPIENT_ID,
      role: "RECIPIENT",
      isVerified: true,
    },
    donation = makeDonation(),
    requests = [],
    failRequestSave = false,
    duplicateRequestSave = false,
  } = {},
  run
) => {
  const state = {
    actor,
    recipientUser,
    donation,
    requests,
    failRequestSave,
    duplicateRequestSave,
    atomicOperations: [],
  };

  const saveRequest = async function saveRequest(options) {
    assert.ok(options && options.session);
    options.session.wrote = true;
    if (state.failRequestSave) {
      throw new Error("simulated storage failure");
    }
    if (state.duplicateRequestSave) {
      const error = new Error("duplicate active request");
      error.code = 11000;
      throw error;
    }
    if (!state.requests.includes(this)) {
      state.requests.push(this);
    }
    return this;
  };
  for (const requestDoc of state.requests) {
    if (!requestDoc.save) {
      requestDoc.save = saveRequest;
    }
  }

  const startSession = async () => ({
    wrote: false,
    async withTransaction(operation) {
      const donationSnapshot = { ...state.donation };
      const requestSnapshots = state.requests.map((requestDoc) => ({
        requestDoc,
        values: { ...requestDoc },
      }));
      const requestCount = state.requests.length;

      try {
        return await operation();
      } catch (error) {
        if (this.wrote) {
          Object.assign(state.donation, donationSnapshot);
          state.requests.length = requestCount;
          for (const { requestDoc, values } of requestSnapshots) {
            Object.assign(requestDoc, values);
          }
        }
        throw error;
      }
    },
    async endSession() {},
  });

  const updateDonation = async (filter, update, options) => {
    const session = options.session;
    state.atomicOperations.push({ filter, update });
    if (
      !Array.isArray(update) &&
      update.$set &&
      update.$set.status === "EXPIRED" &&
      String(state.donation._id) === String(filter._id)
    ) {
      state.donation.status = "EXPIRED";
      session.wrote = true;
      return state.donation;
    }

    const set = Array.isArray(update) && update[0] && update[0].$set;
    if (!set || String(state.donation._id) !== String(filter._id)) {
      return null;
    }
    if (filter.donor && String(filter.donor) !== String(state.donation.donor)) {
      return null;
    }

    if (set.allocatedQuantity && set.allocatedQuantity.$add) {
      const quantity = set.allocatedQuantity.$add[1];
      const available = state.donation.quantity - state.donation.allocatedQuantity;
      if (
        !["AVAILABLE", "PARTIALLY_RESERVED"].includes(state.donation.status) ||
        state.donation.expiryDate <= new Date() ||
        quantity > available
      ) {
        return null;
      }
      state.donation.allocatedQuantity += quantity;
      state.donation.status = statusFor(state.donation);
      session.wrote = true;
      return state.donation;
    }

    if (set.allocatedQuantity && set.allocatedQuantity.$subtract) {
      const quantity = set.allocatedQuantity.$subtract[1];
      const allocatedAfter = state.donation.allocatedQuantity - quantity;
      if (
        state.donation.allocatedQuantity < quantity ||
        allocatedAfter < state.donation.collectedQuantity
      ) {
        return null;
      }
      state.donation.allocatedQuantity = allocatedAfter;
      state.donation.status = statusFor(state.donation);
      session.wrote = true;
      return state.donation;
    }

    if (set.collectedQuantity && set.collectedQuantity.$add) {
      const quantity = set.collectedQuantity.$add[1];
      const collectedAfter = state.donation.collectedQuantity + quantity;
      if (
        collectedAfter > state.donation.quantity ||
        collectedAfter > state.donation.allocatedQuantity
      ) {
        return null;
      }
      state.donation.collectedQuantity = collectedAfter;
      state.donation.status = statusFor(state.donation);
      session.wrote = true;
      return state.donation;
    }

    return null;
  };

  const donationFindOne = (filter) =>
    queryFor(() => {
      if (String(filter._id) !== String(state.donation._id)) {
        return null;
      }
      if (
        filter.donor &&
        String(filter.donor) !== String(state.donation.donor)
      ) {
        return null;
      }
      return state.donation;
    });
  const findUser = (id) =>
    queryFor(() => {
      if (String(id) === String(state.actor._id)) {
        return state.actor;
      }
      if (String(id) === String(state.recipientUser._id)) {
        return state.recipientUser;
      }
      return null;
    });

  const requestFindOne = (filter) =>
    queryFor(
      () => state.requests.find((item) => matchesRequest(item, filter)) || null
    );

  const requestFind = (filter) => {
    const results = state.requests.filter((item) =>
      matchesRequest(item, filter)
    );
    return {
      sort() {
        return this;
      },
      populate() {
        return Promise.resolve(results);
      },
      then(resolve, reject) {
        return Promise.resolve(results).then(resolve, reject);
      },
    };
  };

  return withStubs(
    [
      [User, { findById: findUser }],
      [
        Donation,
        {
          findOne: donationFindOne,
          findOneAndUpdate: updateDonation,
          updateOne: async (filter, update, options) => {
            if (
              String(filter._id) === String(state.donation._id) &&
              update.$set.status === "EXPIRED"
            ) {
              state.donation.status = "EXPIRED";
              options.session.wrote = true;
            }
          },
        },
      ],
      [
        DonationRequest,
        {
          findOne: requestFindOne,
          find: requestFind,
        },
      ],
      [DonationRequest.prototype, { save: saveRequest }],
      [mongoose, { startSession }],
    ],
    () => run(state)
  );
};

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

test("only authenticated recipients may create food requests", async () => {
  await withHarness(
    { actor: { _id: DONOR_ID, role: "DONOR" } },
    async () => {
      const unauthorized = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(DONOR_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });
      assert.equal(unauthorized.status, 403);
    }
  );

  const unauthenticated = await request(appServer, "/api/requests", {
    method: "POST",
    body: { donationId: DONATION_ID, requestedQuantity: 1 },
  });
  assert.equal(unauthenticated.status, 401);
});

test("unverified recipients cannot create requests", async () => {
  await withHarness(
    { actor: { _id: RECIPIENT_ID, role: "RECIPIENT", isVerified: false } },
    async (state) => {
      const response = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });

      assert.equal(response.status, 403);
      assert.equal(response.body.message, "Verified recipient status is required to request food");
      assert.equal(state.requests.length, 0);
    }
  );
});

test("request creation is pending and does not reserve donation quantity", async () => {
  await withHarness({}, async (state) => {
    const response = await request(appServer, "/api/requests", {
      method: "POST",
      token: tokenFor(RECIPIENT_ID),
      body: { donationId: DONATION_ID, requestedQuantity: 3 },
    });

    assert.equal(response.status, 201);
    assert.equal(response.body.request.status, "PENDING");
    assert.equal(response.body.request.allocationHeld, false);
    assert.equal(state.donation.allocatedQuantity, 0);
    assert.equal(String(state.requests[0].recipient), RECIPIENT_ID);
  });
});

test("request creation rejects duplicate active requests and insufficient quantity", async () => {
  for (const status of ["PENDING", "ACCEPTED"]) {
    const activeRequest = makeRequest({ status });
    await withHarness({ requests: [activeRequest] }, async (state) => {
      const duplicate = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });

      assert.equal(duplicate.status, 409);
      assert.equal(state.requests.length, 1);
    });
  }

  for (const status of ["REJECTED", "CANCELLED", "COLLECTED"]) {
    const terminalRequest = makeRequest({ status });
    await withHarness({ requests: [terminalRequest] }, async (state) => {
      const response = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });

      assert.equal(response.status, 201);
      assert.equal(state.requests.length, 2);
    });
  }

  await withHarness(
    { donation: makeDonation({ allocatedQuantity: 8 }) },
    async (state) => {
      const insufficient = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 3 },
      });

      assert.equal(insufficient.status, 409);
      assert.equal(state.requests.length, 0);
      assert.equal(state.donation.allocatedQuantity, 8);
    }
  );
});

test("duplicate active-request index conflicts return 409", async () => {
  await withHarness(
    { duplicateRequestSave: true },
    async (state) => {
      const response = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });

      assert.equal(response.status, 409);
      assert.equal(response.body.message, "An active request already exists for this donation");
      assert.equal(state.requests.length, 0);
    }
  );
});

test("recipients cannot request their own, expired, or cancelled donations", async () => {
  await withHarness(
    { donation: makeDonation({ donor: RECIPIENT_ID }) },
    async () => {
      const own = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });
      assert.equal(own.status, 403);
    }
  );

  await withHarness(
    {
      donation: makeDonation({
        expiryDate: new Date("2020-01-01T00:00:00.000Z"),
      }),
    },
    async (state) => {
      const expired = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });
      assert.equal(expired.status, 409);
      assert.equal(state.donation.status, "EXPIRED");
    }
  );

  await withHarness(
    { donation: makeDonation({ status: "CANCELLED" }) },
    async () => {
      const cancelled = await request(appServer, "/api/requests", {
        method: "POST",
        token: tokenFor(RECIPIENT_ID),
        body: { donationId: DONATION_ID, requestedQuantity: 1 },
      });
      assert.equal(cancelled.status, 409);
    }
  );
});

test("donors can view incoming requests only for their own donations", async () => {
  const pendingRequest = makeRequest();

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      requests: [pendingRequest],
    },
    async () => {
      const response = await request(
        appServer,
        `/api/requests/donation/${DONATION_ID}`,
        { token: tokenFor(DONOR_ID) }
      );
      assert.equal(response.status, 200);
      assert.equal(response.body.requests.length, 1);
    }
  );

  await withHarness(
    {
      actor: { _id: OTHER_DONOR_ID, role: "DONOR" },
      requests: [pendingRequest],
    },
    async () => {
      const response = await request(
        appServer,
        `/api/requests/donation/${DONATION_ID}`,
        { token: tokenFor(OTHER_DONOR_ID) }
      );
      assert.equal(response.status, 404);
      assert.equal(response.body.message, "Donation not found");
    }
  );
});

test("recipients can view only their own request history", async () => {
  const recipientRequest = makeRequest({
    donation: { _id: DONATION_ID, pickupAddress: "10 Market Street" },
  });
  const acceptedRequest = makeRequest({
    _id: REQUEST_TWO_ID,
    status: "ACCEPTED",
    allocationHeld: true,
    donation: { _id: DONATION_ID, pickupAddress: "10 Market Street" },
  });
  await withHarness(
    { requests: [recipientRequest, acceptedRequest] },
    async () => {
    const response = await request(appServer, "/api/requests/my", {
      token: tokenFor(RECIPIENT_ID),
    });
    assert.equal(response.status, 200);
    assert.equal(response.body.requests.length, 2);
    const pending = response.body.requests.find(
      (item) => item.status === "PENDING"
    );
    const accepted = response.body.requests.find(
      (item) => item.status === "ACCEPTED"
    );
    assert.equal(pending.donation.pickupAddress, undefined);
    assert.equal(accepted.donation.pickupAddress, "10 Market Street");
    }
  );

  const wrongRole = await withHarness(
    { actor: { _id: DONOR_ID, role: "DONOR" } },
    async () =>
      request(appServer, "/api/requests/my", { token: tokenFor(DONOR_ID) })
  );
  assert.equal(wrongRole.status, 403);
});

test("only the donation owner can accept or reject a pending request", async () => {
  const requestDoc = makeRequest();

  await withHarness(
    {
      actor: { _id: OTHER_DONOR_ID, role: "DONOR" },
      requests: [requestDoc],
    },
    async () => {
      const accept = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/accept`,
        { method: "PATCH", token: tokenFor(OTHER_DONOR_ID) }
      );
      const reject = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/reject`,
        { method: "PATCH", token: tokenFor(OTHER_DONOR_ID) }
      );
      assert.equal(accept.status, 404);
      assert.equal(reject.status, 404);
      assert.equal(requestDoc.status, "PENDING");
    }
  );
});

test("acceptance atomically allocates quantity and updates donation status", async () => {
  const requestDoc = makeRequest({ requestedQuantity: 4 });

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/accept`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );

      assert.equal(response.status, 200);
      assert.equal(requestDoc.status, "ACCEPTED");
      assert.equal(requestDoc.allocationHeld, true);
      assert.equal(state.donation.allocatedQuantity, 4);
      assert.equal(state.donation.status, "PARTIALLY_RESERVED");
    }
  );
});

test("a request cannot be accepted after recipient verification is revoked", async () => {
  const requestDoc = makeRequest();
  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      recipientUser: {
        _id: RECIPIENT_ID,
        role: "RECIPIENT",
        isVerified: false,
      },
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/accept`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );
      assert.equal(response.status, 409);
      assert.equal(requestDoc.status, "PENDING");
      assert.equal(state.donation.allocatedQuantity, 0);
    }
  );
});

test("accepting the final available quantity marks the donation FULLY_RESERVED", async () => {
  const requestDoc = makeRequest({ requestedQuantity: 4 });
  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      donation: makeDonation({ allocatedQuantity: 6, status: "PARTIALLY_RESERVED" }),
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/accept`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );
      assert.equal(response.status, 200);
      assert.equal(state.donation.allocatedQuantity, 10);
      assert.equal(state.donation.status, "FULLY_RESERVED");
    }
  );
});

test("concurrent acceptances cannot over-allocate a donation", async () => {
  const first = makeRequest({
    _id: REQUEST_ONE_ID,
    requestedQuantity: 6,
  });
  const second = makeRequest({
    _id: REQUEST_TWO_ID,
    requestedQuantity: 6,
  });

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      requests: [first, second],
    },
    async (state) => {
      const results = await Promise.all([
        request(appServer, `/api/requests/${REQUEST_ONE_ID}/accept`, {
          method: "PATCH",
          token: tokenFor(DONOR_ID),
        }),
        request(appServer, `/api/requests/${REQUEST_TWO_ID}/accept`, {
          method: "PATCH",
          token: tokenFor(DONOR_ID),
        }),
      ]);

      assert.deepEqual(
        results.map((response) => response.status).sort(),
        [200, 409]
      );
      assert.equal(state.donation.allocatedQuantity, 6);
      assert.ok(state.donation.allocatedQuantity <= state.donation.quantity);
      assert.equal(state.atomicOperations.length, 2);
      for (const { filter, update } of state.atomicOperations) {
        assert.deepEqual(filter.status.$in, ["AVAILABLE", "PARTIALLY_RESERVED"]);
        assert.ok(filter.expiryDate.$gt instanceof Date);
        assert.ok(filter.$expr.$lte);
        assert.ok(update[0].$set.allocatedQuantity.$add);
      }
      assert.equal(
        [first, second].filter((item) => item.status === "ACCEPTED").length,
        1
      );
    }
  );
});

test("insufficient remaining quantity rejects acceptance without allocation", async () => {
  const requestDoc = makeRequest({ requestedQuantity: 4 });

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      donation: makeDonation({ allocatedQuantity: 8 }),
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/accept`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );

      assert.equal(response.status, 409);
      assert.equal(state.donation.allocatedQuantity, 8);
      assert.equal(requestDoc.status, "PENDING");
    }
  );
});

test("rejecting a request changes no allocation", async () => {
  const requestDoc = makeRequest();

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      donation: makeDonation({ allocatedQuantity: 2 }),
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/reject`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );

      assert.equal(response.status, 200);
      assert.equal(requestDoc.status, "REJECTED");
      assert.equal(requestDoc.allocationHeld, false);
      assert.equal(state.donation.allocatedQuantity, 2);
    }
  );
});

test("pending cancellation does not change allocated quantity", async () => {
  const requestDoc = makeRequest();

  await withHarness(
    {
      donation: makeDonation({ allocatedQuantity: 3 }),
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/cancel`,
        { method: "PATCH", token: tokenFor(RECIPIENT_ID) }
      );

      assert.equal(response.status, 200);
      assert.equal(requestDoc.status, "CANCELLED");
      assert.equal(state.donation.allocatedQuantity, 3);
    }
  );
});

test("accepted cancellation releases the allocation exactly once", async () => {
  const requestDoc = makeRequest({
    requestedQuantity: 4,
    status: "ACCEPTED",
    allocationHeld: true,
  });
  await withHarness(
    {
      donation: makeDonation({
        allocatedQuantity: 4,
        status: "PARTIALLY_RESERVED",
      }),
      requests: [requestDoc],
    },
    async (state) => {
      const firstCancel = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/cancel`,
        { method: "PATCH", token: tokenFor(RECIPIENT_ID) }
      );
      const secondCancel = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/cancel`,
        { method: "PATCH", token: tokenFor(RECIPIENT_ID) }
      );

      assert.equal(firstCancel.status, 200);
      assert.equal(secondCancel.status, 409);
      assert.equal(requestDoc.status, "CANCELLED");
      assert.equal(requestDoc.allocationHeld, false);
      assert.equal(state.donation.allocatedQuantity, 0);
      assert.equal(state.donation.status, "AVAILABLE");
    }
  );
});

test("a different recipient cannot cancel another recipient's accepted request", async () => {
  const requestDoc = makeRequest({
    status: "ACCEPTED",
    allocationHeld: true,
  });
  await withHarness(
    {
      actor: { _id: OTHER_DONOR_ID, role: "RECIPIENT", isVerified: true },
      donation: makeDonation({ allocatedQuantity: 4 }),
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/cancel`,
        { method: "PATCH", token: tokenFor(OTHER_DONOR_ID) }
      );
      assert.equal(response.status, 404);
      assert.equal(requestDoc.status, "ACCEPTED");
      assert.equal(state.donation.allocatedQuantity, 4);
    }
  );
});

test("collection requires the owning donor and an accepted request", async () => {
  const requestDoc = makeRequest({
    status: "ACCEPTED",
    allocationHeld: true,
  });
  await withHarness(
    {
      actor: { _id: OTHER_DONOR_ID, role: "DONOR" },
      donation: makeDonation({ allocatedQuantity: 4 }),
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/collect`,
        { method: "PATCH", token: tokenFor(OTHER_DONOR_ID) }
      );

      assert.equal(response.status, 404);
      assert.equal(requestDoc.status, "ACCEPTED");
      assert.equal(state.donation.collectedQuantity, 0);
    }
  );
});

test("only accepted requests can be collected and collected requests cannot be collected twice", async () => {
  for (const status of ["PENDING", "REJECTED", "CANCELLED", "COLLECTED"]) {
    const requestDoc = makeRequest({
      status,
      allocationHeld: status === "COLLECTED",
    });
    await withHarness(
      {
        actor: { _id: DONOR_ID, role: "DONOR" },
        donation: makeDonation({ allocatedQuantity: 4 }),
        requests: [requestDoc],
      },
      async (state) => {
        const response = await request(
          appServer,
          `/api/requests/${REQUEST_ONE_ID}/collect`,
          { method: "PATCH", token: tokenFor(DONOR_ID) }
        );
        assert.equal(response.status, 409);
        assert.equal(state.donation.collectedQuantity, 0);
      }
    );
  }
});

test("partial request collection keeps the donation reserved until fully collected", async () => {
  const first = makeRequest({
    _id: REQUEST_ONE_ID,
    requestedQuantity: 4,
    status: "ACCEPTED",
    allocationHeld: true,
  });

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      donation: makeDonation({
        allocatedQuantity: 10,
        status: "FULLY_RESERVED",
      }),
      requests: [first],
    },
    async (state) => {
      const partial = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/collect`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );

      assert.equal(partial.status, 200);
      assert.equal(first.status, "COLLECTED");
      assert.equal(state.donation.collectedQuantity, 4);
      assert.equal(state.donation.allocatedQuantity, 10);
      assert.equal(state.donation.status, "FULLY_RESERVED");
    }
  );
});

test("donation becomes COMPLETED only after aggregate collection reaches total", async () => {
  const first = makeRequest({
    _id: REQUEST_ONE_ID,
    requestedQuantity: 4,
    status: "ACCEPTED",
    allocationHeld: true,
  });

  const second = makeRequest({
    _id: REQUEST_TWO_ID,
    requestedQuantity: 6,
    status: "ACCEPTED",
    allocationHeld: true,
  });

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      donation: makeDonation({
        allocatedQuantity: 10,
        status: "FULLY_RESERVED",
      }),
      requests: [first, second],
    },
    async (state) => {
      const collectFirst = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/collect`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );
      assert.equal(collectFirst.status, 200);
      assert.equal(state.donation.collectedQuantity, 4);
      assert.equal(state.donation.status, "FULLY_RESERVED");

      const collectSecond = await request(
        appServer,
        `/api/requests/${REQUEST_TWO_ID}/collect`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );
      assert.equal(collectSecond.status, 200);
      assert.equal(state.donation.collectedQuantity, 10);
      assert.equal(state.donation.allocatedQuantity, 10);
      assert.equal(state.donation.status, "COMPLETED");
      assert.equal(first.status, "COLLECTED");
      assert.equal(second.status, "COLLECTED");
    }
  );
});

test("expired donations cannot be collected", async () => {
  const requestDoc = makeRequest({
    status: "ACCEPTED",
    allocationHeld: true,
  });
  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      donation: makeDonation({
        allocatedQuantity: 4,
        expiryDate: new Date("2020-01-01T00:00:00.000Z"),
        status: "EXPIRED",
      }),
      requests: [requestDoc],
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/collect`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );
      assert.equal(response.status, 409);
      assert.equal(requestDoc.status, "ACCEPTED");
      assert.equal(state.donation.collectedQuantity, 0);
      assert.equal(state.donation.status, "EXPIRED");
    }
  );
});

test("transaction failure rolls back allocation and request state", async () => {
  const requestDoc = makeRequest({ requestedQuantity: 4 });

  await withHarness(
    {
      actor: { _id: DONOR_ID, role: "DONOR" },
      requests: [requestDoc],
      failRequestSave: true,
    },
    async (state) => {
      const response = await request(
        appServer,
        `/api/requests/${REQUEST_ONE_ID}/accept`,
        { method: "PATCH", token: tokenFor(DONOR_ID) }
      );

      assert.equal(response.status, 500);
      assert.equal(response.body.message, "Internal server error");
      assert.equal(response.body.stack, undefined);
      assert.equal(state.donation.allocatedQuantity, 0);
      assert.equal(state.donation.status, "AVAILABLE");
      assert.equal(requestDoc.status, "PENDING");
      assert.equal(requestDoc.allocationHeld, false);
    }
  );
});
