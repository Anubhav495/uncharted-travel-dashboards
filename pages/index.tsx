import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import { useRouter } from 'next/router';
import { signIn, signOut } from 'next-auth/react';
import { Clock3, Inbox, Layers, Mountain, MousePointer2, Users } from 'lucide-react';
import { Availability, TodayControls, istTime } from '../components/ReportTime';
import { Brand, DeviceFilter, Header, Period, Sidebar, sectionName } from '../components/Navigation';
import { Devices, Metrics, rank, Ranking, type Metric } from '../components/Charts';
import { FunnelView, JourneyStatus, OverviewFunnel, TrekSelect } from '../components/Funnel';
import { Comparison } from '../components/Treks';
import { Health } from '../components/Health';
import { getCoverage, type Coverage } from '../lib/coverage';
import { access } from '../lib/auth';
import { getReport, type Report } from '../lib/report';
import { count, duration, slug } from '../lib/journeys';
import { reportFilters, reportPath } from '../lib/filters';

type ReportProps = { report: Report; coverage: Coverage };
type Props = ReportProps | { state: 'anonymous' | 'denied' | 'unconfigured' };

export const getServerSideProps: GetServerSideProps<Props> = async context => {
    const state = await access(context);
    if (state !== 'allowed') return { props: { state } };
    const { days, device, today } = reportFilters(context.query);
    const [report, coverage] = await Promise.all([getReport(days, device, today), getCoverage()]);
    return { props: { report, coverage } };
};

export default function Dashboard(props: Props) {
    const router = useRouter();
    if ('report' in props) return <VisitorJourneys {...props} />;

    return <main className="login">
        <Brand />
        <article>
            <div className="eyebrow">Private workspace</div>
            <h1>Travel dashboards</h1>
            {props.state === 'anonymous' && <>
                <p>Use an approved Google account to open this report.</p>
                <button className="control primary"
                    onClick={() => signIn('google', { callbackUrl: reportPath(reportFilters(router.query)) })}>
                    Sign in with Google
                </button>
            </>}
            {props.state === 'denied' && <>
                <p>This account does not have access. Sign out to switch accounts.</p>
                <button className="control" onClick={() => signOut({ callbackUrl: '/' })}>Sign out</button>
            </>}
            {props.state === 'unconfigured' && <p>Dashboard access has not been configured.</p>}
        </article>
    </main>;
}

