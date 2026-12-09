// Turn actual campaign wire + trusted browser interactions into conservative
// per-window examples. This never synthesizes actions or infers equivalence.
// Usage: node scripts/analyze-campaign-coverage.mjs output.json campaign.json...
import { readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
const [output, ...files] = process.argv.slice(2);
if (!output || !files.length) throw Error('Expected output and at least one campaign.json');
const mappings = {
  MulliganDecision: ['MulliganDecision'],
  Priority: ['PlayLand', 'CastSpell', 'PassPriority'],
  DeclareAttackers: ['DeclareAttackers'],
  DeclareBlockers: ['DeclareBlockers'],
  TargetSelection: ['ChooseTarget'],
  TriggerTargetSelection: ['ChooseTarget'],
};
const examples = [];
for (const file of files) {
  const bytes = await readFile(file);
  const j = JSON.parse(bytes);
  if (j.status !== 'terminal' || j.terminal?.waiting?.type !== 'GameOver') throw Error(`${file}: terminal no verificado`);
  const digest = createHash('sha256').update(bytes).digest('hex');
  const requests = j.workerActions.filter(x => x.kind === 'request' && x.op === 2);
  for (const step of j.steps) {
    const allowed = mappings[step.waiting];
    if (!allowed || !step.success || !(step.after > step.before)) continue;
    const before = j.workerReplies.find(e => e.reply?.ok && e.reply.revision === step.revision && e.reply.waiting === step.waiting && e.reply.viewer === step.viewer);
    const clicks = j.clicks.filter(c => c.trusted && c.waiting === step.waiting && Number(c.revision) === step.revision && c.text !== 'Estoy listo');
    if (!before || !clicks.length) continue;
    for (const request of requests.filter(r => r.payload?.expected_revision === step.revision && r.payload?.actor === step.viewer && allowed.includes(r.payload?.action?.type))) {
      const reply = j.workerActions.find(e => e.kind === 'response' && e.workerId === request.workerId && e.id === request.id)?.reply;
      if (!reply?.ok || !(reply.revision > step.revision) || !(reply.actions_applied > step.before)) continue;
      examples.push({ kind: step.waiting, action: request.payload.action.type, actionData: request.payload.action.data ?? null,
        scenario: j.scenario.name, file, sha256: digest, step: step.step, viewer: step.viewer, revision: step.revision,
        clicks, resultRevision: reply.revision, resultWaiting: reply.waiting,
        terminalDirectlyObserved: reply.waiting === 'GameOver' && j.terminal.waiting.type === 'GameOver' });
    }
  }
}
const groups = Object.entries(mappings).map(([kind, allowed]) => ({ kind, allowed, count: examples.filter(e => e.kind === kind).length,
  actions: [...new Set(examples.filter(e => e.kind === kind).map(e => e.action))], examples: examples.filter(e => e.kind === kind) }));
await writeFile(output, JSON.stringify({ definition: 'An example requires a settled UI step, a trusted click and an accepted action with the same actor and revision as a preceding observed engine reply. This establishes a single accessible interaction, not all options, semantic equivalence, or a complete rules outcome. Grouping is by exact WaitingFor and observed action type, never by similar labels.', files, groups }, null, 2));
console.log(groups.map(g => `${g.kind}: ${g.count} (${g.actions.join(', ')})`).join('\n'));
