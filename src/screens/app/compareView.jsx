import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  Check,
  ChevronDown,
  LoaderCircle,
  MoreHorizontal,
  Palette,
  Plus,
  Search,
  Trash2,
  UserPlus,
  Users,
  X,
} from "lucide-react";
import { personPalette, hashIndex } from "../../lib/personPalette";
import { Button, Input } from "../../components/shared";
import {
  cancelFriendRequest,
  loadFriendships,
  removeFriend,
  respondToFriendRequest,
  searchProfiles,
  sendFriendRequest,
} from "../../lib/scheduleService";

/* Amigos: gestionar la red de contactos y nada más.
 *
 * Aquí se añade, se elimina, se pide amistad, se retira una solicitud enviada
 * y se acepta o se rechaza una recibida.
 *
 * Lo que ya no está, a propósito: el calendario comparado y el mini mes de
 * coincidencias. El calendario es el sitio donde se mira el mes —con el
 * conmutador Actividades | Coincidencias y su selector de amistades—, y
 * duplicarlo aquí obligaba a mantener dos rejillas que acababan enseñando
 * cosas distintas del mismo día. Esta pantalla sirve para decidir con quién
 * quieres coincidir, no para mirarlo.
 */

const initialsOf = (username = "") =>
  username.replace(/^@/, "").slice(0, 2).toUpperCase() || "?";

const focusRing =
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#14171A]";

const cardClass =
  "rounded-[24px] border border-black/[.07] bg-white p-5 dark:border-white/[.1] dark:bg-[#14171A]";

function Avatar({ username, palette, size = "md", color }) {
  const sizes = {
    xs: "h-5 w-5 text-[9px]",
    sm: "h-7 w-7 text-[11px]",
    md: "h-10 w-10 text-sm",
  };
  return (
    <span
      aria-hidden="true"
      className={`grid shrink-0 place-items-center rounded-full font-semibold ${sizes[size]} ${palette.avatar}`}
      style={color ? { backgroundColor: color } : undefined}
    >
      {initialsOf(username)}
    </span>
  );
}

