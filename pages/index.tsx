import type { GetServerSideProps } from 'next';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { signIn } from 'next-auth/react';
import { useState } from 'react';
import { Availability, TodayControls, istTime } from '../components/ReportTime';
import { getCoverage, type Coverage } from '../lib/coverage';
import { access } from '../lib/auth';
import { getReport, type Report } from '../lib/report';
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

    return (
        <main className="mx-auto max-w-lg px-5 py-24">
            <p className="text-xs uppercase tracking-widest text-teal-300">Private workspace</p>
            <h1 className="my-4 text-3xl font-semibold">Uncharted Travel dashboards</h1>
            {props.state === 'anonymous' && <>
                <p className="text-slate-300">Use an approved Google account to open this report.</p>
                <button className="mt-6 rounded-lg bg-teal-300 px-5 py-3 font-semibold text-slate-950"
                    onClick={() => signIn('google', { callbackUrl: reportPath(reportFilters(router.query)) })}>
                    Sign in with Google
                </button>
            </>}
            {props.state === 'denied' && <p>This account does not have access. Sign out to switch accounts.</p>}
            {props.state === 'unconfigured' && <p>Dashboard access has not been configured.</p>}
        </main>
    );
}

function ShareView({ path }: { path: string }) {
    const [message, setMessage] = useState('');
    const copy = async () => {
        const url = new URL(path, window.location.origin).href;
        try {
            await navigator.clipboard.writeText(url);
            setMessage('Link copied. Only approved viewers can open it.');
        } catch {
            setMessage(url);
        }
    };
    return (
        <div className="flex flex-wrap items-center gap-3 text-sm">
            <button className="rounded-lg border border-teal-600 px-4 py-2 text-teal-200" onClick={copy}>
                Copy report link
            </button>
            <span className="select-all break-all text-slate-300" role="status">{message}</span>
        </div>
    );
}

const seconds = (value?: number | null) => value == null ? '—' : Math.round(value) + 's';
const percent = (n: number, d: number) => d ? (n / d * 100).toFixed(1) + '%' : '—';
const card = 'rounded-xl border border-slate-700 bg-slate-900 p-5';
const heading = 'text-lg font-semibold mb-4';

function Bars({ title, rows, funnel = false }: {
    title: string;
    rows?: { label: string; value: number }[] | null;
    funnel?: boolean;
}) {
    const max = Math.max(1, ...(rows?.map(row => row.value) ?? []));
    return (
        <section className={card}>
            <h2 className={heading}>{title}</h2>
            {!rows?.length && <p className="text-slate-400">{rows ? 'No observations' : 'Source unavailable'}</p>}
            {rows?.map(({ label, value }, index) => {
                const previous = rows[index - 1]?.value;
                return (
                    <div key={label + index} className="mb-3">
                        <div className="flex items-baseline justify-between gap-3 text-sm">
                            <span className="break-all">{label}</span>
                            <span className="shrink-0">{value.toLocaleString('en-US')}
                                {funnel && previous > value && <span className="text-amber-300">
                                    {' · '}{previous - value} dropped off ({percent(previous - value, previous)})
                                </span>}
                            </span>
                        </div>
                        <div className="mt-1 h-1.5 rounded-full bg-slate-800">
                            <div className="h-full rounded-full bg-teal-400" style={{ width: percent(value, max) }} />
                        </div>
                    </div>
                );
            })}
        </section>
    );
}

const stages = ['viewed', 'seen', 'clicked', 'opened', 'started', 'sent', 'confirmed'] as const;
const labels = ['Trek viewed', 'Request button seen', 'Clicked', 'Form opened', 'Form started', 'Submitted', 'Confirmation received'];
const rank = (counts: Record<string, number>) => Object.entries(counts)
    .sort((a, b) => b[1] - a[1]).map(([key, value]) => ({ label: key.replaceAll('_', ' '), value }));

