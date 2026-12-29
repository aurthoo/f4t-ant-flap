const http = require("node:http");
const fs = require("node:fs");
const path = require("node:path");

const DIST = path.resolve(__dirname, "..", "dist");
const HARNESS = path.resolve(__dirname, "mock-room.html");
const PORT = 6969;

const TYPES = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".json": "application/json; charset=utf-8",
};

const APP_ROUTES = new Set(["/owner", "/guest", "/spectator"]);

const server = http.createServer((request, response) => {
  const url = decodeURIComponent((request.url || "/").split("?")[0]);

  let file;
  if (url === "/harness" || url === "/harness.html") {
    file = HARNESS;
  } else if (APP_ROUTES.has(url)) {
    file = path.join(DIST, "index.html");
  } else {
    file = path.join(DIST, url);
  }

  if (!file.startsWith(DIST) && file !== HARNESS) {
    response.writeHead(403, { "content-type": "text/plain" });
    response.end("forbidden");
    return;
  }

  fs.readFile(file, (error, data) => {
    if (error) {
      response.writeHead(404, { "content-type": "text/plain" });
      response.end("not found");
      return;
    }
    response.writeHead(200, {
      "content-type": TYPES[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
    });
    response.end(data);
  });
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`Ant Flap mock room: http://localhost:${PORT}/harness`);
});