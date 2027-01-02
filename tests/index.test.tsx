import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getServerSession } from 'next-auth/next';
import { signIn } from 'next-auth/react';
import type { GetServerSidePropsContext } from 'next';
import Dashboard, { getServerSideProps } from '../pages/index';
import { getReport, type Report } from '../lib/report';
import { getCoverage, type Coverage } from '../lib/coverage';
import { authOptions } from '../lib/auth';

const mockRouter = { query: {}, replace: jest.fn(), push: jest.fn() };
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('next-auth/react', () => ({ signIn: jest.fn() }));
jest.mock('../lib/report', () => ({ getReport: jest.fn() }));

jest.mock('../lib/coverage', () => ({ getCoverage: jest.fn() }));
const coverage: Coverage = {
    project: null, sessions: '2026-07-20T10:30:00Z', journeys: null, signedOut: null, active: null, interactions: null, enquiries: 'empty',
};
const report: Report = {
    today: null, reportRange: { start: '2026-07-31T18:30:00.000Z', end: '2026-08-07T18:30:00.000Z' },
    functionPlanLimited: false, speed: null, issues: [], totals: { visitors: 8, pageviews: 10 }, sources: null, pages: [], devices: [],
    days: 7, from: '2026-08-01', to: '2026-08-07', device: '', health: null, enquiries: 1,
    behaviour: {
        first_event: '2026-08-01', latest: '2026-08-07', median: 30, mean: 35, timed: 5, sessions: 7,
        counts: { form_opened: 3 }, exits: { '/': 3 }, vitals: { LCP: 2100 }, login: [3, 2, 1, 1],
        funnels: [
            { page: '/destinations/hampta-pass', viewed: 4, seen: 3, clicked: 2, opened: 2, started: 1, sent: 1, confirmed: 1, median: 15 },
            { page: '/destinations/sar-pass-trek', viewed: 1, seen: 1, clicked: 1, opened: 1, started: 0, sent: 0, confirmed: 0, median: 45 },
        ],
    },
};

const original = process.env;
beforeEach(() => {
    jest.resetAllMocks();
    jest.mocked(getCoverage).mockResolvedValue(coverage);
    mockRouter.query = {};
    process.env = {
        ...original, NEXTAUTH_SECRET: 'test-only', NEXTAUTH_URL: 'https://analytics.example.org',
        GOOGLE_CLIENT_ID: 'client', GOOGLE_CLIENT_SECRET: 'test-only',
        DASHBOARD_VIEWER_EMAILS: 'admin@example.org, Viewer@example.org',
    };
});
afterEach(() => { process.env = original; });

it('requires a verified Google sign-in matching an exact viewer address', async () => {
    const signIn = authOptions.callbacks!.signIn!;
    const check = (email: string, verified: boolean) => signIn({
        user: { id: 'test', email },
        account: { provider: 'google', providerAccountId: 'test', type: 'oauth' },
        profile: { email, email_verified: verified },
    } as Parameters<typeof signIn>[0]);
    expect(await check('viewer@example.org', true)).toBe(true);
    expect(await check('viewer@example.org', false)).toBe(false);
    expect(await check('other@example.org', true)).toBe(false);
});

it('isolates anonymous, unconfigured and revoked sessions from report data', async () => {
    const context = { req: {}, res: { setHeader: jest.fn() }, query: {} } as unknown as GetServerSidePropsContext;
    (getServerSession as jest.Mock).mockResolvedValueOnce(null).mockResolvedValue({ user: { email: 'viewer@example.org' } });
    expect(await getServerSideProps(context)).toEqual({ props: { state: 'anonymous' } });
    delete process.env.DASHBOARD_VIEWER_EMAILS;
    expect(await getServerSideProps(context)).toEqual({ props: { state: 'unconfigured' } });
    expect(getReport).not.toHaveBeenCalled();
    expect(getCoverage).not.toHaveBeenCalled();
    process.env.DASHBOARD_VIEWER_EMAILS = 'viewer@example.org';
    (getReport as jest.Mock).mockResolvedValue(report);
    expect(await getServerSideProps(context)).toEqual({ props: { report, coverage } });
    process.env.DASHBOARD_VIEWER_EMAILS = 'admin@example.org';
    expect(await getServerSideProps(context)).toEqual({ props: { state: 'denied' } });
    expect(getReport).toHaveBeenCalledTimes(1);
    expect(getCoverage).toHaveBeenCalledTimes(1);
    expect(context.res.setHeader).toHaveBeenCalledWith('Cache-Control', 'private, no-store');
});

