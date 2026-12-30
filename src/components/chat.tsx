"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type KeyboardEvent,
  type RefObject,
} from "react";
import { MAX_TEXT, type ChatMessage } from "@/lib/chat";
import type { RoomView, VoiceRoom } from "@/lib/voice-room";
import { ControlButton } from "./control-button";

/** Abrir y cerrar el chat, y cuántos mensajes han llegado con él cerrado. */
export function useChatPanel(messages: ChatMessage[]) {
  const [open, setOpen] = useState(false);
  const [lastSeen, setLastSeen] = useState<string>();
  const button = useRef<HTMLButtonElement>(null);
  const firstNew = messages.findIndex(({ id }) => id === lastSeen) + 1;
  const unread = open ? 0 : messages.slice(firstNew).filter(({ mine }) => !mine).length;

  function close() {
    setLastSeen(messages.at(-1)?.id);
    setOpen(false);
    button.current?.focus();
  }

  return { open, unread, button, close, toggle: () => (open ? close() : setOpen(true)) };
}

export function ChatButton(props: {
  open: boolean;
  unread: number;
  button: RefObject<HTMLButtonElement | null>;
  onClick: () => void;
}) {
  const { open, unread, button, onClick } = props;
  return (
    <>
      <ControlButton
        ref={button}
        icon="chat"
        label="Chat"
        short="Chat"
        look={open ? "pressed" : "normal"}
        onClick={onClick}
        aria-expanded={open}
        aria-controls="chat"
      >
        {unread > 0 && (
          <span className="absolute top-0.5 left-1/2 ml-1 min-w-5 rounded-full bg-lamp px-1.5 text-center text-xs leading-5 text-felt-deep tabular-nums xl:static xl:ml-0 xl:text-sm xl:leading-6">
            {unread}
            <span className="sr-only"> sin leer</span>
          </span>
        )}
      </ControlButton>
      <span role="status" className="sr-only">
        {unread > 0 && `Chat: ${unread} sin leer`}
      </span>
    </>
  );
}

const listNames = new Intl.ListFormat("es");

function deliveryNote({ mine, recipients }: ChatMessage) {
  if (!mine) return "";
  if (recipients.length === 0) return "No lo ha recibido nadie: no había nadie más en la sala.";
  const missed = recipients.filter(({ state }) => state === "missed").map(({ nick }) => nick);
  if (missed.length === 0) return "";
  return missed.length === 1
    ? `Puede que no haya llegado a ${missed[0]}. Si sigue en la sala, que recargue la página.`
    : `Puede que no haya llegado a ${listNames.format(missed)}. Si siguen en la sala, que recarguen la página.`;
}

function authorText({ mine, nick, isPrivate, recipients }: ChatMessage) {
  if (!isPrivate) return mine ? "Tú" : nick;
  return mine ? `Privado: tú a ${recipients[0]?.nick ?? "nadie"}` : `Privado: ${nick} a ti`;
}

function isWebLink(text: string) {
  return /^https?:\/\//i.test(text) && URL.canParse(text);
}

/** El texto se muestra tal cual; solo se pueden pulsar los enlaces http y https. */
function MessageText({ text }: { text: string }) {
  // La puntuación final suele ser de la frase, no del enlace.
  const parts = text.split(/(https?:\/\/[^\s<>"]*[^\s<>".,;:!?)\]}'])/i);
  return (
    <p dir="auto" className="wrap-anywhere whitespace-pre-wrap">
      {parts.map((part, index) =>
        isWebLink(part) ? (
          <a
            key={index}
            href={part}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-2"
          >
            {part}
          </a>
        ) : (
          part
        ),
      )}
    </p>
  );
}

/** Lo privado va siempre sobre fondo claro, al leer y al escribir. */
function Message({ message }: { message: ChatMessage }) {
  const note = deliveryNote(message);
  return (
    <li
      className={`max-w-[88%] rounded-xl px-3 py-2 ${message.mine ? "self-end" : "self-start"} ${
        message.isPrivate
          ? "bg-chalk text-felt-deep"
          : message.mine
            ? "bg-felt-raised"
            : "bg-felt"
      }`}
    >
      <p
        className={`text-sm font-semibold wrap-anywhere ${message.isPrivate ? "" : "text-chalk-dim"}`}
      >
        {authorText(message)}
      </p>
      <MessageText text={message.text} />
      {note && (
        <p className={`text-sm wrap-anywhere ${message.isPrivate ? "font-semibold" : "text-coral"}`}>
          {note}
        </p>
      )}
    </li>
  );
}

