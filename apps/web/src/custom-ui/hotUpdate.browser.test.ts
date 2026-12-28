import { expect, it } from "vite-plus/test";
import JSZip from "jszip";
import { stubGlobal } from "../../test/render";
import { commitUpdate, currentEntry, unpackUpdate } from "./hotUpdate";
import { parseRelease, verifiedAsset } from "./releaseCheck";

const bytes = (s: string) => new TextEncoder().encode(s);
const tag = "v0.5.4";
const digest = "sha256:" + "a".repeat(64);
it("reads optional compatibility notes and rechecks conflicts before installation", async () => {
  const data = {
    tag_name: tag,
    draft: false,
    prerelease: false,
    assets: [{ name: "Your-Code-" + tag + ".zip", state: "uploaded", size: 3, digest }],
  };
  const row = { frontend: tag, tested: ["0.1.18"], incompatible: ["0.1.19"] };
  const body = "Notes\n<!-- your-code-compat " + JSON.stringify([row]) + " -->";
  expect(parseRelease({ ...data, body }).compatibility).toEqual([row]);
  expect(
    parseRelease({ ...data, body: body.replace("0.1.18", "0.1.19") }).compatibility,
  ).toBeUndefined();
  expect(parseRelease({ ...data, body: "<!-- your-code-compat [oops] -->" }).zip).toBe(true);
  using _fetch = stubGlobal("fetch", async () => Response.json({ ...data, body }));
  await expect(verifiedAsset("v0.5.3", tag, ["0.1.18", "0.1.19"])).rejects.toThrow();
});
it("pins the release, requires a GitHub digest and ignores external asset URLs", async () => {
  const asset = {
    name: "Your-Code-v0.5.4.zip",
    state: "uploaded",
    size: 333,
    digest,
    browser_download_url: "https://example.invalid/bad",
  };
  using _fetch = stubGlobal("fetch", async () =>
    Response.json({ tag_name: tag, draft: false, prerelease: false, assets: [asset] }),
  );
  expect(await verifiedAsset("v0.5.3", tag)).toEqual({
    url: "https://github.com/iccsPr1nce/your-code/releases/download/v0.5.4/Your-Code-v0.5.4.zip",
    size: 333,
    digest,
  });
  await expect(verifiedAsset(tag, tag)).rejects.toThrow();
  await expect(verifiedAsset("v0.5.2", "v0.5.3")).rejects.toThrow();
  asset.digest = "";
  await expect(verifiedAsset("v0.5.3", tag)).rejects.toThrow();
});

async function archive(extra?: string) {
  const zip = new JSZip();
  const prefix = "Your-Code-" + tag + "/";
  for (const [path, data] of Object.entries({
    "index.html": '<script type="module" src="/assets/index.js"></script>',
    "assets/index.js": "ok",
    "third-party-licenses.json": "[]",
    "README.txt": "# Your Code " + tag + "\r\n",
  }))
    zip.file(prefix + path, data, { createFolders: false });
  if (extra) zip.file(prefix + extra, "bad", { createFolders: false });
  const data = await zip.generateAsync({ type: "arraybuffer" });
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
  return {
    data: new Uint8Array(data),
    hash: "sha256:" + Array.from(hash, (n) => n.toString(16).padStart(2, "0")).join(""),
  };
}
it("checks the ZIP before accepting a versioned frontend", async () => {
  const a = await archive();
  expect((await unpackUpdate(tag, a.data, a.hash)).size).toBe(4);
  await expect(unpackUpdate(tag, a.data, digest)).rejects.toThrow("Checksum");
  await expect(unpackUpdate("v0.5.3", a.data, a.hash)).rejects.toThrow();
  for (const path of [
    "../outside",
    "assets/test:stream",
    "assets/INDEX.js",
    "assets/NUL.js",
    "config.json",
  ]) {
    const bad = await archive(path);
    await expect(unpackUpdate(tag, bad.data, bad.hash)).rejects.toThrow();
  }
});

async function fixture() {
  const root = await navigator.storage.getDirectory();
  const name = "yc-updater-" + crypto.getRandomValues(new Uint32Array(1))[0];
  const dir = await root.getDirectoryHandle(name, { create: true });
  async function put(path: string, text: string) {
    const handle = await dir.getFileHandle(path, { create: true });
    const writer = await handle.createWritable();
    await writer.write(text);
    await writer.close();
    return handle;
  }
  const entry = await put("index.html", "old");
  const guide = await put("README.txt", "old guide");
  return {
    dir,
    entry,
    guide,
    bytes: bytes("old"),
    async [Symbol.asyncDispose]() {
      await root.removeEntry(name, { recursive: true });
    },
  };
}
it("rejects an inactive copy even with an identical index", async () => {
  await using lab = await fixture();
  using _fetch = stubGlobal("fetch", async () => new Response("old"));
  await expect(currentEntry(lab.dir)).rejects.toThrow("Inactive folder");
  expect(await (await lab.entry.getFile()).text()).toBe("old");
});
it("keeps the previous entry and restores overwritten files when staging fails", async () => {
  await using lab = await fixture();
  const assets = await lab.dir.getDirectoryHandle("assets", { create: true });
  await assets.getDirectoryHandle("conflict", { create: true });
  const files = new Map([
    ["index.html", bytes("new")],
    ["README.txt", bytes("new guide")],
    ["assets/conflict", bytes("bad")],
  ]);
  await expect(commitUpdate(lab, files, () => {})).rejects.toThrow();
  expect(await (await lab.entry.getFile()).text()).toBe("old");
  expect(await (await lab.guide.getFile()).text()).toBe("old guide");
});
