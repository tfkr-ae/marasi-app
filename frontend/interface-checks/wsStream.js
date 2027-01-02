// Minimal RFC 6455 WebSocket + SSE helpers for interface-checks (zero external deps).
import crypto from "node:crypto";
import http from "node:http";
import net from "node:net";

const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

function encodeFrame(opcode, payload, mask = null) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const masked = mask ? 0x80 : 0;
  let head;
  if (body.length < 126) {
    head = Buffer.from([0x80 | opcode, masked | body.length]);
  } else if (body.length < 65536) {
    head = Buffer.alloc(4);
    head[0] = 0x80 | opcode;
    head[1] = masked | 126;
    head.writeUInt16BE(body.length, 2);
  } else {
    head = Buffer.alloc(10);
    head[0] = 0x80 | opcode;
    head[1] = masked | 127;
    head.writeBigUInt64BE(BigInt(body.length), 2);
  }
  if (!mask) return Buffer.concat([head, body]);
  const out = Buffer.alloc(body.length);
  for (let i = 0; i < body.length; i++) out[i] = body[i] ^ mask[i & 3];
  return Buffer.concat([head, mask, out]);
}

function tryDecodeFrame(buf) {
  if (buf.length < 2) return null;
  const opcode = buf[0] & 0x0f;
  const masked = (buf[1] & 0x80) !== 0;
  let len = buf[1] & 0x7f;
  let offset = 2;
  if (len === 126) {
    if (buf.length < 4) return null;
    len = buf.readUInt16BE(2);
    offset = 4;
  } else if (len === 127) {
    if (buf.length < 10) return null;
    len = Number(buf.readBigUInt64BE(2));
    offset = 10;
  }
  const maskOffset = offset;
  if (masked) offset += 4;
  if (buf.length < offset + len) return null;
  const payload = Buffer.from(buf.subarray(offset, offset + len));
  if (masked) {
    for (let i = 0; i < payload.length; i++) payload[i] ^= buf[maskOffset + (i & 3)];
  }
  return { opcode, payload, rest: buf.subarray(offset + len) };
}

/** Attaches an RFC 6455 upgrade handler to `server` that replies to each text frame with `serverPayload` (binary) and echoes close frames. */
export function attachWebSocketEcho(server, serverPayload) {
  server.on("upgrade", (req, socket) => {
    const key = req.headers["sec-websocket-key"];
    if (!key) {
      socket.destroy();
      return;
    }
    const accept = crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
    socket.write(
      `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    let buf = Buffer.alloc(0);
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        const frame = tryDecodeFrame(buf);
        if (!frame) break;
        buf = frame.rest;
        if (frame.opcode === 1) {
          socket.write(encodeFrame(2, serverPayload));
        } else if (frame.opcode === 8) {
          socket.write(encodeFrame(8, Buffer.from([0x03, 0xe8])));
          socket.end();
        }
      }
    });
  });
}

/** Sends one WebSocket exchange (client text -> server binary -> normal close) through Marasi's HTTP proxy. */
export function captureWebSocket(proxyPort, originPort, path = "/ws", clientText = "hello websocket") {
  return new Promise((resolve, reject) => {
    const socket = net.connect(proxyPort, "127.0.0.1");
    const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
    let upgraded = false;
    let closeSent = false;
    let buf = Buffer.alloc(0);

    socket.on("error", reject);
    socket.on("connect", () => {
      socket.write(
        `GET http://127.0.0.1:${originPort}${path} HTTP/1.1\r\n` +
          `Host: 127.0.0.1:${originPort}\r\n` +
          `Connection: Upgrade\r\n` +
          `Upgrade: websocket\r\n` +
          `Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\n` +
          `Sec-WebSocket-Version: 13\r\n\r\n`,
      );
    });
    socket.on("data", (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      if (!upgraded) {
        const end = buf.indexOf("\r\n\r\n");
        if (end === -1) return;
        const head = buf.subarray(0, end).toString("latin1");
        if (!head.startsWith("HTTP/1.1 101")) {
          socket.destroy();
          reject(new Error(`WebSocket upgrade failed: ${head.split("\r\n")[0]}`));
          return;
        }
        upgraded = true;
        buf = buf.subarray(end + 4);
        socket.write(encodeFrame(1, Buffer.from(clientText, "utf8"), mask));
      }
      for (;;) {
        const frame = tryDecodeFrame(buf);
        if (!frame) break;
        buf = frame.rest;
        if (frame.opcode === 2 && !closeSent) {
          closeSent = true;
          socket.write(encodeFrame(8, Buffer.from([0x03, 0xe8]), mask));
        } else if (frame.opcode === 8) {
          socket.end();
        }
      }
    });
    socket.on("close", () => {
      if (closeSent) resolve();
      else reject(new Error("WebSocket closed before completing exchange"));
    });
  });
}

/** Sends one GET request through Marasi's HTTP proxy (used for SSE streamed pairs). */
export function captureGet(proxyPort, originPort, path) {
  return new Promise((resolve, reject) => {
    http
      .get(
        { host: "127.0.0.1", port: proxyPort, path: `http://127.0.0.1:${originPort}${path}`, headers: { Host: `127.0.0.1:${originPort}` } },
        (res) => res.resume().on("end", resolve),
      )
      .on("error", reject);
  });
}
