import 'dotenv/config';
import { createApp } from './app.js';

const PORT = Number(process.env.PORT || 3456);
const { app } = createApp();

app.listen(PORT, () => {
  console.log(`YUKI Companion OS online at http://localhost:${PORT}`);
});
