// Per-IP limit for the Worker's proxies (/api/fipe, /api/foto), with
// Cloudflare's Workers Rate Limiting binding (wrangler.toml, [[ratelimits]]).
// It works on workers.dev too, unlike the WAF's rules. The count is per
// Cloudflare location and approximate: enough to stop one client from
// spending the FIPE quota or the Worker's daily requests, not exact accounting.

/** The binding's surface (env.FIPE_LIMIT, env.PHOTO_LIMIT). */
export interface RateLimiter {
  limit(options: { key: string }): Promise<{ success: boolean }>;
}

/** A 429 answer when `request`'s client went over the limit, or null. */
export async function overLimit(request: Request, limiter: RateLimiter | undefined): Promise<Response | null> {
  // Without the binding (Vite's dev server, tests), nothing is limited.
  if (!limiter) return null;
  const key = request.headers.get("CF-Connecting-IP") ?? "sem-ip";
  const { success } = await limiter.limit({ key });
  if (success) return null;
  return new Response(JSON.stringify({ error: "Muitas consultas seguidas; tente de novo em um minuto." }), {
    status: 429,
    headers: { "Content-Type": "application/json; charset=utf-8", "Retry-After": "60" },
  });
}