function AddFriendModal({ open, onClose, onChanged }) {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState([]);
  const [searched, setSearched] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [sendingId, setSendingId] = useState(null);

  // Cerrar con Esc
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (event) => event.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  // Limpiar al cerrar
  useEffect(() => {
    if (!open) {
      setQuery("");
      setResults([]);
      setSearched(false);
      setError("");
    }
  }, [open]);

  if (!open) return null;

  const search = async (event) => {
    event.preventDefault();
    if (!query.trim()) return;
    setLoading(true);
    setError("");
    try {
      setResults(await searchProfiles(query));
      setSearched(true);
    } catch (searchError) {
      setError(searchError.message || "No se ha podido realizar la búsqueda.");
    } finally {
      setLoading(false);
    }
  };

  const add = async (id) => {
    setSendingId(id);
    setError("");
    try {
      await sendFriendRequest(id);
      setResults((items) =>
        items.map((item) =>
          item.id === id ? { ...item, requestSent: true } : item,
        ),
      );
      // La solicitud enviada tiene que aparecer en la lista de debajo sin
      // recargar la página.
      onChanged?.();
    } catch (e) {
      setError(e.message || "No se ha podido enviar la solicitud.");
    } finally {
      setSendingId(null);
    }
  };

  if (typeof document === "undefined") return null;

  return createPortal(
    <div
      className="cmp-fade fixed inset-0 z-[100] flex items-end justify-center bg-slate-950/40 sm:items-center sm:p-5"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="add-friend-title"
        onClick={(event) => event.stopPropagation()}
        className="cmp-pop max-h-[88vh] w-full max-w-lg overflow-y-auto rounded-t-[24px] bg-white p-6 sm:rounded-[24px] dark:bg-[#14171A]"
      >
        <div className="flex items-center justify-between">
          <h2 id="add-friend-title" className="text-xl font-semibold">
            Añadir amistad
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Cerrar"
            className={`grid h-9 w-9 place-items-center rounded-full hover:bg-black/5 dark:hover:bg-white/[.07] ${focusRing}`}
          >
            <X size={20} />
          </button>
        </div>
        <form onSubmit={search} className="mt-5 flex items-end gap-2">
          <div className="flex-1">
            <Input
              label="Buscar por usuario"
              icon={Search}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              placeholder="@usuario"
            />
          </div>
          <Button type="submit" disabled={loading || !query.trim()}>
            {loading ? (
              <LoaderCircle className="animate-spin" size={17} />
            ) : (
              "Buscar"
            )}
          </Button>
        </form>
        {error && (
          <p
            role="alert"
            className="mt-3 text-sm text-red-600 dark:text-red-400"
          >
            {error}
          </p>
        )}
        <div className="mt-5 space-y-2">
          {results.map((user) => (
            <div
              key={user.id}
              className="flex items-center justify-between gap-3 rounded-xl border border-black/10 p-3 dark:border-white/10"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar
                  username={user.username}
                  palette={personPalette[hashIndex(user.id)]}
                />
                <div className="min-w-0">
                  <p className="truncate font-semibold">@{user.username}</p>
                  <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                    {user.airline} · {user.base_city || user.base}
                  </p>
                </div>
              </div>
              {user.requestSent ? (
                <span className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-slate-500 dark:text-slate-400">
                  <Check size={14} /> Solicitud enviada
                </span>
              ) : (
                <Button
                  className="!min-h-9 !px-3"
                  onClick={() => add(user.id)}
                  disabled={sendingId === user.id}
                >
                  {sendingId === user.id ? (
                    <LoaderCircle size={16} className="animate-spin" />
                  ) : (
                    "Añadir"
                  )}
                </Button>
              )}
            </div>
          ))}
          {searched && !loading && !results.length && !error && (
            <p className="rounded-xl bg-slate-50 px-4 py-6 text-center text-sm text-slate-500 dark:bg-white/[.04] dark:text-slate-400">
              No hay ningún usuario que coincida con «{query.trim()}». Revisa
              que esté bien escrito.
            </p>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

/* ───────────── Pantalla principal ───────────── */

function FriendsScreen({
  onBack,
  onFriendsChanged,
  friendActivityColors = {},
  onFriendActivityColorChange,
  showBack = true,
}) {
  const [friends, setFriends] = useState([]);
  const [receivedRequests, setReceivedRequests] = useState([]);
  const [sentRequests, setSentRequests] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [removing, setRemoving] = useState(null);
  const [responding, setResponding] = useState(null);
  const [cancelling, setCancelling] = useState(null);
  const [addOpen, setAddOpen] = useState(false);
  const [menuFor, setMenuFor] = useState(null);
  const [colorPickerFor, setColorPickerFor] = useState(null);
  const closeAddModal = useCallback(() => setAddOpen(false), []);

  const refreshNetwork = useCallback(async () => {
    const network = await loadFriendships();
    setFriends(network.friends || []);
    setReceivedRequests(network.received || []);
    setSentRequests(network.sent || []);
    // El calendario vive en otra pantalla y guarda su propia lista: si aquí
    // se acepta o se borra a alguien, tiene que enterarse sin recargar.
    onFriendsChanged?.();
    return network;
  }, [onFriendsChanged]);

  useEffect(() => {
    let cancelled = false;
    loadFriendships()
      .then((network) => {
        if (cancelled) return;
        setFriends(network.friends || []);
        setReceivedRequests(network.received || []);
        setSentRequests(network.sent || []);
      })
      .catch(() => !cancelled && setError("No se han podido cargar tus amistades."))
      .finally(() => !cancelled && setLoading(false));
    return () => {
      cancelled = true;
    };
  }, []);

  const respondToRequest = async (request, status) => {
    setResponding(request.id);
    setError("");
    try {
      await respondToFriendRequest(request.id, status);
      await refreshNetwork();
    } catch (requestError) {
      setError(
        requestError.message || "No se ha podido responder a la solicitud.",
      );
    } finally {
      setResponding(null);
    }
  };

  const cancelRequest = async (request) => {
    setCancelling(request.id);
    setError("");
    try {
      await cancelFriendRequest(request.id);
      await refreshNetwork();
    } catch (requestError) {
      setError(requestError.message || "No se ha podido retirar la solicitud.");
    } finally {
      setCancelling(null);
    }
  };

  const deleteFriend = async (friend) => {
    setMenuFor(null);
    if (
      !window.confirm(`¿Quieres eliminar a @${friend.username} de tus amistades?`)
    )
      return;
    setRemoving(friend.id);
    try {
      await removeFriend(friend.id);
      setFriends((items) => items.filter((item) => item.id !== friend.id));
      onFriendsChanged?.();
    } catch {
      setError("No se ha podido eliminar la amistad.");
    } finally {
      setRemoving(null);
    }
  };

  const hasRequests = receivedRequests.length > 0 || sentRequests.length > 0;

  if (loading) {
    return (
      <div className="relative mx-auto flex min-h-[60vh] max-w-3xl items-center justify-center">
        {!showBack && onBack && (
          <button
            type="button"
            onClick={onBack}
            aria-label="Cerrar panel de amigos"
            className={`absolute right-5 top-5 grid h-10 w-10 place-items-center rounded-full bg-white text-slate-600 shadow-sm hover:bg-slate-50 dark:bg-white/[.08] dark:text-slate-300 dark:hover:bg-white/[.12] ${focusRing}`}
          >
            <X size={19} />
          </button>
        )}
        <LoaderCircle className="animate-spin text-blue-600" />
      </div>
    );
  }

  return (
    <div
      className={`mx-auto max-w-3xl px-5 pt-8 lg:px-8 ${
        showBack ? "pb-24 lg:pb-8" : "pb-8"
      }`}
    >
      <style>{`
        @keyframes cmp-fade { from { opacity: 0 } to { opacity: 1 } }
        @keyframes cmp-pop { from { opacity: 0; transform: translateY(12px) scale(.98) } to { opacity: 1; transform: none } }
        .cmp-fade { animation: cmp-fade .15s ease-out }
        .cmp-pop { animation: cmp-pop .2s ease-out }
        @media (prefers-reduced-motion: reduce) { .cmp-fade, .cmp-pop { animation: none } }
      `}</style>

      {showBack && (
        <button
          type="button"
          onClick={onBack}
          className={`mb-6 grid h-10 w-10 place-items-center rounded-full text-slate-600 hover:bg-black/5 dark:text-slate-300 dark:hover:bg-white/[.07] ${focusRing}`}
          aria-label="Volver al calendario"
        >
          <ArrowLeft size={20} />
        </button>
      )}

      <header>
        <div className="flex items-center justify-between gap-4">
          <h1 className="text-3xl font-semibold tracking-[-0.04em]">Amigos</h1>
          <div className="flex shrink-0 items-center gap-2">
            <Button onClick={() => setAddOpen(true)} ariaLabel="Añadir amistad">
              <Plus size={17} />
              <span className="hidden sm:inline">Añadir amistad</span>
            </Button>
            {!showBack && onBack && (
              <button
                type="button"
                onClick={onBack}
                aria-label="Cerrar panel de amigos"
                className={`grid h-10 w-10 place-items-center rounded-full bg-white text-slate-600 shadow-sm hover:bg-slate-50 dark:bg-white/[.08] dark:text-slate-300 dark:hover:bg-white/[.12] ${focusRing}`}
              >
                <X size={19} />
              </button>
            )}
          </div>
        </div>
        <p className="mt-2 text-slate-500 dark:text-slate-400">
          Añade a tus compañeros y acepta sus solicitudes. Quién sale en el
          calendario se elige allí.
        </p>
      </header>

      {error && (
        <p
          role="alert"
          className="mt-5 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"
        >
          {error}
        </p>
      )}

      {/* ───── Solicitudes ───── */}
      {hasRequests && (
        <section className="mt-6 space-y-3">
          {receivedRequests.length > 0 && (
            <div className="rounded-[24px] border border-blue-200 bg-blue-50/60 p-5 dark:border-blue-900/60 dark:bg-blue-950/20">
              <div className="flex items-center gap-2">
                <h2 className="font-semibold">Solicitudes recibidas</h2>
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-blue-600 px-1.5 text-xs font-semibold text-white">
                  {receivedRequests.length}
                </span>
              </div>
              <div className="mt-3 space-y-2">
                {receivedRequests.map((request) => (
                  <div
                    key={request.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-white p-3 dark:bg-white/[.06]"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar
                        username={request.username}
                        palette={personPalette[hashIndex(request.id)]}
                      />
                      <div className="min-w-0">
                        <p className="truncate font-semibold">
                          @{request.username}
                        </p>
                        <p className="truncate text-xs text-slate-500 dark:text-slate-400">
                          {request.airline} · {request.base_city || request.base}
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-2">
                      <button
                        type="button"
                        onClick={() => respondToRequest(request, "accepted")}
                        disabled={responding === request.id}
                        aria-label={`Aceptar solicitud de @${request.username}`}
                        className={`inline-flex h-9 items-center gap-1.5 rounded-full bg-blue-600 px-3.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-50 ${focusRing}`}
                      >
                        {responding === request.id ? (
                          <LoaderCircle size={16} className="animate-spin" />
                        ) : (
                          <Check size={16} />
                        )}
                        Aceptar
                      </button>
                      <button
                        type="button"
                        onClick={() => respondToRequest(request, "rejected")}
                        disabled={responding === request.id}
                        aria-label={`Rechazar solicitud de @${request.username}`}
                        className={`grid h-9 w-9 place-items-center rounded-full bg-slate-100 text-slate-600 hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:bg-white/[.08] dark:text-slate-300 dark:hover:bg-red-950/40 dark:hover:text-red-300 ${focusRing}`}
                      >
                        <X size={17} />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {sentRequests.length > 0 && (
            <details className={`group ${cardClass} !p-0`}>
              <summary
                className={`flex cursor-pointer list-none items-center justify-between rounded-[24px] px-5 py-4 text-sm font-medium text-slate-600 dark:text-slate-300 ${focusRing}`}
              >
                <span>
                  Solicitudes enviadas{" "}
                  <span className="text-slate-400">({sentRequests.length})</span>
                </span>
                <ChevronDown
                  size={17}
                  className="transition-transform group-open:rotate-180"
                />
              </summary>
              <div className="space-y-2 px-5 pb-5">
                {sentRequests.map((request) => (
                  <div
                    key={request.id}
                    className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5 text-sm dark:bg-white/[.04]"
                  >
                    <div className="min-w-0">
                      <span className="font-medium">@{request.username}</span>
                      <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">
                        Pendiente de respuesta
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => cancelRequest(request)}
                      disabled={cancelling === request.id}
                      className={`shrink-0 rounded-lg px-2.5 py-1.5 text-xs font-semibold text-red-600 hover:bg-red-50 disabled:opacity-50 dark:text-red-300 dark:hover:bg-red-950/30 ${focusRing}`}
                    >
                      {cancelling === request.id ? (
                        <LoaderCircle size={15} className="animate-spin" />
                      ) : (
                        "Retirar"
                      )}
                    </button>
                  </div>
                ))}
              </div>
            </details>
          )}
        </section>
      )}

      {friends.length ? (
        <section className="mt-8">
          <div className="mb-3 flex items-baseline justify-between gap-3">
            <h2 className="text-base font-semibold">Tus amistades</h2>
            <span className="text-sm text-slate-500 dark:text-slate-400">
              {friends.length}{" "}
              {friends.length === 1 ? "amistad" : "amistades"}
            </span>
          </div>
          <div className="space-y-2">
            {friends.map((friend) => {
              const palette = personPalette[hashIndex(friend.id)];
              return (
                <div
                  key={friend.id}
                  className={`relative flex items-center gap-3 rounded-2xl border border-black/[.07] p-2.5 dark:border-white/[.1] ${
                    removing === friend.id ? "opacity-50" : ""
                  }`}
                >
                  <Avatar
                    username={friend.username}
                    palette={palette}
                    color={friendActivityColors[friend.id]}
                  />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-semibold text-slate-900 dark:text-white">
                      @{friend.username}
                    </span>
                    <span className="block truncate text-xs text-slate-500 dark:text-slate-400">
                      {friend.airline ? `${friend.airline} · ` : ""}
                      {friend.base_city || friend.base}
                    </span>
                  </span>

                  <div className="relative">
                    <button
                      type="button"
                      onClick={() =>
                        setMenuFor(menuFor === friend.id ? null : friend.id)
                      }
                      aria-label={`Más opciones de @${friend.username}`}
                      aria-haspopup="menu"
                      aria-expanded={menuFor === friend.id}
                      className={`grid h-9 w-9 place-items-center rounded-full text-slate-400 hover:bg-black/5 hover:text-slate-700 dark:hover:bg-white/[.07] dark:hover:text-slate-200 ${focusRing}`}
                    >
                      <MoreHorizontal size={18} />
                    </button>
                    {menuFor === friend.id && (
                      <>
                        <button
                          type="button"
                          aria-label="Cerrar menú"
                          tabIndex={-1}
                          className="fixed inset-0 z-10 cursor-default"
                          onClick={() => setMenuFor(null)}
                        />
                        <div
                          role="menu"
                          className="cmp-fade absolute right-0 top-full z-20 mt-1 w-64 rounded-xl border border-black/10 bg-white p-1 shadow-lg dark:border-white/10 dark:bg-[#1B1F23]"
                        >
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => setColorPickerFor(colorPickerFor === friend.id ? null : friend.id)}
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-sm font-medium hover:bg-slate-50 dark:hover:bg-white/[.06] ${focusRing}`}
                          >
                            <Palette size={16} />
                            Color de sus actividades
                          </button>
                          {colorPickerFor === friend.id && (
                            <div className="mx-2 mb-2 rounded-lg bg-slate-50 p-3 dark:bg-white/[.05]">
                              <label
                                htmlFor={`friend-activity-color-${friend.id}`}
                                className="mb-2 block text-xs font-semibold"
                              >
                                Elige un color
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  id={`friend-activity-color-${friend.id}`}
                                  type="color"
                                  value={friendActivityColors[friend.id] || "#3b82f6"}
                                  aria-label={`Color de las actividades de @${friend.username}`}
                                  onChange={async (event) => {
                                    setError("");
                                    try {
                                      await onFriendActivityColorChange?.(friend.id, event.target.value);
                                    } catch (colorError) {
                                      setError(colorError.message || "No se pudo guardar el color.");
                                    }
                                  }}
                                  className="h-9 w-12 cursor-pointer rounded-md border border-black/10 bg-transparent p-1 dark:border-white/10"
                                />
                                <span className="font-mono text-xs uppercase text-slate-500 dark:text-slate-400">
                                  {friendActivityColors[friend.id] || "Automático"}
                                </span>
                              </div>
                              {friendActivityColors[friend.id] && (
                                <button
                                  type="button"
                                  onClick={async () => {
                                    setError("");
                                    try {
                                      await onFriendActivityColorChange?.(friend.id, null);
                                    } catch (colorError) {
                                      setError(colorError.message || "No se pudo restablecer el color.");
                                    }
                                  }}
                                  className="mt-2 text-xs font-semibold text-blue-600 hover:underline dark:text-blue-300"
                                >
                                  Restablecer color automático
                                </button>
                              )}
                            </div>
                          )}
                          <button
                            type="button"
                            role="menuitem"
                            onClick={() => deleteFriend(friend)}
                            className={`flex w-full items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium text-red-600 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-950/30 ${focusRing}`}
                          >
                            <Trash2 size={16} />
                            Eliminar amistad
                          </button>
                        </div>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <div className="mt-8 flex min-h-[280px] flex-col items-center justify-center rounded-[24px] border border-dashed border-slate-300 bg-white px-6 text-center dark:border-white/15 dark:bg-[#14171A]">
          <span className="grid h-14 w-14 place-items-center rounded-full bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-300">
            <Users size={26} />
          </span>
          <h2 className="mt-5 text-lg font-semibold">
            Todavía no has añadido ninguna amistad
          </h2>
          <p className="mt-1 max-w-sm text-sm text-slate-500 dark:text-slate-400">
            Añade a tus compañeros para ver cuándo coincidís en vuelos, ciudades
            o días libres.
          </p>
          <Button className="mt-6" onClick={() => setAddOpen(true)}>
            <UserPlus size={17} />
            Añadir amistad
          </Button>
        </div>
      )}

      <AddFriendModal
        open={addOpen}
        onClose={closeAddModal}
        onChanged={refreshNetwork}
      />
    </div>
  );
}

export function CompareView(props) {
  return <FriendsScreen {...props} showBack />;
}

/* La misma pantalla, sin la flecha de volver: dentro del calendario en
 * compacto no hay a dónde volver, y una flecha que no lleva a ningún sitio
 * solo confunde. */
export function FriendsPanel(props) {
  return <FriendsScreen {...props} showBack={false} />;
}
