import { it, expect } from "vitest";
import { once } from "node:events";
import { createServer } from "node:http";
import { probeRelease } from "../release-health.js";
it("rehearses health on loopback and catches stale asset bytes", async () => {
  const page = '<script src="/assets/study.js"></script>';
  const artifact = {
    id: "web",
    files: new Map([
      ["index.html", page],
      ["assets/study.js", "B"],
    ]),
  };
  let body = "B";
  const http = createServer((req, res) =>
    res.end(
      req.url === "/api/health"
        ? '{"ok":true}'
        : req.url === "/admin"
          ? page
          : body,
    ),
  );
  http.listen(0, "127.0.0.1");
  await once(http, "listening");
  try {
    expect(await probeRelease(artifact, http.address().port)).toBe(true);
    body = "A";
    expect(await probeRelease(artifact, http.address().port)).toBe(false);
    expect(await probeRelease(artifact, "evil")).toBe(false);
  } finally {
    http.close();
  }
});
