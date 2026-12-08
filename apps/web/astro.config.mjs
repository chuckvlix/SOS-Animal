// @ts-check
import { defineConfig } from "astro/config";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";

/** @returns {Record<string, string | undefined>} */
function readRuntimeEnv() {
  const proc = Reflect.get(globalThis, "process");
  if (proc && typeof proc === "object" && "env" in proc) {
    const env = Reflect.get(proc, "env");
    if (env && typeof env === "object") {
      return /** @type {Record<string, string | undefined>} */ (env);
    }
  }
  return {};
}

/**
 * Resolve an HTTP/HTTPS origin for CSP directives with safe local fallback.
 * @param {string | undefined} rawUrl
 * @param {string} fallbackOrigin
 */
function resolveOrigin(rawUrl, fallbackOrigin) {
  try {
    return rawUrl && rawUrl.trim() ? new URL(rawUrl.trim()).origin : fallbackOrigin;
  } catch {
    return fallbackOrigin;
  }
}

const runtimeEnv = readRuntimeEnv();
const apiOrigin = resolveOrigin(runtimeEnv.PUBLIC_API_URL, "http://localhost:8000");
const storageOrigin = resolveOrigin(
  runtimeEnv.PUBLIC_STORAGE_URL || runtimeEnv.MINIO_PUBLIC_ENDPOINT,
  "http://localhost:9000",
);

export default defineConfig({
  integrations: [react()],
  security: {
    csp: {
      algorithm: "SHA-256",
      directives: [
        "default-src 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        "object-src 'none'",
        "frame-src 'self'",
        `connect-src 'self' ${apiOrigin} ${storageOrigin}`,
        `img-src 'self' data: blob: ${storageOrigin} https://*.tile.openstreetmap.org`,
        "font-src 'self' https://fonts.gstatic.com",
      ],
      styleDirective: {
        resources: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
      },
    },
  },
  vite: {
    plugins: [tailwindcss()],
  },
});
