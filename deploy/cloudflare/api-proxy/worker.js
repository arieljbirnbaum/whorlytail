// whorlytail-api-proxy: forwards POST /rpc and POST /query on the site's own
// hostname to the Cloudflare Tunnel hostname that reaches whorlytail-server on
// bluepine. The site itself (Cloudflare Pages) never sees these paths, and the
// browser stays on one origin, so no CORS is involved.
//
// Method, headers and body pass through unchanged; the response comes back
// unchanged. Only the URL's host is replaced.
const ORIGIN = "origin.whorlytail.ailurid.app";

export default {
  async fetch(request) {
    const url = new URL(request.url);
    url.hostname = ORIGIN;
    // `new Request(url, request)` keeps method, headers and body (streamed).
    return fetch(new Request(url, request));
  },
};