it('carries only approved filters through sign-in and link sharing', async () => {
    mockRouter.query = { days: '7', device: 'mobile', trek: 'hampta-pass', callbackUrl: 'https://outside.example' };
    const path = '/?days=7&device=mobile&trek=hampta-pass';
    const { rerender } = render(<Dashboard state="anonymous" />);
    fireEvent.click(screen.getByText('Sign in with Google'));
    expect(signIn).toHaveBeenCalledWith('google', { callbackUrl: path });
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true });
    rerender(<Dashboard coverage={coverage} report={{ ...report, device: 'mobile' }} />);
    fireEvent.click(screen.getByText('Copy report link'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Link copied'));
    expect(writeText).toHaveBeenCalledWith(window.location.origin + path);
});

it('uses one session and trek population for the funnel and preserves other filters', () => {
    const { rerender } = render(<Dashboard coverage={coverage} report={report} />);
    expect(screen.getByText('Enquiry funnel · 20.0%')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '/destinations/hampta-pass' } });
    expect(mockRouter.replace).toHaveBeenCalledWith('/?days=7&trek=hampta-pass', undefined, { shallow: true, scroll: false });
    mockRouter.query = { trek: 'hampta-pass' };
    rerender(<Dashboard coverage={coverage} report={report} />);
    expect(screen.getByText('Enquiry funnel · 25.0%')).toBeInTheDocument();
    expect(screen.getByText('Source unavailable')).toBeInTheDocument();
});

it('does not report 100% abandonment when only page views arrived', () => {
    render(<Dashboard coverage={coverage} report={{ ...report, behaviour: { ...report.behaviour!, first_event: null } }} />);
    expect(screen.getByText(/No custom milestones/)).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: /Enquiry funnel/ })).toBeNull();
    expect(screen.queryByText(/Largest drop/)).toBeNull();
});

it('shows setup guidance only on the report and keeps today in shared links', () => {
    mockRouter.query = { days: '0' };
    const { rerender } = render(<Dashboard state="anonymous" />);
    expect(screen.queryByText(/data sources are unavailable/)).toBeNull();
    fireEvent.click(screen.getByText('Sign in with Google'));
    expect(signIn).toHaveBeenCalledWith('google', { callbackUrl: '/?days=0' });
    rerender(<Dashboard coverage={coverage} report={{ ...report, days: 0, issues: ['Web Analytics · Missing ANALYTICS_PROJECT_ID.'] }} />);
    expect(screen.getByText(/Missing ANALYTICS_PROJECT_ID/)).toBeInTheDocument();
    expect(screen.getByText(/Today so far/)).toBeInTheDocument();
    expect(screen.getByText('Yesterday')).toHaveAttribute('href', '/?days=1');
});

it('shows Vercel p75 values even without behaviour data and distinguishes empty samples', () => {
    const { rerender } = render(<Dashboard coverage={coverage} report={{ ...report, behaviour: null, speed: { LCP: 1820, INP: null, CLS: 0 } }} />);
    expect(screen.getByText('LCP 1820 ms')).toBeInTheDocument();
    expect(screen.getByText('CLS 0.000')).toBeInTheDocument();
    expect(screen.getByText('INP —')).toBeInTheDocument();
    rerender(<Dashboard coverage={coverage} report={{ ...report, behaviour: null, speed: { LCP: null, INP: null, CLS: null } }} />);
    expect(screen.getByText(/No Speed Insights samples/)).toBeInTheDocument();
});

it('distinguishes tracked sessions from trek journeys and flags mismatched device totals', () => {
    const partial = { ...report, totals: { visitors: 8, pageviews: 47 }, devices: [{ label: 'desktop', value: 7 }] };
    const { rerender } = render(<Dashboard coverage={coverage} report={partial} />);
    expect(screen.getByText('Tracked sessions').parentElement?.querySelector('strong')).toHaveTextContent('7');
    expect(screen.getByText('Trek journeys').parentElement?.querySelector('strong')).toHaveTextContent('5');
    expect(screen.getByText(/repeat views/)).toBeInTheDocument();
    expect(screen.getByText(/47 total views and 7 views by device/)).toBeInTheDocument();
    rerender(<Dashboard coverage={coverage} report={{ ...partial, totals: { visitors: 3, pageviews: 7 } }} />);
    expect(screen.queryByText(/views by device/)).toBeNull();
});

