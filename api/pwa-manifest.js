const ROOT_MANIFEST = {
  id: "/",
  name: "LaProgra — Calendario de tripulación",
  short_name: "LaProgra",
  description: "Tu calendario de trabajo y el de tus amistades.",
  lang: "es-ES",
  start_url: "/?pwa=1",
  scope: "/",
  display: "standalone",
  orientation: "any",
  background_color: "#F5F6F8",
  theme_color: "#176BFF",
  categories: ["productivity", "utilities"],
  icons: [
    {
      src: "/pwa-icon-192.png",
      sizes: "192x192",
      type: "image/png",
      purpose: "any",
    },
    {
      src: "/pwa-icon-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "any",
    },
    {
      src: "/pwa-icon-512.png",
      sizes: "512x512",
      type: "image/png",
      purpose: "maskable",
    },
  ],
};

const PUBLIC_CALENDAR_PATH = /^\/user\/([^/]+)\/?$/;
const USERNAME = /^[a-z0-9_-]{3,30}$/i;

export function manifestForReferer(referer) {
  if (typeof referer !== "string" || !referer) return ROOT_MANIFEST;

  let pageUrl;
  try {
    pageUrl = new URL(referer);
  } catch {
    return ROOT_MANIFEST;
  }

  const match = pageUrl.pathname.match(PUBLIC_CALENDAR_PATH);
  if (!match) return ROOT_MANIFEST;

  let username;
  try {
    username = decodeURIComponent(match[1]);
  } catch {
    return ROOT_MANIFEST;
  }
  if (!USERNAME.test(username)) return ROOT_MANIFEST;

  const publicPath = `/user/${encodeURIComponent(username)}`;
  return {
    ...ROOT_MANIFEST,
    id: publicPath,
    name: `Calendario público de @${username} · LaProgra`,
    short_name: `@${username}`,
    description: `Calendario público de @${username} en LaProgra.`,
    start_url: publicPath,
  };
}

export default function handler(request, response) {
  if (request.method !== "GET" && request.method !== "HEAD") {
    response.setHeader("Allow", "GET, HEAD");
    return response.status(405).end();
  }

  response.setHeader("Content-Type", "application/manifest+json; charset=utf-8");
  response.setHeader("Cache-Control", "no-store, max-age=0");
  response.setHeader("Vary", "Referer");
  const body = JSON.stringify(manifestForReferer(request.headers.referer));
  return response.status(200).send(request.method === "HEAD" ? undefined : body);
}
