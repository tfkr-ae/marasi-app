// The Launchpad store's launch connections, as pure changes of its state: the
// list in `state.connections`, and which one each draft uses
// (`send.connectionId`).
import { addressOf, freeName, isOpen } from "../lib/launchpad/connections.js";
import { hexKeeps } from "../lib/launchpad/draftHex.js";
import { sentHow, settingsOfSent } from "../lib/launchpad/entrySent.js";
import { DEFAULT_SEND, addressText, parseTarget, sendsAlike } from "../lib/launchpad/sending.js";

export const findConnection = (state, id) => state.connections.find((connection) => connection.ID === id) ?? null;

// The connection for an entry sent as `how`: its own while that is open, else
// the one in use, `connectionId`, if that goes to the same address with the
// same TLS, else none. One in use stays when it has closed too: a launch over
// a new one is for the researcher to choose.
function connectionFor(state, how, connectionId) {
  if (isOpen(findConnection(state, how.connectionId))) return how.connectionId;
  const inUse = findConnection(state, connectionId);
  const to = how.target ?? parseTarget(how.host);
  if (!inUse || !to || how.tls === null || inUse.TLS !== how.tls) return null;
  return addressOf(inUse).toLowerCase() === addressText({ ...to, tls: how.tls }).toLowerCase() ? connectionId : null;
}

// `draft` with the settings an entry was sent with (`how`, entrySent.js), its
// text and bytes as they are. Bytes that text can't hold stay raw, in Hex.
export function withSent(state, draft, how) {
  const { useHttps, send } = settingsOfSent(how);
  send.connectionId = connectionFor(state, how, draft.send?.connectionId);
  const raw = send.raw || Boolean(hexKeeps(draft.hex));
  const next = { ...draft, useHttps: useHttps ?? draft.useHttps, send: { ...DEFAULT_SEND, ...draft.send, ...send, raw } };
  if (!raw && draft.hex) next.hex = null;
  return next;
}

// The state once its connections are known: a draft that took how its entry
// was sent before they were, unchanged since, takes the entry's connection.
export function takeConnections(state) {
  const take = (draft) => {
    const how = draft.tookFrom === draft.seededFrom && !draft.send?.connectionId ? sentHow(state.detailsById[draft.seededFrom]) : null;
    if (!isOpen(findConnection(state, how?.connectionId))) return draft;
    const sent = withSent(state, draft, how);
    const alike = sendsAlike(draft, { ...sent, send: { ...sent.send, connectionId: null } });
    return alike ? { ...draft, send: { ...draft.send, connectionId: how.connectionId } } : draft;
  };
  const drafts = Object.entries(state.draftsByLaunchpad).map(([id, draft]) => [id, take(draft)]);
  return { ...state, draftsByLaunchpad: Object.fromEntries(drafts) };
}

// Adds a connection to the list, or updates it: one that closed never opens
// again, whatever a late answer says. Its name is its own or its address,
// made unique in the list, and stays.
export function putConnection(state, connection) {
  const known = findConnection(state, connection.ID);
  if (known && !isOpen(known)) return state;
  const Name = known?.Name ?? freeName(connection.Name ?? addressOf(connection), state.connections);
  const put = { ...connection, Name };
  return { ...state, connections: known ? state.connections.map((item) => (item === known ? put : item)) : [...state.connections, put] };
}

// Puts every launchpad on connection `from` on `to`, null for none, and the
// drafts kept from deleted launchpads too.
export function moveConnection(state, from, to) {
  const move = (draft) => (draft.send?.connectionId === from ? { ...draft, send: { ...draft.send, connectionId: to } } : draft);
  return {
    ...state,
    draftsByLaunchpad: Object.fromEntries(Object.entries(state.draftsByLaunchpad).map(([id, draft]) => [id, move(draft)])),
    orphanedDrafts: state.orphanedDrafts.map(move),
  };
}

// Puts `connection` where connection `id` was, in the list and on its
// launchpads, under the same name. Just adds it when that one has gone. A
// list or an event may have brought it already, and even its close.
export function replaceConnection(state, id, connection) {
  const old = findConnection(state, id);
  if (!old) return putConnection(state, connection);
  const known = findConnection(state, connection.ID);
  const put = { ...(known && !isOpen(known) ? known : connection), Name: old.Name };
  const connections = state.connections.filter((item) => item !== known).map((item) => (item === old ? put : item));
  return moveConnection({ ...state, connections }, id, connection.ID);
}
