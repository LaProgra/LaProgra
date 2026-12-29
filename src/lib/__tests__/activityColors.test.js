import { describe, expect, it } from "vitest";

import {
  ACTIVITY_PALETTES,
  activityColorIndex,
  activityColorStyle,
  getActivityPaletteColor,
  isHexColor,
  sanitizeFriendActivityColors,
} from "../activityColors";

describe("paletas de actividades", () => {
  it("incluye las tres paletas acordadas con cinco tonos cada una", () => {
    expect(ACTIVITY_PALETTES.map(({ colors }) => colors)).toEqual([
      ["#264653", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"],
      ["#ef476f", "#ffd166", "#06d6a0", "#118ab2", "#073b4c"],
      ["#002626", "#0e4749", "#95c623", "#e55812", "#efe7da"],
    ]);
  });

  it("mapea los tipos de actividad a los cinco colores de la paleta", () => {
    expect(activityColorIndex({ type: "manual" })).toBe(0);
    expect(activityColorIndex({ type: "flight" })).toBe(1);
    expect(activityColorIndex({ type: "rest" })).toBe(2);
    expect(activityColorIndex({ type: "training" })).toBe(3);
    expect(activityColorIndex({ type: "reserve" })).toBe(4);
    expect(getActivityPaletteColor(1, { type: "rest" })).toBe("#06d6a0");
  });

  it("valida colores personalizados y crea estilos legibles en ambos temas", () => {
    expect(isHexColor("#aBc123")).toBe(true);
    expect(isHexColor("#fff")).toBe(false);
    expect(activityColorStyle("#123456", "dark")).toMatchObject({
      color: "#f8fafc",
      borderColor: "rgba(18, 52, 86, 0.78)",
    });
    expect(sanitizeFriendActivityColors({ a: "#abcdef", b: "red" })).toEqual({
      a: "#abcdef",
    });
  });
});
