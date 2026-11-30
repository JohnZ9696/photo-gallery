import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { ExifTool } from "exiftool-vendored";
import sharp from "sharp";
import { afterAll, describe, expect, it } from "vitest";
import { editParamsSchema, renderEditedVariants, validateCrop } from "./edits.js";
import { normalizeMaster } from "./variants.js";

const exiftool = new ExifTool();

afterAll(async () => {
  await exiftool.end();
});

describe("editParamsSchema", () => {
  it("accepts valid crop, rotate (0/90/180/270), and flipH", () => {
    const parsed = editParamsSchema.safeParse({
      expectedVersion: 1,
      crop: { x: 10, y: 20, width: 100, height: 80 },
      rotate: 90,
      flipH: true,
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects invalid rotate angles, floats, unknown fields, and non-boolean flipH", () => {
    expect(editParamsSchema.safeParse({ expectedVersion: 1, rotate: 45 }).success).toBe(false);
    expect(editParamsSchema.safeParse({ expectedVersion: 1, rotate: 360 }).success).toBe(false);
    expect(editParamsSchema.safeParse({ expectedVersion: 1, rotate: "90" }).success).toBe(false);
    expect(editParamsSchema.safeParse({ expectedVersion: 1, flipH: "true" }).success).toBe(false);
    expect(
      editParamsSchema.safeParse({
        expectedVersion: 1,
        crop: { x: 1.5, y: 0, width: 50, height: 50 },
      }).success,
    ).toBe(false);
    expect(editParamsSchema.safeParse({ expectedVersion: 1, extraField: true }).success).toBe(false);
  });
});

describe("validateCrop", () => {
  it("rejects crop smaller than MIN_CROP_SIZE or out of bounds", () => {
    expect(() => validateCrop({ x: 0, y: 0, width: 10, height: 20 }, 100, 100)).toThrow();
    expect(() => validateCrop({ x: 60, y: 0, width: 50, height: 50 }, 100, 100)).toThrow();
    expect(validateCrop({ x: 10, y: 10, width: 90, height: 90 }, 100, 100)).toEqual({
      x: 10,
      y: 10,
      width: 90,
      height: 90,
    });
  });
});

describe("EXIF orientation & GPS stripping", () => {
  it("auto-orients rotated JPEG and removes all EXIF/GPS metadata from master and variants", async () => {
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "pg-exif-"));
    try {
      // Create a 120x80 asymmetric image (left half red, right half blue).
      const rawJpeg = await sharp({
        create: {
          width: 120,
          height: 80,
          channels: 3,
          background: { r: 220, g: 20, b: 20 },
        },
      })
        .composite([
          {
            input: await sharp({
              create: {
                width: 60,
                height: 80,
                channels: 3,
                background: { r: 20, g: 60, b: 220 },
              },
            })
              .png()
              .toBuffer(),
            left: 60,
            top: 0,
          },
        ])
        .jpeg()
        .toBuffer();

      const inputPath = path.join(tmpDir, "oriented-gps.jpg");
      await fs.writeFile(inputPath, rawJpeg);

      await exiftool.write(
        inputPath,
        {
          Orientation: 6, // Rotate 90 CW for display -> expected normalized size 80x120
          GPSLatitude: 10.762622,
          GPSLatitudeRef: "N",
          GPSLongitude: 106.660172,
          GPSLongitudeRef: "E",
        },
        { writeArgs: ["-overwrite_original", "-n"] },
      );

      const inputWithExif = await fs.readFile(inputPath);
      const master = await normalizeMaster(inputWithExif);

      expect(master.width).toBe(80);
      expect(master.height).toBe(120);

      const masterPath = path.join(tmpDir, "master.webp");
      await fs.writeFile(masterPath, master.buffer);
      const masterTags = await exiftool.read(masterPath);
      expect(masterTags.GPSLatitude).toBeUndefined();
      expect(masterTags.GPSLongitude).toBeUndefined();
      expect(masterTags.Orientation).toBeUndefined();

      const edited = await renderEditedVariants(
        master.buffer,
        { x: 0, y: 0, width: 80, height: 100 },
        90,
        true,
        [120],
      );
      expect(edited).toHaveLength(1);
      expect(edited[0].width).toBe(100);
      expect(edited[0].height).toBe(80);

      const editedPath = path.join(tmpDir, "edited.webp");
      await fs.writeFile(editedPath, edited[0].buffer);
      const editedTags = await exiftool.read(editedPath);
      expect(editedTags.GPSLatitude).toBeUndefined();
      expect(editedTags.GPSLongitude).toBeUndefined();
      expect(editedTags.Orientation).toBeUndefined();
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
    }
  });
});

