const assert = require("node:assert/strict");
const http = require("node:http");
const test = require("node:test");
const express = require("express");
const mongoose = require("mongoose");

const originalNodeEnv = process.env.NODE_ENV;
process.env.NODE_ENV = "production";

const app = require("../app");
const { errorHandler } = require("../middleware/errorMiddleware");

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
    const responseHandler = (response) => {
      let responseBody = "";
      response.setEncoding("utf8");
      response.on("data", (chunk) => {
        responseBody += chunk;
      });
      response.on("end", () => {
        try {
          resolve({
            status: response.statusCode,
            body: JSON.parse(responseBody),
          });
        } catch (error) {
          reject(error);
        }
      });
    };

    const req = http.request(
      {
        hostname: "127.0.0.1",
        port: server.address().port,
        path,
        method,
        headers,
      },
      responseHandler
    );

    req.on("error", reject);
    if (body !== undefined) {
      req.write(body);
    }
    req.end();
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
  }
});

test("GET /api/health returns 200 when MongoDB is connected", async () => {
  const previousReadyState = mongoose.connection.readyState;

  try {
    mongoose.connection.readyState = 1;
    const response = await request(appServer, "/api/health");

    assert.equal(response.status, 200);
    assert.deepEqual(response.body, {
      success: true,
      statusCode: 200,
      message: "FoodLoop API is running",
    });
  } finally {
    mongoose.connection.readyState = previousReadyState;
  }
});

test("GET /api/health returns 503 when MongoDB is disconnected", async () => {
  const previousReadyState = mongoose.connection.readyState;

  try {
    mongoose.connection.readyState = 0;
    const response = await request(appServer, "/api/health");

    assert.equal(response.status, 503);
    assert.deepEqual(response.body, {
      success: false,
      statusCode: 503,
      message: "Database unavailable",
    });
  } finally {
    mongoose.connection.readyState = previousReadyState;
  }
});

test("GET /unknown returns a JSON 404", async () => {
  const response = await request(appServer, "/unknown");

  assert.equal(response.status, 404);
  assert.deepEqual(response.body, {
    success: false,
    statusCode: 404,
    message: "Route not found: /unknown",
  });
});

test("malformed JSON returns a clean JSON error", async () => {
  const response = await request(appServer, "/unknown", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{",
  });

  assert.equal(response.status, 400);
  assert.deepEqual(response.body, {
    success: false,
    statusCode: 400,
    message: "Malformed JSON request body",
  });
});

test("unexpected errors return a generic JSON 500 response", async () => {
  const errorApp = express();
  errorApp.get("/unexpected", () => {
    throw new Error("Internal test detail");
  });
  errorApp.use(errorHandler);

  const errorServer = await listen(errorApp);

  try {
    const response = await request(errorServer, "/unexpected");

    assert.equal(response.status, 500);
    assert.deepEqual(response.body, {
      success: false,
      statusCode: 500,
      message: "Internal server error",
    });
  } finally {
    await close(errorServer);
  }
});
