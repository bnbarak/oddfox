# Oddfox CRM

Pipeline, firms and one mailbox for the CPA-firm outreach. Runs on your machine, no login.

- **Data:** the Google Sheet is the database: tabs Firms, People, Outreach, Texts, DoNotContact, Weights.
  The app edits a firm's status, next step and notes. Anything else, edit in the sheet.
- **Mail:** every sent and received message on all six sending addresses, read from Resend.

## Setup, once

The CRM reaches the sheet as the service account `oddfox-crm@maine-507401.iam.gserviceaccount.com`, through your
normal gcloud login. There is no second login and no key file.

1. The sheet is shared with that address as an editor.
2. Your gcloud account has the Service Account Token Creator role on it.
3. The Sheets API is on in `maine-507401`.

The Resend key also comes from Secret Manager through your normal gcloud login.

## Run

```bash
npm install
npm run dev        # http://localhost:5180
```

## Move the Excel tracker into the sheet, once

Save and close `outreach_tracker.xlsx`, then `npm run migrate`. It pulls every edit from the workbook into the CSVs
(`build_tracker.py`), then writes each CSV to its tab. It stops if a tab already has data.

It reads file locations from `~/project-audit/scripts/paths.py` (see that folder's `CONVENTIONS.md`).

Settings, all optional: `CRM_SHEET_ID`, `CRM_SERVICE_ACCOUNT`, `PORT`.
