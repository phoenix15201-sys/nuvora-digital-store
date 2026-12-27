import {
  TelegramClient,
  MemoryStorage,
  WebCryptoProvider,
  WebPlatform,
} from "@mtcute/web";
import { convertFromTelethonSession } from "@mtcute/convert";
import wasm from "./node_modules/@mtcute/wasm/mtcute.wasm";
export async function client(e, func) {
  const platform = new WebPlatform();
  platform.isOnline = () => true;
  platform.log = () => {};
  const tg = new TelegramClient({
    apiId: Number(e.RIKKA_API_ID),
    apiHash: e.RIKKA_API_HASH,
    storage: new MemoryStorage(),
    disableUpdates: true,
    platform,
    crypto: new WebCryptoProvider({ wasmInput: wasm }),
  });
  try {
    if (!e.RIKKA_SESSION) throw Error("missing");
    await tg.importSession(convertFromTelethonSession(e.RIKKA_SESSION.trim()));
    await tg.connect();
    const me = await tg.getMe();
    if (me.isBot || String(me.id) !== e.RIKKA_USER_ID) throw Error("identity");
    return await func(tg);
  } finally {
    await tg.destroy();
  }
}
export async function ask(e, cmd) {
  return client(e, async (tg) => {
    const [peer] = await tg.getUsers("Rikka_YuzuniX_bot");
    if (
      !peer?.isBot ||
      String(peer.id) !== e.RIKKA_BOT_ID ||
      peer.username?.toLowerCase() !== "rikka_yuzunix_bot"
    )
      throw Error("supplier");
    if (!cmd) return true;
    const sent = await tg.sendText(peer.id, cmd);
    for (let k = 0; k < 14; k++) {
      await new Promise((r) => setTimeout(r, k < 3 ? 1800 : 4200));
      const msgs = await tg.getHistory(peer.id, { limit: 10 });
      const reply = msgs.find(
        (m) =>
          !m.isOutgoing &&
          m.sender.id === peer.id &&
          m.replyToMessage?.id === sent.id,
      );
      if (reply) return reply.text;
    }
    throw Error("timeout");
  });
}
