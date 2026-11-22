import mongoose from 'mongoose';
import Vehicle from '../models/Vehicle.js';

const fields = ['name', 'manufacturer', 'model', 'variant', 'year', 'description'];
const requiredFields = ['name', 'manufacturer', 'model', 'year'];

function parseVehicle(body, { partial = false } = {}) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'অনুরোধের তথ্য সঠিক JSON object হতে হবে।' };
  }

  const unknown = Object.keys(body).filter((key) => !fields.includes(key));
  if (unknown.length) return { error: `অজানা field: ${unknown.join(', ')}` };

  if (!partial) {
    const missing = requiredFields.filter((key) => body[key] === undefined || body[key] === null || body[key] === '');
    if (missing.length) return { error: `আবশ্যক তথ্য দিন: ${missing.join(', ')}` };
  }

  const data = {};
  for (const key of fields) {
    if (body[key] === undefined) continue;
    if (['name', 'manufacturer', 'model', 'variant', 'description'].includes(key)) {
      if (typeof body[key] !== 'string') return { error: `${key} অবশ্যই text হতে হবে।` };
      data[key] = body[key].trim();
      if (requiredFields.includes(key) && !data[key]) return { error: `${key} খালি রাখা যাবে না।` };
    } else {
      const year = typeof body.year === 'number' ? body.year : Number(body.year);
      if (!Number.isInteger(year) || year < 1886 || year > new Date().getFullYear() + 1) {
        return { error: 'year অবশ্যই 1886 থেকে আগামী বছর পর্যন্ত পূর্ণসংখ্যা হতে হবে.' };
      }
      data.year = year;
    }
  }
  return { data };
}

function validId(id) {
  return mongoose.isValidObjectId(id);
}

export async function listVehicles(_req, res, next) {
  try {
    const vehicles = await Vehicle.find().sort({ createdAt: -1 }).lean();
    res.json({ success: true, data: vehicles });
  } catch (error) { next(error); }
}

export async function getVehicle(req, res, next) {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, message: 'গাড়ির ID সঠিক নয়।' });
  try {
    const vehicle = await Vehicle.findById(req.params.id).lean();
    if (!vehicle) return res.status(404).json({ success: false, message: 'গাড়িটি পাওয়া যায়নি।' });
    res.json({ success: true, data: vehicle });
  } catch (error) { next(error); }
}

export async function createVehicle(req, res, next) {
  const { data, error } = parseVehicle(req.body);
  if (error) return res.status(400).json({ success: false, message: error });
  try {
    const vehicle = await Vehicle.create(data);
    res.status(201).json({ success: true, message: 'গাড়ি যোগ করা হয়েছে।', data: vehicle });
  } catch (err) { next(err); }
}

export async function updateVehicle(req, res, next) {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, message: 'গাড়ির ID সঠিক নয়।' });
  const { data, error } = parseVehicle(req.body, { partial: true });
  if (error) return res.status(400).json({ success: false, message: error });
  if (!Object.keys(data).length) return res.status(400).json({ success: false, message: 'আপডেট করার তথ্য দিন।' });
  try {
    const vehicle = await Vehicle.findByIdAndUpdate(req.params.id, data, {
      new: true, runValidators: true, context: 'query',
    });
    if (!vehicle) return res.status(404).json({ success: false, message: 'গাড়িটি পাওয়া যায়নি।' });
    res.json({ success: true, message: 'গাড়ির তথ্য আপডেট হয়েছে।', data: vehicle });
  } catch (err) { next(err); }
}

export async function deleteVehicle(req, res, next) {
  if (!validId(req.params.id)) return res.status(400).json({ success: false, message: 'গাড়ির ID সঠিক নয়।' });
  try {
    const vehicle = await Vehicle.findByIdAndDelete(req.params.id);
    if (!vehicle) return res.status(404).json({ success: false, message: 'গাড়িটি পাওয়া যায়নি।' });
    res.json({ success: true, message: 'গাড়িটি মুছে ফেলা হয়েছে।' });
  } catch (error) { next(error); }
}
