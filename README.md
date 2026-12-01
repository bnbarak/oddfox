# Odd Fox / Seaworth — archived

This project was shut down on 2026-11-30. All code has been removed from `main`.

**The full history is intact.** The last working state is tagged:

```
git checkout archive/2026-11-30
```

Every feature branch is still on `origin` as well.

## What was torn down

- Cloud Run `seaworth-crm-server`, the `seaworth-crm-heartbeat` scheduler, and Firestore in `maine-507401`
- Firebase Hosting sites `seaworth`, `seaworth-office`, `seaworth-unsubscribe` (maine) and `oddfox-office` (biofenix)
- Custom domains detached from Firebase: oddfox.ai, www.oddfox.ai, seaworth.ai, office.oddfox.ai, office.seaworth.ai, unsubscribe.seaworth.ai
- The GitHub deploy identity (`github-pool`, `gh-deployer`) and build artifacts

## What was kept, for reuse

- All domains and their DNS: seaworth.ai (Squarespace); seaworth.io, theseaworth.com, seaworthhq.com, tryseaworth.com, splitbasis.app, splitbasis.com (Cloud DNS in `costseg-507001`)
- Resend account and its verified sending domains
- Secrets in `maine-507401` Secret Manager: `RESEND_API_KEY`, `APOLLO_API_KEY`, `GOOGLE_API_KEY`, `seaworth-unsubscribe-secret`
