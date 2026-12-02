import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';

/**
 * UX-COMBAT · ventanas de combate y autoridad por asiento (fase 3, D1/D2/D4).
 *
 * Qué mide y por qué así:
 *
 * 1. **Nada se supone sobre el prompt.** Cada fixture real se abre y se publica
 *    la ventana que Phase haya dejado viva (`data-waiting`), no la que
 *    esperábamos. Una ventana de daño que no aparezca es un dato, no un fallo.
 * 2. **Geometría y acción nunca se mezclan.** La lectura de geometría no pulsa
 *    nada; la prueba de autoridad lee primero y después actúa sobre el mismo
 *    estado.
 * 3. **Autoridad se mide con pares proyectados.** El mismo estado se abre dos
 *    veces y sólo cambia `viewer`: el asiento que decide y el que no. La
 *    diferencia entre las dos mesas es exactamente la perspectiva.
 * 4. **Privacidad**: la mano que se dibuja es la del visor; lo que se publica es
 *    cuántas cartas enseña cada proyección y si el registro nombra cartas.
 * 5. **Viewports canónicos** (D4): 320×844, 375×812, 390×844, 768×1024,
 *    844×390, 1280×720, 1440×900, 1920×1080. Las dimensiones históricas siguen
 *    en `ux-combat-recon.spec.ts`; esta matriz no la reescribe.
 */

const CANONICAL = [
  { width: 320, height: 844, slug: '320x844' },
  { width: 375, height: 812, slug: '375x812' },
  { width: 390, height: 844, slug: '390x844' },
  { width: 768, height: 1024, slug: '768x1024' },
  { width: 844, height: 390, slug: '844x390' },
  { width: 1280, height: 720, slug: '1280x720' },
  { width: 1440, height: 900, slug: '1440x900' },
  { width: 1920, height: 1080, slug: '1920x1080' }
] as const;

/** Las cuatro ventanas de combate, cada una con su gemela proyectada al otro asiento. */
const WINDOWS = {
  declararAtaques: { own: 'declare-attackers', away: 'declare-attackers-away', decider: 0 },
  declararBloqueos: { own: 'declare-blockers', away: 'declare-blockers-away', decider: 1 },
  danoDeCombate: { own: 'combat-multi-block', away: 'combat-multi-block-away', decider: 0 },
  danoConArrollar: { own: 'combat-trample', away: 'combat-trample-away', decider: 0 },
  danoDeBloqueadora: { own: 'combat-banding-blocker', away: 'combat-banding-blocker-away', decider: 0 }
} as const;

type WindowKey = keyof typeof WINDOWS;

/** Las ventanas de daño son las que la matriz canónica recorre entera (D4). */
const DAMAGE_WINDOWS: WindowKey[] = ['danoDeCombate', 'danoConArrollar', 'danoDeBloqueadora'];

type Row = Record<string, unknown>;
const ROWS: Row[] = [];

function notice(label: string, value: unknown) {
  // ~4 KB por aviso: filas compactas, un aviso por grupo.
  console.log(`::notice title=UX-COMBAT-WINDOWS ${label}::${JSON.stringify(value)}`);
}

async function open(page: Page, id: string) {
  await page.addInitScript(() => {
    localStorage.setItem('mesa:autoPass', 'off');
    localStorage.setItem('mesa:handoffMode', 'turn');
  });
  await page.route('**/api.scryfall.com/**', (route) => route.abort());
  await page.goto(`/?e2e-scenario=${id}`);
  const app = page.locator('.app');
  await expect(app).toBeVisible({ timeout: 30_000 });
  // `data-waiting` vale 'none' mientras no hay estado: es el valor inicial del
  // tablero, no una ventana. Esperar «no vacío» daba por cargada una mesa sin
  // partida y publicaba ceros; se espera a que haya una ventana de verdad.
  const loaded = async () => {
    const waiting = ((await app.getAttribute('data-waiting')) ?? '').trim();
    return waiting === '' || waiting === 'none' ? null : waiting;
  };
  await expect.poll(loaded, { timeout: 30_000 }).not.toBeNull();
}

