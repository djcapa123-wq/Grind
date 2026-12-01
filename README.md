# Grind

Personal fitness tracker: training program, food, water, sleep, progress, push-notification reminders and a free AI food logger.

- **App** (`web/`): a home-screen web app served by GitHub Pages.
- **Server** (`worker/`): a Cloudflare Worker on the free plan. Stores data in D1, checks reminders every 5 minutes, sends push notifications, logs the food inbox and talks to Gemini.
- **Deploy**: every push to `main` runs `.github/workflows/deploy.yml`, which deploys the server and the app.

## One-time setup

1. Repo secrets (Settings → Secrets and variables → Actions):
   - `CLOUDFLARE_API_TOKEN`: "Edit Cloudflare Workers" template plus Account → D1 → Edit
   - `CLOUDFLARE_ACCOUNT_ID`
   - `GEMINI_API_KEY`: from aistudio.google.com
   - `APP_PASSWORD`: anything long; you type it once per device
2. Settings → Pages → Source: **GitHub Actions**.
3. Run the "Deploy Grind" workflow (Actions tab), or push a commit.
4. On iPhone: open the Pages URL in Safari → Share → Add to Home Screen → open from the icon → sign in → Settings → Turn on notifications.

## Notes

- Secrets live only in GitHub and Cloudflare. Nothing private is in this repo.
- Changing `APP_PASSWORD` signs every device out.
- The Gemini model name is a setting in the app (default `gemini-flash-lite-latest`).
