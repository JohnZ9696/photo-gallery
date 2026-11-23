import { describe, expect, it } from "vitest";
import {
  DEFAULT_DATABASE_URL,
  DEFAULT_S3_SECRET_KEY,
  DEFAULT_SESSION_SECRET,
  envSchema,
} from "./env.js";

describe("envSchema production security guards", () => {
  const validDevConfig = {
    NODE_ENV: "development",
  };

  it("permits default local secrets in development and test", () => {
    const devParsed = envSchema.safeParse(validDevConfig);
    expect(devParsed.success).toBe(true);

    const testParsed = envSchema.safeParse({ NODE_ENV: "test" });
    expect(testParsed.success).toBe(true);
  });

  it("rejects default dev secrets when NODE_ENV=production", () => {
    const prodWithDefaults = envSchema.safeParse({
      NODE_ENV: "production",
      SESSION_SECRET: DEFAULT_SESSION_SECRET,
      S3_SECRET_KEY: DEFAULT_S3_SECRET_KEY,
      DATABASE_URL: DEFAULT_DATABASE_URL,
      PUBLIC_BASE_URL: "http://localhost:3000",
      S3_ENDPOINT: "http://localhost:8333",
    });
    expect(prodWithDefaults.success).toBe(false);
    if (!prodWithDefaults.success) {
      const fieldErrors = prodWithDefaults.error.flatten().fieldErrors;
      expect(fieldErrors.SESSION_SECRET).toBeDefined();
      expect(fieldErrors.S3_SECRET_KEY).toBeDefined();
      expect(fieldErrors.DATABASE_URL).toBeDefined();
    }
  });

  it("accepts valid custom secrets in production", () => {
    const prodValid = envSchema.safeParse({
      NODE_ENV: "production",
      SESSION_SECRET: "production-super-secret-key-32chars-long!",
      S3_SECRET_KEY: "prod-seaweedfs-s3-secret-key-xyz",
      DATABASE_URL: "postgresql://gallery_user:StrongPass123@db.prod.internal:5432/gallery_prod",
      S3_ENDPOINT: "http://storage.internal:8333",
      PUBLIC_BASE_URL: "https://gallery.example.com",
    });
    expect(prodValid.success).toBe(true);
  });
});
