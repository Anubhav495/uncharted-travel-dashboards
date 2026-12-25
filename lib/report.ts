import { z } from 'zod';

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

const traffic = z.object({ data: z.object({ visitors: z.number(), pageviews: z.number() }) });
const breakdown = z.object({ data: z.array(z.object({
    referrerHostname: z.string().nullish(),
    requestPath: z.string().nullish(),
    deviceType: z.string().nullish(),
    pageviews: z.number(),
})) });

async function supabase(endpoint: 'rpc/analytics_report' | `booking_requests?${string}`, options: RequestInit) {
    const analytics = endpoint === 'rpc/analytics_report';
    const url = analytics ? process.env.ANALYTICS_SUPABASE_URL : process.env.SUPABASE_URL;
    const key = analytics ? process.env.ANALYTICS_SUPABASE_SECRET_KEY : process.env.SUPABASE_SERVICE_ROLE_KEY;
    if (!url || !key) throw new Error('Missing reporting database configuration');
    const target = new URL('/rest/v1/' + endpoint, url);
    if (target.protocol !== 'https:') throw new Error('Expected an HTTPS project URL');
    const travelUrl = process.env.SUPABASE_URL;
    if (analytics && (key === process.env.SUPABASE_SERVICE_ROLE_KEY ||
        (travelUrl && target.hostname === new URL(travelUrl).hostname))) {
        throw new Error('Analytics requires a separate project');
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
    if (!response.ok) throw new Error('Reporting database unavailable');
    return response;
}

async function optional<T>(read: () => Promise<T>): Promise<T | null> {
    try {
        return await read();
    } catch {
        // A down or unconfigured source must not turn into zero conversions.
        return null;
    }
}

const day = 86_400_000;
const ist = 330 * 60_000;

async function loadReport(days: number, device: string, end: number) {
    const start = end - days * day;
    const since = new Date(start).toISOString();
    const until = new Date(end).toISOString();
    async function vercel(by?: 'referrerHostname' | 'requestPath' | 'deviceType') {
        const { ANALYTICS_PROJECT_ID, ANALYTICS_VERCEL_TOKEN, ANALYTICS_TEAM_ID } = process.env;
        if (!ANALYTICS_PROJECT_ID || !ANALYTICS_VERCEL_TOKEN) throw new Error('Missing Vercel configuration');
        const url = new URL('https://api.vercel.com/v1/query/web-analytics/visits/' + (by ? 'aggregate' : 'count'));
        url.search = new URLSearchParams({
            projectId: ANALYTICS_PROJECT_ID, since, until: new Date(end - 1).toISOString(),
            ...(ANALYTICS_TEAM_ID && { teamId: ANALYTICS_TEAM_ID }),
            ...(by && { by, limit: '10' }),
        }).toString();
        const response = await fetch(url, {
            headers: { Authorization: 'Bearer ' + ANALYTICS_VERCEL_TOKEN },
            signal: AbortSignal.timeout(5000),
        });
        if (!response.ok) throw new Error('Vercel unavailable');
        return response.json();
    }
    const group = (key: 'referrerHostname' | 'requestPath' | 'deviceType') => optional(async () =>
        breakdown.parse(await vercel(key)).data.map(row => ({
            label: row[key] || (key === 'referrerHostname' ? 'Direct / unknown' : 'Other'),
            value: row.pageviews,
        })));

    async function apiHealth() {
        const { ANALYTICS_PROJECT_ID, ANALYTICS_VERCEL_TOKEN, ANALYTICS_TEAM_ID } = process.env;
        if (!ANALYTICS_PROJECT_ID || !ANALYTICS_VERCEL_TOKEN || !ANALYTICS_TEAM_ID) return null;
        const url = new URL('https://api.vercel.com/v1/observability/metrics');
        url.searchParams.set('teamId', ANALYTICS_TEAM_ID);
        const response = await fetch(url, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + ANALYTICS_VERCEL_TOKEN, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(5000),
            body: JSON.stringify({
                scope: { ownerId: ANALYTICS_TEAM_ID, projectIds: [ANALYTICS_PROJECT_ID] },
                timeRange: { start: since, end: until },
                filter: 'environment:production AND requestPath:(/api/submitBooking OR /api/auth/*)',
                metrics: {
                    total: { metric: 'vercel.function_invocation.count', aggregation: 'count' },
                    errors: { metric: 'vercel.function_invocation.count', aggregation: 'count', filter: 'httpStatus >= 500' },
                    p95: { metric: 'vercel.function_invocation.function_duration_ms', aggregation: 'p95' },
                },
            }),
        });
        if (!response.ok) return null;
        const values = z.object({ total: z.number(), errors: z.number(), p95: z.number().nullable() });
        return values.parse((await response.json()).summary[0]?.values);
    }
    const [health, totals, sources, pages, devices, enquiries, behaviour] = await Promise.all([
        optional(apiHealth),
        optional(async () => traffic.parse(await vercel()).data),
        group('referrerHostname'), group('requestPath'), group('deviceType'),
        optional(async () => {
            const query = new URLSearchParams({ select: 'id', created_at: 'gte.' + since });
            query.append('created_at', 'lt.' + until);
            const response = await supabase(`booking_requests?${query}`, {
                method: 'HEAD', headers: { Prefer: 'count=exact' },
            });
            const total = response.headers.get('content-range')?.split('/')[1];
            return total && /^\d+$/.test(total) ? Number(total) : null;
        }),
        optional(async () => {
            const response = await supabase('rpc/analytics_report', {
                method: 'POST',
                body: JSON.stringify({ start_at: since, end_at: until, device_filter: device || null }),
            });
            return await response.json() as Behaviour;
        }),
    ]);
    return { health, totals, sources, pages, devices, enquiries, behaviour, days, device,
        from: new Date(start + ist).toISOString().slice(0, 10),
        to: new Date(end + ist - 1).toISOString().slice(0, 10) };
}

export type Report = Awaited<ReturnType<typeof loadReport>>;

// Bounded cache of aggregate results only, behind the server-side authorization check.
const cache = new Map<string, { expires: number; report: Promise<Report> }>();

export function getReport(days: number, device: string) {
    const now = Date.now();
    const end = Math.floor((now + ist) / day) * day - ist;
    const key = days + device;
    const entry = cache.get(key);
    if (entry && entry.expires > now) return entry.report;
    const report = loadReport(days, device, end);
    cache.set(key, { expires: Math.min(end + day, now + 300_000), report });
    return report;
}
