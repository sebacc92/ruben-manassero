/*
 * Entry point for the Qwik City application running on Cloudflare Workers.
 * The Cloudflare Pages middleware is also the Workers runtime adapter used by
 * Qwik's Cloudflare Workers integration.
 */
import {
  createQwikCity,
  type PlatformCloudflarePages,
} from "@builder.io/qwik-city/middleware/cloudflare-pages";
import qwikCityPlan from "@qwik-city-plan";
import render from "./entry.ssr";
import { withMaintenanceGate } from "./lib/server/maintenance/gate";

declare global {
  type QwikCityPlatform = PlatformCloudflarePages;
}

const qwikFetch = createQwikCity({ render, qwikCityPlan });

const fetch: typeof qwikFetch = async (request, env, ctx) => {
  const url = new URL(request.url);
  if (url.hostname === "manasseroruben.com.ar") {
    url.hostname = "www.manasseroruben.com.ar";
    return Response.redirect(url.href, 308);
  }
  const variables = {
    get: (name: string) => (env as Record<string, any>)[name],
  };
  return withMaintenanceGate(request, { env: variables }, () =>
    qwikFetch(request, env, ctx),
  );
};

export { fetch };
