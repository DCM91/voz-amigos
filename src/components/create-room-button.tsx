"use client";

import { useRouter } from "next/navigation";
import { createRoomId } from "@/lib/room-id";

export function CreateRoomButton() {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => router.push(`/sala/${createRoomId()}`)}
      className="self-start rounded-full bg-lamp px-8 py-4 text-lg font-semibold text-felt-deep hover:bg-chalk"
    >
      Crear sala
    </button>
  );
}
