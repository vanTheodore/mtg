#!/usr/bin/env bun
/**
 * Fixtures de combate **derivadas** para el arnés de navegador.
 *
 * Por qué existe este script
 * --------------------------
 * El generador canónico es el binario Rust `e2e_scenarios` (CI). Este script no
 * sustituye a ese generador ni simula reglas: parte de un estado que Phase ya
 * produjo (`declare-attackers` / `declare-blockers`, serializados por el motor)
 * y **clona objetos reales** cambiándoles sólo datos que son datos —nombre,
 * identificador y una palabra clave o una habilidad estática concreta—. El
 * motor sigue siendo quien valida: la declaración se acepta o se rechaza con sus
 * propias reglas cuando el arnés la envía.
 *
 * Qué añade, y por qué no basta el fixture base
 * ---------------------------------------------
 * La matriz de DECLARATION 1.1 necesita varias criaturas en cada lado (navegar
 * entre opciones, cupos de bloqueo, `menace` con 0/1/2 bloqueadoras y gemelos
 * de asiento) y esos estados no existen en el juego local. Derivarlos aquí
 * permite ejecutar las pruebas **en local** con el mismo WASM y con el motor
 * como juez, en vez de escribir pruebas que sólo corren en CI.
 *
 * Uso: `bun scripts/derive-combat-fixtures.ts [outDir]`
 */

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

type Json = Record<string, any>;

const outDir = resolve(process.argv[2] ?? 'static/e2e-scenarios');
const baseDir = outDir;

const readBase = (id: string): Json => {
  const path = join(baseDir, `${id}.json`);
  if (!existsSync(path)) {
    throw new Error(
      `No existe ${path}. Ejecuta primero el generador canónico (CI) o copia los fixtures base a ${baseDir}.`
    );
  }
  return JSON.parse(readFileSync(path, 'utf8')) as Json;
};

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;

/** Copia un objeto del estado con un identificador nuevo y los cambios pedidos. */
function cloneObject(state: Json, source: number, id: number, name: string, patch: (object: Json) => void = () => {}) {
  const object = clone(state.objects[String(source)]);
  object.id = id;
  object.card_id = id;
  object.name = name;
  object.base_name = name;
  object.timestamp = (state.next_timestamp ?? 0) + id;
  patch(object);
  state.objects[String(id)] = object;
  if (!state.battlefield.includes(id)) state.battlefield.push(id);
  state.next_object_id = Math.max(state.next_object_id ?? 0, id + 1);
  return object;
}

function cloneFixture(base: Json, id: string, viewer?: number): Json {
  const fixture = clone(base);
  fixture.id = id;
  if (viewer !== undefined) fixture.viewer = viewer;
  return fixture;
}

const write = (fixture: Json) => {
  writeFileSync(join(outDir, `${fixture.id}.json`), JSON.stringify(fixture, null, 2));
  console.log(`fixture derivada: ${fixture.id}`);
};

mkdirSync(outDir, { recursive: true });

const attackers = readBase('declare-attackers');
const blockers = readBase('declare-blockers');

/* ------------------------------------------------------------------ */
/* 1 · Dos atacantes: contador, varias filas y densidad para geometría  */
/* ------------------------------------------------------------------ */
{
  const fixture = cloneFixture(attackers, 'combat-decl-two-attackers');
  const state = fixture.state;
  // El fixture base no tiene combate: se toma la forma que Phase serializó en
  // `declare-blockers` (mismo motor, mismo formato) y se declaran dos atacantes.
  state.combat = clone(blockers.state.combat);
  state.combat.attackers = [1, 2].map((id) => ({
    object_id: id,
    defending_player: 1,
    attack_target: { type: 'Player', data: 1 },
    blocked: false
  }));
  state.waiting_for = {
    type: 'DeclareAttackers',
    data: {
      player: 0,
      valid_attacker_ids: [1, 2],
      valid_attack_targets_by_attacker: {
        '1': [{ type: 'Player', data: 1 }],
        '2': [{ type: 'Player', data: 1 }]
      }
    }
  };
  write(fixture);
}

