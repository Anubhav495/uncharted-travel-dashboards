import '@testing-library/jest-dom';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { getServerSession } from 'next-auth/next';
import { signIn } from 'next-auth/react';
import type { GetServerSidePropsContext } from 'next';
import Dashboard, { getServerSideProps } from '../pages/index';
import { getReport, type Report } from '../lib/report';
import { authOptions } from '../lib/auth';

const mockRouter = { query: {}, replace: jest.fn() };
jest.mock('next/router', () => ({ useRouter: () => mockRouter }));
jest.mock('next-auth/next', () => ({ getServerSession: jest.fn() }));
jest.mock('next-auth/react', () => ({ signIn: jest.fn() }));
jest.mock('../lib/report', () => ({ getReport: jest.fn() }));

const report: Report = {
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
    process.env.DASHBOARD_VIEWER_EMAILS = 'viewer@example.org';
    (getReport as jest.Mock).mockResolvedValue(report);
    expect(await getServerSideProps(context)).toEqual({ props: { report } });
    process.env.DASHBOARD_VIEWER_EMAILS = 'admin@example.org';
    expect(await getServerSideProps(context)).toEqual({ props: { state: 'denied' } });
    expect(getReport).toHaveBeenCalledTimes(1);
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
    rerender(<Dashboard report={{ ...report, device: 'mobile' }} />);
    fireEvent.click(screen.getByText('Copy report link'));
    await waitFor(() => expect(screen.getByRole('status')).toHaveTextContent('Link copied'));
    expect(writeText).toHaveBeenCalledWith(window.location.origin + path);
});

it('uses one session and trek population for the funnel and preserves other filters', () => {
    const { rerender } = render(<Dashboard report={report} />);
    expect(screen.getByText('Enquiry funnel · 20.0%')).toBeInTheDocument();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: '/destinations/hampta-pass' } });
    expect(mockRouter.replace).toHaveBeenCalledWith('/?days=7&trek=hampta-pass', undefined, { shallow: true, scroll: false });
    mockRouter.query = { trek: 'hampta-pass' };
    rerender(<Dashboard report={report} />);
    expect(screen.getByText('Enquiry funnel · 25.0%')).toBeInTheDocument();
    expect(screen.getByText('Source unavailable')).toBeInTheDocument();
});

it('does not report 100% abandonment when only page views arrived', () => {
    render(<Dashboard report={{ ...report, behaviour: { ...report.behaviour!, first_event: null } }} />);
    expect(screen.getByText(/No custom milestones/)).toBeInTheDocument();
    expect(screen.queryByText(/Enquiry funnel/)).toBeNull();
});

it('shows setup guidance only on the report and keeps today in shared links', () => {
    mockRouter.query = { days: '0' };
    const { rerender } = render(<Dashboard state="anonymous" />);
    expect(screen.queryByText(/data sources are unavailable/)).toBeNull();
    fireEvent.click(screen.getByText('Sign in with Google'));
    expect(signIn).toHaveBeenCalledWith('google', { callbackUrl: '/?days=0' });
    rerender(<Dashboard report={{ ...report, days: 0, issues: ['Web Analytics · Missing ANALYTICS_PROJECT_ID.'] }} />);
    expect(screen.getByText(/Missing ANALYTICS_PROJECT_ID/)).toBeInTheDocument();
    expect(screen.getByText(/Today so far/)).toBeInTheDocument();
    expect(screen.getByText('Yesterday')).toHaveAttribute('href', '/?days=1');
});

it('shows Vercel p75 values even without behaviour data and distinguishes empty samples', () => {
    const { rerender } = render(<Dashboard report={{ ...report, behaviour: null, speed: { LCP: 1820, INP: null, CLS: 0 } }} />);
    expect(screen.getByText('LCP 1820 ms')).toBeInTheDocument();
    expect(screen.getByText('CLS 0.000')).toBeInTheDocument();
    expect(screen.getByText('INP —')).toBeInTheDocument();
    rerender(<Dashboard report={{ ...report, behaviour: null, speed: { LCP: null, INP: null, CLS: null } }} />);
    expect(screen.getByText(/No Speed Insights samples/)).toBeInTheDocument();
});

it('distinguishes tracked sessions from trek journeys and flags mismatched device totals', () => {
    const partial = { ...report, totals: { visitors: 8, pageviews: 47 }, devices: [{ label: 'desktop', value: 7 }] };
    const { rerender } = render(<Dashboard report={partial} />);
    expect(screen.getByRole('region', { name: 'Journey counts' })).toHaveTextContent('Tracked sessions 7Trek journeys 5');
    expect(screen.getByText(/repeat views/)).toBeInTheDocument();
    expect(screen.getByText(/47 total views and 7 views by device/)).toBeInTheDocument();
    rerender(<Dashboard report={{ ...partial, totals: { visitors: 3, pageviews: 7 } }} />);
    expect(screen.queryByText(/views by device/)).toBeNull();
});

it('separates counts from losses, shows local times and keeps plan limits out of setup errors', () => {
    const trek = { ...report.behaviour!.funnels[0], viewed: 1, seen: 1, clicked: 1, opened: 1, started: 0, sent: 0, confirmed: 0 };
    render(<Dashboard report={{ ...report, functionPlanLimited: true, behaviour: {
        ...report.behaviour!, first_event: '2027-01-02T06:29:27.447+00:00', latest: '2027-01-02T08:10:45.021+00:00',
        login: [0, 0, 0, 0], funnels: [trek],
    } }} />);
    expect(screen.getByText('Form started').parentElement).toHaveTextContent('0 · 1 dropped off (100.0%)');
    expect(screen.getByText('Request button seen').parentElement).not.toHaveTextContent('dropped off');
    expect(screen.getByText(/Function metrics require Observability Plus/)).toBeInTheDocument();
    expect(screen.queryByText(/Some data sources are unavailable/)).toBeNull();
    expect(screen.getByText(/11:59:27 IST/)).toBeInTheDocument();
    expect(screen.getByText(/13:40:45 IST/)).toBeInTheDocument();
});

it('labels a rolling speed window without mixing in daily measurements', () => {
    const end = '2027-01-02T09:17:55.021Z';
    render(<Dashboard report={{ ...report, days: 0,
        health: { total: 4, errors: 0, p95: 400, range: { start: '2027-01-02T08:48:55.021Z', end } },
        speed: { LCP: null, INP: 90, CLS: 0, range: { start: '2027-01-01T09:17:55.021Z', end } },
    }} />);
    expect(screen.getByText(/Last 24 hours/)).toHaveTextContent('1 Jan 2027, 14:47:55 IST – 2 Jan 2027, 14:47:55 IST');
    expect(screen.getByText(/Last 29 minutes/)).toBeInTheDocument();
    expect(screen.getByText('LCP —')).toBeInTheDocument();
    expect(screen.getByText('INP 90 ms')).toBeInTheDocument();
});
