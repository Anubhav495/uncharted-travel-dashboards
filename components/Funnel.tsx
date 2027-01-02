import Link from 'next/link';
import { useRouter } from 'next/router';
import { ArrowDownRight, ArrowRight, CheckCircle2, Mountain, TrendingDown } from 'lucide-react';
import { reportPath, type Filters } from '../lib/filters';
import { count, journeyStats, percent, slug, trekName, type Behaviour, type Stats } from '../lib/journeys';
import type { Funnel } from '../lib/report';
import { Bar, rank, Ranking } from './Charts';

export type JourneyProps = { filters: Filters; data: Behaviour };

export function JourneyStatus({ data }: { data: Behaviour | null }) {
    if (!data) return <article>Behaviour reports unavailable. Check the data sources above.</article>;
    if (!data.sessions) return <article>No linked visits in this period. Check the device filter and event collection on the travel site.</article>;
    if (!data.first_event) return <article>No custom milestones received. Funnel results are unavailable.</article>;
    if (!data.funnels.length) return <article>No trek pages were viewed in these sessions.</article>;
    return null;
}

export function TrekSelect({ filters, treks }: { filters: Filters; treks: Funnel[] }) {
    const router = useRouter();
    return <label className="control trekSelect">
        <Mountain size={17} aria-hidden />
        <select aria-label="Filter enquiry funnel by trek"
            value={filters.trek ? '/destinations/' + filters.trek : ''}
            onChange={e => router.replace(reportPath({ ...filters, trek: e.target.value.split('/').pop() || '' }),
                undefined, { shallow: true, scroll: false })}>
            <option value="">All treks</option>
            {treks.map(t => <option value={t.page} key={t.page}>{trekName(slug(t))}</option>)}
        </select>
    </label>;
}

export function Steps({ stats, flow = false }: { stats: Stats; flow?: boolean }) {
    return <div className={'steps' + (flow ? ' flow' : '')}>
        <div className="stepHead"><span>Stage</span><span>Journeys</span><span>Drop-off</span></div>
        {stats.steps.map((step, index) => {
            const { key, label, value, loss, previous } = step;
            const height = value / stats.viewed * 100;
            const next = stats.steps[index + 1];
            const delta = value && next ? (value - next.value) * 100 / value : 0;
            return <div key={key} className={'step' + (stats.drop === step ? ' highlight' : '')}>
                <span>{label}</span>
                <Bar value={value} max={stats.viewed} />
                <b>{count(value)}</b>
                {flow && <div className="column" aria-hidden>
                    <div style={{ height: height + '%' }}>
                        {next && value > 0 && <svg viewBox="0 0 40 100" preserveAspectRatio="none">
                            <path fill={next === stats.drop || step === stats.drop ? '#f4c39e' : '#b7dbcd'}
                                d={'M0 0 C16 0 24 ' + delta + ' 40 ' + delta + ' V100 H0Z'} />
                        </svg>}
                    </div>
                </div>}
                <div className="loss">
                    {loss > 0 ? <>
                        <span className="sr-only"> · </span>
                        <ArrowDownRight size={16} aria-hidden />
                        <span className="lossCount">{count(loss)}</span>
                        <span className="sr-only"> dropped off </span>
                        <span>({percent(loss, previous)})</span>
                    </> : (previous ? '0%' : index === 0 && flow ? 'Start' : '—')}
                </div>
            </div>;
        })}
    </div>;
}

export function DropSummary({ stats }: { stats: Stats }) {
    const { drop } = stats;
    if (!drop) return <article><h2>No drop-off observed</h2><p>Every recorded trek journey reached confirmation.</p></article>;
    return <article className="drop">
        <div className="inline"><TrendingDown size={20} />Largest drop-off by count</div>
        <strong>{percent(drop.loss, drop.previous)}</strong>
        <b>{drop.from} → {drop.label}</b>
        <p>{count(drop.loss)} of {count(drop.previous)} {drop.previous === 1 ? 'journey' : 'journeys'} didn’t record the next step.</p>
    </article>;
}

