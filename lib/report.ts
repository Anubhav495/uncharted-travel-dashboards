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

// Only these locally authored messages may reach an approved viewer.
class ReportIssue extends Error {}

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

async function supabase(endpoint: 'rpc/analytics_report' | `booking_requests?${string}`, options: RequestInit) {
    const analytics = endpoint === 'rpc/analytics_report';
    const urlName = analytics ? 'ANALYTICS_SUPABASE_URL' : 'SUPABASE_URL';
    const keyName = analytics ? 'ANALYTICS_SUPABASE_SECRET_KEY' : 'SUPABASE_SERVICE_ROLE_KEY';
    const [url, key] = requireSettings(urlName, keyName);
    if (!URL.canParse(url) || new URL(url).protocol !== 'https:') {
        throw new ReportIssue('Use the HTTPS project URL for ' + urlName + '.');
    }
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
    checkResponse(response, analytics ? 'the analytics_report function in the analytics project' : 'the booking_requests table in the travel project');
    return response;
}

const day = 86_400_000;
const ist = 330 * 60_000;

async function loadReport(days: number, device: string, start: number, end: number) {
    const issues = new Set<string>();
    async function optional<T>(source: string, read: () => Promise<T>): Promise<T | null> {
        try {
            return await read();
        } catch (error) {
            // Never serialize upstream errors, response bodies or credentials.
            const reason = error instanceof ReportIssue ? error.message
                : error instanceof z.ZodError || error instanceof SyntaxError ? 'Unexpected response format.'
                : 'Connection failed or timed out.';
            issues.add(source + ' · ' + reason);
            return null;
        }
    }
    const since = new Date(start).toISOString();
    const until = new Date(end).toISOString();
    async function vercel(by?: 'referrerHostname' | 'requestPath' | 'deviceType') {
        const [projectId, token] = requireSettings('ANALYTICS_PROJECT_ID', 'ANALYTICS_VERCEL_TOKEN');
        const teamId = process.env.ANALYTICS_TEAM_ID?.trim();
        const url = new URL('https://api.vercel.com/v1/query/web-analytics/visits/' + (by ? 'aggregate' : 'count'));
        url.search = new URLSearchParams({
            projectId, since, until: new Date(end - 1).toISOString(),
            ...(teamId && { teamId }),
            ...(by && { by, limit: '10' }),
        }).toString();
        const response = await fetch(url, {
            headers: { Authorization: 'Bearer ' + token },
            signal: AbortSignal.timeout(5000),
        });
        checkResponse(response, 'the travel project and team IDs');
        return response.json();
    }
    const group = (key: 'referrerHostname' | 'requestPath' | 'deviceType') => optional('Web Analytics', async () =>
        breakdown.parse(await vercel(key)).data.map(row => ({
            label: row[key] || (key === 'referrerHostname' ? 'Direct / unknown' : 'Other'),
            value: row.pageviews,
        })));

    async function apiHealth() {
        const [projectId, token, teamId] = requireSettings('ANALYTICS_PROJECT_ID', 'ANALYTICS_VERCEL_TOKEN', 'ANALYTICS_TEAM_ID');
        const url = new URL('https://api.vercel.com/v1/observability/metrics');
        url.searchParams.set('teamId', teamId);
        const response = await fetch(url, {
            method: 'POST',
            headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
            signal: AbortSignal.timeout(5000),
            body: JSON.stringify({
                scope: { ownerId: teamId, projectIds: [projectId] },
                timeRange: { start: since, end: until },
                filter: 'environment:production AND requestPath:(/api/submitBooking OR /api/auth/*)',
                metrics: {
                    total: { metric: 'vercel.function_invocation.count', aggregation: 'count' },
                    errors: { metric: 'vercel.function_invocation.count', aggregation: 'count', filter: 'httpStatus >= 500' },
                    p95: { metric: 'vercel.function_invocation.function_duration_ms', aggregation: 'p95' },
                },
            }),
        });
        checkResponse(response, 'the travel project and team IDs');
        const values = z.object({ total: z.number(), errors: z.number(), p95: z.number().nullable() });
        const { summary } = z.object({ summary: z.array(z.object({ values })) }).parse(await response.json());
        return summary[0]?.values ?? null;
    }
    const [health, totals, sources, pages, devices, enquiries, behaviour] = await Promise.all([
        optional('Observability', apiHealth),
        optional('Web Analytics', async () => traffic.parse(await vercel()).data),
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
    ]);
    return { issues: [...issues].sort(), health, totals, sources, pages, devices, enquiries, behaviour, days, device,
        from: new Date(start + ist).toISOString().slice(0, 10),
        to: new Date(end + ist - 1).toISOString().slice(0, 10) };
}

export type Report = Awaited<ReturnType<typeof loadReport>>;

// Bounded cache of aggregate results only, behind the server-side authorization check.
const cache = new Map<string, { expires: number; report: Promise<Report> }>();

export function getReport(days: number, device: string) {
    const now = Date.now();
    const midnight = Math.floor((now + ist) / day) * day - ist;
    const key = days + device;
    const entry = cache.get(key);
    if (entry && entry.expires > now) return entry.report;
    // Zero complete days means today so far. Keep the existing completed-day windows.
    const start = midnight - days * day;
    const end = days === 0 ? Math.max(now, midnight + 1) : midnight;
    const report = loadReport(days, device, start, end);
    cache.set(key, { expires: Math.min(midnight + day, now + 300_000), report });
    return report;
}
