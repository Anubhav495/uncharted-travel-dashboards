import { Activity, Clock3, Server, ShieldAlert } from 'lucide-react';
import type { Report } from '../lib/report';
import { count, percent } from '../lib/journeys';
import { istTime } from './ReportTime';
import { Metrics } from './Charts';

export function Health({ report, compact = false }: { report: Report; compact?: boolean }) {
    const { speed, behaviour, health, functionPlanLimited } = report;
    const speedRange = speed && 'range' in speed ? speed.range : null;
    const metrics = [
        ['LCP', 'Main content loads', 2500, 4000],
        ['INP', 'Response to input', 200, 500],
        ['CLS', 'Layout shifts', 0.1, 0.25],
    ] as const;
    const vitals = metrics.map(([key, name, good, poor]) => {
        // Only fill gaps from drained percentiles covering this exact interval.
        const value = speed?.[key] ?? (speedRange ? null : behaviour?.vitals[key]);
        return { key, name, value, good, poor };
    });
    return <article className={'health' + (compact ? ' compact' : '')}>
        <div className="between">
            <h2 className="inline"><Activity size={20} />Speed Insights</h2>
            <span className="tag">75th percentile · {report.device || 'All devices'}</span>
        </div>
        {speedRange && <p className="warning">
            Speed Insights only · {report.days === 0 ? 'Last 24 hours' : 'Last 7 complete days'} · {istTime(speedRange.start)} – {istTime(speedRange.end)}
        </p>}
        <div className="vitals">{vitals.map(({ key, name, value, good, poor }) => <div key={key}>
            <small>{name}</small>
            <b>{key} {value == null ? '—' : key === 'CLS' ? value.toFixed(3) : Math.round(value) + ' ms'}</b>
            {!compact && (value == null ? <p>Unavailable</p> : <>
                <div className="gauge" aria-hidden>
                    <i style={{ left: Math.min(100, value / (2 * poor) * 100) + '%' }} />
                    <div style={{ width: good / (2 * poor) * 100 + '%' }} />
                </div>
                <p>{value <= good ? 'Good' : value > poor ? 'Poor' : 'Needs improvement'} · Good up to {count(good)}{key !== 'CLS' && ' ms'}</p>
            </>)}
        </div>)}</div>
        {speed && !report.issues.some(issue => issue.startsWith('Speed Insights')) && vitals.every(v => v.value == null) &&
            <p>No Speed Insights samples for this period and device.</p>}
        <div className="result">
            <b>Booking and auth functions · Site-wide</b>
            {health ? <>
                {health.range && <p>Last 29 minutes ending {istTime(health.range.end)}</p>}
                <Metrics label="Function health" items={[
                    [Server, 'Invocations', count(health.total), 'Booking and sign-in requests'],
                    [ShieldAlert, 'Server errors', count(health.errors), percent(health.errors, health.total) + ' of requests'],
                    [Clock3, 'p95 duration', health.p95 == null ? '—' : count(Math.round(health.p95)) + ' ms', '95th percentile'],
                ]} />
            </> : <p>{functionPlanLimited ? 'Function metrics require Observability Plus.' : 'No Observability data available'}</p>}
        </div>
    </article>;
}
