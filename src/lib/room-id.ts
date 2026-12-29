/** 128 bits aleatorios: quien no tenga el link no puede adivinar la sala. */
export function createRoomId() {
  return crypto.randomUUID().replaceAll("-", "");
}

export function isRoomId(value: string) {
  return /^[0-9a-f]{32}$/.test(value);
}
