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
        if (String(url).includes('aggregate')) return new Response(null, { status: 403 });
        if (String(url).includes('observability')) return Response.json({ summary: [{ values: { total: 10, errors: 1, p95: 30 } }] });
        return Response.json({ data: { visitors: 9, pageviews: 17, extra: 'private' } });
    });
    const report = await getReport(1, '');
    expect(report).toMatchObject({ totals: { visitors: 9, pageviews: 17 }, sources: null, health: { errors: 1 },
        device: '', days: 1, enquiries: null, behaviour: null });
    expect(JSON.stringify(report)).not.toContain('private');
    await getReport(1, '');
    expect(request).toHaveBeenCalledTimes(5);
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
