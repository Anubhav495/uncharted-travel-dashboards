import { z } from 'zod';
import type { TodayRange } from './filters';

export type Funnel = {
    page: string;
    viewed: number;
    seen: number;
    clicked: number;
    opened: number;
    started: number;
    sent: number;
    confirmed: number;
    median: number | null;
};

interface Behaviour {
    sessions: number;
    timed: number;
    median: number | null;
    mean: number | null;
    first_event: string | null;
    latest: string | null;
    login: number[];
    funnels: Funnel[];
    exits: Record<string, number>;
    counts: Record<string, number>;
    vitals: Record<string, number>;
}

type Group = 'referrerHostname' | 'requestPath' | 'deviceType';

const summary = z.object({ summary: z.array(z.object({
    dimensions: z.record(z.string(), z.string().nullable()).optional(),
    values: z.record(z.string(), z.number().nullable()),
})) });
const totalsRow = z.object({ visitors: z.number(), pageviews: z.number() });
const traffic = z.object({ data: z.array(totalsRow.extend({ environment: z.literal('production') })).max(1) });
const breakdown = z.object({ data: z.array(z.object({
    referrerHostname: z.string().nullish(),
    requestPath: z.string().nullish(),
    deviceType: z.string().nullish(),
    pageviews: z.number(),
})) });

// Only these locally authored messages may reach an approved viewer.
class ReportIssue extends Error {}
class QueryRejected extends ReportIssue {}
class WindowRejected extends ReportIssue {}
class FunctionPlanLimit extends ReportIssue {}
type WindowRange = { start: string; end: string };

async function queryRejection(response: Response) {
    // Keep provider messages, dynamic field names, IDs and values off the report.
    const body = await response.json().catch(() => null);
    const path = body?.error?.issues?.[0]?.path;
    const field = typeof path === 'string' ? path.split('.')[0] : '';
    if (field === 'timeRange') return new WindowRejected(`HTTP ${response.status}. Vercel rejected the reporting window.`);
    const target = ['scope', 'metrics', 'filter'].includes(field) ? ' field ' + field : '';
    return new QueryRejected(`HTTP ${response.status}. Vercel rejected the metrics query${target}.`);
}

function requireSettings(...names: string[]) {
    const missing = names.filter(name => !process.env[name]?.trim());
    if (missing.length) throw new ReportIssue('Missing ' + missing.join(', ') + '.');
    return names.map(name => process.env[name]!.trim());
}

function checkResponse(response: Response, resource: string) {
    if (response.ok) return;
    const hint = response.status === 401 || response.status === 403
        ? 'Check credentials and access permissions.'
        : response.status === 404 ? 'Check ' + resource + '.'
        : response.status === 429 ? 'Rate limit reached. Try again later.' : 'Check the service and request configuration.';
    throw new ReportIssue(`HTTP ${response.status}. ${hint}`);
}

export async function supabase(endpoint: 'rpc/analytics_report' | `analytics_events?${string}` | `booking_requests?${string}`, options: RequestInit) {
    const analytics = !endpoint.startsWith('booking_requests?');
    const urlName = analytics ? 'ANALYTICS_SUPABASE_URL' : 'SUPABASE_URL';
    const keyName = analytics ? 'ANALYTICS_SUPABASE_SECRET_KEY' : 'SUPABASE_SERVICE_ROLE_KEY';
    const [url, key] = requireSettings(urlName, keyName);
    if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
        throw new ReportIssue('Use the HTTPS project URL for ' + urlName + '.');
    }
    if (new URL(url).hostname === 'supabase.com' || new URL(url).hostname === 'app.supabase.com') {
        throw new ReportIssue('Use the project API origin from Connect for ' + urlName + '.');
    }
    if (key.startsWith('sb_publishable_')) throw new ReportIssue('Use a server secret for ' + keyName + '.');
    const target = new URL('/rest/v1/' + endpoint, url);
    const travelUrl = process.env.SUPABASE_URL;
    if (analytics && (key === process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
        (travelUrl && target.hostname === new URL(travelUrl).hostname))) {
        throw new ReportIssue('Use a separate analytics project and key for behaviour.');
    }
    const response = await fetch(target, {
        ...options,
        headers: {
            apikey: key,
            ...(!analytics && !key.startsWith('sb_secret_') && { Authorization: 'Bearer ' + key }),
            'Content-Type': 'application/json',
            ...options.headers,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(6000),
    });
    if (!analytics && response.status === 401) {
        throw new ReportIssue('HTTP 401. Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY from the same original booking project. Use a server secret or service_role key.');
    }
    checkResponse(response, analytics ? 'the analytics_report function in the analytics project' : 'the booking_requests table in the travel project');
    return response;
}

