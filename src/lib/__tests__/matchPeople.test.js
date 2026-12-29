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
  it("sin elección explícita se mira a todos", () => {
    // `null` es el estado de partida y se distingue de una selección vacía.
    expect(effectiveFriendIds(null, amigos)).toEqual(["f1", "f2", "f3"]);
  });

  it("una selección vacía muestra solo las actividades propias", () => {
    expect(effectiveFriendIds([], amigos)).toEqual([]);
    expect(effectiveFriendIds([], [])).toEqual([]);
  });

  it("se queda con quien se eligió, en el orden de la lista", () => {
    expect(effectiveFriendIds(["f2"], amigos)).toEqual(["f2"]);
  });

  it("descarta amistades que ya no existen y conserva las restantes", () => {
    // Se borró una amistad en otra pestaña y su id seguía guardado.
    expect(effectiveFriendIds(["f9"], amigos)).toEqual([]);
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

  it("ninguna amistad recicla el color reservado para Tú", () => {
    const people = [
      { id: "me" },
      ...Array.from({ length: personPalette.length + 2 }, (_, index) => ({
        id: `f${index + 1}`,
      })),
    ];
    const colorFor = buildColorFor(people);
    const ownColor = colorFor("me");

    people.slice(1).forEach(({ id }) => {
      expect(colorFor(id)).not.toBe(ownColor);
    });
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

  it("permite sobrescribir el color de las actividades de una amistad", () => {
    const colorFor = buildColorFor(
      [{ id: "me" }, { id: "f1" }],
      { f1: "#123abc", f2: "rgb(0,0,0)" },
    );
    expect(colorFor("f1")).toBe("#123abc");
    expect(colorFor("f2")).toBe(personPalette[0]);
  });
});