/* ------------------------------------------------------------------ */
/* Una lectura del DOM, sin tocar el estado                            */
/* ------------------------------------------------------------------ */

const read = (page: Page) =>
  page.evaluate(({ ownSelector, rivalSelector }) => {
    const round = (value: number) => Math.round(value);
    const isVisible = (element: HTMLElement) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
    };
    const underPoint = (x: number, y: number, element: HTMLElement) => {
      const top = document.elementFromPoint(x, y);
      return Boolean(top && (top === element || element.contains(top)));
    };
    /** Fracción de la carta que un dedo alcanza, y el primer punto que sirve. */
    const sample = (element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      let hits = 0;
      let samples = 0;
      let point: { x: number; y: number } | null = null;
      for (let column = 1; column <= 5; column += 1) {
        for (let rowIndex = 1; rowIndex <= 5; rowIndex += 1) {
          const x = rect.left + (rect.width * column) / 6;
          const y = rect.top + (rect.height * rowIndex) / 6;
          if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
          samples += 1;
          if (underPoint(x, y, element)) {
            hits += 1;
            point ??= { x: round(x), y: round(y) };
          }
        }
      }
      return { hits, samples, point };
    };
    const readField = (selector: string) => {
      const section = document.querySelector<HTMLElement>(selector);
      if (!section) return { cards: [] as unknown[] };
      const cards = [...section.querySelectorAll<HTMLElement>('[data-card-id]')].filter(isVisible);
      return {
        cards: cards.map((element) => {
          const rect = element.getBoundingClientRect();
          const { hits, samples } = sample(element);
          return {
            id: element.dataset.cardId ?? '',
            w: round(rect.width),
            h: round(rect.height),
            hit: samples ? Number((hits / samples).toFixed(2)) : null,
            attack: Number(element.dataset.attackOptions ?? 0),
            block: Number(element.dataset.blockOptions ?? 0),
            role: element.dataset.combatRole ?? 'none',
            pressed: element.getAttribute('aria-pressed') === 'true',
            onScreen: rect.top >= 0 && rect.bottom <= window.innerHeight
          };
        })
      };
    };
    const panel = document.querySelector<HTMLElement>('section[aria-label="Decisión pendiente"]');
    const panelRect = panel?.getBoundingClientRect();
    const buttons = panel ? [...panel.querySelectorAll<HTMLElement>('button')].filter(isVisible) : [];
    const damage = document.querySelector<HTMLElement>('section[aria-label="Asignación de daño de combate"]');
    const hand = document.querySelector<HTMLElement>('#mesa-hand-sheet');
    const app = document.querySelector<HTMLElement>('.app');
    const primary = document.querySelector<HTMLElement>('[data-decision-primary]');
    const alert = [...document.querySelectorAll<HTMLElement>('.notice.error[role="alert"]')]
      .map((element) => (element.textContent ?? '').trim())
      .filter(Boolean)
      .join(' | ');
    return {
      waiting: (app?.dataset.waiting ?? '').trim(),
      phase: (app?.dataset.phase ?? '').trim(),
      viewer: Number(app?.dataset.viewer ?? -1),
      applied: Number(app?.dataset.actionsApplied ?? -1),
      active: (app?.dataset.activePlayer ?? '').trim(),
      priority: (app?.dataset.priorityPlayer ?? '').trim(),
      overflow: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
      panel: panelRect
        ? { h: round(panelRect.height), ratio: Number((panelRect.height / window.innerHeight).toFixed(3)) }
        : null,
      buttons: buttons.map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          label: (element.textContent ?? '').trim().slice(0, 48),
          w: round(rect.width),
          h: round(rect.height),
          disabled: (element as HTMLButtonElement).disabled || element.getAttribute('aria-disabled') === 'true'
        };
      }),
      primary: primary
        ? {
            label: (primary.textContent ?? '').trim().slice(0, 48),
            disabled: (primary as HTMLButtonElement).disabled || primary.getAttribute('aria-disabled') === 'true'
          }
        : null,
      damage: damage
        ? {
            present: true,
            slots: damage.querySelectorAll('ul[aria-label="Receptores"] > li').length,
            options: damage.querySelectorAll('.options > button').length,
            lede: (damage.querySelector('.lede')?.textContent ?? '').trim().slice(0, 60)
          }
        : { present: false, slots: 0, options: 0, lede: '' },
      hand: {
        cards: hand ? hand.querySelectorAll('[data-card-id]').length : 0,
        names: hand
          ? [...hand.querySelectorAll<HTMLElement>('[data-card-id]')]
              .map((element) => element.getAttribute('aria-label') ?? element.textContent ?? '')
              .filter(Boolean)
              .length
          : 0
      },
      alert,
      handoff: Boolean(document.querySelector('[aria-label="Paso de asiento"]')),
      logLines: document.querySelectorAll('[data-game-log] li, .game-log li, .log li').length,
      own: readField(ownSelector),
      rival: readField(rivalSelector)
    };
  }, { ownSelector: 'section.battlefield[data-side="player"]', rivalSelector: 'section.battlefield[data-side="opponent"]' });

