import { cloudflare } from '@cloudflare/vite-plugin';
import { defineConfig } from 'vite';
import vinext from 'vinext';
import { main } from './package.json';

export default defineConfig({
  plugins: [
    vinext(),
    cloudflare({
      config(worker) {
        if (worker.main && worker.assets) return;
        return {
          main: worker.main ?? main,
          compatibility_date: worker.compatibility_date ?? '2026-06-22',
          compatibility_flags: worker.compatibility_flags?.length ? [] : ['nodejs_compat'],
          assets: worker.assets ?? {
            directory: 'dist/client',
            binding: 'ASSETS',
            not_found_handling: 'none',
          },
        };
      },
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
});
