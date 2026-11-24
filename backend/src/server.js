import 'dotenv/config';
import app from './app.js';
import { connectDatabase } from './config/database.js';
import DocumentPage from './models/DocumentPage.js';

const PORT = Number(process.env.PORT) || 5000;

async function startServer() {
  try {
    const connected = await connectDatabase();
    if (connected) await DocumentPage.createIndexes();
    app.listen(PORT, () => {
      console.log(`Automotive API listening at http://localhost:${PORT}`);
    });
  } catch (error) {
    console.error('Server startup failed:', error.message);
    process.exit(1);
  }
}

startServer();