type Read = Awaited<ReturnType<typeof read>>;

/** Compacta una lectura para que veinte filas quepan en un aviso. */
function row(view: string, read: Read, extra: Row): Row {
  const field = (side: Read['own']) => {
    const cards = side.cards as { hit: number | null; attack: number; block: number; role: string; w: number; h: number; onScreen: boolean }[];
    return {
      n: cards.length,
      hit: cards.map((card) => card.hit),
      attack: cards.filter((card) => card.attack > 0).length,
      block: cards.filter((card) => card.block > 0).length,
      attacking: cards.filter((card) => card.role === 'Atacando').length,
      blocking: cards.filter((card) => card.role === 'Bloqueando').length,
      onScreen: cards.filter((card) => card.onScreen).length,
      minSide: cards.length ? Math.min(...cards.map((card) => Math.min(card.w, card.h))) : null
    };
  };
  const sizes = read.buttons.map((button) => Math.min(button.w, button.h));
  return {
    view,
    waiting: read.waiting,
    phase: read.phase,
    viewer: read.viewer,
    applied: read.applied,
    active: read.active,
    priority: read.priority,
    panel: read.panel?.ratio ?? null,
    handoff: read.handoff,
    buttons: read.buttons.length,
    enabled: read.buttons.filter((button) => !button.disabled).length,
    minButton: sizes.length ? Math.min(...sizes) : null,
    sub44: read.buttons
      .filter((button) => Math.min(button.w, button.h) < 44)
      .map((button) => `${button.label}(${button.w}x${button.h})`)
      .slice(0, 4),
    primary: read.primary ? `${read.primary.label}${read.primary.disabled ? ' [off]' : ''}` : null,
    damage: read.damage.present ? `${read.damage.options}op/${read.damage.slots}slots` : null,
    hand: read.hand.cards,
    overflow: read.overflow,
    own: field(read.own),
    rival: field(read.rival),
    ...extra
  };
}


/* ------------------------------------------------------------------ */
/* Lo que Phase publicó en cada fixture, leído del propio fixture      */
/* ------------------------------------------------------------------ */

/**
 * Los fixtures son artefactos del generador, así que este spec los lee del
 * disco y publica qué ventana dejó viva Phase en cada uno. Es la evidencia de
 * D1 que no depende de que las anotaciones del job de Rust sobrevivan al cupo
 * de diez por paso: si una ventana no aparece, aquí se ve tal cual.
 */
const FIXTURES = [
  'declare-attackers',
  'declare-blockers',
  'combat-multi-block',
  'combat-trample',
  'combat-first-strike',
  'combat-double-strike',
  'combat-menace',
  'combat-planeswalker',
  'combat-banding-blocker',
  'combat-end-of-combat'
];

