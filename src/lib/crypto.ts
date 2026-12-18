import type { MessagePlaintextPayload, PublicKeyJwk } from './types';

export interface IdentityKeyBundle {
  publicKey: CryptoKey;
  privateKey: CryptoKey;
  publicKeyJwk: PublicKeyJwk;
  privateKeyJwk: JsonWebKey;
  fingerprint: string;
}

const LOCAL_KEY_PREFIX = 'cipherline_e2ee_keys_v1_';

function bytesToBase64(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(b64: string): Uint8Array {
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function sanitizePublicJwk(jwk: JsonWebKey): PublicKeyJwk {
  return {
    kty: 'EC',
    crv: 'P-256',
    x: String(jwk.x || ''),
    y: String(jwk.y || ''),
  };
}

export async function computeKeyFingerprint(jwk: PublicKeyJwk): Promise<string> {
  const canonical = `${jwk.kty}:${jwk.crv}:${jwk.x}:${jwk.y}`;
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(canonical));
  const arr = new Uint8Array(digest);
  const hex = Array.from(arr.slice(0, 12))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
    .toUpperCase();
  return hex.match(/.{1,4}/g)?.join('-') ?? hex;
}

export async function computeSafetyNumber(jwks: PublicKeyJwk[]): Promise<string[]> {
  const sorted = [...jwks]
    .map((k) => `${k.x}:${k.y}`)
    .sort()
    .join('|');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(sorted));
  const bytes = new Uint8Array(digest);
  const blocks: string[] = [];
  for (let i = 0; i < 24; i += 2) {
    const num = ((bytes[i] << 8) | bytes[i + 1]) % 100000;
    blocks.push(num.toString().padStart(5, '0'));
  }
  return blocks;
}

export async function generateIdentityKeyPair(): Promise<IdentityKeyBundle> {
  const keyPair = await crypto.subtle.generateKey(
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits'],
  );
  const rawPub = await crypto.subtle.exportKey('jwk', keyPair.publicKey);
  const privateKeyJwk = await crypto.subtle.exportKey('jwk', keyPair.privateKey);
  const publicKeyJwk = sanitizePublicJwk(rawPub);
  const fingerprint = await computeKeyFingerprint(publicKeyJwk);
  return {
    publicKey: keyPair.publicKey,
    privateKey: keyPair.privateKey,
    publicKeyJwk,
    privateKeyJwk,
    fingerprint,
  };
}

export async function importIdentityFromJwks(
  publicJwk: PublicKeyJwk,
  privateJwk: JsonWebKey,
): Promise<IdentityKeyBundle> {
  const cleanPub = sanitizePublicJwk(publicJwk);
  const publicKey = await crypto.subtle.importKey(
    'jwk',
    cleanPub,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    [],
  );
  const privateKey = await crypto.subtle.importKey(
    'jwk',
    privateJwk,
    { name: 'ECDH', namedCurve: 'P-256' },
    true,
    ['deriveKey', 'deriveBits'],
  );
  const fingerprint = await computeKeyFingerprint(cleanPub);
  return {
    publicKey,
    privateKey,
    publicKeyJwk: cleanPub,
    privateKeyJwk: privateJwk,
    fingerprint,
  };
}

export function saveLocalIdentityKeys(uid: string, bundle: IdentityKeyBundle): void {
  try {
    localStorage.setItem(
      `${LOCAL_KEY_PREFIX}${uid}`,
      JSON.stringify({
        publicKeyJwk: bundle.publicKeyJwk,
        privateKeyJwk: bundle.privateKeyJwk,
      }),
    );
  } catch {
    // Ignore storage quota errors
  }
}

