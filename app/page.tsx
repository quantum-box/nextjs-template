import { workerBindings } from './wif/probe';

export default async function Home() {
  const env = await workerBindings();
  return (
    <main>
      <h1>Vinext Next.js Template</h1>
      <p>Deploy this minimal SSR app to Cloudflare Workers with vinext.</p>
      {env.TACHYON_WIF_CONFIG?.environment === 'production' && (
        <a href="/wif">Check this Worker’s identity</a>
      )}
    </main>
  );
}
