import type { RequestHandler } from "@builder.io/qwik-city";

// Keep this redirect in a request handler so the route does not render an
// unnecessary intermediate page.
export const onGet: RequestHandler = ({ redirect }) => {
  throw redirect(302, "/admin/popup/");
};
