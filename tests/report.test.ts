/** @jest-environment node */
import { getReport } from '../lib/report';

const original = process.env;
beforeEach(() => {
    process.env = { ...original, ANALYTICS_PROJECT_ID: 'project', SUPABASE_URL: '', SUPABASE_SERVICE_ROLE_KEY: '' };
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
    delete process.env.ANALYTICS_VERCEL_TOKEN;
    const request = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (options?.method === 'HEAD') return new Response(null, { headers: { 'Content-Range': '0-3/4' } });
        return Response.json({ sessions: 5 });
    });
    const data = await getReport(7, 'desktop');
    expect(request).toHaveBeenCalledTimes(2);
    expect(data.enquiries).toBe(4);
    expect(data.behaviour?.sessions).toBe(5);
    expect(JSON.stringify(data)).not.toContain('private-key');
});
