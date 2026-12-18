/**
 * Image generation clients for Gemini Native, OpenAI Images, and OpenAI Chat endpoints.
 * Pure TypeScript + optional browser Canvas downscaling. Accepts custom `fetchImpl` for unit tests.
 */

import { PROTOCOL_PRESETS, type IconGenConfig } from "./config";

export interface GeneratedIconResult {
  readonly dataUrl: string;
  readonly mimeType: string;
  readonly rawFormat?: string | undefined;
  readonly model?: string | undefined;
  readonly environmentId?: string | undefined;
}

export type FetchLike = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export function uint8ArrayToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(bytes).toString("base64");
  }
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function toDataUrl(base64: string, mimeType = "image/png"): string {
  const cleanB64 = String(base64)
    .trim()
    .replace(/^data:[^;]+;base64,/i, "");
  return `data:${mimeType || "image/png"};base64,${cleanB64}`;
}

function extractMimeFromDataUrl(dataUrl: string | null | undefined): string {
  const match = /^data:([^;,]+)[;,]/i.exec(dataUrl ?? "");
  return match?.[1] ?? "image/png";
}

function stripTrailingSlashes(url: string | null | undefined): string {
  return String(url ?? "")
    .trim()
    .replace(/\/+$/, "");
}

function getUrlPathname(url: string): string {
  try {
    return new URL(url).pathname.replace(/\/+$/, "");
  } catch {
    return "";
  }
}