export async function loadLocalIdentityKeys(uid: string): Promise<IdentityKeyBundle | null> {
  try {
    const raw = localStorage.getItem(`${LOCAL_KEY_PREFIX}${uid}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as {
      publicKeyJwk: PublicKeyJwk;
      privateKeyJwk: JsonWebKey;
    };
    if (!parsed?.publicKeyJwk?.x || !parsed?.privateKeyJwk?.d) return null;
    return await importIdentityFromJwks(parsed.publicKeyJwk, parsed.privateKeyJwk);
  } catch {
    return null;
  }
}

async function deriveKeyWrappingSecret(passphrase: string, salt: Uint8Array): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase),
    'PBKDF2',
    false,
    ['deriveKey'],
  );
  return await crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt: toArrayBuffer(salt),
      iterations: 120000,
      hash: 'SHA-256',
    },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function wrapPrivateKeyForVault(
  bundle: IdentityKeyBundle,
  passphrase: string,
): Promise<{ wrappedPrivateKey: string; keySalt: string; keyIv: string }> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const aesKey = await deriveKeyWrappingSecret(passphrase, salt);
  const plaintext = new TextEncoder().encode(
    JSON.stringify({
      publicKeyJwk: bundle.publicKeyJwk,
      privateKeyJwk: bundle.privateKeyJwk,
    }),
  );
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    plaintext,
  );
  return {
    wrappedPrivateKey: bytesToBase64(new Uint8Array(encrypted)),
    keySalt: bytesToBase64(salt),
    keyIv: bytesToBase64(iv),
  };
}

export async function unwrapPrivateKeyFromVault(
  wrappedPrivateKey: string,
  keySalt: string,
  keyIv: string,
  passphrase: string,
): Promise<IdentityKeyBundle> {
  const salt = base64ToBytes(keySalt);
  const iv = base64ToBytes(keyIv);
  const ciphertext = base64ToBytes(wrappedPrivateKey);
  const aesKey = await deriveKeyWrappingSecret(passphrase, salt);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    aesKey,
    toArrayBuffer(ciphertext),
  );
  const parsed = JSON.parse(new TextDecoder().decode(decrypted)) as {
    publicKeyJwk: PublicKeyJwk;
    privateKeyJwk: JsonWebKey;
  };
  return await importIdentityFromJwks(parsed.publicKeyJwk, parsed.privateKeyJwk);
}

export async function generateRoomKey(): Promise<CryptoKey> {
  return await crypto.subtle.generateKey({ name: 'AES-GCM', length: 256 }, true, [
    'encrypt',
    'decrypt',
  ]);
}

async function deriveSharedAesKey(
  myPrivateKey: CryptoKey,
  peerPublicJwk: PublicKeyJwk,
): Promise<CryptoKey> {
  const peerPub = await crypto.subtle.importKey(
    'jwk',
    sanitizePublicJwk(peerPublicJwk),
    { name: 'ECDH', namedCurve: 'P-256' },
    false,
    [],
  );
  return await crypto.subtle.deriveKey(
    { name: 'ECDH', public: peerPub },
    myPrivateKey,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

export async function wrapRoomKeyForMember(
  roomKey: CryptoKey,
  myPrivateKey: CryptoKey,
  memberPublicJwk: PublicKeyJwk,
): Promise<{ wrappedRoomKey: string; wrapIv: string }> {
  const sharedAes = await deriveSharedAesKey(myPrivateKey, memberPublicJwk);
  const rawRoomKey = await crypto.subtle.exportKey('raw', roomKey);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sharedAes,
    rawRoomKey,
  );
  return {
    wrappedRoomKey: bytesToBase64(new Uint8Array(encrypted)),
    wrapIv: bytesToBase64(iv),
  };
}

export async function unwrapRoomKey(
  wrappedRoomKey: string,
  wrapIv: string,
  myPrivateKey: CryptoKey,
  wrappedByPubKeyJwk: PublicKeyJwk,
): Promise<CryptoKey> {
  const sharedAes = await deriveSharedAesKey(myPrivateKey, wrappedByPubKeyJwk);
  const iv = base64ToBytes(wrapIv);
  const ciphertext = base64ToBytes(wrappedRoomKey);
  const rawRoomKey = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    sharedAes,
    toArrayBuffer(ciphertext),
  );
  return await crypto.subtle.importKey('raw', rawRoomKey, { name: 'AES-GCM' }, true, [
    'encrypt',
    'decrypt',
  ]);
}

export async function encryptTextString(
  roomKey: CryptoKey,
  text: string,
): Promise<{ ciphertext: string; iv: string }> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(text);
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    roomKey,
    encoded,
  );
  return {
    ciphertext: bytesToBase64(new Uint8Array(encrypted)),
    iv: bytesToBase64(iv),
  };
}

export async function decryptTextString(
  roomKey: CryptoKey,
  ciphertext: string,
  ivB64: string,
): Promise<string> {
  const iv = base64ToBytes(ivB64);
  const bytes = base64ToBytes(ciphertext);
  const decrypted = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: toArrayBuffer(iv) },
    roomKey,
    toArrayBuffer(bytes),
  );
  return new TextDecoder().decode(decrypted);
}

export async function encryptMessagePayload(
  roomKey: CryptoKey,
  payload: MessagePlaintextPayload,
): Promise<{ ciphertext: string; iv: string }> {
  return await encryptTextString(roomKey, JSON.stringify(payload));
}

export async function decryptMessagePayload(
  roomKey: CryptoKey,
  ciphertext: string,
  ivB64: string,
): Promise<MessagePlaintextPayload> {
  const json = await decryptTextString(roomKey, ciphertext, ivB64);
  return JSON.parse(json) as MessagePlaintextPayload;
}
