/* El color de cada persona, en un solo sitio.
 *
 * La misma persona tiene el mismo color en el avatar de Amigos, en el
 * conmutador del calendario y en las casillas de «Actividades». Si cada
 * pantalla eligiera el suyo, el amigo del conmutador no sería el de la rejilla
 * y el color dejaría de informar.
 */

/* Una paleta única para toda la pantalla: la misma persona tiene el mismo
   color en el avatar, en los chips y en el calendario comparado. */
export const personPalette = [
  {
    light: "bg-sky-50 border-sky-300 text-sky-950",
    dark: "bg-sky-950/70 border-sky-700 text-sky-100",
    avatar: "bg-sky-600 text-white",
    dot: "bg-sky-500",
    ring: "border-sky-500 bg-sky-50 dark:bg-sky-950/30",
  },
  {
    light: "bg-violet-50 border-violet-300 text-violet-950",
    dark: "bg-violet-950/70 border-violet-700 text-violet-100",
    avatar: "bg-violet-600 text-white",
    dot: "bg-violet-500",
    ring: "border-violet-500 bg-violet-50 dark:bg-violet-950/30",
  },
  {
    light: "bg-orange-50 border-orange-300 text-orange-950",
    dark: "bg-orange-950/70 border-orange-700 text-orange-100",
    avatar: "bg-orange-600 text-white",
    dot: "bg-orange-500",
    ring: "border-orange-500 bg-orange-50 dark:bg-orange-950/30",
  },
  {
    light: "bg-teal-50 border-teal-300 text-teal-950",
    dark: "bg-teal-950/70 border-teal-700 text-teal-100",
    avatar: "bg-teal-600 text-white",
    dot: "bg-teal-500",
    ring: "border-teal-500 bg-teal-50 dark:bg-teal-950/30",
  },
  {
    light: "bg-pink-50 border-pink-300 text-pink-950",
    dark: "bg-pink-950/70 border-pink-700 text-pink-100",
    avatar: "bg-pink-600 text-white",
    dot: "bg-pink-500",
    ring: "border-pink-500 bg-pink-50 dark:bg-pink-950/30",
  },
  {
    light: "bg-lime-50 border-lime-300 text-lime-950",
    dark: "bg-lime-950/70 border-lime-700 text-lime-100",
    avatar: "bg-lime-600 text-white",
    dot: "bg-lime-500",
    ring: "border-lime-500 bg-lime-50 dark:bg-lime-950/30",
  },
  {
    light: "bg-indigo-50 border-indigo-300 text-indigo-950",
    dark: "bg-indigo-950/70 border-indigo-700 text-indigo-100",
    avatar: "bg-indigo-600 text-white",
    dot: "bg-indigo-500",
    ring: "border-indigo-500 bg-indigo-50 dark:bg-indigo-950/30",
  },
  {
    light: "bg-rose-50 border-rose-300 text-rose-950",
    dark: "bg-rose-950/70 border-rose-700 text-rose-100",
    avatar: "bg-rose-600 text-white",
    dot: "bg-rose-500",
    ring: "border-rose-500 bg-rose-50 dark:bg-rose-950/30",
  },
];

/* Para quien no está en la lista (una solicitud, por ejemplo): un color
   estable sacado del id, que no baila entre renders. */
export const hashIndex = (id) =>
  [...String(id)].reduce((sum, char) => sum + char.charCodeAt(0), 0) %
  personPalette.length;
