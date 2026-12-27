# Whorlytail site

`assemble.sh` builds the directory that is published. `publish.sh` uploads that directory to the existing Cloudflare Pages project. The project name, the account id, and the API token are environment variables. This tree does not contain them.

```sh
deploy/site/assemble.sh site DIST_DIR /path/to/output
deploy/site/assemble-preview.sh CLIENTS_DIR /path/to/output
deploy/site/publish.sh /path/to/wrangler /path/to/output BRANCH COMMIT MESSAGE MODE
```

`assemble.sh` copies `site/` to the output root and `DIST_DIR` to `app/`. `/` is the coming-soon page. `/app/` is the built client. `/app` redirects to `/app/`. `OUTPUT_DIR` must not already exist. The client's `config.json` is the one already written in `DIST_DIR`. While `web/` is absent, publish workflows skip and do not assemble a client tree. A run that is missing either page, or that would publish an empty config, writes nothing.

`assemble-preview.sh` builds the preview site from `CLIENTS_DIR`, which has one built client per slug. The client in `CLIENTS_DIR/SLUG` lands at `r/SLUG/app/`, with a redirect, and a short root index links to each one. The Vite build must have used `WHORLYTAIL_WEB_BASE=/r/SLUG/app/`. The `apiOrigin` of a `pr-<number>` slug must end in `/r/pr-<number>`, the path of that pull request's API. Every other slug, and the production site, must name a whole host. See [preview README](../preview/README.md).

`publish.sh` takes `MODE` `production` or `preview`. It checks that `OUTPUT_DIR` is an assembled site, then calls `pages-upload.sh`. Production uploads only when `BRANCH` is the Pages production branch. Preview uploads only when `BRANCH` is not that production branch (the shared preview custom domain). A project that does not exist is not created. Wrangler is the executable from `deploy/site` (`npm ci` there installs the pinned version). Storybook uploads use the same helper; see [Storybook README](../storybook/README.md).

## What CI runs

Pushing the default branch runs the full [CI](../../.github/workflows/ci.yml) suite, including this assembly check. That push does not publish. A pull request that only changes non-code paths skips the heavy CI jobs, including this assembly check.

[Web client files](../../.github/workflows/web-client.yml) is `workflow_dispatch` only. When `web/` is present it builds the client, writes `config.json`, and uploads the `whorlytail-web-dist` artifact. When `web/` is absent it publishes nothing. It does not check that CI succeeded, and it does not copy the files to a host.

[Publish site](../../.github/workflows/publish-site.yml) is `workflow_dispatch` only, and the job runs only when the selected ref is the repository's default branch. When `web/` is absent it publishes nothing. It publishes nothing unless the merged pull request into master that introduced the commit has a successful CI run on its head, and that head's tree is the commit's tree. The run is the newest `pull_request` or `workflow_dispatch` CI run of that head. The publish gate still reads those two events. A commit with no such pull request publishes nothing unless the newest `workflow_dispatch` CI run of that exact commit succeeded; the refusal says to dispatch CI on that commit. It then builds the client again with `WHORLYTAIL_WEB_BASE=/app/`, writes `dist/config.json` from the `server` environment, assembles the site, and runs `publish.sh` in production mode. The client build is repeated here so the published config is written at publish time and is not taken from a CI artifact.

[Publish site preview](../../.github/workflows/publish-preview.yml) and [Preview pull request](../../.github/workflows/preview-pr.yml) are documented under [preview README](../preview/README.md).

The Pages project can take this upload while it stays connected to Git. A later push that Cloudflare builds from Git still publishes only `site/`. That deployment replaces this one, and `/app/` is gone until this workflow is dispatched again. Turning off the project's production deployments from Git would stop that. This workflow does not change the project.

## GitHub configuration

The publish job uses the GitHub Environment `server`, the same one as the server deploy. Nothing in this list is written in the repository. The workflow only names the variables.

| Name | Kind | Where | What |
| --- | --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | secret | environment `server` | API token Wrangler uses to upload. Permission: Account, Cloudflare Pages, Edit. Not a value for this repository. |
| `CLOUDFLARE_ACCOUNT_ID` | variable | environment `server` | Account id Wrangler requires with that token. 32 lowercase hex digits. Not a credential. Cloudflare's own Actions example stores this name as a secret; this deploy reads it as a variable, the same way it reads `SSH_HOST`. |
| `CLOUDFLARE_PAGES_PROJECT` | variable | environment `server` | Name of the existing Pages project. Not a credential. |
| `WHORLYTAIL_API_ORIGIN` | variable | environment `server` | Written into the published `apiOrigin`. The server deploy does not read it. |
| `WHORLYTAIL_SERVER_NAME` | variable | environment `server` | Written into the published `serverName`. The same variable the server deploy uses. |

A dispatch before those three Cloudflare settings exist publishes nothing. A dispatch before the checks for that commit have succeeded publishes nothing. A dispatch of any other branch publishes nothing. Preview publish uses the `preview` environment and its own variables; see [preview README](../preview/README.md).

## Checking the assembly locally

`deploy/site/check.sh` builds a fixture site and checks the refusals. It does not upload. Export the variables in the table (and put `wrangler` from `deploy/site/node_modules/.bin` on the command) to run `publish.sh` itself. That run uploads.
