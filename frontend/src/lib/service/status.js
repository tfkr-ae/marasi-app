/**
 * Returns the number of open recorded WebSockets reported by
 * `GET /service/status`, or 0 when the field is absent (older services),
 * null, non-numeric, or not positive.
 */
export function openWebSocketCount(status) {
  const count = status?.open_websockets;
  return typeof count === "number" && Number.isFinite(count) && count > 0 ? Math.floor(count) : 0;
}
