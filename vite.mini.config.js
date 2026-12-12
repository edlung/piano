// Private development preview. Only the compiled app is served on the tailnet.
import { mergeConfig } from "vite";
import common from "./vite.config.js";

export default mergeConfig(common, {
  build: {
    outDir: "../../storage/dev-static",
    sourcemap: false,
  },
  plugins: [
    {
      name: "piano-private-preview",
      transformIndexHtml(html) {
        const guard = 'if ("serviceWorker" in navigator)';
        if (!html.includes(guard)) throw new Error("Check the preview's service worker guard");
        // Refresh should always show the current build. Keep the production
        // offline cache and update prompts confined to the production origin.
        return html.replace(guard, "if (false)").replace("</head>", `
          <meta name="piano-environment" content="development">
          <style>
            body::after {
              content: "DEV";
              position: fixed;
              inset: 1px auto auto 2px;
              background: #5731aa;
              color: white;
              border-radius: 3px;
              font: 700 10px/14px system-ui;
              padding: 0 4px;
              pointer-events: none;
              z-index: 100;
            }
          </style>
        </head>`);
      },
    },
  ],
});
