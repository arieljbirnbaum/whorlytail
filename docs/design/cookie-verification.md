# Cookie sessions: what was checked, and how

The cookie design ([cookie-sessions.md](cookie-sessions.md)) depends on facts about browsers. They were
checked on 2026-12-02, and one check runs in CI.

## Same site

- The Public Suffix List (`publicsuffix.org/list/public_suffix_list.dat`) has `app` as a public suffix
  and no entry for `ailurid.app`. The registrable domain is `ailurid.app`, so
  `whorlytail.ailurid.app` (the site) and `whorlytail-api.ailurid.app` (the API) are same-site.
- `pages.dev` is on the list. If the site were served from `*.pages.dev` it would be cross-site with the
  API and the cookie would not be sent.

## Safari's tracking prevention

- WebKit treats `sub.news.example` loaded under `news.example` as first party; its third-party cookie
  blocking applies to cross-site requests only (WebKit, *Tracking Prevention in WebKit*).
- WebKit caps the expiry of cookies set in the HTTP response of a third-party **CNAME-cloaked** or
  **IP-cloaked** request to 7 days. Both hosts resolve to the same Cloudflare addresses and neither
  shows a CNAME (DNS over HTTPS, 2026-12-02: A `104.21.62.204` and `172.67.139.61`, AAAA
  `2606:4700:3030::6815:3ecc` and `2606:4700:3034::ac43:8b3d`, for both). WebKit's rule treats two
  addresses as different parties if one is IPv4 and the other IPv6, or if two IPv4 addresses share fewer
  than 16 bits (*Private Browsing 2.0*, 2024). These are identical, so the cap should not apply. If the
  site's or the API's DNS ever changes (a second CDN, DNS-only records), check this again.

## Browser experiment

`browser-tests/cookies` is a stand-in server and a Playwright script. The server speaks the cookie
contract (the same attributes as `Api.SessionCookie`, an exact allowed origin with credentials, the
Origin check, JSON required). Three pages in one browser profile talk to an API host over HTTPS:

| Page | Relation to the API | Expected |
| --- | --- | --- |
| `whorlytail.ailurid.app` | the allowed origin, same site | login sets the cookie and the answer is readable; `credentials: 'include'` sends the cookie; without `include` it is not sent; a form post carries it and is refused as not JSON (415) |
| `sibling.ailurid.app` | same site, another origin | the cookie **is** sent (SameSite is per site, not per origin) and the Origin check answers 403; a login from here is 403 |
| `whorlytail.example.com` | another site | no request, of any kind, carries the cookie |

It also checks that the browser refuses a wildcard `Access-Control-Allow-Origin` with credentials and a
response without `Access-Control-Allow-Credentials`, and that `document.cookie` does not show the cookie.

Results (2026-12-02):

- Chromium 159, Firefox 159 and **WebKit 27.2** on macOS, in CI (job `cookie sessions in browsers`): all
  checks pass in all three. Chromium and Firefox also pass on Linux, and Firefox also passed by hand with
  its third-party cookie setting at "block third-party" and at Total Cookie Protection.
- An earlier version used names under `.localhost` (`site.test.localhost` and `api.test.localhost`). It
  passed in Chromium and Firefox but **failed in WebKit**: the cookie was set and then not sent, so WebKit
  did not treat the two names as the same site, as they are in the other engines. `localhost` is not on the
  Public Suffix List, and engines differ on names under such a suffix. Production names are under a listed
  suffix and pass, but it means a local development setup on `*.localhost` subdomains will not work in
  Safari; use one host, or the proxied production names.

The WebKit in Playwright is a build of WebKit, not Safari. It has Safari's cookie rules, but not
necessarily everything Safari ships around them, so a real Safari or iPhone should still be tried once
after deployment (log in on the site, reload, check the session survives, and again after a day).

## Finding that shaped the design

SameSite=Strict does not keep the cookie off requests from another host of `ailurid.app`: in every
browser the cookie came with a form post from a sibling host (OWASP says the same in *Limitations of
SameSite*). That is why the server checks `Origin` exactly, requires JSON, and uses the `__Host-` prefix.
