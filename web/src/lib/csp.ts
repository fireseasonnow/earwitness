import { createHash } from "node:crypto";
import { REFRESH_SECONDS } from "./freshness";
import { liveScript } from "./live";
import { clock } from "./time";

export const PAGE_SCRIPT = liveScript(clock, REFRESH_SECONDS * 1000);

const scriptHash = createHash("sha256").update(PAGE_SCRIPT).digest("base64");

export const CONTENT_SECURITY_POLICY = [
  "default-src 'self'",
  `script-src 'sha256-${scriptHash}'`,
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");
