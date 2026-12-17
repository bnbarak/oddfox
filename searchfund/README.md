# Search fund site

One-page site for the tax and audit firm search fund.

- `site/index.html`: the whole page (Rubik, green #0a8a55, no build step).
- `relay/`: Cloud Run service `oddfox-form` in project `maine-507401`
  (us-central1). The contact form posts here; it appends a row to the
  "Odd fox contact" Google Sheet through its Apps Script, whose URL lives only
  in Secret Manager (`SHEET_SCRIPT_URL`). Each lead is also emailed through
  Resend (`NOTIFY_TO=leads@oddfox.ai`, `NOTIFY_FROM=leads@seaworth.ai`).
  oddfox.ai receives mail in Resend (MX `receive.forge.rmta.net`), so read leads
  in Resend's Receiving tab. Once Resend verifies DKIM for oddfox.ai, switch
  `NOTIFY_FROM` to an oddfox.ai address.

Redeploy the relay:

    gcloud run deploy oddfox-form --source searchfund/relay \
      --project maine-507401 --region us-central1 --account admin@biofenix.ai

`ALLOWED_ORIGINS` (env var) lists the sites allowed to post from a browser;
add the real domain there when the site goes live.

## Cover image

`site/cover.png` (1200×630) is the link-preview image. Its source is `cover/cover.html`; regenerate it with headless Chrome:

```bash
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --window-size=1200,630 --virtual-time-budget=4000 --screenshot=site/cover.png cover/cover.html
```