function fixtureDigest() {
  const rows = FIXTURES.map((id) => {
    try {
      const raw = JSON.parse(readFileSync(`static/e2e-scenarios/${id}.json`, 'utf8')) as {
        viewer?: number;
        state?: { phase?: string; waiting_for?: { type?: string; data?: Record<string, unknown> }; players?: { hand?: unknown[] }[] };
      };
      const waiting = raw.state?.waiting_for ?? {};
      const data = waiting.data ?? {};
      const list = (value: unknown) => (Array.isArray(value) ? value.length : undefined);
      return {
        id,
        viewer: raw.viewer ?? null,
        phase: raw.state?.phase ?? null,
        window: waiting.type ?? null,
        total: data.total_damage ?? undefined,
        trample: data.trample ?? undefined,
        blockers: list(data.blockers) ?? list(data.attackers),
        modes: data.assignment_modes ?? undefined,
        targets: data.valid_attack_targets ?? undefined,
        requirements: data.block_requirements ?? undefined,
        hand: (raw.state?.players ?? []).map((player) => (player.hand ?? []).length)
      };
    } catch (error) {
      return { id, missing: String(error).slice(0, 60) };
    }
  });
  DIGEST.push(...rows);
}

/** Filas del digest de fixtures, publicadas junto con el resto. */
const DIGEST: Record<string, unknown>[] = [];

function sha() {
  return process.env.MESA_EVIDENCE_SHA ?? process.env.GITHUB_SHA ?? 'local';
}

test.beforeAll(() => {
  fixtureDigest();
});

/* ------------------------------------------------------------------ */
/* A · qué publica Phase en cada fixture de combate                   */
/* ------------------------------------------------------------------ */

test('ventanas de combate · lo que Phase publica', async ({ page }) => {
  for (const [key, window] of Object.entries(WINDOWS) as [WindowKey, (typeof WINDOWS)[WindowKey]][]) {
    for (const viewport of [CANONICAL[2], CANONICAL[6]]) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await open(page, window.own);
      const current = await read(page);
      expect(current.waiting, `${window.own} no cargó en ${viewport.slug}`).not.toBe('none');
      ROWS.push(row(`${key}@${viewport.slug}`, current, { group: 'windows', window: key }));
    }
  }
});

/* ------------------------------------------------------------------ */
/* B · autoridad: el mismo estado, los dos asientos                    */
/* ------------------------------------------------------------------ */

