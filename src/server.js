import 'dotenv/config';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3456);
const { app } = createApp();

const server = app.listen(PORT, () => {
  console.log(`YUKI Companion OS online at http://localhost:${PORT}`);
});

// Allow long local Edge + FFmpeg Auto-Pilot renders while bounding header waits
server.requestTimeout = 10 * 60 * 1000;
server.headersTimeout = 60_000;
