/** @jest-environment node */
import { getReport } from '../lib/report';

const original = process.env;
beforeEach(() => {
    process.env = { ...original, ANALYTICS_PROJECT_ID: 'project', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '',
        ANALYTICS_SUPABASE_URL: '', ANALYTICS_SUPABASE_SECRET_KEY: '' };
    jest.resetAllMocks();
});
afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
});

test('returns only aggregates, isolates unavailable sources and caches a report', async () => {
    process.env.ANALYTICS_VERCEL_TOKEN = 'private-token';
    process.env.ANALYTICS_TEAM_ID = 'team_test';
    const request = jest.spyOn(global, 'fetch').mockImplementation(async url => {
        if (String(url).includes('by=environment')) {
            return Response.json({ data: [{ environment: 'production', visitors: 9, pageviews: 17, extra: 'private' }] });
        }
        if (String(url).includes('aggregate')) return new Response(null, { status: 403 });
        if (String(url).includes('observability')) return Response.json({ summary: [{ values: { total: 10, errors: 1, p95: 30 } }] });
        throw new Error('unexpected request');
    });
    const report = await getReport(1, '');
    expect(report).toMatchObject({ totals: { visitors: 9, pageviews: 17 }, sources: null, health: { errors: 1 },
        device: '', days: 1, enquiries: null, behaviour: null });
    expect(JSON.stringify(report)).not.toContain('private');
    await getReport(1, '');
    expect(request).toHaveBeenCalledTimes(6);
});

test('requests only an enquiry count and the aggregate reporting RPC', async () => {
    process.env.SUPABASE_URL = 'https://test.example.org';
    process.env.SUPABASE_SERVICE_ROLE_KEY = 'private-key';
    process.env.ANALYTICS_SUPABASE_URL = 'https://analytics.example.org';
    process.env.ANALYTICS_SUPABASE_SECRET_KEY = 'analytics-key';
    delete process.env.ANALYTICS_VERCEL_TOKEN;
    const request = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (options?.method === 'HEAD') return new Response(null, { headers: { 'Content-Range': '0-3/4' } });
        return Response.json({ sessions: 5 });
    });
    const data = await getReport(7, 'desktop');
    expect(request).toHaveBeenCalledTimes(2);
    const [[booking, count], [analytics, rpc]] = request.mock.calls;
    expect(String(booking)).toContain('https://test.example.org/rest/v1/booking_requests?');
    expect(count?.headers).toMatchObject({ apikey: 'private-key' });
    expect(String(analytics)).toBe('https://analytics.example.org/rest/v1/rpc/analytics_report');
    expect(rpc?.headers).toMatchObject({ apikey: 'analytics-key' });
    expect(JSON.stringify(rpc)).not.toContain('private-key');
    expect(data.enquiries).toBe(4);
    expect(data.behaviour?.sessions).toBe(5);
    expect(JSON.stringify(data)).not.toContain('private-key');
});

test.each([
    ['mobile', '', ''],
    ['desktop', 'https://bookings.example.org/', 'analytics-key'],
    ['tablet', 'https://analytics.example.org', 'booking-key'],
])('no analytics fallback for %s when settings are missing or reused', async (device, url, key) => {
    Object.assign(process.env, {
        ANALYTICS_VERCEL_TOKEN: '', SUPABASE_URL: 'https://bookings.example.org',
        SUPABASE_SERVICE_ROLE_KEY: 'booking-key', ANALYTICS_SUPABASE_URL: url,
        ANALYTICS_SUPABASE_SECRET_KEY: key,
    });
    const request = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, { headers: { 'Content-Range': '*/7' } }));
    const report = await getReport(28, device);
    expect(report.enquiries).toBe(7);
    expect(report.behaviour).toBeNull();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request.mock.calls[0][1]?.method).toBe('HEAD');
});

