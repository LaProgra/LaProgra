export const ACTIVITY_PALETTES = [
  {
    id: "palette-1",
    label: "Paleta 1",
    colors: ["#264653", "#2a9d8f", "#e9c46a", "#f4a261", "#e76f51"],
  },
  {
    id: "palette-2",
    label: "Paleta 2",
    colors: ["#ef476f", "#ffd166", "#06d6a0", "#118ab2", "#073b4c"],
  },
  {
    id: "palette-3",
    label: "Paleta 3",
    colors: ["#001219", "#0a9396", "#e9d8a6", "#ee9b00", "#9b2226"],
  },
  {
    id: "palette-4",
    label: "Paleta 4",
    colors: ["#606c38", "#283618", "#fefae0", "#dda15e", "#bc6c25"],
  },
  {
    id: "palette-5",
    label: "Paleta 5",
    colors: ["#1a535c", "#4ecdc4", "#f7fff7", "#ff6b6b", "#ffe66d"],
  },
];

const ACTIVITY_COLOR_INDEX = {
  manual: 0,
  duty: 1,
  flight: 1,
  rest: 2,
  training: 3,
  simulator: 3,
  reserve: 4,
  "positioning-road": 4,
  "positioning-air": 4,
  office: 4,
  situated: 4,
};

export const isHexColor = (value) =>
  typeof value === "string" && /^#[\da-f]{6}$/i.test(value);

export function activityColorIndex(event) {
  const type = event?.situated ? "situated" : event?.type;
  return ACTIVITY_COLOR_INDEX[type] ?? 0;
}

export function getActivityPaletteColor(paletteIndex, event) {
  const palette = ACTIVITY_PALETTES[paletteIndex] || ACTIVITY_PALETTES[0];
  return palette.colors[activityColorIndex(event)];
}

export function activityColorStyle(hex, theme = "light") {
  if (!isHexColor(hex)) return undefined;
  const red = Number.parseInt(hex.slice(1, 3), 16);
  const green = Number.parseInt(hex.slice(3, 5), 16);
  const blue = Number.parseInt(hex.slice(5, 7), 16);
  const alpha = theme === "dark" ? 0.3 : 0.14;
  const borderAlpha = theme === "dark" ? 0.78 : 0.65;
  return {
    backgroundColor: `rgba(${red}, ${green}, ${blue}, ${alpha})`,
    borderColor: `rgba(${red}, ${green}, ${blue}, ${borderAlpha})`,
    color: theme === "dark" ? "#f8fafc" : "#0f172a",
  };
}

export function sanitizeFriendActivityColors(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(
    Object.entries(value).filter(([, color]) => isHexColor(color)),
  );
}
