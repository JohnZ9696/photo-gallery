import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import sharp from "sharp";
import { exiftool } from "exiftool-vendored";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const imagesDir = path.resolve(__dirname, "../images");

if (!fs.existsSync(imagesDir)) {
  fs.mkdirSync(imagesDir, { recursive: true });
}

async function downloadImage(url, destPath) {
  console.log(`Downloading: ${url} -> ${path.basename(destPath)}`);
  const response = await fetch(url, { redirect: "follow" });
  if (!response.ok) {
    throw new Error(`Failed to download ${url}: ${response.statusText}`);
  }
  const arrayBuffer = await response.arrayBuffer();
  fs.writeFileSync(destPath, Buffer.from(arrayBuffer));
}

async function main() {
  console.log("=== Pulling & Generating Test Images ===");

  // 1. Download real high-quality photos
  const downloads = [
    {
      url: "https://picsum.photos/id/1018/1920/1080.jpg",
      filename: "01-mountain-landscape.jpg",
    },
    {
      url: "https://picsum.photos/id/1025/1200/1600.jpg",
      filename: "02-portrait-dog.jpg",
    },
    {
      url: "https://picsum.photos/id/1076/1920/1280.jpg",
      filename: "03-city-architecture.jpg",
    },
    {
      url: "https://picsum.photos/id/10/2400/1600.jpg",
      filename: "04-forest-path.jpg",
    },
    {
      url: "https://picsum.photos/id/1015/1600/1066.jpg",
      filename: "05-waterfall.jpg",
    },
  ];

  for (const item of downloads) {
    const dest = path.join(imagesDir, item.filename);
    await downloadImage(item.url, dest);
  }

  // 2. Create Transparent PNG
  console.log("Generating: 06-transparent-badge.png");
  const svgBadge = `
    <svg width="800" height="800" viewBox="0 0 800 800" xmlns="http://www.w3.org/2000/svg">
      <defs>
        <radialGradient id="grad" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.9" />
          <stop offset="100%" stop-color="#06b6d4" stop-opacity="0.7" />
        </radialGradient>
      </defs>
      <circle cx="400" cy="400" r="320" fill="url(#grad)" stroke="#ffffff" stroke-width="24" />
      <polygon points="400,180 460,330 620,330 490,430 540,580 400,490 260,580 310,430 180,330 340,330" fill="#facc15" stroke="#eab308" stroke-width="8" />
    </svg>
  `;
  await sharp(Buffer.from(svgBadge))
    .png()
    .toFile(path.join(imagesDir, "06-transparent-badge.png"));

  // 3. Create WebP Photo
  console.log("Generating: 07-lake-scenery.webp");
  await sharp(path.join(imagesDir, "05-waterfall.jpg"))
    .webp({ quality: 85 })
    .toFile(path.join(imagesDir, "07-lake-scenery.webp"));

  // 4. Create Small Photo (<320px width to test no-upscale)
  console.log("Generating: 08-small-photo.jpg");
  await sharp(path.join(imagesDir, "01-mountain-landscape.jpg"))
    .resize(250, 250, { fit: "cover" })
    .jpeg({ quality: 90 })
    .toFile(path.join(imagesDir, "08-small-photo.jpg"));

  // 5. Create Small Icon PNG (<320px width)
  console.log("Generating: 09-small-icon.png");
  await sharp(path.join(imagesDir, "06-transparent-badge.png"))
    .resize(200, 200)
    .png()
    .toFile(path.join(imagesDir, "09-small-icon.png"));

  // 6. Create EXIF Orientation 6 test image (90 deg CW)
  console.log("Generating: 10-exif-orientation-6.jpg");
  const orientSource = path.join(imagesDir, "02-portrait-dog.jpg");
  const orientDest = path.join(imagesDir, "10-exif-orientation-6.jpg");
  // Copy original and set EXIF Orientation to 6
  fs.copyFileSync(orientSource, orientDest);
  await exiftool.write(orientDest, {
    "Orientation#": 6, // Rotate 90 CW
  });
  // Remove temporary exiftool backup file if created
  if (fs.existsSync(`${orientDest}_original`)) {
    fs.unlinkSync(`${orientDest}_original`);
  }

  // 7. Create Image with GPS and Camera Metadata
  console.log("Generating: 11-with-gps-metadata.jpg");
  const gpsDest = path.join(imagesDir, "11-with-gps-metadata.jpg");
  fs.copyFileSync(path.join(imagesDir, "03-city-architecture.jpg"), gpsDest);
  await exiftool.write(gpsDest, {
    Make: "Sony",
    Model: "ILCE-7M4",
    LensModel: "FE 24-70mm F2.8 GM",
    GPSLatitude: 10.762622,
    GPSLongitude: 106.682343,
    GPSAltitude: 15,
  });
  if (fs.existsSync(`${gpsDest}_original`)) {
    fs.unlinkSync(`${gpsDest}_original`);
  }

  await exiftool.end();

  // 8. Corrupted/Truncated JPEG (Starts with valid JPEG magic bytes, truncated in middle)
  console.log("Generating: 12-corrupted-truncated.jpg");
  const fullJpeg = fs.readFileSync(path.join(imagesDir, "08-small-photo.jpg"));
  const truncatedBuffer = fullJpeg.subarray(0, 300); // Only first 300 bytes
  fs.writeFileSync(path.join(imagesDir, "12-corrupted-truncated.jpg"), truncatedBuffer);

  // 9. Fake image (Plain text with .jpg extension)
  console.log("Generating: 13-fake-image.jpg");
  fs.writeFileSync(
    path.join(imagesDir, "13-fake-image.jpg"),
    "This is a text file maliciously disguised as a JPEG image to test magic-byte detection.\n",
  );

  // 10. Write catalog README.md in images directory
  console.log("Generating: images/README.md");
  const readmeContent = `# Test Images Catalog

This directory contains test images for the photo gallery application, covering valid uploads, various formats, resolutions, metadata stripping, auto-orientation, and negative error-handling scenarios.

| File | Format | Dimensions | Purpose |
|---|---|---|---|
| \`01-mountain-landscape.jpg\` | JPEG | 1920 × 1080 | Standard high-resolution landscape photo (tests multi-variant generation: 320, 960, 1600). |
| \`02-portrait-dog.jpg\` | JPEG | 1200 × 1600 | High-resolution vertical portrait. |
| \`03-city-architecture.jpg\` | JPEG | 1920 × 1280 | Cityscape with sharp architectural details (good for testing crop & rotate). |
| \`04-forest-path.jpg\` | JPEG | 2400 × 1600 | Ultra high-resolution nature landscape (>1600px width). |
| \`05-waterfall.jpg\` | JPEG | 1600 × 1066 | Vibrant landscape photo. |
| \`06-transparent-badge.png\` | PNG | 800 × 800 | PNG with alpha channel transparency (verifies WebP master conversion and transparency handling). |
| \`07-lake-scenery.webp\` | WebP | 1600 × 1066 | Native WebP format upload test. |
| \`08-small-photo.jpg\` | JPEG | 250 × 250 | Small image (< 320px) to verify **no-upscale rule** (generates only one variant at native size). |
| \`09-small-icon.png\` | PNG | 200 × 200 | Small PNG icon (< 320px) to test no-upscale with alpha channel. |
| \`10-exif-orientation-6.jpg\` | JPEG | 1200 × 1600 | Image with **EXIF Orientation = 6** (Rotate 90 CW) to verify server auto-orientation and EXIF stripping. |
| \`11-with-gps-metadata.jpg\` | JPEG | 1920 × 1280 | Image containing **GPS coordinates** (HCMUS latitude/longitude) and camera model to verify privacy EXIF stripping. |
| \`12-corrupted-truncated.jpg\` | Corrupted | Truncated | Valid JPEG SOI marker but truncated halfway through (verifies \`sharp\` decode failure rejection). |
| \`13-fake-image.jpg\` | Text | N/A | Plain ASCII text file disguised with \`.jpg\` extension (verifies magic-byte validation rejection). |
`;

  fs.writeFileSync(path.join(imagesDir, "README.md"), readmeContent);
  console.log("=== Done pulling & generating test images! ===");
}

main().catch((err) => {
  console.error("Error generating test images:", err);
  process.exit(1);
});
