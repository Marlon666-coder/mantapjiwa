// Boots the Vite dev server, fetches the entry and transforms main.tsx to ensure
// dev mode compiles, then exits. Used as a non-interactive sanity check.
import { createServer } from 'vite';

const server = await createServer({ server: { port: 5190, host: '127.0.0.1' } });
await server.listen();
try {
  const mod = await server.transformRequest('/src/main.tsx');
  if (!mod || !mod.code) throw new Error('main.tsx did not transform');
  console.log('dev transform OK, main.tsx code length', mod.code.length);
  const html = await server.transformIndexHtml('/', '<!doctype html><div id="root"></div>');
  if (!html.includes('root')) throw new Error('index html transform failed');
  console.log('dev index transform OK');
  console.log('DEV CHECK PASS');
} catch (e) {
  console.error('DEV CHECK FAIL', e);
  process.exitCode = 1;
} finally {
  await server.close();
  setTimeout(() => process.exit(process.exitCode ?? 0), 100);
}
