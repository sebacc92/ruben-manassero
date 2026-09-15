import { component$ } from "@builder.io/qwik";
import { routeLoader$ } from "@builder.io/qwik-city";

export const useAdminRedirect = routeLoader$((event) => {
  throw event.redirect(302, "/admin/popup/");
});

export default component$(() => {
  useAdminRedirect();
  return null;
});
