import express from 'express';
import cors from 'cors';
import healthRoutes from './routes/health.routes.js';
import vehicleRoutes from './routes/vehicle.routes.js';
import documentRoutes from './routes/document.routes.js';
import { requireDatabase } from './middleware/requireDatabase.js';

const app = express();

app.use(cors({ origin: process.env.FRONTEND_URL || 'http://localhost:3000' }));
app.use(express.json({ limit: '2mb' }));

app.get('/', (_req, res) => {
  res.json({ success: true, message: 'Welcome to AI Automotive Expert API.' });
});
app.use('/api/health', healthRoutes);
app.use('/api/vehicles', requireDatabase, vehicleRoutes);
app.use('/api/documents', requireDatabase, documentRoutes);

app.use((req, res) => {
  res.status(404).json({ success: false, message: `Route not found: ${req.method} ${req.originalUrl}` });
});

app.use((error, _req, res, _next) => {
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ success: false, message: 'সঠিক JSON পাঠান।' });
  }
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ success: false, message: 'অনুরোধের তথ্য অনেক বড়।' });
  }
  if (error.name === 'MulterError') {
    const status = error.code === 'LIMIT_FILE_SIZE' ? 413 : 400;
    const message = error.code === 'LIMIT_FILE_SIZE'
      ? 'PDF ফাইলের সর্বোচ্চ আকার 50 MB।'
      : 'Upload form-এর field বা file সঠিক নয়।';
    return res.status(status).json({ success: false, message });
  }
  if (error.statusCode >= 400 && error.statusCode < 500) {
    return res.status(error.statusCode).json({ success: false, message: error.message });
  }
  if (error.name === 'ValidationError' || error.name === 'CastError' || error.name === 'StrictModeError') {
    return res.status(400).json({ success: false, message: error.message });
  }
  console.error('API request failed:', error.message);
  return res.status(500).json({ success: false, message: 'সার্ভারে সমস্যা হয়েছে।' });
});

export default app;