test('autoridad por asiento · cuatro ventanas, un estado cada una', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [key, window] of Object.entries(WINDOWS) as [WindowKey, (typeof WINDOWS)[WindowKey]][]) {
    for (const seat of ['own', 'away'] as const) {
      await open(page, window[seat]);
      const before = await read(page);
      expect(before.waiting, `${window[seat]} no cargó`).not.toBe('none');
      /**
       * UX-COMBAT-DECLARATION · P0: en las dos ventanas que declaran, el panel
       * sólo publica primario para el asiento que Phase nombró. En la fase de
       * reconocimiento este campo medía «No atacar» en los dos asientos y el
       * motor rechazaba el del ajeno; ahora el asiento que mira no recibe
       * primario de declaración en absoluto.
       */
      const declarationWindow = key === 'declararAtaques' || key === 'declararBloqueos';
      // Los fixtures base proyectan al asiento que decide (`data.player`) y los
      // gemelos `*-away` al otro, sea cual sea el número de asiento.
      if (declarationWindow) {
        const expectsPrimary = seat === 'own';
        if (expectsPrimary) {
          expect(before.primary, `${window[seat]} debería ofrecer la declaración a quien decide`).not.toBeNull();
        } else {
          expect(before.primary, `${window[seat]} no debe ofrecer una declaración al asiento que no decide`).toBeNull();
        }
      }
      // El botón primario si existe; si no (las ventanas de daño no tienen uno),
      // el primero habilitado del panel. Sin esto no se puede distinguir «no
      // ofrece control» de «ofrece control y el motor lo rechaza».
      const primary = page.locator('[data-decision-primary]').first();
      const hasPrimary = (await primary.count()) > 0;
      const control = hasPrimary
        ? primary
        : page.locator('section[aria-label="Decisión pendiente"] button:not([disabled])').first();
      const hasControl = (await control.count()) > 0;
      const pressed = hasControl ? !(await control.isDisabled()) : false;
      let pressedLabel = '';
      if (pressed) {
        pressedLabel = ((await control.textContent()) ?? '').trim().slice(0, 40);
        await control.click({ timeout: 5_000 }).catch(() => 'blocked');
        // Se espera el cambio efectivo (revisión del motor o alerta), no un plazo fijo.
        await expect
          .poll(
            async () =>
              Number((await page.locator('.app').getAttribute('data-actions-applied')) ?? -1) !== before.applied ||
              (await page.locator('.notice.error[role="alert"]').count()) > 0,
            { timeout: 8_000 }
          )
          .toBe(true)
          .catch(() => false);
      }
      const after = await read(page);
      ROWS.push(
        row(`${key}@${seat}`, before, {
          group: 'authority',
          window: key,
          seat,
          decider: window.decider,
          deciderSeat: window.decider === 0 ? 'own' : 'away',
          perspectiveCorrect: before.viewer === (seat === 'own' ? window.decider : 1 - window.decider),
          actedOnPrimary: pressed,
          pressedLabel: pressedLabel || null,
          declarationPrimary: declarationWindow ? before.primary?.label ?? 'none' : null,
          declarationWindow,
          advanced: after.applied !== before.applied,
          rejected: after.alert.length > 0,
          afterWaiting: after.waiting,
          afterViewer: after.viewer,
          alert: after.alert.slice(0, 60) || null,
          // Controles ofrecidos a un asiento que no decide: el defecto a demostrar.
          controlsOffered: before.buttons.filter((button) => !button.disabled).length,
          damageOptions: before.damage.options
        })
      );
    }
  }
});

/* ------------------------------------------------------------------ */
/* C · matriz canónica sobre las ventanas de daño (D4)                 */
/* ------------------------------------------------------------------ */

test('matriz canónica · ventanas de daño', async ({ page }) => {
  for (const key of DAMAGE_WINDOWS) {
    for (const viewport of CANONICAL) {
      await page.setViewportSize({ width: viewport.width, height: viewport.height });
      await open(page, WINDOWS[key].own);
      const current = await read(page);
      expect(current.waiting, `${key} no cargó en ${viewport.slug}`).not.toBe('none');
      ROWS.push(row(`${key}@${viewport.slug}`, current, { group: 'canonical', window: key }));
    }
  }
});

/* ------------------------------------------------------------------ */
/* D · privacidad: qué enseña cada proyección                          */
/* ------------------------------------------------------------------ */

test('privacidad · la mano del visor y la del otro asiento', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [key, window] of Object.entries(WINDOWS) as [WindowKey, (typeof WINDOWS)[WindowKey]][]) {
    for (const seat of ['own', 'away'] as const) {
      await open(page, window[seat]);
      const current = await read(page);
      expect(current.waiting, `${window[seat]} no cargó`).not.toBe('none');
      ROWS.push({
        group: 'privacy',
        view: `${key}@${seat}`,
        window: key,
        seat,
        viewer: current.viewer,
        decider: window.decider,
        handCards: current.hand.cards,
        handNames: current.hand.names,
        logLines: current.logLines,
        // La región de mano dibuja una sola mano: la del visor.
        note: 'una sola región de mano; se publica qué proyección la dibuja',
        alert: current.alert.slice(0, 40) || null
      });
    }
  }
});

