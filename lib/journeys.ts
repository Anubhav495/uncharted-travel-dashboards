import type { Funnel, Report } from './report';

export type Behaviour = NonNullable<Report['behaviour']>;
export const count = (n?: number | null) => n == null ? '—' : n.toLocaleString('en-US');
export const percent = (n: number, total: number) => total ? (n * 100 / total).toFixed(1) + '%' : '—';

export function duration(seconds?: number | null) {
    if (seconds == null) return '—';
    const n = Math.round(seconds);
    return n < 60 ? n + 's' : Math.floor(n / 60) + 'm ' + String(n % 60).padStart(2, '0') + 's';
}

export const slug = (trek: Funnel) => trek.page.split('/').pop() || '';
export function trekName(id: string) {
    return id.replace(/-trek$/, '').split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

const stages = [
    ['viewed', 'Trek viewed'], ['seen', 'Request button seen'], ['clicked', 'Request clicked'],
    ['opened', 'Form opened'], ['started', 'Form started'], ['sent', 'Submitted'], ['confirmed', 'Confirmed'],
] as const;

export function journeyStats(treks: Funnel[]) {
    const totals = stages.map(([key]) => treks.reduce((sum, trek) => sum + trek[key], 0));
    const steps = stages.map(([key, label], i) => {
        const previous = totals[i - 1] ?? 0;
        return {
            key, label, value: totals[i], previous, from: stages[i - 1]?.[1],
            loss: i ? previous - totals[i] : 0,
        };
    });
    // Rank by journeys lost, so a late step with a tiny denominator doesn't dominate.
    const largest = steps.reduce((best, step) => step.loss > best.loss ? step : best);
    const [viewed, , clicked, opened, , , confirmed] = totals;
    return {
        steps, viewed, clicked, opened, confirmed, rate: percent(confirmed, viewed),
        drop: largest.loss > 0 ? largest : null,
    };
}

export type Stats = ReturnType<typeof journeyStats>;