describe("renderEditedVariants memory-lean pipeline", () => {
  // Reference: the original lossless-PNG staged implementation (known-correct ordering: crop -> rotate -> flip).
  async function reference(
    master: Buffer,
    crop: { x: number; y: number; width: number; height: number } | null,
    rotate: number,
    flipH: boolean,
    width: number,
  ) {
    let working = master;
    if (crop) {
      working = await sharp(working)
        .extract({ left: crop.x, top: crop.y, width: crop.width, height: crop.height })
        .png({ compressionLevel: 0 })
        .toBuffer();
    }
    if (rotate !== 0 || flipH) {
      let t = sharp(working);
      if (rotate !== 0) t = t.rotate(rotate);
      if (flipH) t = t.flop();
      working = await t.png({ compressionLevel: 0 }).toBuffer();
    }
    return sharp(working)
      .resize({ width, withoutEnlargement: true, fit: "inside" })
      .webp({ quality: 82, effort: 4 })
      .toBuffer();
  }

  it("matches the lossless staged reference (within lossy-WebP noise) for every crop/rotate/flip combination", async () => {
    // Asymmetric gradient so any ordering bug changes pixels.
    const w = 200;
    const h = 120;
    const pixels = Buffer.alloc(w * h * 3);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const i = (y * w + x) * 3;
        pixels[i] = (x * 255) / w;
        pixels[i + 1] = (y * 255) / h;
        pixels[i + 2] = ((x + y) * 255) / (w + h);
      }
    }
    const master = await sharp(pixels, { raw: { width: w, height: h, channels: 3 } })
      .webp({ lossless: true })
      .toBuffer();

    const crops = [null, { x: 20, y: 10, width: 120, height: 80 }];
    for (const crop of crops) {
      for (const rotate of [0, 90, 180, 270]) {
        for (const flipH of [false, true]) {
          const [actual] = await renderEditedVariants(master, crop, rotate, flipH, [96]);
          const expected = await reference(master, crop, rotate, flipH, 96);
          const label = JSON.stringify({ crop, rotate, flipH });
          const a = await sharp(actual.buffer).raw().toBuffer({ resolveWithObject: true });
          const e = await sharp(expected).raw().toBuffer({ resolveWithObject: true });
          expect(a.info.width, label).toBe(e.info.width);
          expect(a.info.height, label).toBe(e.info.height);
          const meanDiff = a.data.reduce((sum, v, i) => sum + Math.abs(v - e.data[i]), 0) / a.data.length;
          // Lossy WebP + resample-vs-flip ordering allow tiny noise; a wrong orientation/crop gives a huge diff.
          expect(meanDiff, label).toBeLessThan(3);
        }
      }
    }
  });

  it("handles crop + rotate(90|270) without extract_area errors", async () => {
    const master = await sharp({
      create: { width: 300, height: 100, channels: 4, background: { r: 1, g: 2, b: 3, alpha: 0.5 } },
    })
      .webp()
      .toBuffer();
    for (const rotate of [90, 270]) {
      const [v] = await renderEditedVariants(
        master,
        { x: 10, y: 10, width: 200, height: 60 },
        rotate,
        false,
        [40],
      );
      expect(v.height).toBeGreaterThan(v.width);
    }
  });
});
