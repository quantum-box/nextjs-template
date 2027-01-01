# Next.js Template

Minimal Next.js App Router template for Cloudflare Workers SSR with vinext.

[Try the live Worker identity check](https://nextjs-template.txcloud.app/wif).
Choose **Check connection** to verify the Worker with Tachyon. The page
shows the result and the time of the check. Tokens stay on the Worker.

## Deploy with Tachyon Cloud Apps

Create a repository with **Use this template**, clone it, and run:

```sh
./scripts/tachyon-apply.sh --dry-run
./scripts/tachyon-apply.sh
tachyon compute builds trigger \
  --branch main \
  --tenant-id tn_01hjjn348rn3t49zz6hvmfq67p
```

The helper derives the GitHub owner, repository, and Cloud App name from the
`origin` remote, renders `tachyon.yml`, and registers the app. The build command
can then omit the app name because Tachyon resolves the registered app from the
same remote. A successful build deploys the Worker automatically.

The production URL is `https://<app-name>.txcloud.app`. With the defaults,
`<app-name>` is the new GitHub repository name. For example, a repository named
`customer-portal` is served at `https://customer-portal.txcloud.app` after the
main-branch build and deployment succeed.

### Minimum changes after using the template

- Default Tachyon tenant and repository-name app: change nothing.
- Different tenant: set `TACHYON_TENANT_ID` when running the helper.
- Different app name: set `TACHYON_APP_NAME` when running the helper.
- Non-`main` default branch: set `TACHYON_DEFAULT_BRANCH` when running the
  helper and pass the same branch to `tachyon compute builds trigger`.

For the default setup, keep the placeholders in `tachyon.yml`. The helper
fills them from the Git remote and your environment. Override only the
values that differ.

```sh
TACHYON_TENANT_ID=tn_example ./scripts/tachyon-apply.sh
TACHYON_APP_NAME=my-app ./scripts/tachyon-apply.sh
```

Set `TACHYON_BIN=/path/to/tachyon` if the CLI is not on `PATH`. The generated
Cloud App uses the Kubernetes Kata runner, Node.js 22, `npm ci`, `npm run build`,
and `/` as its readiness check.

## Enable workload identity in a copy

Your Cloud App owner must have `cloud_app.worker_workload_identity` enabled.
The template leaves identity off for copies. The second YAML document
configures the hosted example.

1. In your copy, render the first document with the same overrides you used
   to register the app. The build reads the app name from Git. Save the
   output to a separate file so the shell keeps the input intact.

   ```sh
   ./scripts/tachyon-apply.sh --print-manifest > app.yml
   ```

2. Check the app name, repository and tenant in `app.yml`. Add the following
   block under the existing `worker` key.

   ```yaml
   workloadIdentity:
     binding:
       allowedActions:
         - 'auth:GetOperatorById'
   ```

3. Replace `tachyon.yml` in your copy with the edited `app.yml`. Commit it
   and deploy the default branch through Cloud App. The first production
   deploy creates the keyless service account, binding and OIDC provider.
4. Open `/wif` and choose **Check connection**. Look for **Workload identity
   verified** and the UTC time. A Worker can reuse a successful result for
   up to one minute. Local builds and previews return 404 at this path.

The example exchanges a Cloudflare OIDC token for a five-minute Tachyon
token. It calls `GET /v1/auth/caller` and checks the service account,
tenant and action list. This endpoint requires no IAM grant. The action
list limits token scope and grants no permissions. Removing the YAML block
stops injection on the next deploy. Revoke the binding in IAM to end access.

Cloud App generates `wrangler.json` at build time. Keep Wrangler configs out
of the repository root. The Vite plugin supplies local defaults.

## Commands

```sh
npm install
npm test
npm run dev
npm run build
npm run deploy
```

`npm run deploy` expects Wrangler to be authenticated and a Cloudflare account
to be selected through Wrangler or `CLOUDFLARE_ACCOUNT_ID`.