function buildGeminiEndpoint(
  baseUrl: string,
  model: string,
  action: string,
  apiKey: string,
): string {
  let cleanBase = stripTrailingSlashes(baseUrl || PROTOCOL_PRESETS["gemini-native"].baseUrl);
  try {
    const parsed = new URL(cleanBase);
    const cleanPath = parsed.pathname.replace(/\/+$/, "");
    if (
      !/\/v1(?:beta)?$/i.test(cleanPath) &&
      parsed.hostname.includes("googleapis.com") &&
      !cleanPath
    ) {
      cleanBase = `${cleanBase}/v1beta`;
    }
  } catch {
    // Keep user-supplied base URL verbatim if relative or non-standard.
  }
  const cleanModel = String(model || PROTOCOL_PRESETS["gemini-native"].model)
    .trim()
    .replace(/^models\//i, "");
  const encodedModel = encodeURIComponent(cleanModel);
  const sep = cleanBase.includes("?") ? "&" : "?";
  return `${cleanBase}/models/${encodedModel}:${action}${sep}key=${encodeURIComponent(apiKey)}`;
}

function buildOpenAiEndpoint(baseUrl: string, defaultBase: string, suffix: string): string {
  const cleanBase = stripTrailingSlashes(baseUrl || defaultBase);
  if (cleanBase.endsWith(suffix)) return cleanBase;
  const pathname = getUrlPathname(cleanBase);
  if (!pathname) return `${cleanBase}/v1${suffix}`;
  return `${cleanBase}${suffix}`;
}

async function parseJsonSafe(
  response: Response,
): Promise<{ readonly json: unknown; readonly text: string }> {
  const text = await response.text();
  if (!text) return { json: null, text: "" };
  try {
    return { json: JSON.parse(text), text };
  } catch {
    return { json: null, text };
  }
}

function extractApiErrorMessage(status: number, json: unknown, text: string): string {
  const obj = json && typeof json === "object" ? (json as Record<string, unknown>) : null;
  const errObj =
    obj?.error && typeof obj.error === "object" ? (obj.error as Record<string, unknown>) : null;
  const firstArrErr =
    Array.isArray(json) &&
    json[0] &&
    typeof json[0] === "object" &&
    "error" in json[0] &&
    (json[0] as { error?: { message?: unknown } }).error?.message;
  const candidate = errObj?.message ?? obj?.message ?? firstArrErr ?? text;
  const normalized = typeof candidate === "string" ? candidate.trim() : "";
  if (normalized) return `HTTP ${status}: ${normalized.slice(0, 320)}`;
  return `HTTP ${status}`;
}

function extractImageReferenceFromText(text: string): string | null {
  if (!text.trim()) return null;
  const dataUriMatch = text.match(/data:image\/[a-zA-Z0-9.+-]+;base64,[A-Za-z0-9+/=]+/);
  if (dataUriMatch) return dataUriMatch[0];

  const markdownImgMatch = text.match(/!\[[^\]]*\]\((https?:\/\/[^\s)]+|data:image\/[^\s)]+)\)/i);
  if (markdownImgMatch?.[1]) return markdownImgMatch[1];

  const urlMatch = text.match(/https?:\/\/[^\s"'<>)]+/i);
  if (urlMatch) return urlMatch[0];

  return null;
}

export async function fetchRemoteImageAsDataUrl(
  url: string,
  fetchImpl: FetchLike,
  signal?: AbortSignal | undefined,
): Promise<string> {
  const response = await fetchImpl(url, { method: "GET", ...(signal ? { signal } : {}) });
  if (!response.ok) {
    throw new Error(`Failed to fetch generated image URL (HTTP ${response.status})`);
  }
  const contentTypeHeader = response.headers?.get?.("content-type") || "image/png";
  const mimeType = contentTypeHeader.split(";")[0]?.trim() || "image/png";
  const arrayBuf = await response.arrayBuffer();
  const base64 = uint8ArrayToBase64(new Uint8Array(arrayBuf));
  return toDataUrl(base64, mimeType);
}

async function resolveImageOutput(
  rawCandidate: unknown,
  fetchImpl: FetchLike,
  signal?: AbortSignal | undefined,
): Promise<GeneratedIconResult | null> {
  if (typeof rawCandidate !== "string") return null;
  const trimmed = rawCandidate.trim();
  if (!trimmed) return null;
  if (trimmed.startsWith("data:image/")) {
    return { dataUrl: trimmed, mimeType: extractMimeFromDataUrl(trimmed), rawFormat: "dataUrl" };
  }
  if (/^https?:\/\//i.test(trimmed)) {
    const dataUrl = await fetchRemoteImageAsDataUrl(trimmed, fetchImpl, signal);
    return { dataUrl, mimeType: extractMimeFromDataUrl(dataUrl), rawFormat: "url" };
  }
  const dataUrl = toDataUrl(trimmed, "image/png");
  return { dataUrl, mimeType: "image/png", rawFormat: "b64" };
}

async function generateViaGeminiNative(input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly fetchImpl: FetchLike;
  readonly signal?: AbortSignal | undefined;
}): Promise<GeneratedIconResult> {
  const { config, prompt, fetchImpl, signal } = input;
  const model = String(config.model || PROTOCOL_PRESETS["gemini-native"].model)
    .trim()
    .replace(/^models\//i, "");
  const isImagen = /^imagen-/i.test(model);

  if (isImagen) {
    const url = buildGeminiEndpoint(config.baseUrl, model, "predict", config.apiKey);
    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        instances: [{ prompt }],
        parameters: { sampleCount: 1, aspectRatio: "1:1" },
      }),
      ...(signal ? { signal } : {}),
    });
    const { json, text } = await parseJsonSafe(response);
    if (!response.ok) {
      throw new Error(extractApiErrorMessage(response.status, json, text));
    }
    const pred = (
      json as { predictions?: Array<{ bytesBase64Encoded?: string; mimeType?: string }> }
    )?.predictions?.[0];
    if (pred?.bytesBase64Encoded) {
      const mimeType = pred.mimeType || "image/png";
      return {
        dataUrl: toDataUrl(pred.bytesBase64Encoded, mimeType),
        mimeType,
        rawFormat: "imagen-bytes",
      };
    }
    throw new Error("Imagen response did not include predictions[0].bytesBase64Encoded");
  }

  const url = buildGeminiEndpoint(config.baseUrl, model, "generateContent", config.apiKey);
  const sendGenerateContent = async (includeImageConfig: boolean) => {
    const generationConfig = includeImageConfig
      ? { responseModalities: ["TEXT", "IMAGE"], imageConfig: { aspectRatio: "1:1" } }
      : { responseModalities: ["TEXT", "IMAGE"] };

    const response = await fetchImpl(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig,
      }),
      ...(signal ? { signal } : {}),
    });
    const parsed = await parseJsonSafe(response);
    return { response, ...parsed };
  };

  let attempt = await sendGenerateContent(true);
  const attemptErrMsg =
    (attempt.json as { error?: { message?: string } } | null)?.error?.message ?? "";
  if (
    !attempt.response.ok &&
    attempt.response.status === 400 &&
    /imageConfig|aspectRatio|Unknown name/i.test(`${attemptErrMsg} ${attempt.text}`)
  ) {
    attempt = await sendGenerateContent(false);
  }

  if (!attempt.response.ok) {
    throw new Error(extractApiErrorMessage(attempt.response.status, attempt.json, attempt.text));
  }

  const candidates =
    (
      attempt.json as {
        candidates?: Array<{
          content?: {
            parts?: Array<{
              inlineData?: { data?: string; mimeType?: string; mime_type?: string };
              inline_data?: { data?: string; mimeType?: string; mime_type?: string };
              text?: string;
            }>;
          };
        }>;
      } | null
    )?.candidates ?? [];

  for (const candidate of candidates) {
    const parts = candidate?.content?.parts ?? [];
    for (const part of parts) {
      const inline = part?.inlineData ?? part?.inline_data;
      if (inline?.data) {
        const mimeType = inline.mimeType || inline.mime_type || "image/png";
        return {
          dataUrl: toDataUrl(inline.data, mimeType),
          mimeType,
          rawFormat: "inlineData",
        };
      }
      if (typeof part?.text === "string") {
        const ref = extractImageReferenceFromText(part.text);
        if (ref) {
          const resolved = await resolveImageOutput(ref, fetchImpl, signal);
          if (resolved) return resolved;
        }
      }
    }
  }

  throw new Error("Gemini response did not contain an image part");
}