test.afterAll(() => {
  // Un solo aviso. El paso de shard ya publica ocho o nueve avisos de la
  // auditoría aprobada y el cupo es de diez: si esta evidencia sale en varios
  // avisos, GitHub descarta los últimos y la medición se pierde entera. Por eso
  // las filas van como líneas cortas `E|...` en un único aviso, y el JSON
  // completo queda en `evidence/ux-combat/windows.json` para reproducir.
  const group = (name: string) => ROWS.filter((entry) => entry.group === name);
  const n = (value: unknown) => (Number.isFinite(Number(value)) ? Number(value) : null);
  const short: Record<string, string> = {
    declararAtaques: 'A1',
    declararBloqueos: 'A2',
    danoDeCombate: 'D1',
    danoConArrollar: 'D2',
    danoDeBloqueadora: 'D3'
  };
  const lines: string[] = [];

  for (const entry of DIGEST) {
    lines.push(
      `F|${entry.id}|${entry.window ?? 'none'}|${entry.phase ?? ''}|${entry.total ?? '-'}|${entry.blockers ?? '-'}|${(entry.modes as string[] | undefined)?.join('+') ?? '-'}|${entry.trample ?? '-'}`
    );
  }

  const hitOf = (field: unknown) => {
    const hits = ((field as { hit?: (number | null)[] } | null)?.hit ?? []).filter((value) => value !== null) as number[];
    return hits.length ? Math.min(...hits).toFixed(2) : 'na';
  };

  for (const entry of group('windows')) {
    const [key, viewport] = String(entry.view).split('@');
    lines.push(
      `W|${short[key] ?? key}|${viewport}|${entry.waiting}|${entry.panel ?? '-'}|${entry.minButton ?? '-'}|${hitOf(entry.own)}|${hitOf(entry.rival)}|${entry.damage ?? '-'}`
    );
  }

  for (const entry of group('authority')) {
    lines.push(
      `A|${short[String(entry.window)] ?? String(entry.window)}|${entry.seat}|${entry.viewer}|${entry.waiting}|${entry.buttons}|${entry.enabled}|${entry.primary ?? 'none'}|${entry.advanced ? 1 : 0}|${entry.rejected ? 1 : 0}|h${entry.handoff ? 1 : 0}|ap${entry.applied}|${entry.pressedLabel ?? '-'}`
    );
  }

  for (const entry of group('canonical')) {
    const [key, viewport] = String(entry.view).split('@');
    lines.push(
      `C|${short[key] ?? key}|${viewport}|${entry.waiting}|${entry.panel ?? '-'}|${entry.minButton ?? '-'}|${hitOf(entry.own)}`
    );
  }

  for (const entry of group('privacy')) {
    lines.push(`P|${short[String(entry.window)] ?? String(entry.window)}|${entry.seat}|${entry.viewer}|${entry.handCards}|${entry.logLines}`);
  }

  // El JSON completo no cabe en un aviso; se deja escrito para reproducir.
  try {
    mkdirSync('evidence/ux-combat', { recursive: true });
    writeFileSync('evidence/ux-combat/windows.json', `${JSON.stringify({ sha: sha(), lines, rows: ROWS }, null, 2)}\n`);
  } catch {
    // Sin directorio escribible la medición sigue valiendo: el aviso va igual.
  }

  // Fuera de asiento = la proyección no es la del asiento que decide, medido por
  // el visor y no por el nombre de la fixture.
  const offSeat = group('authority').filter((entry) => Number(entry.viewer) !== Number(entry.decider));
  notice('evidence', {
    sha: sha(),
    rows: ROWS.length,
    lines,
    totals: {
      offSeatControls: offSeat.filter((entry) => Number(entry.controlsOffered) > 0).length,
      offSeatAdvanced: offSeat.filter((entry) => entry.advanced === true).length,
      offSeatRejected: offSeat.filter((entry) => entry.rejected === true).length,
      perspectiveMismatch: group('authority').filter((entry) => entry.perspectiveCorrect !== true).length,
      minButton: (() => {
        const sizes = ROWS.map((entry) => n(entry.minButton)).filter((value): value is number => value !== null && value > 0);
        return sizes.length ? Math.min(...sizes) : null;
      })(),
      sub44: ROWS.filter((entry) => Array.isArray(entry.sub44) && (entry.sub44 as string[]).length > 0).length,
      maxOverflow: Math.max(0, ...ROWS.map((entry) => Number(entry.overflow) || 0))
    }
  });
});