const day = 86_400_000;
const ist = 330 * 60_000;

async function loadReport(days: number, device: string, start: number, end: number, today: TodayRange | null) {
    const issues = new Set<string>();
    let functionPlanLimited = false;
    function recordIssue(source: string, error: unknown) {
        // Never serialize upstream errors, response bodies or credentials.
        const reason = error instanceof ReportIssue ? error.message
            : error instanceof z.ZodError || error instanceof SyntaxError ? 'Unexpected response format.'
            : 'Connection failed or timed out.';
        issues.add(source + ' · ' + reason);
    }
    async function optional<T>(source: string, read: () => Promise<T>): Promise<T | null> {
        try {
            return await read();
        } catch (error) {
            recordIssue(source, error);
            return null;
        }
    }
    const since = new Date(start).toISOString();
    const until = new Date(end).toISOString();
    const reportRange = { start: since, end: until };
    // Keep each product in its own query. Function metrics require different permissions.
    async function metrics(definitions: Record<string, object>, options: { filter?: string; group?: Group; functions?: boolean; range?: WindowRange } = {}) {
        const [projectId, token, teamId] = requireSettings('ANALYTICS_PROJECT_ID', 'ANALYTICS_VERCEL_TOKEN', 'ANALYTICS_TEAM_ID');
        const url = new URL('https://api.vercel.com/v1/observability/metrics');
        url.searchParams.set('teamId', teamId);
        const response = await fetch(url, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(5000),
            body: JSON.stringify({
                scope: { ownerId: teamId, projectIds: [projectId] },
                timeRange: options.range ?? reportRange,
                filter: 'environment:production' + (options.filter ? ' AND ' + options.filter : ''),
                metrics: definitions,
                ...(options.group && {
                    groupBy: [options.group], rowLimit: 10,
                    orderBy: [{ metric: 'pageviews', direction: 'desc' }],
                }),
            }),
        });
        if (response.status === 400 || response.status === 422) throw await queryRejection(response);
        if (options.functions && response.status === 402) {
            throw new FunctionPlanLimit('HTTP 402. Function metrics are unavailable for this period.');
        }
        if (options.functions && response.status === 403) {
            throw new ReportIssue(`HTTP ${response.status}. Function metrics require Observability Plus and team access.`);
        }
        if (response.status === 402) {
            throw new ReportIssue('HTTP 402. The project plan does not cover this metric or date range. Try a shorter period.');
        }
        if (response.status === 403) {
            throw new ReportIssue('HTTP 403. Verify the travel project and team IDs and the Vercel token’s team access.');
        }
        checkResponse(response, 'the travel project and team IDs');
        return summary.parse(await response.json()).summary;
    }

    async function vercel(by?: Group) {
        const [projectId, token] = requireSettings('ANALYTICS_PROJECT_ID', 'ANALYTICS_VERCEL_TOKEN');
        const teamId = process.env.ANALYTICS_TEAM_ID?.trim();
        // One production row covers the full period. Never sum distinct visitors across
        // paths, devices or dates, and never mix in the lifetime count endpoint.
        const url = new URL('https://api.vercel.com/v1/query/web-analytics/visits/aggregate');
        url.search = new URLSearchParams({
            projectId, since, until: new Date(end - 1).toISOString(),
            ...(teamId && { teamId }),
            by: by ?? 'environment', filter: "environment eq 'production'", limit: '10',
        }).toString();
        const response = await fetch(url, {
            headers: { Authorization: 'Bearer ' + token },
            signal: AbortSignal.timeout(5000),
        });
        // Some projects return 404 on visits. Use the same Vercel dataset, never sum both.
        if (response.status === 404 && teamId) {
            const metric = 'vercel.analytics.page_view.count';
            const rows = await metrics({
                pageviews: { metric, aggregation: 'count' },
                ...(!by && { visitors: { metric, aggregation: 'unique', dimensions: ['visitorId'] } }),
            }, { group: by });
            if (!by) return { data: rows.map(row => ({ ...row.values, environment: 'production' })) };
            return { data: rows.map(row => ({ [by]: row.dimensions?.[by], pageviews: row.values.pageviews })) };
        }
        checkResponse(response, 'the travel project and team IDs');
        return response.json();
    }
    const group = (key: Group) => optional('Web Analytics', async () =>
        breakdown.parse(await vercel(key)).data.map(row => ({
            label: row[key] || (key === 'referrerHostname' ? 'Direct / unknown' : 'Other'),
            value: row.pageviews,
        })));

    async function apiHealth() {
        const read = (range: WindowRange) => metrics({
            total: { metric: 'vercel.function_invocation.count', aggregation: 'count' },
            errors: { metric: 'vercel.function_invocation.count', aggregation: 'count', filter: 'httpStatus >= 500' },
            p95: { metric: 'vercel.function_invocation.function_duration_ms', aggregation: 'p95' },
        }, { filter: 'requestPath:(/api/submitBooking OR /api/auth/*)', functions: true, range });
        let range = reportRange;
        let rows;
        try {
            rows = await read(range);
        } catch (error) {
            if (!(error instanceof FunctionPlanLimit)) throw error;
            // Non-Plus queries must start within the last 30 minutes. Allow for transit.
            const recent = end - 29 * 60_000;
            if (today || days !== 0 || start >= recent) {
                functionPlanLimited = true;
                return null;
            }
            range = { start: new Date(recent).toISOString(), end: until };
            try {
                rows = await read(range);
            } catch (retryError) {
                if (!(retryError instanceof FunctionPlanLimit)) throw retryError;
                functionPlanLimited = true;
                return null;
            }
        }
        const values = z.object({ total: z.number(), errors: z.number(), p95: z.number().nullable() });
        return rows.length ? { ...values.parse(rows[0].values), ...(range !== reportRange && { range }) } : null;
    }

    async function readSpeed(range: WindowRange) {
        const definitions = {
            lcp: { metric: 'vercel.speed_insights.lcp_ms', aggregation: 'p75' },
            inp: { metric: 'vercel.speed_insights.inp_ms', aggregation: 'p75' },
            cls: { metric: 'vercel.speed_insights.cls', aggregation: 'p75' },
        };
        const options = { range, filter: device ? 'deviceType:' + device : undefined };
        try {
            const [row] = await metrics(definitions, options);
            return { LCP: row?.values.lcp ?? null, INP: row?.values.inp ?? null, CLS: row?.values.cls ?? null };
        } catch (error) {
            // Only split rejected combinations. Never retry auth, plan, quota or network errors.
            if (!(error instanceof QueryRejected)) throw error;
        }

        const keys = ['lcp', 'inp', 'cls'] as const;
        const results = await Promise.allSettled(keys.map(async key => {
            const [row] = await metrics({ value: definitions[key] }, options);
            return row?.values.value ?? null;
        }));
        // A provider may validate the metric combination before the time range.
        // Handle a shared window failure once, even if only the split calls report it.
        if (results.every(r => r.status === 'rejected' && r.reason instanceof WindowRejected)) {
            throw new WindowRejected('Vercel rejected the Speed Insights reporting window.');
        }
        const [LCP, INP, CLS] = results.map((result, index) => {
            if (result.status === 'fulfilled') return result.value;
            recordIssue('Speed Insights · ' + keys[index].toUpperCase(), result.reason);
            return null;
        });
        return results.some(r => r.status === 'fulfilled') ? { LCP, INP, CLS } : null;
    }

    async function speedInsights() {
        try {
            return await readSpeed(reportRange);
        } catch (error) {
            if (!(error instanceof WindowRejected)) throw error;
            // A partial IST day is not a rolling 24-hour window. Older reports
            // must never silently include data collected after the selected dates.
            if (today || (days !== 0 && days !== 28)) throw error;
            const duration = days === 0 ? day : 7 * day;
            const range = { start: new Date(end - duration).toISOString(), end: until };
            const result = await readSpeed(range);
            return result && { ...result, range };
        }
    }

    const [health, totals, sources, pages, devices, enquiries, behaviour, speed] = await Promise.all([
        optional('Observability', apiHealth),
        optional('Web Analytics', async () => {
            const [row] = traffic.parse(await vercel()).data;
            return row ? totalsRow.parse(row) : { visitors: 0, pageviews: 0 };
        }),
        group('referrerHostname'), group('requestPath'), group('deviceType'),
        optional('Enquiries', async () => {
            const query = new URLSearchParams({ select: 'id', created_at: 'gte.' + since });
            query.append('created_at', 'lt.' + until);
            const response = await supabase(`booking_requests?${query}`, {
                method: 'HEAD', headers: { Prefer: 'count=exact' },
            });
            const total = response.headers.get('content-range')?.split('/')[1];
            if (!total || !/^\d+$/.test(total)) throw new ReportIssue('Booking count missing from response.');
            return Number(total);
        }),
        optional('Behaviour', async () => {
            const response = await supabase('rpc/analytics_report', {
                method: 'POST',
                body: JSON.stringify({ start_at: since, end_at: until, device_filter: device || null }),
            });
            return await response.json() as Behaviour;
        }),
        optional('Speed Insights', speedInsights),
    ]);
    return { today, reportRange, functionPlanLimited, speed, issues: [...issues].sort(), health, totals, sources, pages, devices, enquiries, behaviour, days, device,
        from: new Date(start + ist).toISOString().slice(0, 10),
        to: new Date(end + ist - 1).toISOString().slice(0, 10) };
}