function VisitorJourneys({ report, coverage }: ReportProps) {
    const { today, reportRange, functionPlanLimited, issues, speed, days, device, health, totals, sources, pages, devices, enquiries, behaviour, from, to } = report;
    const router = useRouter();
    const { trek } = reportFilters(router.query);
    const journeys = behaviour?.sessions ? behaviour : null;
    const activeTrek = journeys?.funnels.find(f => f.page === '/destinations/' + trek)?.page || '';
    const filters = { days, device, today, trek: activeTrek.split('/').pop() || '' };
    const path = reportPath(filters);
    const selected = journeys?.funnels.filter(f => !activeTrek || activeTrek === f.page);
    const funnel = stages.map((key, i) => ({
        label: labels[i], value: selected?.reduce((sum, f) => sum + f[key], 0) ?? 0,
    }));
    const deviceViews = devices?.reduce((sum, row) => sum + row.value, 0);
    const trekJourneys = journeys?.funnels.reduce((sum, trek) => sum + trek.viewed, 0);
    const speedRange = speed && 'range' in speed ? speed.range : null;
    // Do not fill missing rolling-window values with calendar-day percentiles.
    const drained = speedRange ? null : behaviour?.vitals;
    const vitals = {
        LCP: speed?.LCP ?? drained?.LCP,
        INP: speed?.INP ?? drained?.INP,
        CLS: speed?.CLS ?? drained?.CLS,
    };
    return (
        <main className="min-h-screen bg-slate-950 px-4 pb-24 pt-10 text-white tabular-nums">
            <Head><title>Analytics · Uncharted Travel</title><meta name="robots" content="noindex,nofollow" /></Head>
            <div className="mx-auto max-w-6xl space-y-6">
                <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                        <p className="text-xs uppercase tracking-widest text-teal-300">Private · {from === to ? from : from + ' – ' + to} IST</p>
                        <h1 className="mt-2 text-3xl font-semibold">Visitor journeys</h1>
                    </div>
                    <nav className="grid w-full grid-cols-2 gap-2 text-center sm:flex sm:w-auto" aria-label="Reporting period">
                        {[0, 1, 7, 28].map(n => <Link key={n} href={reportPath({ ...filters, days: n })}
                            className={'rounded-lg px-4 py-2 ' + (days === n ? 'bg-teal-300 text-slate-950' : 'bg-slate-800')}>
                            {n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n + ' days'}
                        </Link>)}
                    </nav>
                </div>
                {days === 0 && <TodayControls key={JSON.stringify(today)} filters={filters} range={reportRange} />}
                <ShareView key={path} path={path} />
                <Availability coverage={coverage} report={report} />
                {issues.length > 0 && <section className={card + ' break-words border-amber-700'}>
                    <h2 className="font-semibold text-amber-300">Some data sources are unavailable</h2>
                    <ul className="my-3 list-inside list-disc space-y-1 text-sm">
                        {issues.map(issue => <li key={issue}>{issue}</li>)}
                    </ul>
                    {issues.some(issue => /Missing |HTTP 40[13]|SUPABASE_/.test(issue)) &&
                        <p className="text-sm text-slate-300">Redeploy the dashboard after changing its environment variables.</p>}
                </section>}
                <p className="text-sm text-slate-400">Site-wide · Vercel counts visitors across all pages and devices. Enquiries are requests saved in Supabase. A dash means unavailable.</p>
                <div className="grid gap-4 sm:grid-cols-3">
                    {[['Visitors', totals?.visitors], ['Page views', totals?.pageviews], ['Enquiries saved', enquiries]].map(([label, value]) =>
                        <div key={label} className={card}>{label}<div className="mt-2 text-3xl">{value ?? '—'}</div></div>)}
                </div>
                {totals && devices && devices.length < 10 && deviceViews !== totals.pageviews &&
                    <p className="text-sm text-amber-300">Vercel returned {totals.pageviews} total views and {deviceViews} views by device. The breakdown is inconsistent with the total.</p>}
                <div className="grid gap-4 lg:grid-cols-3">
                    <Bars title="Referrers · views" rows={sources} />
                    <Bars title="Top pages · views" rows={pages} />
                    <Bars title="Devices · views" rows={devices} />
                </div>
                <div className={card}>
                    Booking and auth functions · {health ? <>
                        {health.range && <span className="text-teal-300">Last 29 minutes ending {istTime(health.range.end)} · </span>}
                        {health.total} invocations · {health.errors} server errors ({percent(health.errors, health.total)}) ·
                        p95 duration {health.p95 == null ? '—' : Math.round(health.p95) + ' ms'}
                    </> : functionPlanLimited ? 'Function metrics require Observability Plus.' : 'No Observability data available'}
                </div>
                <div className="flex flex-wrap items-center justify-between gap-3 pt-4">
                    <h2 className="text-2xl font-semibold">Behaviour and performance</h2>
                    <div className="flex flex-wrap gap-3">
                        {['', 'mobile', 'desktop', 'tablet'].map(d => <Link key={d} href={reportPath({ ...filters, device: d })}
                            className={'capitalize ' + (device === d ? 'text-teal-300 underline' : 'text-slate-300')}>
                            {d || 'All devices'}
                        </Link>)}
                    </div>
                </div>
                {!journeys && <p className={card}>{behaviour ? 'No linked visits in this period. Check the device filter and event collection on the travel site.' : 'Behaviour reports unavailable. Check the data sources above.'}</p>}
                {journeys && <section className={card} aria-label="Journey counts">
                    <div className="flex flex-wrap gap-x-10 gap-y-2">
                        <span>Tracked sessions <strong className="ml-2 text-teal-300">{journeys.sessions}</strong></span>
                        <span>Trek journeys <strong className="ml-2 text-teal-300">{trekJourneys}</strong></span>
                    </div>
                    <p className="mt-2 text-sm text-slate-300">These counts follow the device filter. A session resets after 30 minutes of inactivity. Each trek detail page counts once per session, even on repeat views. Gallery views don’t start a trek journey.</p>
                </section>}
                {journeys && !journeys.first_event && <p>No custom milestones received. Funnel results are unavailable.</p>}
                {journeys?.first_event && <>
                    <p className="text-sm text-slate-400">First custom observation in range · {istTime(journeys.first_event)}. Partial coverage can overstate drop-off.</p>
                    <p className="text-slate-300">Active time · median {seconds(journeys.median)} · mean {seconds(journeys.mean)} · measured in {journeys.timed} of {journeys.sessions} sessions</p>
                    <div className="grid gap-4 lg:grid-cols-2">
                        <div className="space-y-3">
                            <select className="w-full rounded-lg bg-slate-800 p-3" aria-label="Filter enquiry funnel by trek"
                                value={activeTrek} onChange={e => router.replace(
                                    reportPath({ ...filters, trek: e.target.value.split('/').pop() || '' }),
                                    undefined, { shallow: true, scroll: false },
                                )}>
                                <option value="">All treks · one journey per trek per session</option>
                                {journeys.funnels.map(f => <option key={f.page} value={f.page}>{f.page.split('/').pop()}</option>)}
                            </select>
                            <Bars title={'Enquiry funnel · ' + percent(funnel[6].value, funnel[0].value)} rows={selected?.length ? funnel : []} funnel />
                        </div>
                        <Bars title="Signed-out request journey" rows={journeys.login.map((value, i) => ({
                            label: ['Request clicked', 'Google clicked', 'Returned signed in', 'Form opened'][i], value,
                        }))} funnel />
                    </div>
                    <section className={card + ' overflow-x-auto'}>
                        <h2 className={heading}>Trek comparison</h2>
                        <table className="w-full whitespace-nowrap text-left text-sm">
                            <thead><tr>{['Trek', 'Journeys', 'Median active', 'Clicks', 'Confirmed', 'Conversion'].map(label =>
                                <th className="py-3 pr-5 text-teal-300" key={label}>{label}</th>)}</tr></thead>
                            <tbody>{journeys.funnels.map(f => <tr key={f.page} className="border-t border-slate-700">
                                <td className="py-3 pr-5">{f.page.split('/').pop()}</td><td>{f.viewed}</td><td>{seconds(f.median)}</td>
                                <td>{f.clicked}</td><td>{f.confirmed}</td><td>{percent(f.confirmed, f.viewed)}</td>
                            </tr>)}</tbody>
                        </table>
                    </section>
                </>}
                {journeys && <>
                    <div className="grid items-start gap-4 lg:grid-cols-2">
                        <Bars title="Last page · sessions" rows={rank(journeys.exits)} />
                        <Bars title="Interactions · event counts" rows={rank(journeys.counts)} />
                    </div>
                    <p className="text-sm text-slate-400">Vercel visitors and tracked sessions use different identifiers. New tabs, daily resets and missing events can change the session count. An exit or missing return does not prove abandonment.</p>
                </>}
                <div className={card}>Speed Insights · p75 {(['LCP', 'INP', 'CLS'] as const).map(key =>
                    <span className="ml-4 inline-block" key={key}>{key} {vitals[key] == null ? '—' : key === 'CLS' ? vitals[key].toFixed(3) : Math.round(vitals[key]) + ' ms'}</span>)}
                    {speedRange && <p className="mt-2 text-sm text-teal-300">
                        Speed Insights only · {days === 0 ? 'Last 24 hours' : 'Last 7 complete days'} · {istTime(speedRange.start)} – {istTime(speedRange.end)}
                    </p>}
                    {speed && !issues.some(issue => issue.startsWith('Speed Insights')) && Object.values(vitals).every(value => value == null) &&
                        <p className="mt-2 text-sm text-slate-400">No Speed Insights samples for this period and device.</p>}
                </div>
                {behaviour?.latest && <p className="text-xs text-slate-400">Latest observation in range · {istTime(behaviour.latest)}</p>}
            </div>
        </main>
    );
}
