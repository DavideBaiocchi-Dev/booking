/**
 * Prodotti dello shop: elenco pubblico (sito) e gestione dal pannello.
 */
const mongoose = require('mongoose');
const crypto = require('crypto');
const { Product } = require('../models');
const { badRequest, notFound } = require('../utils/errors');

const str = (v, max) => String(v ?? '').trim().slice(0, max);
const isUrlOrPath = (v) => v === '' || /^\/[\w\-./]+$/.test(v) || /^https:\/\/[^\s"'<>]+$/.test(v);

function serializeProduct(p) {
  return {
    id: String(p._id),
    code: p.code || '',
    name: p.name,
    brand: p.brand || '',
    category: p.category || '',
    price: p.priceCents / 100,
    description: p.description || '',
    ingredients: p.ingredients || '',
    size: p.size || '',
    variants: [...(p.variants || [])],
    photo: p.photo || '',
    available: p.available !== false,
    recommended: Boolean(p.recommended),
    sortOrder: p.sortOrder || 0,
  };
}

function parseProductInput(body = {}, { partial = false } = {}) {
  const data = {};
  if (body.name !== undefined || !partial) {
    data.name = str(body.name, 120);
    if (!data.name) throw badRequest('Scrivi il nome del prodotto');
  }
  for (const [key, max] of [['brand', 60], ['category', 60], ['size', 40], ['description', 3000], ['ingredients', 3000]]) {
    if (body[key] !== undefined) data[key] = str(body[key], max);
  }
  if (body.price !== undefined || !partial) {
    const p = Number(String(body.price ?? '').replace(',', '.'));
    if (!Number.isFinite(p) || p < 0 || p > 100000) throw badRequest('Prezzo non valido');
    data.priceCents = Math.round(p * 100);
  }
  if (body.variants !== undefined) {
    const list = Array.isArray(body.variants) ? body.variants : String(body.variants || '').split(/[\n,]/);
    data.variants = list.map((v) => str(v, 60)).filter(Boolean).slice(0, 30);
  }
  if (body.photo !== undefined) {
    const photo = str(body.photo, 500);
    if (!isUrlOrPath(photo)) throw badRequest('Foto non valida');
    data.photo = photo;
  }
  if (body.available !== undefined) data.available = Boolean(body.available);
  if (body.recommended !== undefined) data.recommended = Boolean(body.recommended);
  if (body.sortOrder !== undefined) data.sortOrder = Number(body.sortOrder) || 0;
  return data;
}

function listProducts(businessId) {
  return Product.find({ businessId }).sort({ sortOrder: 1, brand: 1, name: 1 });
}

async function findProduct(businessId, id) {
  if (!mongoose.isValidObjectId(id)) throw notFound('Prodotto non trovato');
  const product = await Product.findOne({ _id: id, businessId });
  if (!product) throw notFound('Prodotto non trovato');
  return product;
}

async function createProduct(businessId, body) {
  const data = parseProductInput(body);
  const last = await Product.findOne({ businessId }).sort({ sortOrder: -1 }).lean();
  return Product.create({
    businessId,
    code: `n${crypto.randomBytes(3).toString('hex')}`,
    sortOrder: last ? (last.sortOrder || 0) + 1 : 0,
    ...data,
  });
}

async function updateProduct(businessId, id, body) {
  const product = await findProduct(businessId, id);
  Object.assign(product, parseProductInput(body, { partial: true }));
  await product.save();
  return product;
}

async function deleteProduct(businessId, id) {
  const product = await findProduct(businessId, id);
  await product.deleteOne();
}

/**
 * Carica i prodotti dal file del negozio (shops/<slug>.json). Per non
 * cancellare le modifiche del titolare, aggiunge solo i prodotti con un
 * codice che non c'è ancora.
 */
async function importProducts(businessId, list = []) {
  const existing = new Set((await Product.find({ businessId }, { code: 1 }).lean()).map((p) => p.code));
  let added = 0;
  for (const [i, raw] of list.entries()) {
    if (!raw || !raw.code || existing.has(raw.code)) continue;
    await Product.create({ businessId, code: str(raw.code, 40), sortOrder: i, ...parseProductInput(raw) });
    added += 1;
  }
  return added;
}

/**
 * Prodotti da proporre dopo una prenotazione: abbinamenti del negozio
 * (shop.pairings: nome del servizio o categoria → codici prodotto), solo se disponibili.
 */
async function suggestionsFor(business, serviceId, max = 3) {
  const pairings = (business.shop && business.shop.pairings) || {};
  if (!serviceId || !Object.keys(pairings).length) return [];
  const { Service } = require('../models');
  const service = await Service.findOne({ _id: serviceId, businessId: business.slug }).lean();
  if (!service) return [];
  const norm = (v) => String(v || '').trim().toLowerCase();
  const find = (name) => Object.entries(pairings).find(([k]) => norm(k) === norm(name));
  const entry = find(service.name) || find(service.category);
  if (!entry) return [];
  const codes = entry[1].slice(0, 6);
  const list = await Product.find({ businessId: business.slug, code: { $in: codes }, available: true });
  return list.sort((a, b) => codes.indexOf(a.code) - codes.indexOf(b.code)).slice(0, max);
}

module.exports = {
  suggestionsFor,
  serializeProduct, parseProductInput, listProducts, findProduct, createProduct, updateProduct, deleteProduct, importProducts,
};
