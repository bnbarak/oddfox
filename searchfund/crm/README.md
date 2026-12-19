# Oddfox CRM

Pipeline, firms and one mailbox for the CPA-firm outreach. Runs on your machine, no login.

- **Data:** the Google Sheet is the database: tabs Firms, People, Outreach, Texts, DoNotContact, Weights.
  The app edits a firm's status, next step and notes. Anything else, edit in the sheet.
- **Mail:** every sent and received message on all six sending addresses, read from Resend.

## Setup, once

Give gcloud a separate login for the CRM, as the Google account that owns the sheet. Your normal gcloud login is not touched:

```bash
CLOUDSDK_CONFIG=$HOME/project-audit/.crm-gcloud gcloud auth application-default login --scopes=openid,https://www.googleapis.com/auth/userinfo.email,https://www.googleapis.com/auth/cloud-platform,https://www.googleapis.com/auth/spreadsheets
```

The Resend key comes from Secret Manager through your normal gcloud login.

## Run

```bash
npm install
npm run dev        # http://localhost:5180
```

## Move the Excel tracker into the sheet, once

Save and close `outreach_tracker.xlsx`, then `npm run migrate`. It pulls every edit from the workbook into the CSVs
(`build_tracker.py`), then writes each CSV to its tab. It stops if a tab already has data.

Settings, all optional: `CRM_SHEET_ID`, `CRM_GCLOUD_CONFIG`, `CRM_QUOTA_PROJECT` (a project of the sheet owner with the
Sheets API on), `PORT`.
