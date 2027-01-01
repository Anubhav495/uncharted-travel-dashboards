import type { AppProps } from 'next/app';
import Head from 'next/head';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { signOut } from 'next-auth/react';
import '../styles/global.css';

const dashboards = [{ href: '/', name: 'Visitor journeys' }];

export default function App({ Component, pageProps }: AppProps) {
    const router = useRouter();
    return (
        <>
            <Head>
                <title>Uncharted Travel · Dashboards</title>
                <meta name="robots" content="noindex,nofollow" />
            </Head>
            <header className="border-b border-slate-800">
                <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-3 px-4 py-5">
                    <span className="font-semibold tracking-tight">Uncharted Travel <span className="text-slate-400">/ Dashboards</span></span>
                    {pageProps.report && (
                        <nav aria-label="Dashboards" className="flex flex-wrap gap-4 text-sm">
                            {dashboards.map(({ href, name }) => <Link key={href} href={href}
                                aria-current={router.pathname === href ? 'page' : undefined}
                                className="text-slate-300 aria-[current=page]:text-teal-300">{name}</Link>)}
                        </nav>
                    )}
                    {(pageProps.report || pageProps.state === 'denied') && (
                        <button className="ml-auto text-sm text-slate-300"
                            onClick={() => signOut({ callbackUrl: '/' })}>Sign out</button>
                    )}
                </div>
            </header>
            <Component {...pageProps} />
        </>
    );
}
