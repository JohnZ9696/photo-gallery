import path from "node:path";
import { expect, test, type Page } from "@playwright/test";

const TEST_USER = {
  username: "test",
  email: "test@example.com",
  password: "pass1234",
};

const LANDSCAPE_FILE = path.resolve(process.cwd(), "images/01-mountain-landscape.jpg");
const PORTRAIT_FILE = path.resolve(process.cwd(), "images/02-portrait-dog.jpg");

/**
 * Ensures the `test` user exists (registering via UI if needed) and lands on `/explore` authenticated.
 */
async function loginOrRegisterTestUser(page: Page) {
  await page.goto("/login");

  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Log in" }).click();

  const loggedIn = await page
    .waitForURL(/\/explore/, { timeout: 4000 })
    .then(() => true)
    .catch(() => false);

  if (loggedIn) return;

  await page.goto("/register");
  await page.getByLabel("Display name").fill(TEST_USER.username);
  await page.getByLabel("Email").fill(TEST_USER.email);
  await page.getByLabel("Password", { exact: true }).fill(TEST_USER.password);
  await page.getByLabel("Confirm password").fill(TEST_USER.password);
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/explore/);
}

test.describe("Lumina Infinite Pan Photo Gallery", () => {
  test("registers/logs in as test user and renders desktop floating header", async ({ page }) => {
    await loginOrRegisterTestUser(page);

    const header = page.locator("header.floating-header");
    await expect(header).toBeVisible();
    await expect(header.getByRole("link", { name: /Lumina/i })).toBeVisible();
    await expect(header.getByRole("link", { name: "Explore" })).toBeVisible();
    await expect(header.getByRole("link", { name: "My photos" })).toBeVisible();
    await expect(header.locator(".user-name")).toHaveText(TEST_USER.username);
    await expect(header.getByRole("button", { name: "Log out" })).toBeVisible();

    // Upload FAB must NOT appear on Explore
    await expect(page.getByRole("button", { name: "Upload photos" })).toBeHidden();
  });

  test("collapses top bar on mobile, displays current menu next to hamburger, and navigates via drawer", async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await loginOrRegisterTestUser(page);

    const header = page.locator("header.floating-header");
    await expect(header.getByRole("link", { name: "Explore" })).toBeHidden();
    await expect(header.getByRole("button", { name: "Log out" })).toBeHidden();

    // Current menu label appears next to hamburger button
    await expect(header.locator(".mobile-current-page")).toHaveText("Explore");

    const openMenuBtn = header.getByRole("button", { name: "Open menu" });
    await expect(openMenuBtn).toBeVisible();
    await openMenuBtn.click();

    const drawer = page.locator("#mobile-nav-drawer");
    await expect(drawer).toHaveClass(/is-open/);
    await expect(drawer.locator(".mobile-drawer-user-meta strong")).toHaveText(TEST_USER.username);
    await expect(drawer.locator(".mobile-drawer-user-meta span")).toHaveText(TEST_USER.email);

    await drawer.getByRole("link", { name: "My photos" }).click();
    await expect(page).toHaveURL(/\/my-photos/);
    await expect(drawer).not.toHaveClass(/is-open/);
    await expect(header.locator(".mobile-current-page")).toHaveText("My photos");
  });

  test("uploads landscape & portrait photos on My photos, pans infinitely, recenters, and rotates photo aspect ratio", async ({
    page,
  }) => {
    await loginOrRegisterTestUser(page);

    await page.locator("header.floating-header").getByRole("link", { name: "My photos" }).click();
    await expect(page).toHaveURL(/\/my-photos/);

    // Upload FAB is visible on My photos
    const uploadFab = page.getByRole("button", { name: "Upload photos" });
    await expect(uploadFab).toBeVisible();
    await uploadFab.click();

    const uploadDialog = page.getByRole("dialog", { name: "Upload photos" });
    await expect(uploadDialog).toBeVisible();

    const fileInput = uploadDialog.locator('input[type="file"]');
    await fileInput.setInputFiles([LANDSCAPE_FILE, PORTRAIT_FILE]);

    const titleInputs = uploadDialog.getByPlaceholder("Title");
    const uniqueSuffix = Date.now().toString().slice(-5);
    const landscapeTitle = `E2E Landscape ${uniqueSuffix}`;
    const portraitTitle = `E2E Portrait ${uniqueSuffix}`;

    await titleInputs.nth(0).fill(landscapeTitle);
    await titleInputs.nth(1).fill(portraitTitle);

    await uploadDialog.getByRole("button", { name: /Upload 2 photos/i }).click();
    await expect(uploadDialog).toBeHidden({ timeout: 15000 });

    const landscapeTile = page.getByRole("button", { name: landscapeTitle });
    const portraitTile = page.getByRole("button", { name: portraitTitle });
    await expect(landscapeTile).toBeVisible();
    await expect(portraitTile).toBeVisible();

    const landscapeImage = landscapeTile.locator("img");
    await expect(landscapeImage).toHaveAttribute("srcset", /320w|960w|1600w/);
    await expect(landscapeImage).toHaveAttribute("sizes", /100vw|px/);
    await expect(landscapeImage).toHaveAttribute("width", /\d+/);
    await expect(landscapeImage).toHaveAttribute("height", /\d+/);
    await expect(landscapeImage).toHaveAttribute("loading", "eager");
    await expect(landscapeImage).toHaveAttribute("alt", /.+/);

    // Verify no duplicate photo IDs are rendered on the canvas
    const allIds = await page
      .locator(".canvas-photo-tile")
      .evaluateAll((els) => els.map((el) => el.getAttribute("data-photo-id")));
    expect(new Set(allIds).size).toBe(allIds.length);

    // Verify landscape is wider than tall, and portrait is taller than wide
    const landscapeBox = await landscapeTile.boundingBox();
    const portraitBox = await portraitTile.boundingBox();
    expect(landscapeBox).not.toBeNull();
    expect(portraitBox).not.toBeNull();
    expect(landscapeBox!.width).toBeGreaterThan(landscapeBox!.height);
    expect(portraitBox!.height).toBeGreaterThan(portraitBox!.width);

    // Pan the infinite canvas via wheel and verify Recenter appears & works
    const canvas = page.getByRole("region", { name: "My photos infinite canvas" });
    await canvas.hover();
    await page.mouse.wheel(450, 350);

    const recenterBtn = page.getByRole("button", { name: "Recenter canvas to origin" });
    await expect(recenterBtn).toBeVisible();
    await recenterBtn.click();
    await expect(recenterBtn).toBeHidden();

    // Open landscape photo in viewer, rotate 90 deg right, and verify canvas tile becomes portrait
    const landscapeId = await landscapeTile.getAttribute("data-photo-id");
    expect(landscapeId).toBeTruthy();

    await landscapeTile.click();
    const viewer = page.getByRole("dialog", { name: landscapeTitle });
    await expect(viewer).toBeVisible();

    await viewer.getByRole("button", { name: "Edit photo" }).click();
    const editor = page.getByRole("dialog", { name: "Edit photo" });
    await expect(editor).toBeVisible();

    await editor.getByRole("button", { name: /Rotate right/i }).click();
    await editor.getByRole("button", { name: "Apply edits" }).click();
    await expect(editor).toBeHidden({ timeout: 15000 });

    // Close viewer back to canvas
    await page.getByRole("dialog").getByRole("button", { name: "Close" }).click();

    const updatedTile = page.locator(`.canvas-photo-tile[data-photo-id="${landscapeId}"]`);
    await expect(updatedTile).toBeVisible();
    const updatedBox = await updatedTile.boundingBox();
    expect(updatedBox).not.toBeNull();
    expect(updatedBox!.height).toBeGreaterThan(updatedBox!.width);

    // Owner can delete the photo.
    await updatedTile.click();
    const viewerAfterEdit = page.getByRole("dialog", { name: landscapeTitle });
    await expect(viewerAfterEdit.getByRole("button", { name: "Delete photo" })).toBeVisible();
    page.once("dialog", (dialog) => dialog.accept());
    await viewerAfterEdit.getByRole("button", { name: "Delete photo" }).click();
    await expect(updatedTile).toBeHidden({ timeout: 15000 });
  });

  test("logs out and redirects to /login", async ({ page }) => {
    await loginOrRegisterTestUser(page);

    await page.locator("header.floating-header").getByRole("button", { name: "Log out" }).click();
    await expect(page).toHaveURL(/\/login/);
  });
});
