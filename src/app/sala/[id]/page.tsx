import { notFound } from "next/navigation";
import { Suspense } from "react";
import { Room } from "@/components/room";
import { isRoomId } from "@/lib/room-id";

export default function RoomPage({ params }: PageProps<"/sala/[id]">) {
  return (
    <Suspense>
      <RoomFromLink params={params} />
    </Suspense>
  );
}

async function RoomFromLink({ params }: Pick<PageProps<"/sala/[id]">, "params">) {
  const { id } = await params;
  if (!isRoomId(id)) notFound();
  return <Room key={id} roomId={id} />;
}
