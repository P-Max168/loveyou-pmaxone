/** Inclusive byte range from one `Range: bytes=` header. */
export type ParsedRange = { kind: "absent" } | { kind: "ok"; start: number; end: number } | { kind: "unsatisfiable" };

const SINGLE = /^bytes=(\d*)-(\d*)$/i;

export function parseByteRange(header: string | null | undefined, size: number): ParsedRange {
  if (!header || !header.trim()) return { kind: "absent" };
  const value = header.trim();
  if (value.includes(",")) return { kind: "unsatisfiable" };
  const match = SINGLE.exec(value);
  if (!match || size < 0) return { kind: "unsatisfiable" };
  const startRaw = match[1] ?? "";
  const endRaw = match[2] ?? "";
  if (!startRaw && !endRaw) return { kind: "unsatisfiable" };
  if (!startRaw) {
    const suffix = Number(endRaw);
    if (!Number.isInteger(suffix) || suffix <= 0) return { kind: "unsatisfiable" };
    const length = Math.min(suffix, size);
    if (length <= 0) return { kind: "unsatisfiable" };
    return { kind: "ok", start: size - length, end: size - 1 };
  }
  const start = Number(startRaw);
  if (!Number.isInteger(start) || start < 0 || start >= size) return { kind: "unsatisfiable" };
  const end = endRaw === "" ? size - 1 : Number(endRaw);
  if (!Number.isInteger(end) || end < start) return { kind: "unsatisfiable" };
  return { kind: "ok", start, end: Math.min(end, size - 1) };
}

export function contentRangeHeader(start: number, end: number, size: number): string {
  return `bytes ${start}-${end}/${size}`;
}

/** Read [start, end] inclusive, then cancel the rest of the stream. */
export async function readByteRange(stream: ReadableStream<Uint8Array>, start: number, end: number): Promise<Uint8Array> {
  const reader = stream.getReader();
  const length = end - start + 1;
  const out = new Uint8Array(length);
  let filled = 0;
  let skipped = 0;
  try {
    while (filled < length) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      let offset = 0;
      if (skipped < start) {
        const need = start - skipped;
        if (value.byteLength <= need) {
          skipped += value.byteLength;
          continue;
        }
        skipped = start;
        offset = need;
      }
      const take = Math.min(value.byteLength - offset, length - filled);
      out.set(value.subarray(offset, offset + take), filled);
      filled += take;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return filled === length ? out : out.subarray(0, filled);
}

function withAcceptRanges(headers: Headers): Headers {
  const out = new Headers(headers);
  out.set("accept-ranges", "bytes");
  return out;
}

/** The asset cache stores a full 200 and replays it for later Range requests. */
function privateExample(headers: Headers, example: boolean): Headers {
  if (!example) return headers;
  headers.set("cache-control", "private, no-store");
  headers.set("cdn-cache-control", "no-store");
  headers.delete("etag");
  return headers;
}

const MAX_EXAMPLE_BYTES = 32 * 1024 * 1024;

async function readAllBytes(stream: ReadableStream<Uint8Array>, maxBytes: number): Promise<Uint8Array | null> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value || value.byteLength === 0) continue;
      total += value.byteLength;
      if (total > maxBytes) return null;
      chunks.push(value);
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Static asset responses ignore Range and return 200. Slice here so video
 * probes get 206 and Content-Range. The bytes themselves are unchanged.
 */
