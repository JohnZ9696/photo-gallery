import { Router, type Request, type Response } from "express";
import { env } from "../config/env.js";
import { requireAuth } from "../auth/middleware.js";
import { ApiError } from "../lib/errors.js";
import { getMasterForStream, getPublishedVariant } from "../services/media.js";
import { storage } from "../storage/index.js";

export function isEtagMatch(ifNoneMatchHeader: string | undefined, etag: string): boolean {
  if (!ifNoneMatchHeader) return false;
  const target = etag.replace(/^W\//, "").replace(/"/g, "").trim();
  const tokens = ifNoneMatchHeader
    .split(",")
    .map((t) => t.trim().replace(/^W\//, "").replace(/"/g, ""));
  return tokens.some((token) => token === "*" || token === target);
}

async function streamMedia(
  req: Request,
  res: Response,
  options: {
    storageKey: string;
    checksum: string;
    bytes: number;
    contentType: string;
    cacheControl: string;
  },
): Promise<void> {
  const etag = `"${options.checksum}"`;
  res.setHeader("Cache-Control", options.cacheControl);
  res.setHeader("Vary", "Cookie");
  res.setHeader("ETag", etag);
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Disposition", "inline");

  const ifNoneMatch = req.headers["if-none-match"];
  if (isEtagMatch(ifNoneMatch, etag)) {
    res.status(304).end();
    return;
  }

  res.setHeader("Content-Type", options.contentType);
  res.setHeader("Content-Length", String(options.bytes));

  if (req.method === "HEAD") {
    res.status(200).end();
    return;
  }

  let object;
  try {
    object = await storage.getStream(options.storageKey);
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } }).$metadata?.httpStatusCode;
    if (status === 404) {
      throw new ApiError(404, "NOT_FOUND", "Không tìm thấy file ảnh");
    }
    throw new ApiError(502, "STORAGE_ERROR", "Không đọc được file ảnh từ storage");
  }

  res.status(200);
  object.body.on("error", (error) => {
    if (!res.headersSent) {
      res.status(502).end();
    } else {
      res.destroy(error);
    }
  });
  object.body.pipe(res);
}

export const mediaRouter = Router();

mediaRouter.get("/:photoId/master", requireAuth, async (req, res) => {
  const master = await getMasterForStream(String(req.params.photoId));
  await streamMedia(req, res, {
    storageKey: master.masterKey,
    checksum: master.masterChecksum,
    bytes: master.masterBytes,
    contentType: "image/webp",
    cacheControl: env.S3_CACHE_CONTROL,
  });
});

mediaRouter.get("/:photoId/v/:version/:kind", requireAuth, async (req, res) => {
  const version = Number.parseInt(String(req.params.version), 10);
  if (!Number.isInteger(version) || version < 1) {
    throw new ApiError(404, "NOT_FOUND", "Không tìm thấy ảnh");
  }

  const { variant, cacheControl } = await getPublishedVariant(
    String(req.params.photoId),
    version,
    String(req.params.kind),
  );

  await streamMedia(req, res, {
    storageKey: variant.storageKey,
    checksum: variant.checksum,
    bytes: variant.bytes,
    contentType: variant.contentType || "image/webp",
    cacheControl,
  });
});