test('sign-in alone reports missing variable names and never requests data', async () => {
    process.env.ANALYTICS_PROJECT_ID = '';
    process.env.ANALYTICS_VERCEL_TOKEN = '';
    process.env.ANALYTICS_TEAM_ID = '';
    const request = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('unexpected'));
    const report = await getReport(7, '');
    expect(request).not.toHaveBeenCalled();
    expect(report.issues).toEqual([
        'Behaviour · Missing ANALYTICS_SUPABASE_URL, ANALYTICS_SUPABASE_SECRET_KEY.',
        'Enquiries · Missing SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY.',
        'Observability · Missing ANALYTICS_PROJECT_ID, ANALYTICS_VERCEL_TOKEN, ANALYTICS_TEAM_ID.',
        'Speed Insights · Missing ANALYTICS_PROJECT_ID, ANALYTICS_VERCEL_TOKEN, ANALYTICS_TEAM_ID.',
        'Web Analytics · Missing ANALYTICS_PROJECT_ID, ANALYTICS_VERCEL_TOKEN.',
    ]);
    expect(report.totals).toBeNull();
});

test('today starts at IST midnight and resets the cache at the next midnight', async () => {
    const clock = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-01T18:29:59Z'));
    process.env.ANALYTICS_VERCEL_TOKEN = '';
    process.env.ANALYTICS_SUPABASE_URL = 'https://analytics.example.org';
    process.env.ANALYTICS_SUPABASE_SECRET_KEY = 'private-key';
    const request = jest.spyOn(global, 'fetch').mockImplementation(async () => Response.json({ sessions: 0 }));
    const report = await getReport(0, '');
    expect(report).toMatchObject({ from: '2026-09-01', to: '2026-09-01', behaviour: { sessions: 0 } });
    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toEqual({
        start_at: '2026-08-31T18:30:00.000Z', end_at: '2026-09-01T18:29:59.000Z', device_filter: null,
    });
    clock.mockReturnValue(Date.parse('2026-09-01T18:30:02Z'));
    expect(await getReport(0, '')).toMatchObject({ from: '2026-09-02', to: '2026-09-02' });
    expect(request).toHaveBeenCalledTimes(2);
});

test('reports status codes without sending raw errors or credentials to viewers', async () => {
    Object.assign(process.env, {
        ANALYTICS_VERCEL_TOKEN: 'private-token', ANALYTICS_TEAM_ID: 'team_test',
        ANALYTICS_SUPABASE_URL: 'https://analytics.example.org', ANALYTICS_SUPABASE_SECRET_KEY: 'private-key',
    });
    jest.spyOn(global, 'fetch').mockImplementation(async url => {
        if (String(url).includes('observability')) throw new Error('private-message');
        return new Response('private-response', { status: String(url).includes('/rpc/') ? 404 : 403 });
    });
    const report = await getReport(1, 'tablet');
    expect(report.issues).toHaveLength(5);
    expect(report.issues).toContain('Behaviour · HTTP 404. Check the analytics_report function in the analytics project.');
    expect(report.issues).toContain('Web Analytics · HTTP 403. Check credentials and access permissions.');
    expect(JSON.stringify(report)).not.toContain('private-');
});

