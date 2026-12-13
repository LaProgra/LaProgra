import { describe, expect, it } from "vitest";

import {
  buildColorFor,
  effectiveFriendIds,
  visiblePeople,
} from "../matchPeople.js";
import { personPalette } from "../personPalette.js";

const amigos = [
  { id: "f1", username: "ana" },
  { id: "f2", username: "luis" },
  { id: "f3", username: "marta" },
];

describe("a quién se mira", () => {
  it("sin elegir a nadie se mira a todos", () => {
    // Es el estado de partida: el calendario tiene que enseñar coincidencias
    // al abrirlo, no después de configurarlo.
    expect(effectiveFriendIds([], amigos)).toEqual(["f1", "f2", "f3"]);
  });

  it("una elección vacía no deja el calendario en blanco", () => {
    expect(effectiveFriendIds(null, amigos)).toEqual(["f1", "f2", "f3"]);
    expect(effectiveFriendIds([], [])).toEqual([]);
  });

  it("se queda con quien se eligió, en el orden de la lista", () => {
    expect(effectiveFriendIds(["f2"], amigos)).toEqual(["f2"]);
  });

  it("un amigo que ya no existe no vacía el calendario", () => {
    // Se borró la amistad en otra pestaña y el id seguía guardado.
    expect(effectiveFriendIds(["f9"], amigos)).toEqual(["f1", "f2", "f3"]);
    // Pero el que sí existe se respeta aunque haya uno perdido.
    expect(effectiveFriendIds(["f9", "f3"], amigos)).toEqual(["f3"]);
  });
});

describe("las personas de la rejilla", () => {
  const misCosas = [{ id: "m1" }];
  const programaciones = [
    { id: "f1", username: "ana", events: [{ id: "a1" }] },
    { id: "f2", username: "luis", events: [{ id: "l1" }] },
  ];

  it("Tú vas siempre primero", () => {
    const gente = visiblePeople(misCosas, programaciones, ["f1", "f2"]);
    expect(gente[0]).toMatchObject({ id: "me", username: "Tú" });
    expect(gente[0].events).toEqual(misCosas);
  });

  it("solo entra quien está elegido", () => {
    const gente = visiblePeople(misCosas, programaciones, ["f2"]);
    expect(gente.map((p) => p.id)).toEqual(["me", "f2"]);
    expect(gente[1].events).toEqual([{ id: "l1" }]);
  });

  it("una amistad sin eventos no rompe nada", () => {
    const gente = visiblePeople([], [{ id: "f1", username: "ana" }], ["f1"]);
    expect(gente[1].events).toEqual([]);
  });
});

describe("el color de cada persona", () => {
  it("Tú siempre lleva el primer color", () => {
    const colorFor = buildColorFor([{ id: "me" }, { id: "f1" }, { id: "f2" }]);
    expect(colorFor("me")).toBe(personPalette[0]);
  });

  it("el color no depende de lo que estés mirando", () => {
    // Si el color saliera de la lista visible, esconder a Ana repintaría a
    // Luis y el conmutador dejaría de coincidir con la rejilla. Por eso se
    // calcula con todo el grupo, y no cambia al filtrar.
    const todos = [{ id: "me" }, { id: "f1" }, { id: "f2" }];
    const colorFor = buildColorFor(todos);
    expect(colorFor("f2")).toBe(personPalette[2]);
    expect(colorFor("f2")).toBe(colorFor("f2"));
  });

  it("un desconocido no revienta: cae en el primer color", () => {
    expect(buildColorFor([{ id: "me" }])("fantasma")).toBe(personPalette[0]);
  });
});