async function generateViaOpenAiImages(input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly fetchImpl: FetchLike;
  readonly signal?: AbortSignal | undefined;
}): Promise<GeneratedIconResult> {
  const { config, prompt, fetchImpl, signal } = input;
  const model = String(config.model || PROTOCOL_PRESETS["openai-images"].model).trim();
  const url = buildOpenAiEndpoint(
    config.baseUrl,
    PROTOCOL_PRESETS["openai-images"].baseUrl,
    "/images/generations",
  );
  const body = {
    model,
    prompt,
    n: 1,
    size: "1024x1024",
    ...(/^dall-e-/i.test(model) ? { response_format: "b64_json" } : {}),
  };

  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${config.apiKey.trim()}`,
    },
    body: JSON.stringify(body),
    ...(signal ? { signal } : {}),
  });

  const { json, text } = await parseJsonSafe(response);
  if (!response.ok) {
    throw new Error(extractApiErrorMessage(response.status, json, text));
  }

  const item = (json as { data?: Array<{ b64_json?: string; url?: string }> } | null)?.data?.[0];
  if (item?.b64_json) {
    const dataUrl = toDataUrl(item.b64_json, "image/png");
    return { dataUrl, mimeType: "image/png", rawFormat: "b64_json" };
  }
  if (item?.url) {
    const resolved = await resolveImageOutput(item.url, fetchImpl, signal);
    if (resolved) return resolved;
  }

  throw new Error("OpenAI Images response did not contain data[0].b64_json or data[0].url");
}

async function generateViaOpenAiChat(input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly fetchImpl: FetchLike;
  readonly signal?: AbortSignal | undefined;
}): Promise<GeneratedIconResult> {
  const { config, prompt, fetchImpl, signal } = input;
  const model = String(config.model || PROTOCOL_PRESETS["openai-chat"].model).trim();
  const url = buildOpenAiEndpoint(
    config.baseUrl,
    PROTOCOL_PRESETS["openai-chat"].baseUrl,
    "/chat/completions",
  );

  const sendChat = async (includeModalities: boolean) => {
    const body = {
      model,
      messages: [{ role: "user", content: prompt }],
      ...(includeModalities ? { modalities: ["image", "text"] } : {}),
    };
    const response = await fetchImpl(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${config.apiKey.trim()}`,
      },
      body: JSON.stringify(body),
      ...(signal ? { signal } : {}),
    });
    const parsed = await parseJsonSafe(response);
    return { response, ...parsed };
  };

  let attempt = await sendChat(true);
  const errMsg = (attempt.json as { error?: { message?: string } } | null)?.error?.message ?? "";
  if (
    !attempt.response.ok &&
    attempt.response.status === 400 &&
    /modalities/i.test(`${errMsg} ${attempt.text}`)
  ) {
    attempt = await sendChat(false);
  }

  if (!attempt.response.ok) {
    throw new Error(extractApiErrorMessage(attempt.response.status, attempt.json, attempt.text));
  }

  const message = (
    attempt.json as {
      choices?: Array<{
        message?: {
          images?: Array<
            string | { image_url?: { url?: string }; url?: string; b64_json?: string }
          >;
          content?:
            | string
            | Array<{
                image_url?: { url?: string };
                inlineData?: { data?: string; mimeType?: string; mime_type?: string };
                inline_data?: { data?: string; mimeType?: string; mime_type?: string };
                text?: string;
              }>;
        };
      }>;
    } | null
  )?.choices?.[0]?.message;

  if (!message) {
    throw new Error("Chat completions response did not include choices[0].message");
  }

  if (Array.isArray(message.images)) {
    for (const img of message.images) {
      const candidate =
        typeof img === "string" ? img : (img?.image_url?.url ?? img?.url ?? img?.b64_json ?? null);
      const resolved = await resolveImageOutput(candidate, fetchImpl, signal);
      if (resolved) return resolved;
    }
  }

  if (Array.isArray(message.content)) {
    for (const part of message.content) {
      if (part?.image_url?.url) {
        const resolved = await resolveImageOutput(part.image_url.url, fetchImpl, signal);
        if (resolved) return resolved;
      }
      const inline = part?.inlineData ?? part?.inline_data;
      if (inline?.data) {
        const mimeType = inline.mimeType || inline.mime_type || "image/png";
        return {
          dataUrl: toDataUrl(inline.data, mimeType),
          mimeType,
          rawFormat: "inlineData",
        };
      }
      if (typeof part?.text === "string") {
        const ref = extractImageReferenceFromText(part.text);
        if (ref) {
          const resolved = await resolveImageOutput(ref, fetchImpl, signal);
          if (resolved) return resolved;
        }
      }
    }
  }

  if (typeof message.content === "string") {
    const ref = extractImageReferenceFromText(message.content);
    if (ref) {
      const resolved = await resolveImageOutput(ref, fetchImpl, signal);
      if (resolved) return resolved;
    }
  }

  throw new Error("Chat completions response did not contain an image");
}

