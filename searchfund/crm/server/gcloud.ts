import { execFile } from "node:child_process";
import { promisify } from "node:util";

const run = promisify(execFile);

// The CRM reaches the sheet as a service account. The sheet is shared with it, and your normal gcloud
// login is allowed to act as it, so there is no second login and no key file.
export const SERVICE_ACCOUNT = process.env.CRM_SERVICE_ACCOUNT ?? "oddfox-crm@maine-507401.iam.gserviceaccount.com";

let google: { token: string; at: number } | undefined;

/** Sheets access token for the service account, minted with the token from `gcloud auth print-access-token`. */
export async function googleToken() {
  if (google && Date.now() - google.at < 45 * 60_000) return google.token;
  const { stdout } = await run("gcloud", ["auth", "print-access-token"]);
  const res = await fetch(
    `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${SERVICE_ACCOUNT}:generateAccessToken`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${stdout.trim()}`, "Content-Type": "application/json" },
      body: JSON.stringify({ scope: ["https://www.googleapis.com/auth/spreadsheets"] }),
    },
  );
  if (!res.ok) throw new Error(`Could not act as ${SERVICE_ACCOUNT}: ${res.status} ${(await res.text()).slice(0, 200)}`);
  google = { token: ((await res.json()) as { accessToken: string }).accessToken, at: Date.now() };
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
