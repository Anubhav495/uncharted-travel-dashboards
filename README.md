# Uncharted Travel dashboards

Private Next.js reporting app for approved Google accounts. The [travel frontend](https://github.com/Anubhav495/uncharted-travel-fe) collects events and owns the Supabase migration. Both apps deploy independently. The dashboard reads aggregates and coverage timestamps and does not register another tracker.

## Local development

Run `npm ci` on Node.js 20 or newer. Copy `.env.example` to `.env.local` and use a local OAuth callback at `http://localhost:3100/api/auth/callback/google`. Start the dashboard with `npm run dev`. Run `npm test` and `npm run build` to verify changes. Do not commit credentials.

## Host and share the dashboard

See the [production setup checklist](docs/production-setup.md) for every variable, where to find it and how to verify data delivery.

1. Import `Anubhav495/uncharted-travel-dashboards` as a separate Vercel project and keep **Root Directory** at the repository root. Use the assigned production address ending in `.vercel.app`. No domain purchase or DNS change is needed. The dashboard has its own lockfile and builds with `npm ci` and `npm run build`. Without access settings it displays a setup message and reads no reports.
2. Copy the stable production URL from the new project's Domains panel. Use it for `NEXTAUTH_URL` and add the exact URL followed by `/api/auth/callback/google` to a dedicated Google OAuth web client. For example, if Vercel assigns `example-dashboard.vercel.app`, the callback is `https://example-dashboard.vercel.app/api/auth/callback/google`. Deployment-specific preview URLs change.
3. In the dashboard project's production environment settings, supply the values in [.env.example](.env.example). Use an independent `NEXTAUTH_SECRET`, `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`. Set `DASHBOARD_VIEWER_EMAILS` to comma-separated approved Google email addresses. The server checks Google verification at sign-in and the current allowlist on every report request.
4. Set `ANALYTICS_PROJECT_ID` and `ANALYTICS_TEAM_ID` to the **travel site's** Vercel IDs, and `ANALYTICS_VERCEL_TOKEN` to a token with the minimum reporting permissions. Keep `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` pointed at the original travel database for the booking count and earliest request date. Set `ANALYTICS_SUPABASE_URL` to the separate analytics project's API origin and `ANALYTICS_SUPABASE_SECRET_KEY` to its server secret key. Use separate revocable secret keys for the dashboard and the travel site's receiver. The reporting RPC cannot fall back to the booking database. Keep all credentials server-only. Redeploy the dashboard when changing environment variables.
5. Open the dashboard's production address, sign in, select a period, device and trek, then use **Copy report link**. Links preserve filters for a rolling period. They contain no credentials and grant no access. To revoke access, remove the viewer's email and redeploy. If Vercel Deployment Protection is enabled, viewers also need access through that layer.

Reports render on the server. Only aggregates and coverage timestamps reach the browser. Today defaults to the partial day since midnight in Asia/Kolkata. Other periods use complete calendar days. Reports are cached for up to five minutes. A source warning lists missing settings or a safe error summary for approved viewers. Compare the results with Vercel for the same period. When Observability Plus is available, function health combines production booking and authentication invocations, including GETs. Speed Insights uses a separate metrics query for the selected device. The reports never combine two counts for the same traffic.

## Explore the report

Use the sidebar or mobile menu to switch views. The dashboard reuses the authorized report when navigating sections or selecting a trek. **Copy report link** includes the view and active filters. Existing links open Overview.

| View | What to look for |
| --- | --- |
| Overview | Site-wide traffic and saved enquiries alongside tracked sessions, active time and the enquiry funnel. |
| Enquiry funnel | The largest drop by journey count, the percentage lost from the previous step and form starts by trek. The signed-out path and form comparison always include all treks. |
| Trek comparison | Sort by journeys, active time, clicks, confirmations or rate. Select a trek to see its funnel and compare the same step across all treks. On mobile, choose **All columns** for extra counts. |
| Traffic | Site-wide referrers, device shares and top pages. Device shares appear only when the breakdown matches the total. |
| Interactions | Event counts and last recorded pages for the selected device. |
| Site health | Speed Insights and site-wide booking and sign-in functions. Performance labels use [Core Web Vitals thresholds](https://web.dev/articles/vitals). |

## Time ranges and history

Choose **Today** for the last 30 minutes, hour, three hours or a custom interval in IST. Enter a start time and leave **Until** blank to run through the latest report time. An explicit end time is exclusive. Quick ranges stop at midnight when looking back. A shared Today link always refers to the day it is opened. If the start time is still ahead, the dashboard shows the day so far with a warning. A session spanning the boundary may look incomplete.

Expand **Data availability** to see site-wide dates independent of the current filters. Supabase supplies the earliest retained timestamps for page views, trek views, signed-out request clicks, interactions, active time and saved enquiries. Vercel supplies Web Analytics enablement and, where available, the first recorded free production Speed Insights sample or its enablement date. Function health shows the queried interval when data is available. These dates do not establish continuous history or the start of each individual funnel step. **Start unknown** means the source did not supply a usable date. **No records yet** means the lookup succeeded with no matching rows.

## Data collection

Follow the [travel site's analytics guide](https://github.com/Anubhav495/uncharted-travel-fe/blob/develop/docs/analytics.md) to configure direct collection on Hobby or signed Drains on eligible plans and run `supabase/analytics/schema.sql` on the separate analytics project only. The travel site receives events. The dashboard does not ingest events. Reporting windows, hosting, feature entitlement and usage costs are separate from the free project address.

## Read the numbers

- Vercel supplies site-wide visitor and page totals. The dashboard requests a single production aggregate over the same period as the page, device and referrer breakdowns. Adding distinct visitors across pages would count people more than once. A journey page marker only establishes sequence for journey analysis. There is no second page-view or performance tracker.
- Each session uses a daily pseudonym and resets after 30 minutes of inactivity. The date range, daily key rotation, multiple tabs, blocked requests, redirect changes or delayed delivery can split or merge observations. The last recorded page is an estimate of where someone left.
- The main funnel counts one ordered journey per trek per session. Three views of the same trek and a gallery visit in one session count as one trek journey. A session that visits only the home page counts as a tracked session with no trek journey. Do not subtract journeys from Vercel visitors to estimate drop-off. A click establishes exposure and a valid submit implies interaction. The signed-out branch requires a matching same-tab Google return within 30 minutes. Missing returns may include cancellations. Existing pending requests can stop progression and appear separately as events.
- Browser confirmations require HTTP 201. Database totals count saved rows created in the period. They can differ if notification delivery delays the response. Never add these totals. Interaction bars include retries and validation events.
- Active time counts focused visible time until 30 seconds without input. Deltas are sent on leaving the page, hiding the tab or at one-minute checkpoints. The mean and median cover timed sessions only. Long reading pauses and final unloads may be undercounted.
- The device selector affects behaviour and Web Vitals. The trek selection applies to the main enquiry funnel and the detailed trek panel. Traffic, health and database totals remain site-wide. No sign-in cookies, raw form data, search terms or personal identifiers should be sent as event properties.

## Adding dashboards

For another view of this same report, update the view allowlist in `lib/filters.ts`, the menu in `components/Navigation.tsx` and the content in `pages/index.tsx`. For independent reports, call the shared `access` guard before fetching data in each server-side loader. Test signed-out, approved and removed viewers.

## Preview with sample data

![Visitor journeys with synthetic data](docs/visitor-journeys.png)