it('separates counts from losses, shows local times and keeps plan limits out of setup errors', () => {
    const trek = { ...report.behaviour!.funnels[0], viewed: 1, seen: 1, clicked: 1, opened: 1, started: 0, sent: 0, confirmed: 0 };
    render(<Dashboard coverage={coverage} report={{ ...report, functionPlanLimited: true, behaviour: {
        ...report.behaviour!, first_event: '2027-01-02T06:29:27.447+00:00', latest: '2027-01-02T08:10:45.021+00:00',
        login: [0, 0, 0, 0], funnels: [trek],
    } }} />);
    expect(screen.getByText(/Only one trek journey was recorded/)).toBeInTheDocument();
    expect(screen.getByText('Form started').parentElement).toHaveTextContent('0 · 1 dropped off (100.0%)');
    expect(screen.getByText('Request button seen').parentElement).not.toHaveTextContent('dropped off');
    expect(screen.getByText(/Function metrics require Observability Plus/)).toBeInTheDocument();
    expect(screen.queryByText(/Some data sources are unavailable/)).toBeNull();
    expect(screen.getByText(/11:59:27 IST/)).toBeInTheDocument();
    expect(screen.getByText(/13:40:45 IST/)).toBeInTheDocument();
});

it('labels a rolling speed window without mixing in daily measurements', () => {
    const end = '2027-01-02T09:17:55.021Z';
    render(<Dashboard coverage={coverage} report={{ ...report, days: 0,
        health: { total: 4, errors: 0, p95: 400, range: { start: '2027-01-02T08:48:55.021Z', end } },
        speed: { LCP: null, INP: 90, CLS: 0, range: { start: '2027-01-01T09:17:55.021Z', end } },
    }} />);
    expect(screen.getByText(/Last 24 hours/)).toHaveTextContent('1 Jan 2027, 14:47:55 IST – 2 Jan 2027, 14:47:55 IST');
    expect(screen.getByText(/Last 29 minutes/)).toBeInTheDocument();
    expect(screen.getByText('LCP —')).toBeInTheDocument();
    expect(screen.getByText('INP 90 ms')).toBeInTheDocument();
});

it('validates custom IST times and preserves filters for Today only', () => {
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.parse('2027-01-02T09:17:55Z'));
    try {
        mockRouter.query = { days: '0', device: 'mobile', trek: 'hampta-pass', last: '60' };
        render(<Dashboard coverage={coverage} report={{
            ...report, days: 0, device: 'mobile', today: { last: 60 },
            reportRange: { start: '2027-01-02T08:17:55Z', end: '2027-01-02T09:17:55Z' },
        }} />);
        expect(screen.getByText(/Selected time/)).toHaveTextContent('13:47:55 – 14:47:55 IST');
        expect(screen.getByText('Last hour')).toHaveAttribute('aria-current', 'true');
        expect(screen.getByText('Yesterday')).toHaveAttribute('href', '/?days=1&device=mobile&trek=hampta-pass');
        expect(screen.getByText('desktop')).toHaveAttribute('href', '/?days=0&device=desktop&trek=hampta-pass&last=60');
        const change = (label: string, value: string) =>
            fireEvent.change(screen.getByLabelText(label + ' (IST)'), { target: { value } });
        const apply = () => fireEvent.click(screen.getByText('Apply'));
        change('From', '11:30');
        change('Until', '11:15');
        apply();
        expect(screen.getByRole('alert')).toHaveTextContent('before the end');
        change('Until', '15:30');
        apply();
        expect(screen.getByRole('alert')).toHaveTextContent('current time');
        expect(mockRouter.push).not.toHaveBeenCalled();
        change('Until', '12:05');
        apply();
        expect(mockRouter.push).toHaveBeenCalledWith('/?days=0&device=mobile&trek=hampta-pass&start=11%3A30&end=12%3A05', undefined, { scroll: false });
        expect(screen.queryByRole('alert')).toBeNull();
    } finally {
        now.mockRestore();
    }
});

it('displays site-wide history separately from the selected report and handles missing dates', () => {
    render(<Dashboard report={report} coverage={coverage} />);
    expect(screen.queryByText('Last hour')).toBeNull();
    expect(screen.getByText(/Session history from/)).toHaveTextContent('20 Jul 2026, 16:00:00 IST');
    expect(screen.getByText('Saved enquiries').parentElement).toHaveTextContent('No records yet');
    expect(screen.getByText('Visitors, views and breakdowns').parentElement).toHaveTextContent('Start unknown');
    expect(screen.getByText(/Report window/)).toHaveTextContent('1 Aug 2026, 00:00:00 IST');
});

it('warns when a shared time is in the future or predates retained sessions', () => {
    mockRouter.query = { days: '0', start: '18:35', end: '19:00' };
    render(<Dashboard report={{ ...report, days: 0 }} coverage={{ ...coverage, sessions: '2026-08-09T08:00:00Z' }} />);
    expect(screen.getByRole('alert')).toHaveTextContent('Showing today since midnight');
    expect(screen.getByText(/before the first retained session/)).toBeInTheDocument();
});

