import { vercelEdgeAdapter } from "@builder.io/qwik-city/adapters/vercel-edge/vite";
import { extendConfig } from "@builder.io/qwik-city/vite";
import baseConfig from "../../vite.config";

export default extendConfig(baseConfig, () => {
  return {
    build: {
      ssr: true,
      rollupOptions: {
        input: ["src/entry.vercel-edge.tsx", "@qwik-city-plan"],
      },
      outDir: ".vercel/output/functions/_qwik-city.func",
    },
    plugins: [
      vercelEdgeAdapter({
        vcConfigEnvVarsInUse: [
          "TURNSTILE_SECRET_KEY",
          "RESEND_API_KEY",
          "ADMIN_USERNAME",
          "ADMIN_PASSWORD",
          "ADMIN_SESSION_SECRET",
          "BLOB_READ_WRITE_TOKEN",
        ],
      }),
    ],
  };
});
