import Link from 'next/link';
import { signOut } from 'next-auth/react';
import { useState } from 'react';
import {
    Activity, ChevronDown, ChevronRight, Filter, Globe2, History, LayoutDashboard, Link2,
    LogOut, Menu, MonitorSmartphone, Mountain, MousePointerClick, X,
} from 'lucide-react';
import { reportPath, views, type Filters } from '../lib/filters';

const sections = {
    overview: ['Overview', LayoutDashboard],
    funnel: ['Enquiry funnel', Filter],
    treks: ['Trek comparison', Mountain],
    traffic: ['Traffic', Globe2],
    interactions: ['Interactions', MousePointerClick],
    health: ['Site health', Activity],
} as const;
export const sectionName = (filters: Filters) => sections[filters.view ?? 'overview'][0];

export function Brand() {
    return <div className="brand"><img src="/brand.png" width={42} height={42} alt="" />Uncharted Travel</div>;
}

export function Sidebar({ filters }: { filters: Filters }) {
    const [open, setOpen] = useState(false);
    return <aside className={open ? 'expanded' : ''}>
        <div className="between"><Brand />
            <button className="menu" aria-label="Toggle navigation" aria-expanded={open} aria-controls="navigation"
                onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        </div>
        <nav id="navigation" aria-label="Reports">
            <div className="eyebrow">Reporting</div>
            {views.map(view => {
                const [label, Icon] = sections[view];
                return <Link key={view} href={reportPath({ ...filters, view })} shallow scroll prefetch={false}
                    onClick={() => setOpen(false)} aria-current={filters.view === view ? 'page' : undefined}>
                    <Icon size={19} aria-hidden />{label}
                </Link>;
            })}
            <div className="spacer" />
            <a href="#availability" onClick={() => {
                setOpen(false);
                document.getElementById('availability')?.setAttribute('open', '');
            }}><History size={19} />Data availability</a>
            <button onClick={() => signOut({ callbackUrl: '/' })}><LogOut size={18} />Sign out</button>
        </nav>
    </aside>;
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
    return <div className="share">
        <button className="control primary" onClick={copy}><Link2 size={17} />Copy report link</button>
        <span role="status">{message}</span>
    </div>;
}

export function Header({ filters, from, to }: { filters: Filters; from: string; to: string }) {
    const date = (s: string) => new Date(s).toLocaleDateString('en-GB', { timeZone: 'UTC', dateStyle: 'medium' });
    return <header>
        <div className="inline">Visitor journeys <ChevronRight size={15} /> <b>{sectionName(filters)}</b></div>
        <span>{date(from)}{from !== to && ' – ' + date(to)} · IST</span>
        <ShareView key={reportPath(filters)} path={reportPath(filters)} />
    </header>;
}

export function Period({ filters }: { filters: Filters }) {
    return <nav className="period" aria-label="Reporting period">
        {[0, 1, 7, 28].map(n => <Link key={n} href={reportPath({ ...filters, days: n })}
            prefetch={false} aria-current={filters.days === n ? 'page' : undefined}>
            {n === 0 ? 'Today' : n === 1 ? 'Yesterday' : n + ' days'}
        </Link>)}
    </nav>;
}

export function DeviceFilter({ filters }: { filters: Filters }) {
    return <details className="deviceFilter" onBlur={event => {
        if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
    }} onKeyDown={event => {
        if (event.key === 'Escape') event.currentTarget.open = false;
    }}>
        <summary className="control"><MonitorSmartphone size={17} />{filters.device || 'All devices'}<ChevronDown size={15} /></summary>
        <div>{['', 'mobile', 'desktop', 'tablet'].map(device =>
            <Link key={device} prefetch={false} href={reportPath({ ...filters, device })}
                onClick={event => event.currentTarget.closest('details')?.removeAttribute('open')}
                aria-current={filters.device === device ? 'true' : undefined}>{device || 'All devices'}</Link>)}
        </div>
    </details>;
}
