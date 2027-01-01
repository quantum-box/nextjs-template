import { action, createProbe, workerBindings } from './probe';

export const dynamic = 'force-dynamic';

const probe = createProbe();
const screens = {
  ready: {
    status: 200,
    title: 'Check the Worker’s identity',
    description: 'This Worker uses a five-minute token to call Tachyon’s identity API. You don’t need an API key.',
  },
  verified: {
    status: 200,
    title: 'Workload identity verified',
    description: 'Tachyon recognized the Worker. Its service account, tenant and allowed action matched the deployment.',
  },
  busy: {
    status: 429,
    title: 'Check in progress',
    description: 'Another request is checking this Worker. Try again in a few seconds.',
  },
  unavailable: {
    status: 503,
    title: 'Could not verify identity',
    description: 'This Worker could not confirm its identity with Tachyon. Try again in ten seconds.',
  },
};

async function render(request: Request) {
  const result = await probe(request, await workerBindings());
  const headers = new Headers({
    'cache-control': 'private, no-store',
    'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; form-action 'self'; base-uri 'none'",
    'referrer-policy': 'no-referrer',
    'x-content-type-options': 'nosniff',
  });
  if (result.state === 'off') return new Response(null, { status: 404, headers });
  if (result.state === 'forbidden') return new Response(null, { status: 403, headers });

  const { status, title, description } = screens[result.state];
  const time = result.state === 'verified' ? new Date(result.checkedAt).toISOString() : '';
  headers.set('content-type', 'text/html; charset=utf-8');
  if (status !== 200) headers.set('retry-after', status === 429 ? '5' : '10');

  return new Response(`<!doctype html>
<html lang="en">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title} | Tachyon Cloud</title>
<style>
  body{margin:0;background:#f6f7f4;color:#142f2d;font:1rem/1.6 system-ui,sans-serif}
  main{max-width:31rem;margin:auto;padding:clamp(2rem,10vh,6rem) 1.5rem}
  header{display:flex;gap:.75rem;align-items:center;font-weight:650}
  svg{color:#00735e}
  h1{margin:2.25rem 0 1rem;font-size:clamp(2.25rem,7vw,3.25rem);letter-spacing:-.045em;line-height:1.08;text-wrap:balance}
  p{color:#415952}time{display:block;font:600 .94rem/1.5 monospace;color:#00614d}
  form{margin:1.75rem 0 1rem}
  button{font:inherit;font-weight:600;padding:.75rem 1.25rem;background:#075b4c;color:white;border:0;border-radius:.6rem;cursor:pointer}
  button:hover{background:#063e36}
  details{margin:2rem 0 1rem;border-block:1px solid #ced9d3;font-size:.9rem}
  summary{padding:1rem 0;cursor:pointer;font-weight:600}
  pre{padding:1rem;background:#132f2c;color:#defff0;border-radius:.5rem;overflow:auto}
  footer{font-size:.875rem}
  a{color:inherit;text-underline-offset:.2em}
</style>
<main>
  <header>
    <svg width="32" height="32" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
      <path d="M16 2 28 7v8q0 9-12 15Q4 24 4 15V7Z"/>
      ${time ? '<path d="m10 15 4 4 8-8"/>' : '<circle cx="16" cy="13" r="2"/><path d="M16 15v5"/>'}
    </svg>
    Tachyon Cloud · Worker identity
  </header>
  <h1>${title}</h1>
  <p>${description}</p>
  ${time ? `<time datetime="${time}">${time.slice(0, 19).replace('T', ' ')} UTC</time>` : ''}
  <form action="/wif" method="post">
    <button type="submit">${result.state === 'ready' ? 'Check connection' : 'Check again'}</button>
  </form>
  <details>
    <summary>View the binding in tachyon.yml</summary>
    <p>This template adds the following block under <code>worker</code> for production.</p>
    <pre><code>workloadIdentity:
  binding:
    allowedActions:
      - '${action}'</code></pre>
    <p>Cloud App creates a keyless service account on the first production deploy.
    The list limits the token’s scope. It grants no permissions.</p>
  </details>
  <footer>
    <p>Tokens stay on the Worker. It can reuse a successful result for up to one minute.</p>
    <a href="/">Template home</a>
  </footer>
</main>
</html>`, { status, headers });
}

export { render as GET, render as POST };
