import { personPalette } from "./personPalette";
import { isHexColor } from "./activityColors";

/* Filtro de amistades del calendario.
 *
 * Las coincidencias se calculan siempre con todo el grupo —así una semana en
 * la que coinciden tres sigue sabiendo que eran tres— y el filtro decide
 * después qué se enseña. Si se calcularan solo con el subconjunto elegido, la
 * intensidad de la barra mentiría: un rato en el que también está la persona
 * que acabas de ocultar se pintaría como si solo fuera de dos.
 *
 * Es lógica pura a propósito: se puede probar sin sesión, sin Supabase y sin
 * montar el calendario.
 */

/** A quién se está mirando de verdad.
 *
 * Sin elección explícita (`null`) se muestran todas las amistades. Una lista
 * vacía es una elección válida: muestra solo las actividades propias.
 */
export function effectiveFriendIds(selectedIds, friends = []) {
  if (selectedIds === null || selectedIds === undefined) {
    return friends.map((friend) => friend.id);
  }
  const disponibles = new Set(friends.map((friend) => friend.id));
  return selectedIds.filter((id) => disponibles.has(id));
}

/** Las personas que se pintan en el calendario: «Tú» y las amistades
 *  elegidas, con sus eventos. */
export function visiblePeople(myEvents = [], scheduleUsers = [], friendIds = []) {
  const elegidos = new Set(friendIds);
  return [
    { id: "me", username: "Tú", events: myEvents || [] },
    ...(scheduleUsers || [])
      .filter((friend) => elegidos.has(friend.id))
      .map((friend) => ({ ...friend, events: friend.events || [] })),
  ];
}

/** Color estable por persona.
 *
 * «Tú» siempre el primero de la paleta y las amistades en el orden en que
 * llegan, que es el de la lista de Amigos. Así el mismo amigo tiene el mismo
 * color en el conmutador, en la rejilla y en el detalle del día.
 */
export function buildColorFor(people = [], customColors = {}) {
  const overrides = customColors && typeof customColors === "object" ? customColors : {};
  const indice = new Map();
  indice.set("me", 0);
  people
    .filter((person) => person.id !== "me")
    .forEach((person, posicion) => {
      // El primer color queda reservado para «Tú»: las amistades no deben
      // reciclarlo, aunque haya más personas que tonos disponibles.
      const tonosParaAmistades = Math.max(1, personPalette.length - 1);
      indice.set(person.id, (posicion % tonosParaAmistades) + 1);
    });
  return (id) =>
    isHexColor(overrides[id])
      ? overrides[id]
      : personPalette[indice.get(id) ?? 0];
}
