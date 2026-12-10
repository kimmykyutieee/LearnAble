// Security helpers for LearnAble: password hashing, AES encryption, input validation.
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { pbkdf2 } from '@noble/hashes/pbkdf2';
import { sha256 } from '@noble/hashes/sha256';
import { hmac } from '@noble/hashes/hmac';
import aesjs from 'aes-js';

export const PBKDF2_ITERATIONS = 10000;
const KEY_NAME = 'learnable_master_key_v1';

const u8 = (s) => Uint8Array.from(aesjs.utils.utf8.toBytes(String(s)));
const toHex = (b) => aesjs.utils.hex.fromBytes(b);
const fromHex = (h) => Uint8Array.from(aesjs.utils.hex.toBytes(h));
const tick = () => new Promise((r) => setTimeout(r, 0));

function concat(...arrs) {
  const out = new Uint8Array(arrs.reduce((n, a) => n + a.length, 0));
  let o = 0;
  for (const a of arrs) { out.set(a, o); o += a.length; }
  return out;
}

function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

export const sha256Hex = (text) => toHex(sha256(u8(text)));

// ---------- Feature 1: salted password hashing (PBKDF2-HMAC-SHA256) ----------
export async function hashPassword(password) {
  await tick(); // let the UI repaint before the CPU-heavy work
  const salt = Crypto.getRandomBytes(16); // unique random salt per user
  const dk = pbkdf2(sha256, u8(password), salt, { c: PBKDF2_ITERATIONS, dkLen: 32 });
  return `pbkdf2-sha256$${PBKDF2_ITERATIONS}$${toHex(salt)}$${toHex(dk)}`;
}

export async function verifyPassword(password, stored) {
  await tick();
  try {
    const [algo, iter, saltHex, hashHex] = String(stored).split('$');
    if (algo !== 'pbkdf2-sha256') return false;
    const dk = pbkdf2(sha256, u8(password), fromHex(saltHex), { c: parseInt(iter, 10), dkLen: 32 });
    return safeEqual(toHex(dk), hashHex);
  } catch (e) {
    return false;
  }
}

// ---------- Feature 2: password rules ----------
export function passwordChecks(password, username = '') {
  const pw = String(password || '');
  const u = String(username || '').toLowerCase();
  return [
    { label: 'At least 8 characters', ok: pw.length >= 8 },
    { label: 'An uppercase letter (A-Z)', ok: /[A-Z]/.test(pw) },
    { label: 'A lowercase letter (a-z)', ok: /[a-z]/.test(pw) },
    { label: 'A number (0-9)', ok: /[0-9]/.test(pw) },
    { label: 'A symbol (e.g. ! @ # $)', ok: /[^A-Za-z0-9\s]/.test(pw) },
    { label: 'No spaces, and not your username', ok: !/\s/.test(pw) && !(u.length >= 3 && pw.toLowerCase().includes(u)) },
  ];
}

export function validatePassword(password, username = '') {
  const failed = passwordChecks(password, username).filter((c) => !c.ok);
  return failed.length ? { ok: false, error: 'Password needs: ' + failed.map((c) => c.label.charAt(0).toLowerCase() + c.label.slice(1)).join('; ') + '.' } : { ok: true };
}

// ---------- Feature 8: input validation / SQL injection ----------
export function sanitizeText(value, max = 100) {
  return String(value == null ? '' : value).replace(/[\u0000-\u001F\u007F]/g, '').trim().slice(0, max);
}

// Used only on usernames (passwords may legitimately contain quotes or semicolons).
export function looksLikeInjection(value) {
  return /(--|;|\/\*|\*\/|'|"|\bunion\b|\bselect\b|\bdrop\b|\binsert\b|\bdelete\b|\bupdate\b|\bor\b\s+\S+\s*=)/i.test(String(value || ''));
}

export function validateUsername(username) {
  return /^[A-Za-z0-9_]{4,20}$/.test(username || '')
    ? { ok: true }
    : { ok: false, error: 'Username must be 4-20 letters, numbers or underscores.' };
}

export function validateFullName(name) {
  return /^[A-Za-zÑñÁÉÍÓÚáéíóú][A-Za-zÑñÁÉÍÓÚáéíóú .'-]{1,59}$/.test(name || '')
    ? { ok: true }
    : { ok: false, error: 'Full name must be 2-60 letters (spaces, . - \' allowed).' };
}

// ---------- Feature 6: AES-256-CBC + HMAC-SHA256 (encrypt-then-MAC) ----------
let cachedKeys = null;

async function getKeys() {
  if (cachedKeys) return cachedKeys;
  let hexKey = await SecureStore.getItemAsync(KEY_NAME);
  if (!hexKey) {
    hexKey = toHex(Crypto.getRandomBytes(32));
    await SecureStore.setItemAsync(KEY_NAME, hexKey); // key lives in the device keystore, not in the database
  }
  const master = fromHex(hexKey);
  cachedKeys = { enc: sha256(concat(master, u8('enc'))), mac: sha256(concat(master, u8('mac'))) };
  return cachedKeys;
}

export async function encryptText(plain) {
  const { enc, mac } = await getKeys();
  const iv = Crypto.getRandomBytes(16);
  const padded = aesjs.padding.pkcs7.pad(u8(plain));
  const ct = Uint8Array.from(new aesjs.ModeOfOperation.cbc(enc, iv).encrypt(padded));
  const tag = hmac(sha256, mac, concat(iv, ct));
  return `aes256cbc$${toHex(iv)}$${toHex(ct)}$${toHex(tag)}`;
}

export async function decryptText(payload) {
  const { enc, mac } = await getKeys();
  const [algo, ivHex, ctHex, tagHex] = String(payload).split('$');
  if (algo !== 'aes256cbc') throw new Error('Unknown format');
  const iv = fromHex(ivHex);
  const ct = fromHex(ctHex);
  if (!safeEqual(toHex(hmac(sha256, mac, concat(iv, ct))), tagHex)) throw new Error('Data was modified or the key is wrong');
  const padded = Uint8Array.from(new aesjs.ModeOfOperation.cbc(enc, iv).decrypt(ct));
  return aesjs.utils.utf8.fromBytes(aesjs.padding.pkcs7.strip(padded));
}
