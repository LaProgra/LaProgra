import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Eye } from "lucide-react";

import { buildColorFor } from "../../lib/matchPeople";

/* Quién sale en el calendario. Se ofrece también cuando solo hay una amistad:
 * permite excluirla y consultar únicamente las actividades propias. */

const etiquetaDe = (elegidos, friends) => {
  if (elegidos.length === 0) return "Solo tú";
  if (elegidos.length === friends.length) return "Todos";
  if (elegidos.length === 1) return `@${elegidos[0].username}`;
  return `${elegidos.length} amistades`;
};

export function FriendPicker({
  friends = [],
  selectedIds = [],
  onChange,
  colorFor: colorForProp,
  className = "",
  open: openProp,
  onOpenChange,
}) {
  const [abiertoInterno, setAbiertoInterno] = useState(false);
  const abierto = openProp ?? abiertoInterno;
  const contenedorRef = useRef(null);
  const setAbierto = (valor) => {
    const siguiente = typeof valor === "function" ? valor(abierto) : valor;
    if (openProp === undefined) setAbiertoInterno(siguiente);
    onOpenChange?.(siguiente);
  };

  useEffect(() => {
    if (!abierto) return undefined;
    const cerrarFuera = (event) => {
      if (!contenedorRef.current?.contains(event.target)) setAbierto(false);
    };
    const cerrarConEscape = (event) => {
      if (event.key === "Escape") setAbierto(false);
    };
    document.addEventListener("pointerdown", cerrarFuera);
    document.addEventListener("keydown", cerrarConEscape);
    return () => {
      document.removeEventListener("pointerdown", cerrarFuera);
      document.removeEventListener("keydown", cerrarConEscape);
    };
  }, [abierto]);

  // El color sale de la lista completa, no de lo elegido: así un nombre no
  // cambia de color al desmarcar al de al lado.
  const defaultColorFor = useMemo(
    () => buildColorFor([{ id: "me" }, ...friends]),
    [friends],
  );
  const colorFor = colorForProp || defaultColorFor;

  if (friends.length === 0) return null;

  const elegidos = selectedIds.filter((id) =>
    friends.some((friend) => friend.id === id),
  );
  const todos = elegidos.length === friends.length;

  const alternar = (id) => {
    const siguiente = elegidos.includes(id)
      ? elegidos.filter((item) => item !== id)
      : [...elegidos, id];
    onChange(siguiente);
  };
  const alternarTodos = () => {
    onChange(todos ? [] : friends.map((friend) => friend.id));
  };

  return (
    <div ref={contenedorRef} className={`relative min-w-0 ${className}`}>
      <button
        type="button"
        onClick={() => setAbierto((valor) => !valor)}
        aria-expanded={abierto}
        className="flex w-full items-center gap-2 rounded-xl border border-black/[.07] bg-white px-3 py-2 text-left text-xs font-semibold transition hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 dark:border-white/[.08] dark:bg-white/[.04] dark:hover:bg-white/[.07]"
      >
        <Eye size={15} className="shrink-0 text-slate-400" aria-hidden="true" />
        <span className="shrink-0 text-slate-500 dark:text-slate-400">
          Ver
        </span>
        <span className="min-w-0 flex-1 truncate">
          {etiquetaDe(
            elegidos.map((id) => friends.find((friend) => friend.id === id)),
            friends,
          )}
        </span>
        <ChevronDown
          size={15}
          aria-hidden="true"
          className={`shrink-0 text-slate-400 transition-transform ${abierto ? "rotate-180" : ""}`}
        />
      </button>

      {abierto && (
        <div className="absolute left-0 top-full z-50 mt-1.5 max-h-72 w-full overflow-y-auto rounded-xl border border-black/[.07] bg-white p-1.5 shadow-lg dark:border-white/[.08] dark:bg-[#14171A]">
          <button
            type="button"
            onClick={alternarTodos}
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
            Todos
          </button>
          <div className="my-1 h-px bg-black/[.06] dark:bg-white/[.08]" />
          {friends.map((friend) => {
            const activo = elegidos.includes(friend.id);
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
                  className={`h-2 w-2 shrink-0 rounded-full ${typeof colorFor(friend.id) === "string" ? "" : colorFor(friend.id).dot}`}
                  style={typeof colorFor(friend.id) === "string" ? { backgroundColor: colorFor(friend.id) } : undefined}
                />
                <span className="truncate font-semibold">
                  @{friend.username}
                </span>
                {(friend.base_city || friend.base) && (
                  <span className="hidden truncate text-slate-400 lg:inline">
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
