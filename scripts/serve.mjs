import { preview } from 'vite';

const server = await preview({ preview: { port: 4173, host: '0.0.0.0', strictPort: true } });
server.printUrls();
