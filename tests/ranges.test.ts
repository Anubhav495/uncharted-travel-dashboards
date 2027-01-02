/** @jest-environment node */
import { reportFilters, reportPath } from '../lib/filters';
import { getReport } from '../lib/report';
import { getCoverage } from '../lib/coverage';

const original = process.env;
const now = Date.parse('2027-01-02T09:17:55Z');
beforeEach(() => {
    jest.spyOn(Date, 'now').mockReturnValue(now);
    process.env = {
        ...original, ANALYTICS_PROJECT_ID: 'project', ANALYTICS_TEAM_ID: 'team_test', ANALYTICS_VERCEL_TOKEN: 'token',
        SUPABASE_URL: 'https://bookings.example.org', SUPABASE_SERVICE_ROLE_KEY: 'booking-key',
        ANALYTICS_SUPABASE_URL: 'https://analytics.example.org', ANALYTICS_SUPABASE_SECRET_KEY: 'analytics-key',
    };
});
afterEach(() => {
    process.env = original;
    jest.restoreAllMocks();
});

test('shares only validated Today filters', () => {
    const query = { days: '0', start: '10:35', end: '11:00', device: 'mobile', callback: 'private' };
    expect(reportPath(reportFilters(query))).toBe('/?days=0&device=mobile&start=10%3A35&end=11%3A00');
    expect(reportPath(reportFilters({ ...query, days: '7' }))).toBe('/?days=7&device=mobile');
    for (const start of ['24:00', '9:00', '09:60', '11:00', '11:01', ['09:00']]) {
        expect(reportFilters({ ...query, start }).today).toBeNull();
    }
    expect(reportFilters({ days: '0', last: '999' }).today).toBeNull();
    expect(reportFilters({ days: '0', start: '11:00' }).today).toEqual({ start: '11:00', end: '' });
});

test('applies one exclusive time interval to traffic, function, speed, enquiry and behaviour reports', async () => {
    const fetch = jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (options?.method === 'HEAD') return new Response(null, { headers: { 'Content-Range': '*/0' } });
        if (String(url).includes('analytics_report')) return Response.json({ sessions: 0 });
        if (String(url).includes('aggregate')) return Response.json({ data: [] });
        return Response.json({ summary: [] });
    });
    const interval = { start: '10:35', end: '11:00' };
    const range = { start: '2027-01-02T05:05:00.000Z', end: '2027-01-02T05:30:00.000Z' };
    const report = await getReport(0, 'mobile', interval);
    expect(report.reportRange).toEqual(range);
    expect(await getReport(0, 'mobile', interval)).toBe(report);
    expect(fetch).toHaveBeenCalledTimes(8);
    for (const [input, options] of fetch.mock.calls) {
        const url = new URL(String(input));
        if (url.pathname.endsWith('aggregate')) {
            expect(url.searchParams.get('since')).toBe(range.start);
            expect(url.searchParams.get('until')).toBe('2027-01-02T05:29:59.999Z');
        } else if (url.pathname.endsWith('metrics')) {
            expect(JSON.parse(String(options?.body)).timeRange).toEqual(range);
        } else if (url.pathname.endsWith('booking_requests')) {
            expect(url.searchParams.getAll('created_at')).toEqual(['gte.' + range.start, 'lt.' + range.end]);
        } else {
            expect(JSON.parse(String(options?.body))).toEqual({ start_at: range.start, end_at: range.end, device_filter: 'mobile' });
        }
    }
    expect((await getReport(0, 'mobile', { ...interval, end: '' })).reportRange.end).toBe(new Date(now).toISOString());
    expect((await getReport(0, 'mobile', { last: 30 })).reportRange.start).toBe('2027-01-02T08:47:55.000Z');
});

test('caps presets at IST midnight and handles a Today link reopened before its start', async () => {
    jest.spyOn(global, 'fetch').mockImplementation(async () => new Response(null, { status: 403 }));
    jest.mocked(Date.now).mockReturnValue(Date.parse('2027-01-02T18:38:00Z'));
    const range = { start: '2027-01-02T18:30:00.000Z', end: '2027-01-02T18:38:00.000Z' };
    expect(await getReport(0, '', { last: 180 })).toMatchObject({ reportRange: range, from: '2027-01-03' });
    expect(await getReport(0, '', { start: '11:00', end: '12:00' })).toMatchObject({ reportRange: range, today: null });
});

test('does not substitute a broader or narrower Vercel window for an explicit choice', async () => {
    const metrics: unknown[] = [];
    jest.spyOn(global, 'fetch').mockImplementation(async (url, options) => {
        if (!String(url).includes('observability')) return new Response(null, { status: 403 });
        const body = JSON.parse(String(options?.body));
        metrics.push(body.timeRange);
        if (!body.metrics.lcp) return new Response(null, { status: 402 });
        return Response.json({ error: { issues: [{ path: 'timeRange' }] } }, { status: 400 });
    });
    const report = await getReport(0, 'tablet', { last: 60 });
    expect(metrics).toEqual([report.reportRange, report.reportRange]);
    expect(report.functionPlanLimited).toBe(true);
    expect(report.speed).toBeNull();
});

test('caches only site-wide dates and isolates missing records, permissions and server-only data', async () => {
    const at = new Date(now).toISOString();
    const fetch = jest.spyOn(global, 'fetch').mockImplementation(async input => {
        const url = new URL(String(input));
        if (url.hostname === 'api.vercel.com') return Response.json({
            webAnalytics: { enabledAt: now }, speedInsights: { dataReceivedAt: now }, env: ['private'],
        });
        if (url.hostname === 'bookings.example.org') return Response.json([]);
        if (url.searchParams.get('name') === 'eq.active_time') return new Response('private', { status: 403 });
        return Response.json([{ at, visitor: 'private' }]);
    });
    const coverage = await getCoverage();
    expect(coverage).toEqual({
        project: { traffic: at, speedEnabled: null, speedObserved: at },
        sessions: at, journeys: at, interactions: at, signedOut: at, enquiries: 'empty', active: null,
    });
    expect(await getCoverage()).toBe(coverage);
    expect(fetch).toHaveBeenCalledTimes(7);
    for (const [input, options] of fetch.mock.calls) {
        const url = new URL(String(input));
        if (url.hostname === 'api.vercel.com') continue;
        const booking = url.hostname === 'bookings.example.org';
        const field = booking ? 'created_at' : 'at';
        expect(url.searchParams.get('select')).toBe(field);
        expect(url.searchParams.get('order')).toBe(field + '.asc');
        expect(url.searchParams.get('limit')).toBe('1');
        expect(options?.headers).toMatchObject({ apikey: booking ? 'booking-key' : 'analytics-key' });
    }
});
