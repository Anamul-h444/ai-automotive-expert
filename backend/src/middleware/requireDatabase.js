import mongoose from 'mongoose';

export function requireDatabase(_req, res, next) {
  if (mongoose.connection.readyState !== 1) {
    return res.status(503).json({
      success: false,
      message: 'ডেটাবেস এখন সংযুক্ত নয়। MONGODB_URI যাচাই করে আবার চেষ্টা করুন।',
    });
  }
  next();
}