test('Today can read team traffic and speed independently of function and booking access', async () => {
    Object.assign(process.env, {
        ANALYTICS_VERCEL_TOKEN: 'private-token', ANALYTICS_TEAM_ID: 'team_travel',
        SUPABASE_URL: 'https://bookings.example.org', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_private',
    });
    const request = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (options?.method === 'HEAD') return new Response(null, { status: 401 });
        if (String(url).includes('/visits/')) return new Response(null, { status: 404 });
        const { metrics, groupBy } = JSON.parse(String(options?.body));
        if (metrics.total) return new Response('private', { status: 403 });
        if (metrics.lcp) return Response.json({ summary: [{ values: { lcp: 1900, inp: null, cls: 0 } }] });
        if (!groupBy) return Response.json({ summary: [{ values: { visitors: 9, pageviews: 20, extra: 12345 } }] });
        const labels: Record<string, string | null> = { deviceType: 'mobile', requestPath: '/about', referrerHostname: null };
        return Response.json({ summary: [{ dimensions: { [groupBy[0]]: labels[groupBy[0]] }, values: { pageviews: 10 } }] });
    });
    const report = await getReport(0, 'mobile');
    expect(report).toMatchObject({
        health: null, enquiries: null, totals: { visitors: 9, pageviews: 20 },
        sources: [{ label: 'Direct / unknown', value: 10 }], devices: [{ label: 'mobile', value: 10 }],
        pages: [{ label: '/about', value: 10 }], speed: { LCP: 1900, INP: null, CLS: 0 },
    });
    expect(report.issues).toEqual(expect.arrayContaining([
        expect.stringMatching(/Enquiries · HTTP 401.*original booking project/),
        expect.stringMatching(/Observability · HTTP 403.*Observability Plus/),
    ]));
    expect(report.issues.join(' ')).not.toMatch(/Web Analytics|Speed Insights/);
    expect(JSON.stringify(report)).not.toMatch(/private|extra/);
    const queries = request.mock.calls.filter(([url]) => String(url).includes('/metrics'))
        .map(([, options]) => JSON.parse(String(options?.body)));
    expect(queries.find(q => q.metrics.lcp)).toMatchObject({
        scope: { ownerId: 'team_travel', projectIds: ['project'] },
        filter: 'environment:production AND deviceType:mobile',
        metrics: { lcp: { metric: 'vercel.speed_insights.lcp_ms', aggregation: 'p75' } },
    });
    expect(queries.find(q => q.metrics.visitors)).toMatchObject({
        filter: 'environment:production',
        metrics: { visitors: { metric: 'vercel.analytics.page_view.count', aggregation: 'unique', dimensions: ['visitorId'] } },
    });
    const [, booking] = request.mock.calls.find(([, options]) => options?.method === 'HEAD')!;
    expect(booking?.headers).toMatchObject({ apikey: 'sb_secret_private', Prefer: 'count=exact' });
    expect(booking?.headers).not.toHaveProperty('Authorization');
});

test('an invalid booking configuration does not send a secret to the Supabase console', async () => {
    Object.assign(process.env, {
        ANALYTICS_VERCEL_TOKEN: '', SUPABASE_URL: 'https://supabase.com/dashboard/project/private',
        SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_private',
    });
    const request = jest.spyOn(global, 'fetch').mockRejectedValue(new Error('unexpected'));
    const report = await getReport(7, 'mobile');
    expect(request).not.toHaveBeenCalled();
    expect(report.issues.join(' ')).toMatch(/project API origin/);
    expect(JSON.stringify(report)).not.toContain('private');
});

test('labels plan limits separately from rejected tokens and keeps a confirmed zero', async () => {
    Object.assign(process.env, {
        ANALYTICS_VERCEL_TOKEN: 'private-token', ANALYTICS_TEAM_ID: 'team_travel',
        SUPABASE_URL: 'https://bookings.example.org', SUPABASE_SERVICE_ROLE_KEY: 'sb_secret_private',
    });
    jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (options?.method === 'HEAD') return new Response(null, { headers: { 'content-range': '*/0' } });
        if (String(url).includes('/metrics')) return new Response(null, { status: 402 });
        if (String(url).includes('aggregate')) return Response.json({ data: [] });
        throw new Error('unexpected request');
    });
    const report = await getReport(0, 'tablet');
    expect(report.issues.join(' ')).toMatch(/Speed Insights · HTTP 402.*project plan/);
    expect(report.functionPlanLimited).toBe(true);
    expect(report.issues.join(' ')).not.toContain('Observability');
    expect(report).toMatchObject({ speed: null, enquiries: 0, totals: { visitors: 0, pageviews: 0 } });
});

