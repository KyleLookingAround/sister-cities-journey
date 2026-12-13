// The data files' manifest the build writes (vite.config.ts, dataFiles): folder → name → hash, and each file's URL.
declare module 'virtual:data' {
  export const manifest: Record<string, Record<string, string>>;
  export function urlOf(dir: string, name: string): string;
}
