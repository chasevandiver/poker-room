import assert from 'assert';
// Open tables are listed for anyone; invite-only rooms never are.
import { createTourney, join, openTables, start, addBots } from '../lib/tournament';
(async () => {
  const priv = await createTourney('Private', 'Ann', 15);
  assert((await openTables()).length === 0);
  const pub = await createTourney('Public', 'Bob', 10, undefined, undefined, true);
  let l = await openTables();
  assert(l.length === 1 && l[0].code === pub.code && l[0].host === 'Bob' && l[0].players === 1 && l[0].minutes === 10);
  await join(pub.code, 'Cy');
  assert((await openTables())[0].players === 2);
  await join(priv.code, 'Di'); // private still joinable by code
  await start(pub.code, pub.pid, pub.token);
  assert((await openTables()).length === 0);
  console.log('open tables ok');
})();