export async function fetchAssetWithRange(request: Request, assets: Fetcher): Promise<Response> {
  if (request.method !== "GET" && request.method !== "HEAD") return assets.fetch(request);
  const rangeHeader = request.headers.get("range");
  const example = new URL(request.url).pathname.startsWith("/examples/");
  const stripped = new Headers(request.headers);
  stripped.delete("range");
  const upstream = await assets.fetch(new Request(request, { headers: stripped }));
  if (upstream.status === 206) {
    return new Response(request.method === "HEAD" ? null : upstream.body, {
      status: 206,
      headers: privateExample(withAcceptRanges(upstream.headers), example),
    });
  }
  if (!upstream.ok || !upstream.body) {
    return new Response(upstream.body, { status: upstream.status, headers: upstream.headers });
  }
  const sizeHeader = upstream.headers.get("content-length");
  let size = sizeHeader && /^\d+$/.test(sizeHeader) ? Number(sizeHeader) : null;
  // The ASSETS binding often omits Content-Length. Without a size the old path
  // returned the full 200, which is what production did for Range probes.
  let buffered: Uint8Array | null = null;
  if (rangeHeader && size === null) {
    buffered = await readAllBytes(upstream.body, MAX_EXAMPLE_BYTES);
    if (!buffered) {
      const headers = new Headers();
      const type = upstream.headers.get("content-type");
      if (type) headers.set("content-type", type);
      headers.set("content-range", "bytes */*");
      headers.set("accept-ranges", "bytes");
      return new Response(null, { status: 416, headers: privateExample(headers, example) });
    }
    size = buffered.byteLength;
  }
  if (!rangeHeader || size === null) {
    return new Response(request.method === "HEAD" ? null : (buffered ?? upstream.body), {
      status: upstream.status,
      headers: privateExample(withAcceptRanges(upstream.headers), example),
    });
  }
  const parsed = parseByteRange(rangeHeader, size);
  if (parsed.kind !== "ok") {
    if (!buffered) await upstream.body.cancel().catch(() => undefined);
    const headers = new Headers();
    const type = upstream.headers.get("content-type");
    if (type) headers.set("content-type", type);
    headers.set("content-range", `bytes */${size}`);
    headers.set("accept-ranges", "bytes");
    return new Response(null, { status: 416, headers: privateExample(headers, example) });
  }
  let bytes: Uint8Array | null = null;
  if (request.method === "HEAD") {
    if (!buffered) await upstream.body.cancel().catch(() => undefined);
  } else if (buffered) {
    bytes = buffered.subarray(parsed.start, parsed.end + 1);
  } else {
    bytes = await readByteRange(upstream.body, parsed.start, parsed.end);
  }
  const headers = new Headers();
  const type = upstream.headers.get("content-type");
  if (type) headers.set("content-type", type);
  if (!example) {
    const cache = upstream.headers.get("cache-control");
    if (cache) headers.set("cache-control", cache);
  }
  headers.set("accept-ranges", "bytes");
  headers.set("content-range", contentRangeHeader(parsed.start, parsed.end, size));
  headers.set("content-length", String(parsed.end - parsed.start + 1));
  return new Response(bytes, { status: 206, headers: privateExample(headers, example) });
}

export async function rangedR2Response(
  bucket: R2Bucket,
  key: string,
  request: Request,
  init: { contentType: string; disposition: string; cacheControl: string },
): Promise<Response | null> {
  const head = await bucket.head(key);
  if (!head) return null;
  const headers = new Headers();
  headers.set("content-type", init.contentType);
  headers.set("content-disposition", init.disposition);
  headers.set("cache-control", init.cacheControl);
  headers.set("x-content-type-options", "nosniff");
  headers.set("accept-ranges", "bytes");
  const parsed = parseByteRange(request.headers.get("range"), head.size);
  if (parsed.kind === "unsatisfiable") {
    headers.set("content-range", `bytes */${head.size}`);
    return new Response(null, { status: 416, headers });
  }
  if (parsed.kind === "absent") {
    const object = await bucket.get(key);
    if (!object) return null;
    headers.set("content-length", String(object.size));
    return new Response(object.body, { status: 200, headers });
  }
  const length = parsed.end - parsed.start + 1;
  const object = await bucket.get(key, { range: { offset: parsed.start, length } });
  if (!object) return null;
  headers.set("content-range", contentRangeHeader(parsed.start, parsed.end, head.size));
  headers.set("content-length", String(length));
  return new Response(object.body, { status: 206, headers });
}