test('Today gets unique visitors and views from the same production window as every breakdown', async () => {
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2026-09-01T08:30:00.000Z'));
    process.env.ANALYTICS_VERCEL_TOKEN = 'token';
    process.env.ANALYTICS_TEAM_ID = 'team_travel';
    const rows: Record<string, object[]> = {
        environment: [{ environment: 'production', visitors: 1, pageviews: 7 }],
        referrerHostname: [{ referrerHostname: null, visitors: 1, pageviews: 7 }],
        deviceType: [{ deviceType: 'desktop', visitors: 1, pageviews: 7 }],
        requestPath: ['/', '/dashboard', '/destinations', '/destinations/har-ki-dun-trek',
            '/destinations/har-ki-dun-trek/gallery'].map((requestPath, i) =>
            ({ requestPath, visitors: 1, pageviews: i === 3 ? 3 : 1 })),
    };
    const requests: URL[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async input => {
        const url = new URL(String(input));
        if (url.pathname.endsWith('/metrics')) return Response.json({ summary: [] });
        requests.push(url);
        if (url.pathname.endsWith('/count')) return Response.json({ data: { visitors: 8, pageviews: 47 } });
        return Response.json({ data: rows[url.searchParams.get('by')!] });
    });
    const report = await getReport(0, 'desktop');
    expect(report.totals).toEqual({ visitors: 1, pageviews: 7 });
    for (const breakdown of [report.sources, report.devices, report.pages]) {
        expect(breakdown?.reduce((sum, row) => sum + row.value, 0)).toBe(7);
    }
    expect(requests).toHaveLength(4);
    for (const url of requests) {
        expect(url.pathname).toBe('/v1/query/web-analytics/visits/aggregate');
        expect(Object.fromEntries(url.searchParams)).toMatchObject({
            projectId: 'project', teamId: 'team_travel', filter: "environment eq 'production'",
            since: '2026-08-31T18:30:00.000Z', until: '2026-09-01T08:29:59.999Z',
        });
    }
});

test('retries a rejected speed combination individually, with the same date range and device', async () => {
    Object.assign(process.env, { ANALYTICS_VERCEL_TOKEN: 'token', ANALYTICS_TEAM_ID: 'team_travel' });
    const requests: Array<{ filter: string; timeRange: object }> = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (!String(url).includes('/metrics')) return Response.json({ data: [] });
        const query = JSON.parse(String(options?.body));
        if (query.metrics.total) return new Response(null, { status: 402 });
        requests.push(query);
        if (query.metrics.lcp) return new Response(null, { status: 400 });
        if (query.metrics.value.metric === 'vercel.speed_insights.inp_ms') {
            return Response.json({ error: { message: 'sensitive', issues: [{ path: 'metrics.private', message: 'secret' }] } }, { status: 400 });
        }
        return Response.json({ summary: [{ values: {
            value: query.metrics.value.metric === 'vercel.speed_insights.cls' ? 0 : 1200,
        } }] });
    });
    const report = await getReport(7, 'tablet');
    expect(report.speed).toEqual({ LCP: 1200, INP: null, CLS: 0 });
    expect(report.functionPlanLimited).toBe(true);
    expect(requests).toHaveLength(4);
    for (const request of requests) {
        expect(request.timeRange).toEqual(requests[0].timeRange);
        expect(request.filter).toBe('environment:production AND deviceType:tablet');
    }
    expect(report.issues.join(' ')).toMatch(/Speed Insights · INP · HTTP 400/);
    expect(JSON.stringify(report)).not.toMatch(/sensitive|private|secret/);
});

