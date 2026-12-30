/**
 * Network edge for the stand-ins. Sends the services' real hostnames to local
 * servers and refuses every other host outside this machine. node-fetch (the
 * Google libraries) uses https.request; Slack and Claude use fetch.
 *
 * Loaded with `node --import` in the sandbox's child processes, where STANDIN_ROUTES
 * holds {"host": "http://127.0.0.1:port"} and .env files are hidden. The app's own
 * code knows nothing about this.
 */
import fs from "node:fs";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import path from "node:path";

const LOCAL = /^(localhost|127(\.\d+){3}|::1|::|0\.0\.0\.0|::ffff:127(\.\d+){3}|.*\.localhost)$/i;

const blockedError = (host) =>
  Object.assign(new Error(`Blocked by the sandbox: no connection to ${host} is allowed.`), { code: "ENOTFOUND" });

function hideEnvFiles() {
  const hidden = (file) => typeof file !== "number" && /^\.env(\..+)?$/.test(path.basename(String(file)));
  for (const name of ["statSync", "readFileSync", "existsSync"]) {
    const real = fs[name];
    fs[name] = function (file, ...rest) {
      if (!hidden(file)) return real.call(this, file, ...rest);
      if (name === "existsSync") return false;
      throw Object.assign(new Error(`ENOENT: ${String(file)}`), { code: "ENOENT" });
    };
  }
}

/** @returns a function that puts the network back. */
export function redirectNetwork(routes) {
  const original = { request: https.request, fetch: globalThis.fetch, connect: net.Socket.prototype.connect };

  net.Socket.prototype.connect = function (...args) {
    // Node passes its own normalized [options, callback] array through here.
    const first = Array.isArray(args[0]) ? args[0][0] : args[0];
    const options = typeof first === "object" && first ? first : { port: first, host: args[1] };
    const host = typeof options.host === "string" ? options.host : "localhost";
    if (options.path || LOCAL.test(host)) return original.connect.apply(this, args);
    process.nextTick(() => this.destroy(blockedError(host)));
    return this;
  };

  https.request = function (input, options, callback) {
    const target = typeof input === "string" || input instanceof URL ? new URL(String(input)) : null;
    const standin = target && routes[target.host];
    if (!standin) return original.request.call(this, input, options, callback);
    const headers = { ...options.headers, host: new URL(standin).host, "x-standin-host": target.host };
    return http.request(
      new URL(`${target.pathname}${target.search}`, standin),
      { method: options.method, headers, signal: options.signal },
      callback,
    );
  };

  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const standin = routes[url.host];
    if (!standin) return original.fetch(input, init);
    const request = new Request(input, init);
    const headers = new Headers(request.headers);
    headers.set("x-standin-host", url.host);
    return original.fetch(new URL(`${url.pathname}${url.search}`, standin), {
      method: request.method,
      headers,
      body: request.method === "GET" || request.method === "HEAD" ? undefined : await request.arrayBuffer(),
      signal: init?.signal ?? request.signal,
    });
  };

  return () => {
    https.request = original.request;
    globalThis.fetch = original.fetch;
    net.Socket.prototype.connect = original.connect;
  };
}

if (process.env.STANDIN_ROUTES) {
  hideEnvFiles();
  redirectNetwork(JSON.parse(process.env.STANDIN_ROUTES));
}
