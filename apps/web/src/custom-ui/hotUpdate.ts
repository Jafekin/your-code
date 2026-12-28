import { verifiedAsset } from "./releaseCheck";

type Bytes = Uint8Array<ArrayBuffer>;
type Directory = FileSystemDirectoryHandle & {
  requestPermission(options: { mode: "readwrite" }): Promise<PermissionState>;
};
type Picker = { showDirectoryPicker?: (options: { mode: "readwrite" }) => Promise<Directory> };
export type InstallStep =
  | "updateFolder"
  | "updateDownloading"
  | "updateVerifying"
  | "updateWriting"
  | "updateReloading";
const mode = { mode: "readwrite" } as const;
const index = "index.html";
const mib = 1024 * 1024;

export function supportsHotUpdate() {
  return (
    location.origin === "t3code://app" &&
    window.desktopBridge?.isCustomFrontend?.() === true &&
    !!window.desktopBridge.readMedia &&
    !!(window as Picker).showDirectoryPicker &&
    !!navigator.locks
  );
}

// Store the handle, never a path. Permission may revert to "prompt" on reload.
async function directoryCache(value?: Directory | null): Promise<Directory | undefined> {
  const db = await new Promise<IDBDatabase>((resolve, reject) => {
    const open = indexedDB.open("your-code:updates", 1);
    open.onupgradeneeded = () => open.result.createObjectStore("settings");
    open.onsuccess = () => resolve(open.result);
    open.onerror = () => reject(open.error);
  });
  try {
    return await new Promise<Directory | undefined>((resolve, reject) => {
      const tx = db.transaction("settings", value === undefined ? "readonly" : "readwrite");
      const table = tx.objectStore("settings");
      const read = value === undefined ? table.get("folder") : null;
      if (value === null) table.delete("folder");
      else if (value) table.put(value, "folder");
      tx.oncomplete = () => resolve(read?.result);
      tx.onabort = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function sha(bytes: Bytes) {
  const hash = await crypto.subtle.digest("SHA-256", bytes);
  return (
    "sha256:" + Array.from(new Uint8Array(hash), (n) => n.toString(16).padStart(2, "0")).join("")
  );
}

export async function unpackUpdate(tag: string, bytes: Bytes, digest: string) {
  if ((await sha(bytes)) !== digest) throw new Error("Checksum mismatch");
  const [{ boundedZip }, { checkZipDirectory }] = await Promise.all([
    import("@t3tools/client-runtime/zip/bounded-zip"),
    import("@t3tools/client-runtime/zip/directory"),
  ]);
  const { entries } = checkZipDirectory(bytes.buffer, 4096);
  if (!entries) throw new Error("Unsupported archive");
  const archive = await boundedZip(bytes.buffer, 64 * mib, {
    maxFileBytes: 256 * mib,
    totalLimit: 384 * mib,
    maxEntries: 4096,
  });
  const prefix = "Your-Code-" + tag + "/";
  if (entries.length !== archive.size) throw new Error("Duplicate archive entry");
  const files = new Map<string, Bytes>();
  const seen = new Set<string>();
  for (const [name, entry] of archive) {
    const path = name.slice(prefix.length);
    if (
      !name.startsWith(prefix) ||
      entry.directory ||
      seen.has(path.toLowerCase()) ||
      !/^(?:assets\/.+|index\.html|epub-preview\.html|manifest\.webmanifest|third-party-licenses\.json|LICENSE|README\.txt|(?:icon-|favicon-|apple-touch-icon)[\w-]*\.png|favicon\.ico)$/.test(
        path,
      ) ||
      path
        .split("/")
        .some(
          (part) =>
            !/^[\w-][\w.-]*$/.test(part) ||
            part.endsWith(".") ||
            /^(?:con|prn|aux|nul|com\d|lpt\d)(?:\.|$)/i.test(part),
        )
    )
      throw new Error("Invalid package path");
    seen.add(path.toLowerCase());
    files.set(path, entry.bytes);
  }
  const html = new TextDecoder().decode(files.get(index));
  const guide = new TextDecoder().decode(files.get("README.txt"));
  const scripts = [...html.matchAll(/<script\b[^>]*\bsrc="\/(assets\/[^"]+)"/g)];
  if (
    !guide.startsWith("# Your Code " + tag + "\r\n") &&
    !guide.startsWith("# Your Code " + tag + "\n")
  )
    throw new Error("Unexpected package version");
  if (
    !files.has("third-party-licenses.json") ||
    !scripts.length ||
    scripts.some((m) => !files.has(m[1]!))
  )
    throw new Error("Incomplete frontend");
  return files;
}

async function write(file: FileSystemFileHandle, bytes: Bytes) {
  const stream = await file.createWritable();
  try {
    await stream.write(bytes);
    await stream.close();
  } catch (error) {
    await stream.abort().catch(() => undefined);
    throw error;
  }
}

async function read(file: FileSystemFileHandle) {
  const snapshot = await file.getFile();
  if (snapshot.size > 64 * mib) throw new Error("Unexpected file size");
  return new Uint8Array(await snapshot.arrayBuffer());
}

export async function currentEntry(dir: FileSystemDirectoryHandle) {
  const entry = await dir.getFileHandle(index);
  const bytes = await read(entry);
  const served = await fetch("/index.html", { cache: "no-store" });
  if (!served.ok || (await sha(new Uint8Array(await served.arrayBuffer()))) !== (await sha(bytes)))
    throw new Error("Wrong folder");
  // Identical copies may exist. Only a nonce served by T3 proves which one is active.
  const token = Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) =>
    n.toString(16).padStart(8, "0"),
  ).join("");
  const name = "yc-check-" + token + ".txt";
  const proof = await dir.getFileHandle(name, { create: true });
  try {
    await write(proof, new TextEncoder().encode(token));
    const response = await fetch("/" + name, { cache: "no-store" });
    if (!response.ok || (await response.text()) !== token) throw new Error("Inactive folder");
  } finally {
    await dir.removeEntry(name);
  }
  return { entry, bytes };
}

async function authorize() {
  const saved = await directoryCache().catch(() => undefined);
  try {
    const dir = saved ?? (await (window as Picker).showDirectoryPicker!(mode));
    if ((await dir.requestPermission(mode)) !== "granted") throw new Error("Permission denied");
    const current = await currentEntry(dir);
    if (!saved) await directoryCache(dir).catch(() => undefined);
    return { dir, ...current };
  } catch (error) {
    if (saved) await directoryCache(null).catch(() => undefined);
    throw error;
  }
}

export async function commitUpdate(
  current: { dir: FileSystemDirectoryHandle; entry: FileSystemFileHandle; bytes: Bytes },
  files: ReadonlyMap<string, Bytes>,
  progress: (count: number, total: number) => void,
) {
  const { dir, entry, bytes } = current;
  const next = files.get(index);
  if (!next) throw new Error("No entry");
  const originals: [FileSystemFileHandle, Bytes][] = [];
  let count = 0;
  const folders = new Map<string, FileSystemDirectoryHandle>([["", dir]]);
  try {
    for (const [path, content] of files) {
      if (path === index) continue;
      let folder: FileSystemDirectoryHandle = dir;
      const parts = path.split("/");
      const name = parts.pop()!;
      let prefix = "";
      for (const part of parts) {
        prefix += part + "/";
        folder = folders.get(prefix) ?? (await folder.getDirectoryHandle(part, { create: true }));
        folders.set(prefix, folder);
      }
      const target = await folder.getFileHandle(name, { create: true });
      const existing = await read(target);
      if (existing.length !== content.length || (await sha(existing)) !== (await sha(content))) {
        // Content-addressed assets still needed by the previous entry are immutable.
        if (existing.length && path.startsWith("assets/")) throw new Error("Asset conflict");
        if (existing.length) originals.push([target, existing]);
        await write(target, content);
        if ((await sha(await read(target))) !== (await sha(content)))
          throw new Error("Write mismatch");
      }
      count++;
      if (count % 25 === 0) progress(count, files.size);
    }
    const active = await currentEntry(dir);
    if ((await sha(active.bytes)) !== (await sha(bytes))) throw new Error("Frontend changed");
    // The watcher reloads as soon as the new entry closes. Keep previous chunks
    // available to windows on the prior version, and retain the previous entry.
    const backup = await dir.getFileHandle("yc-previous-index.html", { create: true });
    await write(backup, bytes);
    await write(entry, next);
  } catch (error) {
    await Promise.allSettled(originals.map(([target, original]) => write(target, original)));
    throw error;
  }
}

export async function installUpdate(
  current: string,
  tag: string,
  progress: (step: InstallStep, detail?: string) => void,
  backends: readonly string[] = [],
) {
  if (!supportsHotUpdate()) throw new Error("Unsupported");
  await navigator.locks.request("your-code:install", { ifAvailable: true }, async (lock) => {
    if (!lock) throw new Error("Already updating");
    progress("updateFolder");
    const folder = await authorize();
    progress("updateDownloading");
    const asset = await verifiedAsset(current, tag, backends);
    const result = await window.desktopBridge!.readMedia(asset.url);
    if (!result || result.status !== 200 || result.data.byteLength !== asset.size)
      throw new Error("Download failed");
    progress("updateVerifying");
    const files = await unpackUpdate(tag, new Uint8Array(result.data), asset.digest);
    progress("updateWriting");
    await commitUpdate(folder, files, (n, total) => progress("updateWriting", n + "/" + total));
    progress("updateReloading");
  });
}
