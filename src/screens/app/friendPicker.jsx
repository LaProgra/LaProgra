import { useMemo, useState } from "react";
import { Check, ChevronDown, Users } from "lucide-react";

import { buildColorFor } from "../../lib/matchPeople";

/* Quién sale en el calendario.
 *
 * Con una sola amistad no aparece: no hay nada que elegir y sí ruido. A
 * partir de dos se pliega en una fila fina que dice a quién estás mirando y
 * se despliega al tocarla. Así el mes no pierde altura en móvil, que es donde
 * cada fila se paga cara.
 */

/* Qué dice la fila plegada. Sin elección se mira a todo el mundo, y eso no es
 * lo mismo que «una amistad»: se distingue por la lista vacía, no por contar
 * cuántos hay, que era lo que fallaba al añadir la primera amistad. */
const etiquetaDe = (elegidos) => {
  if (!elegidos.length) return "Todos tus amigos";
  if (elegidos.length === 1) return `@${elegidos[0].username}`;
  return `${elegidos.length} amistades`;
};

export function FriendPicker({ friends = [], selectedIds = [], onChange }) {
  const [abierto, setAbierto] = useState(false);

  // El color sale de la lista completa, no de lo elegido: así un nombre no
  // cambia de color al desmarcar al de al lado.
  const colorFor = useMemo(
    () => buildColorFor([{ id: "me" }, ...friends]),
    [friends],
  );

  if (friends.length < 2) return null;

  // La selección puede traer ids de amistades que ya no están: se descartan
  // aquí, pero `elegidos` sigue siendo la elección (vacía = todos).
  const elegidos = selectedIds.filter((id) =>
    friends.some((friend) => friend.id === id),
  );
  const todos = elegidos.length === 0 || elegidos.length === friends.length;

  const alternar = (id) => {
    // Desde «todos» (que es el estado sin elegir), destildar uno significa
    // «todos menos ese»; no vaciar la lista.
    const base = elegidos.length ? elegidos : friends.map((f) => f.id);
    const siguiente = base.includes(id)
      ? base.filter((item) => item !== id)
      : [...base, id];
    onChange(siguiente.length === friends.length ? [] : siguiente);
  };

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setAbierto((valor) => !valor)}
        aria-expanded={abierto}
        className="flex w-full items-center gap-2 rounded-xl border border-black/[.07] bg-white px-3 py-2 text-left text-xs font-semibold transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/[.08] dark:bg-white/[.04] dark:hover:bg-white/[.07]"
      >
        <Users size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
        <span className="shrink-0 text-slate-500 dark:text-slate-400">
          Viendo
        </span>
        <span className="flex min-w-0 flex-1 items-center gap-1.5">
          {todos ? (
            <span className="truncate">
              {etiquetaDe(
                todos
                  ? []
                  : elegidos.map((id) => friends.find((f) => f.id === id)),
              )}
            </span>
          ) : (
            elegidos.slice(0, 3).map((id) => {
              const amigo = friends.find((item) => item.id === id);
              if (!amigo) return null;
              return (
                <span
                  key={id}
                  className="inline-flex min-w-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 dark:bg-white/[.08]"
                >
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 shrink-0 rounded-full ${colorFor(id).dot}`}
                  />
                  <span className="truncate">@{amigo.username}</span>
                </span>
              );
            })
          )}
          {!todos && elegidos.length > 3 && (
            <span className="shrink-0 text-slate-500">
              +{elegidos.length - 3}
            </span>
          )}
        </span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`shrink-0 text-slate-400 transition-transform ${abierto ? "rotate-180" : ""}`}
        />
      </button>

      {abierto && (
        <div className="mt-1.5 rounded-xl border border-black/[.07] bg-white p-1.5 dark:border-white/[.08] dark:bg-white/[.04]">
          <button
            type="button"
            onClick={() => onChange([])}
            aria-pressed={todos}
            className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-semibold hover:bg-slate-50 dark:hover:bg-white/[.06]"
          >
            <span
              aria-hidden="true"
              className={`grid h-4 w-4 shrink-0 place-items-center rounded border-2 ${
                todos
                  ? "border-blue-600 bg-blue-600 text-white"
                  : "border-slate-300 dark:border-white/20"
              }`}
            >
              {todos && <Check size={10} strokeWidth={3} />}
            </span>
            Todos mis amigos
          </button>
          <div className="my-1 h-px bg-black/[.06] dark:bg-white/[.08]" />
          {friends.map((friend) => {
            const activo = elegidos.length ? elegidos.includes(friend.id) : true;
            return (
              <button
                key={friend.id}
                type="button"
                onClick={() => alternar(friend.id)}
                aria-pressed={activo}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs hover:bg-slate-50 dark:hover:bg-white/[.06]"
              >
                <span
                  aria-hidden="true"
                  className={`grid h-4 w-4 shrink-0 place-items-center rounded border-2 ${
                    activo
                      ? "border-blue-600 bg-blue-600 text-white"
                      : "border-slate-300 dark:border-white/20"
                  }`}
                >
                  {activo && <Check size={10} strokeWidth={3} />}
                </span>
                <span
                  aria-hidden="true"
                  className={`h-2 w-2 shrink-0 rounded-full ${colorFor(friend.id).dot}`}
                />
                <span className="truncate font-semibold">
                  @{friend.username}
                </span>
                {(friend.base_city || friend.base) && (
                  <span className="truncate text-slate-400">
                    {friend.base_city || friend.base}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
