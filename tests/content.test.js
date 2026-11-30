import { test } from "node:test";
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";

const chrome = [
  process.env.CHROME_BIN,
  process.env.ProgramFiles && path.join(process.env.ProgramFiles, "Google/Chrome/Application/chrome.exe"),
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome", "/usr/bin/chromium", "/usr/bin/chromium-browser",
].find((file) => file && existsSync(file));

test("read-only public route observer in a local Chrome fixture", {
  skip: !chrome && "Set CHROME_BIN to the Chrome or Chromium executable to run this check",
  timeout: 45000,
}, async (t) => {
  const [fixture, extension] = await Promise.all([
    readFile(new URL("./route-fixture.html", import.meta.url), "utf8"),
    readFile(new URL("../extension/content.js", import.meta.url), "utf8"),
  ]);
  const temp = await mkdtemp(path.join(tmpdir(), "shuttle-booking-test-"));
  try {
    const file = path.join(temp, "test.html");
    await writeFile(file, fixture.replace("/* REPLACE_WITH_CONTENT_SCRIPT */", () => extension));
    const { stdout } = await promisify(execFile)(chrome, [
      "--headless=new", "--disable-background-networking", "--disable-sync", "--disable-component-update",
      "--no-first-run", "--no-default-browser-check", "--user-data-dir=" + path.join(temp, "profile"),
      "--dump-dom", pathToFileURL(file).href,
    ], { windowsHide: true, maxBuffer: 1e6, timeout: 35000 });
    const encoded = stdout.match(/<output id="test-results">([A-Za-z0-9+/=]+)<\/output>/)?.[1];
    assert.ok(encoded, "Chrome did not complete the local booking fixture");
    const checks = JSON.parse(Buffer.from(encoded, "base64").toString("utf8"));
    assert.equal(checks.length, 17);
    for (const item of checks) await t.test(item.name, () => assert.ok(item.pass, item.error));
  } finally {
    await rm(temp, { recursive: true, force: true, maxRetries: 3 });
  }
});