it('preserves the selected view across sign-in, links and time filters and discards unknown views', () => {
    mockRouter.query = { days: '0', last: '30', view: 'funnel', device: 'desktop', trek: 'hampta-pass' };
    const { rerender } = render(<Dashboard state="anonymous" />);
    fireEvent.click(screen.getByText('Sign in with Google'));
    expect(signIn).toHaveBeenCalledWith('google', {
        callbackUrl: '/?days=0&device=desktop&trek=hampta-pass&last=30&view=funnel',
    });
    rerender(<Dashboard report={{ ...report, days: 0, today: { last: 30 }, device: 'desktop' }} coverage={coverage} />);
    expect(screen.getByText('Yesterday')).toHaveAttribute('href', '/?days=1&device=desktop&trek=hampta-pass&view=funnel');
    expect(screen.getByRole('link', { name: 'Traffic' })).toHaveAttribute('href', '/?days=0&device=desktop&trek=hampta-pass&last=30&view=traffic');
    expect(screen.getByText('25.0%')).toBeInTheDocument();
    expect(screen.getByText(/journeys confirmed/)).toHaveTextContent("1 of 4 journeys confirmed");
    mockRouter.query = { view: 'https://outside.example' };
    rerender(<Dashboard report={report} coverage={coverage} />);
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('Visitor journeys');
});

it('sorts treks without moving the selected drill-down and links to the correct funnel', () => {
    mockRouter.query = { view: 'treks', trek: 'sar-pass-trek' };
    render(<Dashboard report={report} coverage={coverage} />);
    const rows = () => screen.getAllByRole('row');
    expect(rows()[1]).toHaveTextContent('Hampta Pass');
    fireEvent.click(screen.getByRole('button', { name: /Median active time/ }));
    expect(rows()[1]).toHaveTextContent('Sar Pass');
    fireEvent.click(screen.getByRole('button', { name: /Median active time/ }));
    expect(rows()[1]).toHaveTextContent('Hampta Pass');
    expect(screen.getByRole('link', { name: 'Full funnel' })).toHaveAttribute('href', '/?days=7&trek=sar-pass-trek&view=funnel');
});

it('uses a device share chart only when Vercel accounts for all views', () => {
    mockRouter.query = { view: 'traffic' };
    const devices = [{ label: 'mobile', value: 7 }, { label: 'desktop', value: 3 }];
    const { rerender } = render(<Dashboard report={{ ...report, devices }} coverage={coverage} />);
    expect(screen.getByText('70%')).toBeInTheDocument();
    rerender(<Dashboard report={{ ...report, totals: null, devices }} coverage={coverage} />);
    expect(screen.queryByText('70%')).toBeNull();
    expect(screen.getByText('Device breakdown')).toBeInTheDocument();
});

it('keeps site health independent of journey availability and labels real zero values', () => {
    mockRouter.query = { view: 'health' };
    render(<Dashboard coverage={coverage} report={{ ...report, behaviour: null, speed: { LCP: 2700, INP: 501, CLS: 0 } }} />);
    expect(screen.getByText('CLS 0.000')).toBeInTheDocument();
    expect(screen.getByText(/^Needs improvement/)).toBeInTheDocument();
    expect(screen.getByText(/^Poor/)).toBeInTheDocument();
    expect(screen.getByText(/^Good/)).toBeInTheDocument();
    expect(screen.queryByText(/Behaviour reports unavailable/)).toBeNull();
});

it('highlights the biggest loss by count even if a later step loses a higher percentage', () => {
    const trek = { ...report.behaviour!.funnels[0], viewed: 120, seen: 70, clicked: 45, opened: 20, started: 8, sent: 4, confirmed: 0 };
    render(<Dashboard coverage={coverage} report={{ ...report, behaviour: { ...report.behaviour!, funnels: [trek] } }} />);
    const summary = screen.getByText('Largest drop-off by count').closest('article');
    expect(summary).toHaveTextContent('Trek viewed → Request button seen');
    expect(summary).toHaveTextContent('41.7%');
    expect(summary).toHaveTextContent('50 of 120');
    expect(screen.getByText('Confirmed', { selector: '.step > span' }).parentElement).toHaveTextContent('4 dropped off (100.0%)');
});

it('keeps rates undefined for an empty funnel and still reports available site traffic', () => {
    mockRouter.query = { view: 'funnel' };
    const empty = { ...report, behaviour: { ...report.behaviour!, funnels: [] } };
    const { rerender } = render(<Dashboard coverage={coverage} report={empty} />);
    expect(screen.getByText(/No trek pages/)).toBeInTheDocument();
    expect(screen.queryByText('Confirmation rate')).toBeNull();
    mockRouter.query = {};
    rerender(<Dashboard coverage={coverage} report={empty} />);
    expect(screen.getByText('Visitors').parentElement?.querySelector('strong')).toHaveTextContent('8');
    expect(screen.getByText('Trek journeys').parentElement?.querySelector('strong')).toHaveTextContent('0');
});