function VisitorJourneys({ report, coverage }: ReportProps) {
    const { days, device, today, behaviour: data, issues, totals, enquiries, sources, pages } = report;
    const router = useRouter();
    const { view, trek } = reportFilters(router.query);
    const filters = { view, days, device, today, trek: data?.funnels.some(t => slug(t) === trek) ? trek : '' };
    const overview = view === 'overview';
    const ready = data?.sessions && data.first_event && data.funnels.length ? data : null;
    const setupIssue = issues.some(issue => /Missing |HTTP 40[13]|SUPABASE_/.test(issue));
    const siteMetrics: Metric[] = [
        [Users, 'Visitors', count(totals?.visitors), 'Site-wide · Vercel'],
        [Layers, 'Page views', count(totals?.pageviews), 'Site-wide · Vercel'],
        [Inbox, 'Enquiries saved', count(enquiries), 'Site-wide · Supabase'],
    ];
    const journeyMetrics: Metric[] = [
        [MousePointer2, 'Tracked sessions', count(data?.sessions), device || 'All devices'],
        [Mountain, 'Trek journeys', count(data?.funnels.reduce((sum, t) => sum + t.viewed, 0)), 'One per trek per session'],
        [Clock3, 'Median active time', duration(data?.median), data ? count(data.timed) + ' timed sessions' : 'Unavailable'],
    ];
    const name = overview ? 'Visitor journeys' : sectionName(filters);
    return <div className="workspace">
        <Head><title>{sectionName(filters) + ' · Uncharted Travel'}</title></Head>
        <Sidebar filters={filters} />
        <main>
            <Header filters={filters} from={report.from} to={report.to} />
            <div className="content">
                <div className="between heading">
                    <h1>{name}</h1>
                    <div className="controls">
                        <Period filters={filters} />
                        {view !== 'traffic' && <DeviceFilter filters={filters} />}
                        {view === 'funnel' && ready && <TrekSelect filters={filters} treks={ready.funnels} />}
                    </div>
                </div>
                {days === 0 && <TodayControls key={JSON.stringify(today)} filters={filters} range={report.reportRange} />}
                {issues.length > 0 && <details className="issues" open={setupIssue}>
                    <summary>Some data sources are unavailable · {issues.length}</summary>
                    <ul>{issues.map(issue => <li key={issue}>{issue}</li>)}</ul>
                    {setupIssue &&
                        <p>Redeploy the dashboard after changing its environment variables.</p>}
                </details>}
                {overview && <Metrics label="Journey counts" items={[...siteMetrics, ...journeyMetrics]} />}
                {view === 'traffic' && <Metrics label="Site-wide totals" items={siteMetrics} />}
                {view === 'interactions' && <Metrics label="Session metrics" items={journeyMetrics} />}
                {view !== 'traffic' && view !== 'health' && device &&
                    <p>Showing {device} behaviour and Speed Insights. Site-wide counts still include all devices.</p>}
                {(overview || view === 'treks' || view === 'funnel' || (view === 'interactions' && !data?.sessions)) &&
                    <JourneyStatus data={data} />}
                {ready && trek && !filters.trek && (overview || view === 'treks' || view === 'funnel') &&
                    <p className="warning">The requested trek has no journeys for these filters. Showing the available treks.</p>}
                {ready && overview && <OverviewFunnel filters={filters} data={ready} />}
                {ready && view === 'funnel' && <FunnelView filters={filters} data={ready} />}
                {ready && view === 'treks' && <Comparison filters={filters} data={ready} />}
                {overview && !ready && data && data.sessions > 0 &&
                    <Ranking title="Last page seen" unit="Sessions" rows={rank(data.exits)} limit={5} />}
                {(overview || view === 'traffic') && <>
                    <div className={'summaries' + (overview && ready ? ' three' : '')}>
                        <Ranking title="Referrers" unit="Views" rows={sources} limit={overview ? 5 : undefined} />
                        <Devices report={report} />
                        {overview && ready && <Comparison filters={filters} data={ready} compact />}
                    </div>
                    {view === 'traffic' && <Ranking title="Top pages" unit="Views" rows={pages} />}
                </>}
                {view === 'interactions' && data && data.sessions > 0 && <div className="pair">
                    <Ranking title="Interactions" unit="Events"
                        rows={rank(data.counts).map(row => ({ ...row, label: row.label.replaceAll('_', ' ') }))} />
                    <Ranking title="Last page seen" unit="Sessions" rows={rank(data.exits)} />
                </div>}
                {(overview || view === 'health') && <Health report={report} compact={overview} />}
                {view !== 'traffic' && view !== 'health' && <div className="notes">
                    {data && data.sessions > 0 && <p>Active time · Median {duration(data.median)} · Mean {duration(data.mean)} · Measured in {count(data.timed)} of {count(data.sessions)} sessions</p>}
                    <p>Visitors and sessions use different identifiers. Sessions reset after 30 idle minutes. Each trek counts once per session, even on repeat views. Gallery views don’t start a journey.</p>
                    <p>{data?.first_event && <>First custom observation in range · {istTime(data.first_event)}. </>}Missing events can overstate drop-off. A last page or a missing return doesn’t prove abandonment.</p>
                </div>}
                <Availability coverage={coverage} report={report} />
                {data?.latest && <small>Latest observation in range · {istTime(data.latest)}</small>}
            </div>
        </main>
    </div>;
}
