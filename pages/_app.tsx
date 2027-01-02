import type { AppProps } from 'next/app';
import Head from 'next/head';
import '@fontsource-variable/inter/wght.css';
import '../styles/global.css';

export default function App({ Component, pageProps }: AppProps) {
    return <>
        <Head>
            <title>Uncharted Travel · Dashboards</title>
            <meta name="robots" content="noindex,nofollow" />
            <link rel="icon" href="/brand.png" />
        </Head>
        <Component {...pageProps} />
    </>;
}
