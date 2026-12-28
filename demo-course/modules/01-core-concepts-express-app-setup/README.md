# Core Concepts & Express App Setup

When you begin building web applications with Express.js, the first step is always the same: create an application instance, attach the pieces that respond to HTTP requests, and start the server. This module covers the foundational mechanics that every Express program relies on. You will learn how `express()` produces an application instance, how `app.listen()` binds a server to a port, how `app.get()` and `app.post()` register route handlers, why Express is intentionally unopinionated, and how to mount middleware and routes onto the application.

## Why this matters

Express is one of the most widely used Node.js frameworks because it provides a minimal, flexible foundation. Rather than dictating how you structure your code, Express gives you a small API surface and lets you decide how to organize routes, middleware, and servers. Mastering the app instance and its core methods is essential because every Express program begins with the same three steps: create the app, define behavior, and start the server. If you do not understand how these pieces fit together, you will struggle to debug routing issues or add middleware later.

## The application instance

The entry point to any Express program is `const app = express();`. This function returns an application instance—an object that acts as both a router and a server. You use this single object to register routes, mount middleware, and eventually start listening for connections.

```js
const express = require("express");
const app = express();
```

The `app` object is unopinionated by design. It does not force you to use a particular template engine, database, or project layout. It simply provides the methods you need to handle HTTP. Because Express is minimalist, the `app` instance is the only global-like object you need to interact with during setup.

## Server binding with app.listen()

Once routes and middleware are in place, you start the server by calling `app.listen(port, callback)`. This method binds the underlying Node.js HTTP server to the specified port and begins accepting connections. The callback typically logs a message confirming that the server is running.

```js
app.listen(3000, () => {
  console.log("Server listening on port 3000");
});
```

If the port is already in use, `listen()` will throw an error. In development it is common to choose an available port or pass `0` to let the operating system assign one dynamically. Always handle this gracefully so your application does not crash on startup.

## Route handlers

Express distinguishes between different HTTP methods. You register handlers for specific methods using `app.get(path, handler)` for GET requests and `app.post(path, handler)` for POST requests. Each handler receives `(req, res)` objects, though in simple cases you may only need to call `res.send()` or `res.json()`.

```js
app.get("/", (req, res) => {
  res.send("Welcome!");
});

app.post("/echo", (req, res) => {
  res.json(req.body);
});
```

A common pitfall is forgetting that route handlers are functions. If you pass an object or an undefined value, Express will throw a type error when it tries to invoke the handler. Another pitfall is mismatching the HTTP method: a route registered with `app.get()` will not respond to POST requests, and vice versa.

## Unopinionated minimalist framework

Express does not enforce a particular architecture. You can keep everything in a single file or split routes into modules. You can use any view engine or omit views entirely. This minimalism is a strength, but it also means you must explicitly mount middleware and routes. Nothing happens automatically. The framework stays out of your way, which is why understanding the explicit steps of creating the app, adding routes, and starting the server is so important.

## Mounting middleware and routes

Middleware functions are functions that have access to the request and response objects and the `next` function. You mount them on the app with `app.use(middleware)`. Routes are also mounted this way; `app.get()` and `app.post()` are shorthand for `app.use()` combined with method-specific matching.

```js
app.use((req, res, next) => {
  console.log("Request received");
  next();
});
```

Because Express is unopinionated, you decide the order in which middleware runs. The sequence matters: middleware added earlier executes before later middleware. If you mount a logging middleware after your routes, it will not see the initial request processing.

## Running the grader

After you edit `exercise/index.js`, run the test suite from the module root with:

```bash
bun test
```

This invokes `bun:test` and executes every `.test.js` file in the module. Initially the tests will fail because the exercise stubs are empty. Your goal is to fill in the implementations so that each assertion passes. Read the failing output carefully; it tells you exactly which behavior is missing.

## Task structure

Each task follows a simple pattern:

1. **Setup**: Open `exercise/index.js` and read the stub for the function you need to implement.
2. **Concept**: Study the relevant section of this README to understand the Express API and the expected behavior.
3. **Task**: Implement the function so the corresponding test in `tests/index.test.js` passes.

Work through the exercises in order. The first exercise asks you to create the application instance, the next ones ask you to register routes, then start the server, and finally mount middleware.

## Feynman self-check

Before moving on, try to explain these ideas in your own words:

- What does `express()` return, and why is it called an application instance?
- What is the difference between calling `app.listen()` and defining a route with `app.get()`?
- Why does Express not force you to use a specific project structure?
- How does `app.use()` relate to `app.get()` and `app.post()`?

If you can answer these without looking at the README, you are ready to proceed.
