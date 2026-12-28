import type { RequestHandler } from "@builder.io/qwik-city";
import { renderMaintenancePage } from "~/lib/server/maintenance/page";
import { readMaintenanceConfig } from "~/lib/server/maintenance/store";

/** Muestra el aviso guardado sin activar nada. La sesión la exige el layout. */
export const onGet: RequestHandler = async (event) => {
  event.html(
    200,
    renderMaintenancePage(await readMaintenanceConfig(event), {
      preview: true,
    }),
  );
};