/* ------------------------------------------------------------------ */
/* 2 · Dos bloqueadoras: navegación real entre opciones (roving focus)   */
/* ------------------------------------------------------------------ */
{
  const fixture = cloneFixture(blockers, 'combat-decl-two-blockers');
  const state = fixture.state;
  const second = 101;
  cloneObject(state, 2, second, '2/2 Vanilla Segunda');
  state.waiting_for = {
    type: 'DeclareBlockers',
    data: {
      player: 1,
      valid_blocker_ids: [2, second],
      valid_block_targets: { '2': [1], [String(second)]: [1] }
    }
  };
  write(fixture);
  // Gemelo proyectado al asiento que no decide: la única diferencia es `viewer`.
  // El gemelo de «otro asiento» lo genera CI con el visor fijado en el motor
  // (`write_viewer_twin`); aquí no se duplica para no publicar una fixture que
  // sólo funciona con ese pin.
}

/* ------------------------------------------------------------------ */
/* 3 · Amenaza: el mínimo de bloqueadoras lo calcula Phase              */
/* ------------------------------------------------------------------ */
{
  const fixture = cloneFixture(blockers, 'combat-decl-menace');
  const state = fixture.state;
  const second = 102;
  cloneObject(state, 2, second, '2/2 Vanilla Tercera');
  state.objects['1'].keywords = ['Menace'];
  state.objects['1'].base_keywords = ['Menace'];
  state.waiting_for = {
    type: 'DeclareBlockers',
    data: {
      player: 1,
      valid_blocker_ids: [2, second],
      valid_block_targets: { '2': [1], [String(second)]: [1] },
      // CR 702.111b: lo que Phase publica cuando el atacante tiene amenaza.
      block_requirements: { '1': { count: 2, sources: [1] } }
    }
  };
  write(fixture);
}

/* ------------------------------------------------------------------ */
/* 4 · Una bloqueadora que puede bloquear a varios (CR 509.1a)          */
/* ------------------------------------------------------------------ */
{
  const fixture = cloneFixture(blockers, 'combat-decl-wide-blocker');
  const state = fixture.state;
  const secondAttacker = 103;
  cloneObject(state, 1, secondAttacker, '2/2 Vanilla Cuarta');
  state.combat.attackers = [
    { object_id: 1, defending_player: 1, attack_target: { type: 'Player', data: 1 }, blocked: false },
    { object_id: secondAttacker, defending_player: 1, attack_target: { type: 'Player', data: 1 }, blocked: false }
  ];
  const wide = {
    mode: { ExtraBlockers: { count: null } },
    affected: null,
    modifications: []
  };
  state.objects['2'].static_definitions = [wide];
  state.objects['2'].base_static_definitions = [wide];
  state.waiting_for = {
    type: 'DeclareBlockers',
    data: {
      player: 1,
      valid_blocker_ids: [2],
      valid_block_targets: { '2': [1, secondAttacker] },
      // Lo mismo que publica Phase para esa habilidad estática: `null` = cualquier número.
      block_capacities: { '2': null }
    }
  };
  write(fixture);
}

/* ------------------------------------------------------------------ */
/* 5 · La misma ventana publicada a nombre del otro asiento             */
/* ------------------------------------------------------------------ */
/**
 * El asiento de una ventana es un dato publicado por Phase. Este gemelo lo
 * mueve al asiento contrario sin tocar nada más: sirve para certificar que la
 * interfaz queda inerte y que no despacha nada desde aquí. No sustituye al
 * gemelo `*-away` que genera CI (que fija el asiento del motor), y no se usa
 * para medir acciones: aquí no debe haber ninguna.
 */
{
  const fixture = cloneFixture(blockers, 'combat-decl-other-seat');
  fixture.state.waiting_for.data.player = 0;
  write(fixture);
}

/* ------------------------------------------------------------------ */
/* 6 · Sin actor publicado: la autoridad debe quedar inerte             */
/* ------------------------------------------------------------------ */
{
  const fixture = cloneFixture(blockers, 'combat-decl-no-actor');
  const state = fixture.state;
  // Lo único que cambia es lo que Phase deja de publicar. La interfaz no debe
  // inventar un asiento ni ofrecer la declaración.
  delete state.waiting_for.data.player;
  write(fixture);
}

console.log(`Listo: ${outDir}`);
