# Production reporting setup

Open [Vercel](https://vercel.com/dashboard), select each project below and go to **Settings → Environment Variables → Production**. Save the changes and redeploy each affected project. Only the behaviour flag is public. Keep keys and tokens out of source control, screenshots and client variables.

## 1. Read existing metrics

Set these in **uncharted-travel-dashboards**. These reads work independently of the event pipeline.

| Variable | Where to find the value |
| --- | --- |
| `ANALYTICS_PROJECT_ID` | **uncharted-travel-fe → Settings → General → Project ID**. Copy the travel site's ID, usually starting with `prj_`. |
| `ANALYTICS_TEAM_ID` | Select the team owning the travel site. Open **Team Settings → General → Team ID**. Copy the ID beginning with `team_`. |
| `ANALYTICS_VERCEL_TOKEN` | Open [Vercel Tokens](https://vercel.com/account/tokens), create a token for the travel site's team with access to Web Analytics and Observability, and save it securely. Track its expiration. |
| `SUPABASE_URL` | Original booking project → **Connect → Project URL**. This matches the travel app's existing `NEXT_PUBLIC_SUPABASE_URL`. Use the HTTPS API origin. |
| `SUPABASE_SERVICE_ROLE_KEY` | Original booking project → **Settings → API Keys**. Use a dedicated server secret (`sb_secret_…`) for the dashboard or the legacy `service_role` key. This key has privileged access even though the dashboard requests only a count and the earliest creation timestamp. |

Verify **Web Analytics** is enabled on the travel site. Compare the dashboard with Vercel over the same dates. A zero indicates a successful read with no matching observations. A dash indicates unavailable data. Permissions and Vercel plan limits can differ by API.

## 2. Connect the separate behaviour database

Open the analytics project's [SQL Editor](https://supabase.com/dashboard/project/puaclobyzfsnondlqyrb/sql/new). If the schema is missing, run [schema.sql](https://github.com/Anubhav495/uncharted-travel-fe/blob/develop/supabase/analytics/schema.sql) here only. This creates the event table and reporting function. Keep the booking database separate.

Set these in **both** Vercel projects.

| Variable | Where to find the value |
| --- | --- |
| `ANALYTICS_SUPABASE_URL` | `https://puaclobyzfsnondlqyrb.supabase.co` from the analytics project's **Connect** panel. |
| `ANALYTICS_SUPABASE_SECRET_KEY` | Open [analytics API Keys](https://supabase.com/dashboard/project/puaclobyzfsnondlqyrb/settings/api-keys). Create two server secret keys. Save the dashboard key in the dashboard project and the ingestion key in the travel site. Both use the same variable name. |

These keys can bypass row-level security. Never use a publishable key or expose either secret to a browser.

## 3. Collect journey events

### Hobby or direct collection

Deploy the direct receiver on **uncharted-travel-fe**. Set the two analytics database settings from step 2 and `NEXT_PUBLIC_BEHAVIOUR_ANALYTICS=direct` on that project's Production environment. Confirm the existing `NEXTAUTH_URL` matches the travel website origin, then rebuild. Keep the Vercel API credentials from step 1 on the dashboard. Skip Drain settings and the paid-plan section below.

Direct collection bypasses Vercel custom events. It uses Vercel Functions and Supabase resources within the applicable quotas. Only Vercel supplies website traffic totals. The dashboard reads p75 LCP, INP and CLS through [Speed Insights metrics](https://vercel.com/docs/speed-insights/accessing-metrics-with-vercel-cli) when the project has access. Existing drained percentiles can fill missing values for the same date range. No second browser tracker is installed. Vercel checks each project's eligibility and retention separately. Traffic, booking and journey windows always follow the dashboard dates in IST.

If Vercel rejects a Speed Insights time range, the default Today view can show the [last 24 hours](https://vercel.com/docs/speed-insights/limits-and-pricing) for that panel alone. A rejected 28-day query can show the last seven complete days. The panel displays the start and end of any alternate range. If Vercel declines a full-day function query with HTTP 402, the default Today view tries the last 29 minutes within the [30-minute API limit](https://vercel.com/docs/rest-api/observability/query-metrics). Access still depends on plan and project eligibility. Historical function reports never substitute current samples. Choosing an explicit time range on Today disables both retries with alternate intervals.

**Data availability** uses the existing credentials. Once per five-minute cache per warm instance, the server requests the Vercel project metadata and six timestamp-only Supabase results with a limit of one row each. Missing metadata or denied table access leaves the affected date unknown. The main report can still load. No new tracker, migration or environment variable is required.

### Optional signed Drains on paid plans

[Custom events](https://vercel.com/docs/analytics/custom-events) and [Drains](https://vercel.com/docs/drains/using-drains) require Pro or Enterprise and may incur charges. Check the team's plan and usage pricing before enabling them. Speed Insights export also needs Speed Insights Plus. Leave custom tracking off when the Web Analytics Drain is unavailable.

Set these on **uncharted-travel-fe** in addition to the two analytics database settings above. Preserve its existing booking and authentication settings.

| Variable | How to set it |
| --- | --- |
| `ANALYTICS_PROJECT_ID` | Copy the same travel site project ID used in step 1. |
| `ANALYTICS_DRAIN_SECRET` | Use the Drain's **Signature Verification Secret** or generate a dedicated value locally with `openssl rand -hex 32`. Set the exact same value on the receiver and each Drain. |
| `NEXT_PUBLIC_BEHAVIOUR_ANALYTICS` | Set to `true` once collection is ready. Redeploy the travel app because this value is compiled into the browser code. |

Go to **Vercel → Team Settings → Drains → Add Drain**. Select Web Analytics, scope it to the travel site, choose JSON arrays with full sampling and use the custom destination `https://unchartedtravel.in/api/analytics/drain`. Include page views and custom events. Use the identical signature secret above. Add a separate Speed Insights Drain only if needed and supported, with the same endpoint and secret. The receiver expects JSON arrays and rejects NDJSON. See the [travel site's collection guide](https://github.com/Anubhav495/uncharted-travel-fe/blob/develop/docs/analytics.md).

### Verify either mode

After redeploying, visit a trek page, interact and leave the page. For direct collection look for HTTP 204 on `/api/analytics/events` in the browser network panel. For signed Drains check delivery in Vercel. Run this read-only query in the analytics SQL Editor.

```sql
select name, count(*) as events, max(at) as latest
from public.analytics_events
where at >= now() - interval '1 day'
group by name
order by latest desc;
```

Look for `view` and custom events such as `active_time`. If events arrive but the dashboard is unavailable, check the dashboard key and that `public.analytics_report` exists. Today covers the current partial day in India. Yesterday, 7 days and 28 days use complete days. Allow for delivery time and up to five minutes of caching. Earlier custom journeys cannot be recovered from traffic totals.

## 4. Dashboard sign-in

If sign-in works, keep these **uncharted-travel-dashboards** settings unchanged.

| Variable | How to set it |
| --- | --- |
| `NEXTAUTH_URL` | Use the dashboard's stable Vercel production origin, currently `https://uncharted-travel-dashboards.vercel.app`. |
| `NEXTAUTH_SECRET` | Generate once with `openssl rand -base64 32`. Keep it unique to this dashboard. Rotating it ends existing sessions. |
| `GOOGLE_CLIENT_ID` | [Google Cloud Credentials](https://console.cloud.google.com/apis/credentials) → dashboard OAuth web client → Client ID. |
| `GOOGLE_CLIENT_SECRET` | The corresponding Google OAuth client secret. |
| `DASHBOARD_VIEWER_EMAILS` | Comma-separated list of approved Google email addresses. |

The Google OAuth web client needs the authorized redirect URI `https://uncharted-travel-dashboards.vercel.app/api/auth/callback/google`.


## Troubleshoot a signed-in dashboard

- **Enquiries · HTTP 401** means the original booking database rejected the request. In the original project, copy the HTTPS API origin from Connect into `SUPABASE_URL`. Create a server secret under Settings → API Keys and store it in `SUPABASE_SERVICE_ROLE_KEY` in the dashboard. Both must belong to the project containing `public.booking_requests`. Keep `ANALYTICS_SUPABASE_*` unchanged. Never paste keys into the browser or a support message.
- **Web Analytics · HTTP 404** means the original visits request could not find the resource. For teams the dashboard automatically retries that query with the [Web Analytics metrics API](https://vercel.com/docs/analytics/accessing-metrics-with-vercel-cli). Compare `ANALYTICS_PROJECT_ID` with the travel site's Project ID and `ANALYTICS_TEAM_ID` with the owning team's ID. Use a token scoped to that team. Verify Web Analytics is enabled on the travel site.
- **Vercel · HTTP 403** means access was denied. Check the team, project and token scope. A denial for function metrics alone is expected without Observability Plus. **HTTP 402** indicates a plan or retention restriction. A successful query with no Speed Insights samples is a separate result. Try a longer period within the available retention window.

Apply environment changes to the dashboard's Production environment and redeploy it. Verify with Today and a completed day. A confirmed zero is displayed as 0, while a missing or failed read stays unavailable.
