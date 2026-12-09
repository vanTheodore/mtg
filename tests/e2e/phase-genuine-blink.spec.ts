import { expect, test } from '@playwright/test';
import { readFileSync } from 'node:fs';

// A real seeded Phase game generated this state before Blink; it was never
// patched into a constructed zone or decision. Both decks/hands are synthetic.
const fixture = JSON.parse(readFileSync('tests/e2e/fixtures/genuine-blink-001873.json', 'utf8'));
const origin = JSON.parse(readFileSync('tests/e2e/fixtures/genuine-blink-001873-provenance.json', 'utf8'));

test('un blink genuino cambia de encarnación y rechaza ofertas anteriores', async ({page}) => {
  await page.goto('/ux?e2e-scenario=genuine-blink');
  const result = await page.evaluate(async ({fixture, origin}) => {
    const path = '/src/lib/engine/client.ts';
    const {EngineClient} = await import(/* @vite-ignore */ path);
    const client = new EngineClient();
    try {
      let s: any = await client.e2eScenario(fixture);
      if (!s.ok) throw Error(JSON.stringify(s));
      const target = origin.creatureId;
      const initial = s.state.objects[String(target)];
      const oldOffer = s.derived.pass_submission;
      const oldActor = s.viewer;
      const cast = (Object.values(s.legal.by_object).flat() as any[]).find(a =>
        a.type === 'CastSpell' && s.state.objects[String(a.data.object_id)]?.name === 'Momentary Blink');
      if (!cast || !oldOffer) throw Error('Phase did not offer the expected cast and pass');
      s = await client.action(s.viewer, cast, s.revision);
      if (!s.ok) throw Error('Cast rejected: '+JSON.stringify(s));
      let passes = 0;
      for (; passes < 12 && s.state.objects[String(target)]?.incarnation === initial.incarnation; passes++) {
        const pass = s.legal.actions.find((a:any) => a.type === 'PassPriority');
        if (!pass || !s.derived.pass_submission) throw Error('No bound pass offer');
        s = await client.action(s.viewer, pass, s.revision, s.derived.pass_submission);
        if (!s.ok) throw Error('Pass rejected: '+JSON.stringify(s));
      }
      const after = s.state.objects[String(target)];
      const revision = s.revision;
      const stale = await client.action(oldActor, {type:'PassPriority'}, revision, oldOffer);
      const checked: any = await client.view(s.viewer);
      return {before:{id:initial.id,incarnation:initial.incarnation,zone:initial.zone},
        after:{id:after?.id,incarnation:after?.incarnation,zone:after?.zone},passes,staleOk:stale.ok,
        revision,checkedRevision:checked.revision,checkedIncarnation:checked.state.objects[String(target)]?.incarnation};
    } finally {client.terminate();}
  }, {fixture, origin});
  expect(result.before).toEqual({id:origin.creatureId,incarnation:origin.incarnationBefore,zone:'Battlefield'});
  expect(result.after).toEqual({id:origin.creatureId,incarnation:origin.incarnationAfter,zone:'Battlefield'});
  expect(result.passes).toBeGreaterThan(0);
  expect(result.staleOk).toBe(false);
  expect(result.checkedRevision).toBe(result.revision);
  expect(result.checkedIncarnation).toBe(origin.incarnationAfter);
});
