# Test Images Catalog

This directory contains test images for the photo gallery application, covering valid uploads, various formats, resolutions, metadata stripping, auto-orientation, and negative error-handling scenarios.

| File | Format | Dimensions | Purpose |
|---|---|---|---|
| `01-mountain-landscape.jpg` | JPEG | 1920 × 1080 | Standard high-resolution landscape photo (tests multi-variant generation: 320, 960, 1600). |
| `02-portrait-dog.jpg` | JPEG | 1200 × 1600 | High-resolution vertical portrait. |
| `03-city-architecture.jpg` | JPEG | 1920 × 1280 | Cityscape with sharp architectural details (good for testing crop & rotate). |
| `04-forest-path.jpg` | JPEG | 2400 × 1600 | Ultra high-resolution nature landscape (>1600px width). |
| `05-waterfall.jpg` | JPEG | 1600 × 1066 | Vibrant landscape photo. |
| `06-transparent-badge.png` | PNG | 800 × 800 | PNG with alpha channel transparency (verifies WebP master conversion and transparency handling). |
| `07-lake-scenery.webp` | WebP | 1600 × 1066 | Native WebP format upload test. |
| `08-small-photo.jpg` | JPEG | 250 × 250 | Small image (< 320px) to verify **no-upscale rule** (generates only one variant at native size). |
| `09-small-icon.png` | PNG | 200 × 200 | Small PNG icon (< 320px) to test no-upscale with alpha channel. |
| `10-exif-orientation-6.jpg` | JPEG | 1200 × 1600 | Image with **EXIF Orientation = 6** (Rotate 90 CW) to verify server auto-orientation and EXIF stripping. |
| `11-with-gps-metadata.jpg` | JPEG | 1920 × 1280 | Image containing **GPS coordinates** (HCMUS latitude/longitude) and camera model to verify privacy EXIF stripping. |
| `12-corrupted-truncated.jpg` | Corrupted | Truncated | Valid JPEG SOI marker but truncated halfway through (verifies `sharp` decode failure rejection). |
| `13-fake-image.jpg` | Text | N/A | Plain ASCII text file disguised with `.jpg` extension (verifies magic-byte validation rejection). |
