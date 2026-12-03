// Declaraciones mínimas de Deno para poder pasar `tsc` sobre las Edge Functions.
// No se despliegan: viven fuera de las carpetas de función.
declare namespace Deno {
  interface Env {
    get(key: string): string | undefined;
    set(key: string, value: string): void;
  }
  const env: Env;
  function serve(handler: (request: Request) => Response | Promise<Response>): void;
  function readTextFile(path: string | URL): Promise<string>;
}