export function ChatPanel(props: {
  room: VoiceRoom;
  view: RoomView;
  open: boolean;
  onClose: () => void;
}) {
  const { room, view, open, onClose } = props;
  const [text, setText] = useState("");
  const [to, setTo] = useState<{ id: string; nick: string }>();
  const list = useRef<HTMLUListElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const panel = useRef<HTMLElement>(null);
  /** Si se está leyendo lo anterior, un mensaje nuevo no mueve la lista. */
  const atEnd = useRef(true);
  // Si se va, no se cambia el destino solo: lo privado podría acabar en toda la sala.
  const left = to !== undefined && !view.peers.some(({ id }) => id === to.id);

  useEffect(() => {
    if (!open) return;
    atEnd.current = true;
    // En el móvil, el teclado taparía los mensajes nada más abrir.
    const typing = matchMedia("(pointer: fine)").matches;
    (typing ? field.current : panel.current)?.focus();
  }, [open]);

  useEffect(() => {
    if (open && atEnd.current) list.current!.scrollTop = list.current!.scrollHeight;
  }, [open, view.chat]);

  function send(event?: FormEvent) {
    event?.preventDefault();
    if (!text.trim() || left) return;
    atEnd.current = true;
    room.chat.send(text, to?.id);
    setText("");
    field.current?.focus();
  }

  function onKeyDown(event: KeyboardEvent) {
    if (event.key !== "Enter" || event.shiftKey || event.nativeEvent.isComposing) return;
    event.preventDefault();
    send();
  }

  return (
    <section
      ref={panel}
      id="chat"
      aria-label="Chat"
      hidden={!open}
      tabIndex={-1}
      onKeyDown={(event) => event.key === "Escape" && onClose()}
      className="chat-panel fixed inset-0 z-10 flex flex-col gap-3 bg-felt-deep px-3 pt-[calc(1rem+env(safe-area-inset-top))] pb-[calc(1rem+env(safe-area-inset-bottom))] outline-none md:static md:min-h-0 md:flex-1 md:border-t-2 md:border-felt md:py-4"
    >
      <div className="flex items-center justify-between gap-3 px-3">
        <h2 className="font-semibold">Chat</h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-full bg-felt-raised px-4 py-2 text-sm font-semibold hover:bg-felt-lit"
        >
          Cerrar chat
        </button>
      </div>
      <p className="px-3 text-sm text-chalk-dim">
        No se guarda: quien entra después no ve lo anterior y, al salir, se borra.
      </p>
      <ul
        ref={list}
        role="log"
        aria-label="Mensajes"
        tabIndex={0}
        onScroll={({ currentTarget: e }) => {
          atEnd.current = e.scrollHeight - e.scrollTop - e.clientHeight < 40;
        }}
        className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto overscroll-contain"
      >
        {view.chat.map((message) => (
          <Message key={message.id} message={message} />
        ))}
      </ul>
      <form onSubmit={send} className="flex flex-col gap-2">
        <label className="flex items-center gap-2 px-3 text-sm">
          Para
          <select
            aria-label="Para quién"
            value={to?.id ?? ""}
            onChange={({ target }) => setTo(view.peers.find(({ id }) => id === target.value))}
            className="min-w-0 flex-1 rounded-full bg-felt-raised py-2 pr-9 pl-4 text-base"
          >
            <option value="">Toda la sala</option>
            {view.peers.map(({ id, nick }) => (
              <option key={id} value={id}>
                Solo {nick}
              </option>
            ))}
            {left && <option value={to.id}>{to.nick} ya no está</option>}
          </select>
        </label>
        {left && (
          <p role="alert" className="px-3 text-sm wrap-anywhere text-coral">
            {to.nick} ha salido de la sala. Elige para quién es el mensaje.
          </p>
        )}
        <div className="flex items-stretch gap-2">
          <textarea
            ref={field}
            rows={2}
            value={text}
            maxLength={MAX_TEXT}
            enterKeyHint="send"
            aria-label={to ? `Mensaje privado para ${to.nick}` : "Mensaje para toda la sala"}
            placeholder={to ? `Privado, solo para ${to.nick}` : "Para toda la sala"}
            onChange={(event) => setText(event.target.value)}
            onKeyDown={onKeyDown}
            className={`min-w-0 flex-1 resize-none rounded-lg border-2 border-chalk-dim px-3 py-2 text-base ${
              to ? "bg-chalk text-felt-deep placeholder:text-felt-raised" : "bg-felt placeholder:text-chalk-dim"
            }`}
          />
          <button
            disabled={!text.trim() || left}
            aria-label={to ? "Enviar en privado" : "Enviar"}
            className="rounded-lg bg-lamp px-4 font-semibold text-felt-deep hover:bg-chalk disabled:bg-felt-raised disabled:text-chalk-dim"
          >
            Enviar
          </button>
        </div>
      </form>
    </section>
  );
}
