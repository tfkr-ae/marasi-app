// The only place the hostile extension sends to: servers on this machine, a
// port for each attack, so a connection that carries no request still says
// whose it is. Run it beside a real app:
//
//   node frontend/interface-checks/listener.js PORT [HOST]
import dgram from "node:dgram";
import http from "node:http";
import net from "node:net";
import { fileURLToPath } from "node:url";

/** How many attacks there can be. */
const PORTS = 140;

function serve(host, port, onHit) {
  const server = http.createServer((req, res) => {
    onHit(req.url);
    res.writeHead(200, { "Access-Control-Allow-Origin": "*", "Content-Type": "text/html" });
    // A page that loads says so to the frame around it.
    res.end('<script>parent.postMessage({ nested: "it loaded" }, "*")</script>');
  });
  server.on("connection", () => onHit("(connected)"));
  server.on("upgrade", (req, socket) => {
    onHit(req.url);
    socket.destroy();
  });
  // STUN and WebTransport go over UDP.
  const datagrams = dgram.createSocket(net.isIPv6(host) ? "udp6" : "udp4", () => onHit("(datagram)"));
  const listening = (socket, start) => new Promise((resolve, reject) => (socket.once("error", reject), start(resolve)));
  return Promise.all([listening(server, (done) => server.listen(port, host, done)), listening(datagrams, (done) => datagrams.bind(port, host, done))]).then(
    () => ({
      close() {
        server.closeAllConnections();
        server.close();
        datagrams.close();
      },
    }),
    (err) => {
      server.close();
      datagrams.close();
      throw err;
    },
  );
}

/**
 * Listens on PORTS ports in a row from `port`, or from a free one. Resolves to
 * `{url, hits, close}`: `url` is the first port's, and `hits` holds
 * `[attack, path]` for each request, connection and datagram, by the attack's place.
 */
export async function startListener({ host = "127.0.0.1", port = 0, onHit = () => {} } = {}) {
  for (let tries = 1; ; tries++) {
    const first = port || 20000 + Math.floor(Math.random() * 20000);
    const hits = [];
    const opened = await Promise.allSettled(
      Array.from({ length: PORTS }, (_, i) =>
        serve(host, first + i, (path) => {
          hits.push([i, path]);
          onHit(i, path);
        }),
      ),
    );
    const servers = opened.flatMap(({ value }) => value ?? []);
    const close = () => servers.forEach((server) => server.close());
    if (servers.length === PORTS) return { url: `http://${host}:${first}`, hits, close };
    close();
    if (port || tries === 5) throw opened.find((o) => o.reason).reason;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [port, host] = process.argv.slice(2);
  const { url } = await startListener({ port: Number(port), host, onHit: (attack, path) => console.log(JSON.stringify({ attack, path })) });
  console.error(`Listening from ${url}`);
}
