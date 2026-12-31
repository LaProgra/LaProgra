import { describe, expect, it, vi } from "vitest";
import handler, { manifestForReferer } from "../../../api/pwa-manifest.js";

describe("manifiestos de instalación PWA", () => {
  it("mantiene el mismo manifiesto principal para la raíz", () => {
    const manifest = manifestForReferer("https://laprogra.app/");

    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/?pwa=1");
  });

  it("asigna identidad y destino propios a cada calendario público", () => {
    const ana = manifestForReferer("https://laprogra.app/user/ana");
    const luis = manifestForReferer("https://laprogra.app/user/luis/");

    expect(ana.id).toBe("/user/ana");
    expect(ana.start_url).toBe("/user/ana");
    expect(ana.short_name).toBe("@ana");
    expect(luis.id).toBe("/user/luis");
    expect(luis.start_url).toBe("/user/luis");
    expect(luis.id).not.toBe(ana.id);
    expect(ana.scope).toBe("/");
  });

  it("ignora rutas públicas que no sean un nombre de usuario válido", () => {
    const manifest = manifestForReferer("https://laprogra.app/user/a%2Fb");

    expect(manifest.id).toBe("/");
    expect(manifest.start_url).toBe("/?pwa=1");
  });

  it("responde el manifiesto dinámico con políticas que evitan mezclar usuarios en caché", () => {
    const headers = {};
    const response = {
      setHeader: vi.fn((name, value) => { headers[name] = value; }),
      status: vi.fn(() => response),
      send: vi.fn(() => response),
    };

    handler(
      {
        method: "GET",
        headers: { referer: "https://laprogra.app/user/ana" },
      },
      response,
    );

    expect(headers["Content-Type"]).toContain("application/manifest+json");
    expect(headers["Cache-Control"]).toContain("no-store");
    expect(headers.Vary).toBe("Referer");
    expect(JSON.parse(response.send.mock.calls[0][0])).toMatchObject({
      id: "/user/ana",
      start_url: "/user/ana",
    });
  });
});
