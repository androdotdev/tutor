import { describe, test, expect } from "bun:test";
import {
  createApp,
  setupGetRoute,
  setupPostRoute,
  startServer,
  mountLoggingMiddleware,
} from "../exercise/index.js";

describe("createApp", () => {
  test("returns an object with get, post, listen, and use methods", () => {
    const app = createApp();
    if (typeof app !== "object" || app === null) {
      expect(true).toBe(false);
      return;
    }
    expect(typeof app.get).toBe("function");
    expect(typeof app.post).toBe("function");
    expect(typeof app.listen).toBe("function");
    expect(typeof app.use).toBe("function");
  });
});

describe("setupGetRoute", () => {
  test("calls app.get with the provided path and handler", () => {
    const calls = [];
    const app = {
      get: (path, handler) => calls.push({ path, handler }),
      post: () => {},
      listen: () => {},
      use: () => {},
    };
    const handler = () => {};
    setupGetRoute(app, "/greet", handler);
    expect(calls.length).toBe(1);
    expect(calls[0].path).toBe("/greet");
    expect(calls[0].handler).toBe(handler);
  });
});

describe("setupPostRoute", () => {
  test("calls app.post with the provided path and handler", () => {
    const calls = [];
    const app = {
      get: () => {},
      post: (path, handler) => calls.push({ path, handler }),
      listen: () => {},
      use: () => {},
    };
    const handler = () => {};
    setupPostRoute(app, "/data", handler);
    expect(calls.length).toBe(1);
    expect(calls[0].path).toBe("/data");
    expect(calls[0].handler).toBe(handler);
  });
});

describe("startServer", () => {
  test("calls app.listen and returns a server object with the given port", () => {
    const calls = [];
    const app = {
      get: () => {},
      post: () => {},
      listen: (port, cb) => calls.push({ port, cb }),
      use: () => {},
    };
    const server = startServer(app, 3000);
    expect(calls.length).toBe(1);
    expect(calls[0].port).toBe(3000);
    expect(typeof server).toBe("object");
    expect(server.port).toBe(3000);
  });
});

describe("mountLoggingMiddleware", () => {
  test("calls app.use with a middleware function", () => {
    const calls = [];
    const app = {
      get: () => {},
      post: () => {},
      listen: () => {},
      use: (fn) => calls.push(fn),
    };
    mountLoggingMiddleware(app);
    expect(calls.length).toBe(1);
    expect(typeof calls[0]).toBe("function");
  });
});
