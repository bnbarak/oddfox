import { execFile } from "node:child_process";
import { homedir } from "node:os";
import { promisify } from "node:util";

const run = promisify(execFile);

// The CRM's Google login lives in its own gcloud config folder, so the normal gcloud login is untouched.
export const GCLOUD_CONFIG = process.env.CRM_GCLOUD_CONFIG ?? `${homedir()}/project-audit/.crm-gcloud`;

let google: { token: string; at: number } | undefined;

/** Access token for the Sheets API, from `gcloud auth application-default print-access-token`. */
export async function googleToken() {
  if (google && Date.now() - google.at < 45 * 60_000) return google.token;
  const { stdout } = await run("gcloud", ["auth", "application-default", "print-access-token"], {
    env: { ...process.env, CLOUDSDK_CONFIG: GCLOUD_CONFIG },
  });
  google = { token: stdout.trim(), at: Date.now() };
  return google.token;
}

let resend: string | undefined;

/** Resend API key from Secret Manager, read with the normal gcloud login. Never logged. */
export async function resendKey() {
  if (!resend) {
    const { stdout } = await run("gcloud", [
      "secrets", "versions", "access", "latest", "--secret=RESEND_API_KEY", "--project", "maine-507401",
    ]);
    resend = stdout.trim();
  }
  return resend;
}
