// The WebSocket modal's state: messages, connections, progress and each
// connection's Checkpoint queue, by upgrade request id. Every backend call
// goes through the injected `api` (see webSocketApi.js for the service's),
// so this module loads under node --test.
//
// A connection's stored messages are read newest first and land in
// messagesByRequestId as they come, older ones before newer. Its
// historyByRequestId entry says how far that got:
//   loading   pages are being read
//   hasMore   older messages are left, so the count and places aren't known
//   cursor    where the next page starts, or null for the newest
//   error     why the last read stopped, or ""
import { get, writable } from "svelte/store";
import { isCheckpointGone } from "../lib/checkpointHeld.js";
import { boundAction } from "../lib/service/boundAction.js";
import { isSuperseded } from "../lib/service/errors.js";
import {
	applyProgress,
	clearProgress,
	finishMessage,
} from "../lib/websocket/progress.js";

/** The list's line when no message could be read, and when only the newest could. */
export const READ_FAILED = "Couldn't read the messages";
export const OLDER_FAILED = "Couldn't read older messages";

// By id, a UUIDv7, so in time order.
const byId = (a, b) => (a.ID < b.ID ? -1 : a.ID > b.ID ? 1 : 0);

export function createWebSocketStore(api) {
	const initial = () => ({
		messagesByRequestId: {},
		historyByRequestId: {},
		connectionsByRequestId: {},
		interceptionsByRequestId: {},
		interceptionLoadingByRequestId: {},
		interceptionProcessingByRequestId: {},
		interceptionErrorsByRequestId: {},
		wsInterceptEnabled: false,
		progressByRequestId: {},
	});
	const store = writable(initial());
	const { subscribe, set, update } = store;

	// How many open WebSocket modals show each connection: live frame and
	// progress bursts are retained only while a modal watches the connection.
	const openCounts = new Map();
	// O(1) message ID -> array index per connection, keyed by the list reference
	// so repeated live frame upserts don't linearly scan thousands of frames.
	const listIndexes = new WeakMap();

	function indexOfList(list) {
		let map = listIndexes.get(list);
		if (!map) {
			map = new Map();
			for (let i = 0; i < list.length; i++) map.set(list[i].ID, i);
			listIndexes.set(list, map);
		}
		return map;
	}

	function mergeMessagesInto(existing, incoming) {
		if (!incoming.length) return existing;
		// Fast path: live messages usually arrive in ascending UUIDv7 order
		// after the last existing message, avoiding a full Map clone.
		let appendable = existing.length === 0 || incoming[0].ID > existing[existing.length - 1].ID;
		if (appendable && incoming.length > 1) {
			for (let i = 1; i < incoming.length; i++) {
				if (!(incoming[i].ID > incoming[i - 1].ID)) {
					appendable = false;
					break;
				}
			}
		}
		if (appendable) return existing.length === 0 ? incoming.slice() : existing.concat(incoming);
		const next = existing.slice();
		const map = new Map(indexOfList(existing));
		for (let i = 0; i < incoming.length; i++) {
			const msg = incoming[i];
			const at = map.get(msg.ID);
			if (at !== undefined) {
				next[at] = msg;
			} else {
				map.set(msg.ID, next.length);
				next.push(msg);
			}
		}
		listIndexes.set(next, map);
		return next;
	}

	const isOpen = (requestId) => (openCounts.get(requestId) ?? 0) > 0;

	function setInterceptionState(requestId, values) {
		update((state) => ({
			...state,
			...Object.fromEntries(
				Object.entries(values).map(([key, value]) => [
					key,
					{
						...state[key],
						[requestId]: value,
					},
				]),
			),
		}));
	}

	function upsertInterception(msg) {
		if (!msg?.RequestID) return;
		update((state) => {
			const queue = state.interceptionsByRequestId[msg.RequestID] || [];
			const index = queue.findIndex((item) => item.ID === msg.ID);
			const next =
				index >= 0
					? queue.map((item, i) => (i === index ? msg : item))
					: [...queue, msg];
			next.sort(
				(a, b) =>
					new Date(a.CreatedAt).getTime() -
					new Date(b.CreatedAt).getTime(),
			);
			return {
				...state,
				interceptionsByRequestId: {
					...state.interceptionsByRequestId,
					[msg.RequestID]: next,
				},
				progressByRequestId: finishMessage(
					state.progressByRequestId,
					msg,
				),
			};
		});
	}

	async function populateInterception(requestId) {
		if (!requestId) return;
		setInterceptionState(requestId, {
			interceptionLoadingByRequestId: true,
			interceptionErrorsByRequestId: "",
		});
		try {
			const intercepted = await api.GetWSIntercepted(requestId);
			if (intercepted) {
				upsertInterception(intercepted);
			}
		} catch (err) {
			setInterceptionState(requestId, {
				interceptionErrorsByRequestId: String(err),
			});
		} finally {
			setInterceptionState(requestId, {
				interceptionLoadingByRequestId: false,
			});
		}
	}

	// Takes a message that left Checkpoint off its connection's queue and
	// reads the queue's head again.
	async function settleInterception(requestId, id) {
		update((state) => ({
			...state,
			interceptionsByRequestId: {
				...state.interceptionsByRequestId,
				[requestId]: (
					state.interceptionsByRequestId[requestId] || []
				).filter((item) => item.ID !== id),
			},
		}));
		await populateInterception(requestId);
	}

	async function resolveInterception(requestId, action, payload = null) {
		const intercepted =
			get(store).interceptionsByRequestId[requestId]?.[0];
		if (!intercepted) return;
		setInterceptionState(requestId, {
			interceptionProcessingByRequestId: true,
			interceptionErrorsByRequestId: "",
		});
		try {
			try {
				if (action === "forward") {
					await api.ForwardWSIntercepted(
						intercepted.ID,
						intercepted.Opcode,
						payload,
					);
				} else {
					await api.DropWSIntercepted(intercepted.ID);
				}
			} catch (err) {
				// Forwarded or dropped elsewhere, such as the Checkpoint page.
				if (!isCheckpointGone(err)) throw err;
			}
			await settleInterception(requestId, intercepted.ID);
		} catch (err) {
			setInterceptionState(requestId, {
				interceptionErrorsByRequestId: String(err),
			});
		} finally {
			setInterceptionState(requestId, {
				interceptionProcessingByRequestId: false,
			});
		}
	}

	// Bumped by clear, so a read a project switch superseded drops its
	// answer instead of showing the last project's flag.
	let run = 0;

	async function populateInterceptFlag() {
		const thisRun = run;
		try {
			const enabled = await api.GetWSInterceptFlag();
			if (thisRun === run) setInterceptFlag(enabled);
		} catch (err) {
			console.error("Loading WebSocket intercept state", err);
		}
	}

	function setInterceptFlag(enabled) {
		update((state) => ({ ...state, wsInterceptEnabled: enabled }));
	}

	// The running read of each connection's messages. One that is no longer
	// here (its modal closed, the store cleared, or a newer read began) stops.
	const reads = new Map();

	// `pages` (newest first) before the messages already there, with
	// `history` changed, in one update.
	function land(requestId, pages, history) {
		update((state) => {
			let messages = state.messagesByRequestId[requestId] || [];
			const older = pages.length === 1 ? pages[0] : pages.length > 1 ? pages.reverse().flat() : [];
			if (older.length) {
				if (messages.length === 0) {
					messages = older;
				} else if (older[older.length - 1].ID < messages[0].ID) {
					// Strictly older than everything shown: prepend in O(n) with no Map or sort.
					messages = older.concat(messages);
				} else {
					messages = mergeMessagesInto(older, messages).slice().sort(byId);
				}
			}
			return {
				...state,
				messagesByRequestId: { ...state.messagesByRequestId, [requestId]: messages },
				historyByRequestId: {
					...state.historyByRequestId,
					[requestId]: { ...state.historyByRequestId[requestId], ...history },
				},
			};
		});
	}

	// Reads the connection and its messages: on from where the last read
	// stopped, or from the newest (`again`).
	async function read(requestId, { again = false } = {}) {
		const mine = {};
		reads.set(requestId, mine);
		const current = () => reads.get(requestId) === mine;
		const before = get(store).historyByRequestId[requestId];
		// Messages all shown already stay as they are until the read ends.
		const quiet = Boolean(before) && !before.hasMore;
		const link = api.bind?.() ?? undefined;
		const action = boundAction(link);
		let cursor = again ? null : (before?.cursor ?? null);
		let pages = [];
		let waiting = 0;
		let landed = 0;
		land(requestId, [], { loading: true, hasMore: !quiet, cursor, error: "" });
		try {
			const connection = await action.step(() => api.GetWebSocketConnection(requestId, link));
			if (!current()) return;
			if (connection) upsertConnection(connection);
			let more = Boolean(connection);
			while (more) {
				const page = await action.step(() => api.GetWebSocketMessagesPage(connection.ID, cursor, link));
				if (!current()) return;
				pages.push(page.items);
				waiting += page.items.length;
				cursor = page.cursor;
				more = Boolean(cursor);
				// The first page lands immediately so the modal opens on the newest
				// messages; later pages wait until they triple the list so total copy
				// and layout work stays small and linear across 100 pages.
				const shown = get(store).messagesByRequestId[requestId]?.length ?? 0;
				if (more && !quiet && (landed === 0 || waiting >= shown * 2)) {
					land(requestId, pages, { cursor });
					landed += waiting;
					pages = [];
					waiting = 0;
				}
			}
			land(requestId, pages, { loading: false, hasMore: false, cursor: null });
		} catch (err) {
			if (!current() || isSuperseded(err)) return;
			console.error("Reading WebSocket messages failed:", err);
			// What was read stays, and the next read goes on from there.
			const any = waiting > 0 || (get(store).messagesByRequestId[requestId]?.length ?? 0) > 0;
			land(requestId, pages, {
				loading: false,
				hasMore: true,
				cursor,
				error: any ? OLDER_FAILED : READ_FAILED,
			});
		} finally {
			if (current()) reads.delete(requestId);
		}
	}

	/**
	 * The modal shows the connection: reads its messages, or the rest of
	 * them. Once all are read, the event stream keeps them up to date.
	 */
	async function populate(requestId) {
		if (!requestId || reads.has(requestId)) return;
		const state = get(store);
		const history = state.historyByRequestId[requestId];
		if (history && !history.hasMore && state.connectionsByRequestId[requestId]) return;
		await read(requestId);
	}

	function upsertConnection(conn) {
		if (!conn?.RequestID) return;
		update((state) => ({
			...state,
			connectionsByRequestId: {
				...state.connectionsByRequestId,
				[conn.RequestID]: conn,
			},
			progressByRequestId:
				conn.State === "open"
					? state.progressByRequestId
					: clearProgress(
							state.progressByRequestId,
							conn.RequestID,
						),
		}));
	}

	// Replaces the connection's Checkpoint queue with its held head.
	async function rereadInterception(requestId) {
		const head = await api.GetWSIntercepted(requestId);
		update((state) => ({
			...state,
			interceptionsByRequestId: {
				...state.interceptionsByRequestId,
				[requestId]: head ? [head] : [],
			},
		}));
	}

	return {
		subscribe,

		clear: () => {
			run++;
			reads.clear();
			set(initial());
		},

		upsertInterception,
		populateInterception,

		/**
		 * checkpoint.forwarded or checkpoint.dropped: a held message left,
		 * from here, the Checkpoint page or another client.
		 */
		onSettled: ({ ID, Type, RequestID } = {}) =>
			Type === "websocket" && RequestID
				? settleInterception(RequestID, ID)
				: Promise.resolve(),
		clearInterceptions: (requestId) => {
			if (!requestId) return;
			update((state) => ({
				...state,
				interceptionsByRequestId: {
					...state.interceptionsByRequestId,
					[requestId]: [],
				},
			}));
		},

		populateInterceptFlag,

		/** checkpoint.updated: the WebSocket intercept flag, from any client. */
		setInterceptFlag,

		toggleIntercept: async () => {
			try {
				setInterceptFlag(await api.ToggleWSIntercept());
			} catch (err) {
				// A connection switch stopped it: nothing to report.
				if (!isSuperseded(err)) console.error("Toggling WebSocket intercept", err);
			}
		},

		// Forwards the oldest held message: `payload`, or as held when null.
		forwardInterception: (requestId, payload = null) =>
			resolveInterception(requestId, "forward", payload),

		dropInterception: (requestId) =>
			resolveInterception(requestId, "drop"),

		/** Marks a connection's modal as open so live frames are retained. */
		open: (requestId) => {
			if (!requestId) return;
			openCounts.set(requestId, (openCounts.get(requestId) ?? 0) + 1);
		},

		/** Marks a connection's modal as closed and releases its messages once none show it. */
		close: (requestId) => {
			if (!requestId) return;
			const count = (openCounts.get(requestId) ?? 0) - 1;
			if (count > 0) {
				openCounts.set(requestId, count);
				return;
			}
			openCounts.delete(requestId);
			reads.delete(requestId);
			update((state) => {
				if (
					!(requestId in state.messagesByRequestId) &&
					!(requestId in state.historyByRequestId) &&
					!(requestId in state.progressByRequestId) &&
					!(requestId in state.connectionsByRequestId)
				) {
					return state;
				}
				const { [requestId]: _m, ...messagesByRequestId } = state.messagesByRequestId;
				const { [requestId]: _h, ...historyByRequestId } = state.historyByRequestId;
				const { [requestId]: _p, ...progressByRequestId } = state.progressByRequestId;
				const { [requestId]: _c, ...connectionsByRequestId } = state.connectionsByRequestId;
				return {
					...state,
					messagesByRequestId,
					historyByRequestId,
					progressByRequestId,
					connectionsByRequestId,
				};
			});
		},

		isOpen,

		/**
		 * Applies a batched burst of live { message } and { progress } events
		 * in one store update, dropping events for connections without an open
		 * modal so idle WebSocket traffic never leaks memory or stalls the UI.
		 */
		onLiveEvents: (events) => {
			if (!events?.length) return;
			const shown = get(store).messagesByRequestId;
			const relevant = events.filter((ev) => {
				const reqId = ev.message?.RequestID ?? ev.progress?.RequestID;
				return reqId && (isOpen(reqId) || reqId in shown);
			});
			if (!relevant.length) return;
			update((state) => {
				let messagesByRequestId = state.messagesByRequestId;
				let progressByRequestId = state.progressByRequestId;
				const byReq = new Map();
				for (let i = 0; i < relevant.length; i++) {
					const msg = relevant[i].message;
					if (!msg) continue;
					const reqId = msg.RequestID;
					let bucket = byReq.get(reqId);
					if (!bucket) {
						bucket = [];
						byReq.set(reqId, bucket);
					}
					bucket.push(msg);
				}
				if (byReq.size > 0) {
					messagesByRequestId = { ...messagesByRequestId };
					for (const [reqId, batch] of byReq) {
						messagesByRequestId[reqId] = mergeMessagesInto(
							messagesByRequestId[reqId] || [],
							batch,
						);
					}
				}
				for (let i = 0; i < relevant.length; i++) {
					const ev = relevant[i];
					if (ev.message) {
						progressByRequestId = finishMessage(progressByRequestId, ev.message);
					} else if (ev.progress) {
						const record = ev.progress;
						progressByRequestId = applyProgress(progressByRequestId, record, {
							messages: messagesByRequestId[record.RequestID],
							held: state.interceptionsByRequestId[record.RequestID],
							connection: state.connectionsByRequestId[record.RequestID],
						});
					}
				}
				return {
					...state,
					messagesByRequestId,
					progressByRequestId,
				};
			});
		},

		upsertConnection,

		populate,

		/** The event stream opened (again): reads that failed go on. */
		resumeReads: () =>
			Promise.all(
				Object.entries(get(store).historyByRequestId)
					.filter(([, history]) => history.error)
					.map(([requestId]) => populate(requestId)),
			),

		/**
		 * Injects a message on the upgrade's connection. Rejects with the
		 * service's refusal (websocket_not_open on a closed one).
		 */
		inject: (requestId, direction, opcode, payload, neverCompress, options) =>
			api.InjectWebSocketMessage(
				requestId,
				direction,
				opcode,
				payload,
				neverCompress,
				options,
			),

		/** Closes the upgrade's connection and keeps it as it closed. Closing its modal is `close`. */
		closeConnection: async (requestId, code, reason) => {
			const conn = await api.CloseWebSocket(requestId, code, reason);
			if (conn) upsertConnection(conn);
		},

		/**
		 * After a reconnect: the flag, and each connection the modal has
		 * shown, read again; messages already shown stay.
		 */
		resync: async () => {
			const state = get(store);
			const requestIds = new Set([
				...Object.keys(state.messagesByRequestId),
				...Object.keys(state.connectionsByRequestId),
				...Object.keys(state.interceptionsByRequestId),
			]);
			await Promise.all([
				populateInterceptFlag(),
				...[...requestIds].map((requestId) =>
					Promise.all([
						read(requestId, { again: true }),
						rereadInterception(requestId),
					]),
				),
			]);
		},
	};
}

