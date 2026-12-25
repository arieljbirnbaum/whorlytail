# Whorlytail Storybook

`publish.sh` uploads a built Storybook directory to the existing Cloudflare Pages project. It maps `CLOUDFLARE_STORYBOOK_PAGES_PROJECT` onto the shared Pages upload helper in `deploy/site/pages-upload.sh`. The project name, the account id, and the API token are environment variables. This tree does not contain them.

```sh
(cd design && npm run build-storybook)
# writes design/storybook-static
deploy/storybook/publish.sh /path/to/wrangler design/storybook-static BRANCH COMMIT MESSAGE
```

The Storybook build uses Vite `base` `/`. `OUTPUT_DIR` must contain `index.html` and `iframe.html`. An assembled site directory is refused. `pages-upload.sh` then validates the Cloudflare settings, checks that the Pages production branch is `BRANCH`, and runs Wrangler. Wrangler is the executable from `deploy/site` (`npm ci` there installs the pinned version). A project that does not exist is not created. `BRANCH` must be the Pages production branch.

The public host is `whorlytail-storybook.ailurid.app`. The Pages project is a Direct Upload project. This workflow does not change DNS, the custom domain, or the Pages project.

## What CI runs

Pushing the default branch runs the full [CI](../../.github/workflows/ci.yml) suite, including `npm run build-storybook` in the design job and this publish check. A pull request that only changes non-code paths skips the heavy CI jobs, including this check.

[Publish Storybook](../../.github/workflows/publish-storybook.yml) runs on a push to the default branch that changes Storybook files or this publisher, and on `workflow_dispatch`. Docs under `docs/design/` are not Storybook build inputs and do not start this workflow. The job runs only when the ref is the repository's default branch. It publishes nothing unless the merged pull request into master that introduced the commit has a successful CI run on its head, and that head's tree is the commit's tree. The run is the newest `pull_request` or `workflow_dispatch` CI run of that head. A commit with no such pull request publishes nothing unless the newest `workflow_dispatch` CI run of that exact commit succeeded; the refusal says to dispatch CI on that commit. If master moved after that pull request's last CI run, the tree-equality gate fails and nothing is published. Recover with a fresh pull request CI run whose head tree matches the master commit, or with `workflow_dispatch` after that matching CI run exists. The workflow then builds Storybook again and runs `publish.sh`. The build is repeated here so the published files are produced at publish time and are not taken from a CI artifact.

A later push that does not touch those paths leaves the live Storybook unchanged.

## GitHub configuration

The publish job uses the GitHub Environment `server`, the same one as the site publisher. Nothing in this list is written in the repository. The workflow only names the variables.

| Name | Kind | Where | What |
| --- | --- | --- | --- |
| `CLOUDFLARE_API_TOKEN` | secret | environment `server` | API token Wrangler uses to upload. Permission: Account, Cloudflare Pages, Edit. Not a value for this repository. |
| `CLOUDFLARE_ACCOUNT_ID` | variable | environment `server` | Account id Wrangler requires with that token. 32 lowercase hex digits. Not a credential. |
| `CLOUDFLARE_STORYBOOK_PAGES_PROJECT` | variable | environment `server` | Name of the existing Storybook Pages project. Not a credential. |

A matching master push, or a dispatch, before those three Cloudflare settings exist publishes nothing. A matching push before the checks for that commit have succeeded publishes nothing. A dispatch of any other branch publishes nothing.

## Checking the publisher locally

`deploy/storybook/check.sh` checks the refusals. It does not upload. Export the variables in the table (and put `wrangler` from `deploy/site/node_modules/.bin` on the command) to run `publish.sh` itself. That run uploads.
