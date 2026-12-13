import { personPalette } from "./personPalette";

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
 * Sin elección explícita manda todo el mundo. Una elección vacía también
 * manda a todos: un calendario en blanco porque desmarcaste el último nombre
 * no es lo que nadie quiere ver, y el botón de «ninguno» no existe.
 */
export function effectiveFriendIds(selectedIds, friends = []) {
  if (Array.isArray(selectedIds) && selectedIds.length) {
    const disponibles = new Set(friends.map((friend) => friend.id));
    const validos = selectedIds.filter((id) => disponibles.has(id));
    // Un id que ya no existe (amistad borrada en otra pestaña) no puede dejar
    // el calendario vacío.
    return validos.length ? validos : friends.map((friend) => friend.id);
  }
  return friends.map((friend) => friend.id);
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
export function buildColorFor(people = []) {
  const indice = new Map();
  indice.set("me", 0);
  people
    .filter((person) => person.id !== "me")
    .forEach((person, posicion) => {
      indice.set(person.id, (posicion + 1) % personPalette.length);
    });
  return (id) => personPalette[indice.get(id) ?? 0];
}
