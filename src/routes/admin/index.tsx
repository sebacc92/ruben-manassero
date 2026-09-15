import type { RequestHandler } from "@builder.io/qwik-city";

// A request handler instead of a loader: Qwik City's Vercel Edge adapter logs
// redirects thrown from loaders as errors.
export const onGet: RequestHandler = ({ redirect }) => {
  throw redirect(302, "/admin/popup/");
};
