// Import only from a compile-time fixture branch. No private or live data.
import { emptyQueue, schedulePreview, type Profile, type QueueState, type QueueTask, type TaskKind } from './workspace.ts';

// Same seven independent illustrative jobs as docs/desktop/preview/chat.js.
const examples: readonly (readonly [string, string, string, TaskKind])[] = [
  ['demo-front', 'Frontend', 'Review layout', 'browser'],
  ['demo-back', 'Backend', 'Run tests', 'build'],
  ['demo-research', 'Research', 'Compare sources', 'cloud'],
  ['demo-browser', 'Browser', 'Inspect checkout', 'browser'],
  ['demo-review', 'Reviewer', 'Read patch', 'local'],
  ['demo-doc', 'Documentation', 'Update guide', 'local'],
  ['demo-a11y', 'Accessibility', 'Audit labels', 'cloud'],
];

export function createDemoQueue(profile: Profile = 'balanced'): QueueState {
  const state = emptyQueue(profile);
  const tasks = examples.map(([id, label, stage, kind]): QueueTask =>
    ({ id, label, stage, kind, status: 'queued', waitReason: null }));
  return { ...state, tasks: schedulePreview(tasks, state.limits) };
}
