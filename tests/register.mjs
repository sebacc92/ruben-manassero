// Permite que Node ejecute los módulos de src/ tal cual: resuelve "~/" y los
// imports sin extensión, que en la app resuelve Vite.
import { existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const src = new URL("../src/", import.meta.url).href;

registerHooks({
  resolve(specifier, context, nextResolve) {
    const isAlias = specifier.startsWith("~/");
    const isLocal =
      specifier.startsWith(".") && context.parentURL?.startsWith(src);
    if (isAlias || isLocal) {
      const base = isAlias
        ? new URL(specifier.slice(2), src).href
        : new URL(specifier, context.parentURL).href;
      if (existsSync(fileURLToPath(`${base}.ts`))) {
        return nextResolve(`${base}.ts`, context);
      }
    }
    return nextResolve(specifier, context);
  },
});
