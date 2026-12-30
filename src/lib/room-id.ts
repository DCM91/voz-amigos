/**
 * El id de una sala con contraseña termina en "-" y un código de comprobación.
 * La contraseña no viaja nunca: de ella sale el canal secreto donde se encuentran los
 * participantes, así que tener solo el link no basta para llegar a la llamada.
 */
const ROOM_ID = /^[0-9a-f]{32}(-[0-9a-f]{4})?$/;
const ITERATIONS = 600_000; // lento a propósito, para que probar contraseñas cueste
const CHECK_BYTES = 2; // basta para avisar de una errata y revela muy poco

export const MIN_PASSWORD = 6;

export const isRoomId = (id: string) => ROOM_ID.test(id);
export const hasPassword = (roomId: string) => roomId.includes("-");

const toHex = (bytes: Uint8Array) =>
  Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

// Los teclados del móvil añaden espacios y escriben las tildes de otra forma.
const normalize = (password: string) => password.trim().normalize("NFKC");

async function derive(base: string, password: string) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(normalize(password)),
    "PBKDF2",
    false,
    ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: encoder.encode(base), iterations: ITERATIONS },
    key,
    256,
  );
  const bytes = new Uint8Array(bits);
  return {
    check: toHex(bytes.subarray(0, CHECK_BYTES)),
    channel: toHex(bytes.subarray(CHECK_BYTES)),
  };
}

/** Contraseñas ya usadas en esta pestaña. Solo en memoria: al recargar se vuelve a pedir. */
const known = new Map<string, string>();
export const knownPassword = (roomId: string) => known.get(roomId) ?? "";

export async function createRoomId(password = "") {
  const base = toHex(crypto.getRandomValues(new Uint8Array(16)));
  if (!normalize(password)) return base;
  const { check } = await derive(base, password);
  const roomId = `${base}-${check}`;
  known.set(roomId, password);
  return roomId;
}

/** Canal donde se encuentran los participantes, o null si la contraseña no es correcta. */
export async function openRoom(roomId: string, password: string) {
  const [base, expected] = roomId.split("-");
  if (!expected) return base;
  const { check, channel } = await derive(base, password);
  if (check !== expected) return null;
  known.set(roomId, password);
  return channel;
}
