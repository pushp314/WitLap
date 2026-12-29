// Runs only on static-asset misses (run_worker_first defaults to false),
// ensuring 404 responses under /assets/* are never cached as immutable.
export default {
  async fetch(
    request: Request,
    env: { ASSETS: { fetch: (input: RequestInfo | URL) => Promise<Response> } },
  ): Promise<Response> {
    const res = await env.ASSETS.fetch(request);
    if (res.status === 404) {
      const headers = new Headers(res.headers);
      headers.set("Cache-Control", "no-store");
      return new Response(res.body, {
        status: 404,
        statusText: res.statusText,
        headers,
      });
    }
    return res;
  },
};