export function OverviewFunnel({ filters, data }: JourneyProps) {
    const selected = data.funnels.filter(t => !filters.trek || slug(t) === filters.trek);
    const stats = journeyStats(selected);
    return <div className="overviewGrid">
        <article className="funnel">
            <div className="between">
                <div><h2>Enquiry funnel · {stats.rate}</h2><p>One journey per trek, per session</p></div>
                <TrekSelect filters={filters} treks={data.funnels} />
            </div>
            {stats.viewed === 1 && <p className="warning">Only one trek journey was recorded. Percentages reflect this single visit.</p>}
            <Steps stats={stats} />
            <div className="between result">
                <span className="inline"><CheckCircle2 size={17} />{count(stats.confirmed)} of {count(stats.viewed)} confirmed</span>
                <Link shallow scroll prefetch={false} href={reportPath({ ...filters, view: 'funnel' })}>
                    Explore funnel <ArrowRight size={15} />
                </Link>
            </div>
        </article>
        <div className="stack">
            <DropSummary stats={stats} />
            <Ranking title="Last page seen" unit="Sessions" rows={rank(data.exits)} limit={5} />
        </div>
    </div>;
}

function SignedOut({ login }: { login: number[] }) {
    return <article>
        <h2>Signed-out requests</h2>
        <p>All treks · After a signed-out visitor clicked</p>
        {login[0] ? <>
            <ol className="loginPath">
                {['Request clicked', 'Google clicked', 'Returned signed in', 'Form opened'].map((label, i) => {
                    const loss = login[i - 1] - login[i];
                    return <li key={label}><i>{i + 1}</i>{label}<b>{count(login[i])}</b>
                        <span>{loss > 0 && '−' + count(loss) + ' (' + percent(loss, login[i - 1]) + ')'}</span>
                    </li>;
                })}
            </ol>
            <p className="result"><b>{percent(login[3], login[0])}</b> reached the form after sign-in.</p>
        </> : <p>No signed-out request clicks in this period.</p>}
    </article>;
}

function FormBreakdown({ treks }: { treks: Funnel[] }) {
    const opened = treks.filter(t => t.opened);
    return <article>
        <h2>Form drop-off by trek</h2>
        <p>All treks · Only journeys that opened the form</p>
        {opened.length ? <>
            <div className="splitKey">
                <span>Started</span><span>No start recorded</span><b>Drop-off</b>
            </div>
            {opened.map(t => <div className="splitRow" key={t.page}>
                <span>{trekName(slug(t))}</span>
                <div>
                    <div className="splitBar" aria-hidden><i style={{ width: percent(t.started, t.opened) }} /></div>
                    <small>{count(t.started)} started · {count(t.opened - t.started)} didn’t</small>
                </div>
                <b>{percent(t.opened - t.started, t.opened)}</b>
            </div>)}
        </> : <p>No recorded form opens.</p>}
    </article>;
}

export function FunnelView({ filters, data }: JourneyProps) {
    const stats = journeyStats(data.funnels.filter(t => !filters.trek || slug(t) === filters.trek));
    const { drop, rate } = stats;
    return <>
        <article className="journeyChart">
            <div className="between">
                <div>
                    <div className="eyebrow">Journey to confirmation</div>
                    <h2><b>{count(stats.confirmed)}</b> of <b>{count(stats.viewed)}</b> {stats.viewed === 1 ? 'journey' : 'journeys'} confirmed</h2>
                </div>
                <div className="inline">
                    <div className="chartRing" aria-hidden style={{ background: 'conic-gradient(var(--green) ' + rate + ', var(--track) 0)' }} />
                    <div><strong>{rate}</strong><small>Confirmation rate</small></div>
                </div>
            </div>
            <Steps stats={stats} flow />
            {stats.viewed === 1 && <p className="warning">Only one trek journey was recorded. Percentages reflect this single visit.</p>}
            <p>Drop-off is measured from the previous step. Each trek counts once per session.</p>
            {drop && <div className="notice">
                <TrendingDown size={22} />
                <div><b>The largest drop by count was between “{drop.from}” and “{drop.label}”.</b> {count(drop.loss)} of {count(drop.previous)} didn’t record the next step.</div>
                <b>{percent(drop.loss, drop.previous)} drop</b>
            </div>}
        </article>
        <div className="pair">
            <FormBreakdown treks={data.funnels} />
            <SignedOut login={data.login} />
        </div>
    </>;
}