export type Report = Awaited<ReturnType<typeof loadReport>>;

// Bounded cache of aggregate results only, behind the server-side authorization check.
const cache = new Map<string, { expires: number; report: Promise<Report> }>();

function minutes(time: string) {
    const [hour, minute] = time.split(':').map(Number);
    return hour * 60 + minute;
}

export function getReport(days: number, device: string, selection: TodayRange | null = null) {
    const now = Date.now();
    const midnight = Math.floor((now + ist) / day) * day - ist;
    let start = midnight - days * day;
    let end = days === 0 ? Math.max(now, midnight + 1) : midnight;
    let today = days === 0 ? selection : null;
    if (today && 'last' in today) {
        start = Math.max(midnight, end - today.last * 60_000);
    } else if (today) {
        const requestedStart = midnight + minutes(today.start) * 60_000;
        // A shared Today link may be opened on another day before its start.
        if (requestedStart >= now) today = null;
        else {
            start = requestedStart;
            if (today.end) end = Math.min(end, midnight + minutes(today.end) * 60_000);
        }
    }
    const key = JSON.stringify([midnight, days, device, today]);
    const entry = cache.get(key);
    if (entry && entry.expires > now) return entry.report;
    const report = loadReport(days, device, start, end, today);
    // Arbitrary minute ranges must not grow the cache without bound.
    if (!entry && cache.size >= 64) cache.delete(cache.keys().next().value!);
    cache.set(key, { expires: Math.min(midnight + day, now + 300_000), report });
    return report;
}