test.each([0, 1, 7, 28])('changes only rejected product windows for days=%i', async days => {
    // Use a separate report cache for each scenario.
    jest.resetModules();
    const { getReport: read } = await import('../lib/report');
    const now = '2027-01-02T09:17:55.021Z';
    jest.spyOn(Date, 'now').mockReturnValue(Date.parse(now));
    Object.assign(process.env, {
        ANALYTICS_VERCEL_TOKEN: 'token', ANALYTICS_TEAM_ID: 'team_travel',
        ANALYTICS_SUPABASE_URL: 'https://analytics.example.org', ANALYTICS_SUPABASE_SECRET_KEY: 'analytics-key',
    });
    const windows: Record<string, { start: string; end: string }[]> = { speed: [], health: [], behaviour: [] };
    jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (String(url).includes('/visits/')) return Response.json({ data: [] });
        const body = JSON.parse(String(options?.body));
        if (String(url).includes('/rpc/')) {
            windows.behaviour.push({ start: body.start_at, end: body.end_at });
            return Response.json({ sessions: 0 });
        }
        if (body.metrics.total) {
            windows.health.push(body.timeRange);
            if (windows.health.length === 1) return new Response(null, { status: 402 });
            return Response.json({ summary: [{ values: { total: 10, errors: 0, p95: 300 } }] });
        }
        windows.speed.push(body.timeRange);
        if (windows.speed.length === 1) return Response.json({
            error: { issues: [{ path: 'timeRange.start', message: 'private detail' }] },
        }, { status: 400 });
        return Response.json({ summary: [{ values: { lcp: 1800, inp: 140, cls: 0.013 } }] });
    });
    const report = await read(days, 'mobile');
    const end = days === 0 ? now : '2027-01-01T18:30:00.000Z';
    const start = new Date(Date.parse('2027-01-01T18:30:00.000Z') - days * 86400000).toISOString();
    expect(windows.behaviour).toEqual([{ start, end }]);
    expect(windows.speed[0]).toEqual({ start, end });
    expect(windows.health[0]).toEqual({ start, end });
    if (days === 0 || days === 28) {
        const range = { start: days === 0 ? '2027-01-01T09:17:55.021Z' : '2026-12-25T18:30:00.000Z', end };
        expect(windows.speed).toEqual([{ start, end }, range]);
        expect(report.speed).toMatchObject({ LCP: 1800, INP: 140, CLS: 0.013, range });
    } else {
        expect(windows.speed).toHaveLength(1);
        expect(report.issues.filter(s => s.startsWith('Speed Insights'))).toHaveLength(1);
    }
    if (days === 0) {
        expect(report.health).toMatchObject({ total: 10, range: { start: '2027-01-02T08:48:55.021Z', end } });
        expect(report.functionPlanLimited).toBe(false);
    } else {
        expect(windows.health).toHaveLength(1);
        expect(report.functionPlanLimited).toBe(true);
    }
    expect(JSON.stringify(report)).not.toContain('private detail');
});

test('handles a shared time error after the provider rejects a metric combination', async () => {
    jest.resetModules();
    const { getReport: read } = await import('../lib/report');
    const now = Date.parse('2027-01-02T09:17:55.021Z');
    jest.spyOn(Date, 'now').mockReturnValue(now);
    Object.assign(process.env, { ANALYTICS_VERCEL_TOKEN: 'token', ANALYTICS_TEAM_ID: 'team_travel' });
    const windows: number[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (!String(url).includes('/metrics')) return Response.json({ data: [] });
        const body = JSON.parse(String(options?.body));
        if (body.metrics.total) return Response.json({ summary: [] });
        const duration = now - Date.parse(body.timeRange.start);
        windows.push(duration);
        if (duration === 86400000) return Response.json({ summary: [{ values: { lcp: 1350, inp: 91, cls: 0 } }] });
        const path = body.metrics.lcp ? 'metrics' : 'timeRange';
        return Response.json({ error: { issues: [{ path }] } }, { status: 400 });
    });
    const report = await read(0, '');
    expect(report.speed).toMatchObject({ LCP: 1350, INP: 91, CLS: 0 });
    expect(report.issues.join(' ')).not.toContain('Speed Insights');
    expect(windows).toHaveLength(5);
    expect(windows[4]).toBe(86400000);
});
