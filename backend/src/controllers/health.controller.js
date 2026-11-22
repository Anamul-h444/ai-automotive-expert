import mongoose from 'mongoose';

export function getHealth(_req, res) {
  res.status(200).json({
    success: true,
    message: 'AI Automotive Expert API is running.',
    data: {
      server: 'online',
      database: mongoose.connection.readyState === 1 ? 'connected' : 'not-connected',
      timestamp: new Date().toISOString(),
    },
  });
}
