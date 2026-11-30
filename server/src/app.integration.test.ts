import { promises as fs } from "node:fs";
import path from "node:path";
import sharp from "sharp";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createApp } from "./app.js";
import { env } from "./config/env.js";
import { prisma } from "./db/prisma.js";
import { readJournal } from "./lib/journal.js";
import { cleanupJournal } from "./services/cleanup.js";
import { storage } from "./storage/index.js";

const runSuffix = Date.now().toString(36);
const userAEmail = `audit-a-${runSuffix}@example.com`;
const userBEmail = `audit-b-${runSuffix}@example.com`;
const createdPhotoIds: string[] = [];

async function makePng(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 4,
      background: { r: 24, g: 120, b: 190, alpha: 0.8 },
    },
  })
    .png()
    .toBuffer();
}

async function makeJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: {
      width,
      height,
      channels: 3,
      background: { r: 210, g: 90, b: 40 },
    },
  })
    .jpeg({ quality: 90 })
    .toBuffer();
}

describe("Photo Gallery integration (PostgreSQL + SeaweedFS)", () => {
  const app = createApp();
  let agentA = request.agent(app);
  let agentB = request.agent(app);
  let sessionCookieA = "";

  beforeAll(async () => {
    await prisma.$connect();
    await storage.ensureBucket();
  });

  afterAll(async () => {
    for (const photoId of createdPhotoIds) {
      await storage.deletePrefix(`photos/${photoId}/`).catch(() => undefined);
      await prisma.photo.deleteMany({ where: { id: photoId } }).catch(() => undefined);
    }
    await prisma.user
      .deleteMany({ where: { email: { in: [userAEmail, userBEmail] } } })
      .catch(() => undefined);
    await prisma.$disconnect();
  });

  it("reports healthy DB and SeaweedFS storage", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.status).toBe("ok");
    expect(res.body.checks).toEqual({ db: "ok", storage: "ok" });
  });

  it("blocks unauthenticated requests and enforces auth lifecycle", async () => {
    const unauthList = await request(app).get("/api/photos");
    expect(unauthList.status).toBe(401);
    expect(unauthList.body.error.code).toBe("UNAUTHENTICATED");

    const unauthMedia = await request(app).get("/media/p01/v/1/medium");
    expect(unauthMedia.status).toBe(401);

    // Register User A
    const regA = await agentA.post("/api/auth/register").send({
      email: userAEmail,
      displayName: "User A",
      password: "secure-password-123",
    });
    expect(regA.status).toBe(201);
    expect(regA.body.user.email).toBe(userAEmail);
    expect(regA.body.user.passwordHash).toBeUndefined();

    const dbUserA = await prisma.user.findUnique({ where: { email: userAEmail } });
    expect(dbUserA?.passwordHash.startsWith("$argon2id$")).toBe(true);

    // Duplicate email -> 409
    const dup = await request(app).post("/api/auth/register").send({
      email: userAEmail,
      displayName: "Dup",
      password: "secure-password-123",
    });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe("EMAIL_TAKEN");

    // Wrong password -> 401
    const badLogin = await request(app).post("/api/auth/login").send({
      email: userAEmail,
      password: "wrong-password",
    });
    expect(badLogin.status).toBe(401);
    expect(badLogin.body.error.code).toBe("AUTH_INVALID");

    // Logout revokes session
    const logout = await agentA.post("/api/auth/logout");
    expect(logout.status).toBe(204);
    const meAfterLogout = await agentA.get("/api/auth/me");
    expect(meAfterLogout.body.user).toBeNull();

    // Login again
    const loginA = await agentA.post("/api/auth/login").send({
      email: userAEmail,
      password: "secure-password-123",
    });
    expect(loginA.status).toBe(200);
    const setCookies = loginA.headers["set-cookie"] as unknown as string[] | undefined;
    sessionCookieA = setCookies?.[0]?.split(";")[0] ?? "";
    expect(sessionCookieA).toContain("sid=");
  });

  it("uploads mixed valid JPEG/PNG + fake + truncated + oversize files with per-file results", async () => {
    const validJpeg = await makeJpeg(1800, 1200);
    const validPng = await makePng(600, 400);
    const fakeTextAsJpg = Buffer.from("not really a jpeg file", "utf8");
    const truncatedJpeg = validJpeg.subarray(0, Math.floor(validJpeg.length / 2));
    const over10MiB = Buffer.concat([validJpeg, Buffer.alloc(env.MAX_UPLOAD_BYTES + 1024, 0)]);

    const upload = await agentA
      .post("/api/photos")
      .field("titles", JSON.stringify(["Hoàng hôn", "Logo PNG", "Giả", "Cắt cụt", "Quá dung lượng"]))
      .field("alts", JSON.stringify(["Biển chiều", "Icon trong suốt"]))
      .attach("photos", validJpeg, "beach.jpg")
      .attach("photos", validPng, "logo.png")
      .attach("photos", fakeTextAsJpg, "fake.jpg")
      .attach("photos", truncatedJpeg, "truncated.jpg")
      .attach("photos", over10MiB, "huge.jpg");

    expect(upload.status).toBe(207);
    expect(upload.body.summary).toEqual({ total: 5, succeeded: 2, failed: 3 });

    const [r0, r1, r2, r3, r4] = upload.body.results;
    expect(r0).toMatchObject({ index: 0, filename: "beach.jpg", ok: true });
    expect(r0.photo.title).toBe("Hoàng hôn");
    expect(r0.photo.alt).toBe("Biển chiều");
    expect(r0.photo.variants.map((v: { width: number }) => v.width)).toEqual([320, 960, 1600]);
    createdPhotoIds.push(r0.photo.id);

    expect(r1).toMatchObject({ index: 1, filename: "logo.png", ok: true });
    expect(r1.photo.title).toBe("Logo PNG");
    expect(r1.photo.variants.map((v: { width: number }) => v.width)).toEqual([320, 600]);
    createdPhotoIds.push(r1.photo.id);

    expect(r2).toMatchObject({ index: 2, filename: "fake.jpg", ok: false });
    expect(r2.error.code).toBe("INVALID_IMAGE");

    expect(r3).toMatchObject({ index: 3, filename: "truncated.jpg", ok: false });
    expect(r3.error.code).toBe("INVALID_IMAGE");

    expect(r4).toMatchObject({ index: 4, filename: "huge.jpg", ok: false });
    expect(r4.error.code).toBe("TOO_LARGE_BYTES");

    // Verify DB stores relative keys only (no absolute paths or http URLs)
    const variants = await prisma.photoVariant.findMany({ where: { photoId: r0.photo.id } });
    expect(variants).toHaveLength(3);
    for (const variant of variants) {
      expect(variant.storageKey.startsWith(`photos/${r0.photo.id}/v1/`)).toBe(true);
      expect(variant.storageKey.includes("://")).toBe(false);
      expect(path.isAbsolute(variant.storageKey)).toBe(false);
    }
  });

  it("rejects total request exceeding MAX_REQUEST_BYTES with HTTP 413", async () => {
    const res = await agentA
      .post("/api/photos")
      .set("Content-Length", String(env.MAX_REQUEST_BYTES + 1024))
      .send("");
    expect(res.status).toBe(413);
    expect(res.body.error.code).toBe("PAYLOAD_TOO_LARGE");
  });

  it("rejects images exceeding MAX_PIXELS without saving DB rows or objects", async () => {
    // 7000 x 7000 = 49,000,000 pixels > 40,000,000 default MAX_PIXELS
    const hugePixelsPng = await makePng(7000, 7000);
    const beforeCount = await prisma.photo.count();

    const res = await agentA
      .post("/api/photos")
      .attach("files", hugePixelsPng, "too-many-pixels.png");

    expect(res.status).toBe(207);
    expect(res.body.results[0].ok).toBe(false);
    expect(res.body.results[0].error.code).toBe("TOO_LARGE_PIXELS");

    const afterCount = await prisma.photo.count();
    expect(afterCount).toBe(beforeCount);
  });

  it("cleans up uploaded S3 objects (and journals on delete failure) if DB transaction fails", async () => {
    const validPng = await makePng(400, 300);

    // 1. DB fails, S3 deleteMany succeeds -> S3 prefix must be empty
    const txSpy = vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("Simulated DB down"));
    const res1 = await agentA.post("/api/photos").attach("files", validPng, "db-fail.png");
    txSpy.mockRestore();

    expect(res1.status).toBe(207);
    expect(res1.body.results[0].ok).toBe(false);
    expect(res1.body.results[0].error.code).toBe("DB_ERROR");

    const counter1 = await prisma.counter.findUnique({ where: { name: "photo" } });
    const failedId1 = `p${String(counter1!.value).padStart(2, "0")}`;
    expect(await storage.listPrefix(`photos/${failedId1}/`)).toHaveLength(0);

    // 2. DB fails AND deleteMany fails -> journal records keys, then cleanupJournal deletes them
    const txSpy2 = vi.spyOn(prisma, "$transaction").mockRejectedValueOnce(new Error("Simulated DB down"));
    const delSpy = vi
      .spyOn(storage, "deleteMany")
      .mockRejectedValueOnce(new Error("Simulated S3 delete down"));
    const res2 = await agentA.post("/api/photos").attach("files", validPng, "journal-fail.png");
    txSpy2.mockRestore();
    delSpy.mockRestore();

    expect(res2.status).toBe(207);
    expect(res2.body.results[0].error.code).toBe("DB_ERROR");

    const counter2 = await prisma.counter.findUnique({ where: { name: "photo" } });
    const failedId2 = `p${String(counter2!.value).padStart(2, "0")}`;
    expect((await storage.listPrefix(`photos/${failedId2}/`)).length).toBeGreaterThan(0);

    const entries = await readJournal();
    expect(entries.some((entry) => entry.photoId === failedId2)).toBe(true);

    const summary = {
      stagedVersions: 0,
      supersededVersions: 0,
      deletedPhotos: 0,
      orphanObjects: 0,
      journalKeys: 0,
      sessions: 0,
      jobs: 0,
      errors: [],
    };
    await cleanupJournal(summary);
    expect(summary.journalKeys).toBeGreaterThan(0);
    expect(await storage.listPrefix(`photos/${failedId2}/`)).toHaveLength(0);
    await fs.rm(path.join(env.dataDir, "cleanup-journal.jsonl"), { force: true });
  });

  it("enforces cross-user viewing, 403 ownership, media headers, edit/restore versioning, restart persistence, and delete cleanup", async () => {
    const photoId = createdPhotoIds[0];
    expect(photoId).toBeTruthy();

    // Register User B
    const regB = await agentB.post("/api/auth/register").send({
      email: userBEmail,
      displayName: "User B",
      password: "secure-password-123",
    });
    expect(regB.status).toBe(201);

    // User B sees A's photo in scope=all with canEdit=false, not in scope=mine
    const listAllB = await agentB.get("/api/photos?scope=all");
    expect(listAllB.status).toBe(200);
    const seen = listAllB.body.items.find((item: { id: string }) => item.id === photoId);
    expect(seen).toBeTruthy();
    expect(seen.canEdit).toBe(false);

    const listMineB = await agentB.get("/api/photos?scope=mine");
    expect(listMineB.body.items.find((item: { id: string }) => item.id === photoId)).toBeUndefined();

    // User B can fetch media and receives required Cache-Control & Content-Type
    const mediaRes = await agentB.get(`/media/${photoId}/v/1/medium`);
    expect(mediaRes.status).toBe(200);
    expect(mediaRes.headers["content-type"]).toBe("image/webp");
    expect(mediaRes.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(mediaRes.headers["vary"]).toBe("Cookie");
    const etag = mediaRes.headers["etag"];
    expect(etag).toBeTruthy();

    // Conditional request with matching If-None-Match -> 304 Not Modified without body
    const notModifiedRes = await agentB
      .get(`/media/${photoId}/v/1/medium`)
      .set("If-None-Match", etag);
    expect(notModifiedRes.status).toBe(304);
    expect(notModifiedRes.text).toBe("");
    expect(notModifiedRes.headers["etag"]).toBe(etag);
    expect(notModifiedRes.headers["cache-control"]).toBe("private, max-age=31536000, immutable");
    expect(notModifiedRes.headers["vary"]).toBe("Cookie");

    // HEAD request returns 200 with headers and no body
    const headRes = await agentB.head(`/media/${photoId}/v/1/medium`);
    expect(headRes.status).toBe(200);
    expect(headRes.headers["content-type"]).toBe("image/webp");
    expect(headRes.headers["content-length"]).toBeTruthy();

    // User B cannot edit, restore, or delete A's photo -> 403
    const editB = await agentB.post(`/api/photos/${photoId}/edits`).send({
      expectedVersion: 1,
      rotate: 90,
      flipH: false,
    });
    expect(editB.status).toBe(403);
    expect(editB.body.error.code).toBe("FORBIDDEN");

    const restoreB = await agentB.post(`/api/photos/${photoId}/restore`).send({
      expectedVersion: 1,
    });
    expect(restoreB.status).toBe(403);

    const deleteB = await agentB.delete(`/api/photos/${photoId}`);
    expect(deleteB.status).toBe(403);

    // Invalid edit params -> 422
    const invalidEdit = await agentA.post(`/api/photos/${photoId}/edits`).send({
      expectedVersion: 1,
      rotate: 45,
      flipH: false,
    });
    expect(invalidEdit.status).toBe(422);

    // Owner A edits -> v2 created under photos/{id}/v2/
    const editA = await agentA.post(`/api/photos/${photoId}/edits`).send({
      expectedVersion: 1,
      crop: { x: 100, y: 100, width: 1200, height: 800 },
      rotate: 90,
      flipH: true,
    });
    expect(editA.status).toBe(201);
    expect(editA.body.photo.currentVersion).toBe(2);
    expect(editA.body.photo.variants[0].url).toContain(`/media/${photoId}/v/2/`);

    const v1 = await prisma.photoVersion.findUnique({
      where: { photoId_version: { photoId, version: 1 } },
    });
    expect(v1?.status).toBe("SUPERSEDED");

    const v2Objects = await storage.listPrefix(`photos/${photoId}/v2/`);
    expect(v2Objects.length).toBeGreaterThanOrEqual(1);

    // Stale expectedVersion -> 409 VERSION_CONFLICT
    const conflictEdit = await agentA.post(`/api/photos/${photoId}/edits`).send({
      expectedVersion: 1,
      rotate: 0,
      flipH: false,
    });
    expect(conflictEdit.status).toBe(409);
    expect(conflictEdit.body.error.code).toBe("VERSION_CONFLICT");

    // Owner A restores -> v3 from master
    const restoreA = await agentA.post(`/api/photos/${photoId}/restore`).send({
      expectedVersion: 2,
    });
    expect(restoreA.status).toBe(201);
    expect(restoreA.body.photo.currentVersion).toBe(3);

    // Simulate server restart: new Express app instance using existing DB + SeaweedFS + session cookie
    const restartedApp = createApp();
    const afterRestartGallery = await request(restartedApp)
      .get("/api/photos")
      .set("Cookie", sessionCookieA);
    expect(afterRestartGallery.status).toBe(200);
    expect(
      afterRestartGallery.body.items.some((item: { id: string }) => item.id === photoId),
    ).toBe(true);

    const afterRestartMedia = await request(restartedApp)
      .get(`/media/${photoId}/v/3/medium`)
      .set("Cookie", sessionCookieA);
    expect(afterRestartMedia.status).toBe(200);

    // Owner A deletes photo -> hidden immediately, storage & DB cleaned
    const deleteA = await agentA.delete(`/api/photos/${photoId}`);
    expect(deleteA.status).toBe(200);
    expect(deleteA.body).toEqual({ deleted: true, pending: false });

    const getDeleted = await agentA.get(`/api/photos/${photoId}`);
    expect(getDeleted.status).toBe(404);

    const mediaDeleted = await agentA.get(`/media/${photoId}/v/3/medium`);
    expect(mediaDeleted.status).toBe(404);

    expect(await storage.listPrefix(`photos/${photoId}/`)).toHaveLength(0);
    expect(await prisma.photo.findUnique({ where: { id: photoId } })).toBeNull();
  });

  it("resolves cursor pagination ties with numeric seq ordering when createdAt matches", async () => {
    const userA = await prisma.user.findUnique({ where: { email: userAEmail } });
    expect(userA).toBeTruthy();

    const sameTime = new Date("2099-06-01T12:00:00.000Z");
    const photoFirst = await prisma.photo.create({
      data: {
        id: `tie-p99-${runSuffix}`,
        ownerId: userA!.id,
        title: "Photo 99",
        alt: "Photo 99 alt",
        originalName: "p99.jpg",
        masterWidth: 800,
        masterHeight: 600,
        masterBytes: 1000,
        masterChecksum: "checksum-99",
        format: "jpeg",
        createdAt: sameTime,
      },
    });
    const photoSecond = await prisma.photo.create({
      data: {
        id: `tie-p100-${runSuffix}`,
        ownerId: userA!.id,
        title: "Photo 100",
        alt: "Photo 100 alt",
        originalName: "p100.jpg",
        masterWidth: 800,
        masterHeight: 600,
        masterBytes: 1000,
        masterChecksum: "checksum-100",
        format: "jpeg",
        createdAt: sameTime,
      },
    });

    createdPhotoIds.push(photoFirst.id, photoSecond.id);
    expect(photoSecond.seq).toBeGreaterThan(photoFirst.seq);

    // Page 1 with limit=1: photoSecond (higher seq) must appear first
    const page1 = await agentA.get("/api/photos?limit=1");
    expect(page1.status).toBe(200);
    expect(page1.body.items).toHaveLength(1);
    expect(page1.body.items[0].id).toBe(photoSecond.id);
    expect(page1.body.nextCursor).toBeTruthy();

    // Page 2 using nextCursor: photoFirst (lower seq) must follow, avoiding skipped photos
    const page2 = await agentA.get(`/api/photos?limit=1&cursor=${page1.body.nextCursor}`);
    expect(page2.status).toBe(200);
    expect(page2.body.items).toHaveLength(1);
    expect(page2.body.items[0].id).toBe(photoFirst.id);
  });

  it("returns 202 pending and preserves DB record when storage deletePrefix fails", async () => {
    const userA = await prisma.user.findUnique({ where: { email: userAEmail } });
    const failPhoto = await prisma.photo.create({
      data: {
        id: `fail-del-${runSuffix}`,
        ownerId: userA!.id,
        title: "Fail delete photo",
        alt: "Fail alt",
        originalName: "fail.jpg",
        masterWidth: 600,
        masterHeight: 400,
        masterBytes: 800,
        masterChecksum: "cs-fail",
        format: "jpeg",
      },
    });
    createdPhotoIds.push(failPhoto.id);

    // Mock deletePrefix on storage to throw
    const originalDeletePrefix = storage.deletePrefix;
    storage.deletePrefix = vi.fn().mockRejectedValue(new Error("Simulated S3 network failure during delete"));

    try {
      const deleteRes = await agentA.delete(`/api/photos/${failPhoto.id}`);
      expect(deleteRes.status).toBe(202);
      expect(deleteRes.body).toEqual({ deleted: true, pending: true });

      // Photo is marked DELETED, not purged from DB
      const dbPhoto = await prisma.photo.findUnique({ where: { id: failPhoto.id } });
      expect(dbPhoto).toBeTruthy();
      expect(dbPhoto?.status).toBe("DELETED");

      // CleanupJob is created in PENDING status with lastError recorded
      const job = await prisma.cleanupJob.findFirst({
        where: { type: "DELETED_PHOTO", photoId: failPhoto.id },
      });
      expect(job).toBeTruthy();
      expect(job?.status).toBe("PENDING");
      expect(job?.lastError).toContain("Simulated S3 network failure");
    } finally {
      storage.deletePrefix = originalDeletePrefix;
    }
  });
});