export async function normalizeIconDataUrl(dataUrl: string, size = 256): Promise<string> {
  if (typeof document === "undefined" || typeof Image === "undefined") {
    return dataUrl;
  }
  const targetSize =
    Number.isFinite(Number(size)) && Number(size) >= 64 ? Math.round(Number(size)) : 256;

  return new Promise((resolve) => {
    try {
      const img = new Image();
      img.onload = () => {
        try {
          const w = img.naturalWidth || img.width;
          const h = img.naturalHeight || img.height;
          if (!w || !h) {
            resolve(dataUrl);
            return;
          }
          const side = Math.min(w, h);
          const sx = Math.floor((w - side) / 2);
          const sy = Math.floor((h - side) / 2);
          const canvas = document.createElement("canvas");
          canvas.width = targetSize;
          canvas.height = targetSize;
          const ctx = canvas.getContext("2d");
          if (!ctx) {
            resolve(dataUrl);
            return;
          }
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = "high";
          ctx.drawImage(img, sx, sy, side, side, 0, 0, targetSize, targetSize);

          const webp = canvas.toDataURL("image/webp", 0.9);
          if (webp.startsWith("data:image/webp")) {
            resolve(webp);
            return;
          }
          const png = canvas.toDataURL("image/png");
          resolve(png.startsWith("data:image/") ? png : dataUrl);
        } catch {
          resolve(dataUrl);
        }
      };
      img.onerror = () => resolve(dataUrl);
      img.src = dataUrl;
    } catch {
      resolve(dataUrl);
    }
  });
}

export async function generateIconImage(input: {
  readonly config: IconGenConfig;
  readonly prompt: string;
  readonly fetchImpl?: FetchLike | undefined;
  readonly signal?: AbortSignal | undefined;
}): Promise<GeneratedIconResult> {
  const { config, prompt, fetchImpl = globalThis.fetch, signal } = input;
  if (!config.apiKey.trim()) {
    throw new Error("Missing API key");
  }
  if (typeof fetchImpl !== "function") {
    throw new Error("fetch API is unavailable");
  }

  let rawResult: GeneratedIconResult;
  switch (config.protocol) {
    case "gemini-native":
      rawResult = await generateViaGeminiNative({ config, prompt, fetchImpl, signal });
      break;
    case "openai-images":
      rawResult = await generateViaOpenAiImages({ config, prompt, fetchImpl, signal });
      break;
    case "openai-chat":
      rawResult = await generateViaOpenAiChat({ config, prompt, fetchImpl, signal });
      break;
    default:
      throw new Error(`Unsupported protocol: ${config.protocol}`);
  }

  const normalizedDataUrl = await normalizeIconDataUrl(rawResult.dataUrl, config.iconSize || 256);
  return {
    dataUrl: normalizedDataUrl,
    mimeType: extractMimeFromDataUrl(normalizedDataUrl) || rawResult.mimeType,
    rawFormat: rawResult.rawFormat,
  };
}
