import express from 'express';
import fs from 'fs';
import path from 'path';
import { createSyncRouter, getLanAddresses } from './sync-api';

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const distDir = path.resolve(process.cwd(), 'dist');

app.use('/api/sync', createSyncRouter());

if (fs.existsSync(distDir)) {
  app.use(express.static(distDir));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distDir, 'index.html'));
  });
}

app.listen(PORT, '0.0.0.0', () => {
  const ips = getLanAddresses();
  console.log(`\nScaner materiale — Server sincronizare LAN pornit pe portul ${PORT}`);
  console.log(`Local: http://localhost:${PORT}`);
  for (const ip of ips) {
    console.log(`LAN:   http://${ip}:${PORT}`);
  }
  console.log('');
});
