declare module 'cloudflare:workers' {
  export const env: import('./wif/probe').Bindings;
}
