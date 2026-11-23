#!/usr/bin/env node
import { existsSync, symlinkSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawn } from "node:child_process";
import dotenv from "dotenv";

const scriptDir = path.dirname(fileURLToPath(import.meta.url));
const serverDir = path.resolve(scriptDir, "..");
const rootDir = path.resolve(serverDir, "..");

// Search for .env files in standard locations
const candidates = [
  path.resolve(process.cwd(), ".env"),
  path.resolve(process.cwd(), "../.env"),
  path.resolve(serverDir, ".env"),
  path.resolve(rootDir, ".env"),
];

for (const envPath of candidates) {
  if (existsSync(envPath)) {
    dotenv.config({ path: envPath, quiet: true });
  }
}

// Ensure server/.env symlink exists if root .env exists for direct Prisma CLI calls
const rootEnv = path.resolve(rootDir, ".env");
const serverEnv = path.resolve(serverDir, ".env");
if (existsSync(rootEnv) && !existsSync(serverEnv)) {
  try {
    symlinkSync("../.env", serverEnv);
  } catch {
    // Ignore symlink failure if filesystem or permissions don't allow it
  }
}

// Fallback to default dev database URL if not set
if (!process.env.DATABASE_URL) {
  process.env.DATABASE_URL =
    "postgresql://gallery:gallery@localhost:5432/photo_gallery?schema=public";
}

// Resolve Prisma CLI entry point
const prismaBin = fileURLToPath(new URL("../build/index.js", import.meta.resolve("prisma")));

// Forward all arguments to Prisma CLI
const child = spawn(process.execPath, [prismaBin, ...process.argv.slice(2)], {
  stdio: "inherit",
  env: process.env,
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
  } else {
    process.exit(code ?? 0);
  }
});
