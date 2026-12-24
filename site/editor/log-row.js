/* One Activity row from a panel that editor.js mounts, so it has no page frame to call. Same rules and same stored text as frame.log:
   src/activity.mjs builds the list, the editor app's own browser store keeps it, and 'syok:activity' tells an open page. No network. */
import { ACTIVITY_KEY, parseLog, addEntry, serializeLog } from './src/activity.mjs';

let queue = Promise.resolve();   /* one write at a time, so rows written close together are all kept */
export function logRow(app, entry) {
  queue = queue.then(async () => {
    const rows = addEntry(parseLog(await app.keepGet(ACTIVITY_KEY)), entry);
    if (await app.keepPut(ACTIVITY_KEY, serializeLog(rows))) document.dispatchEvent(new CustomEvent('syok:activity'));
  }).catch(() => { /* a log row is never worth breaking the job it records */ });
  return queue;
}
