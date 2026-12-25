// The WebSocket modal's state: messages, connections, progress and each
// connection's Checkpoint queue, by upgrade request id. Every backend call
// goes through the injected `api` (see webSocketApi.js for the service's),
// so this module loads under node --test.
import { get, writable } from "svelte/store";
import { isCheckpointGone } from "../lib/checkpointHeld.js";
import { isSuperseded } from "../lib/service/errors.js";
import {
	applyProgress,
	clearProgress,
	finishMessage,
	holdMessage,
} from "../lib/websocket/progress.js";


export function createWebSocketStore(api) {
	const store = writable({
		messagesByRequestId: {},
		connectionsByRequestId: {},
		interceptionsByRequestId: {},
		interceptionLoadingByRequestId: {},
		interceptionProcessingByRequestId: {},
		interceptionErrorsByRequestId: {},
		wsInterceptEnabled: false,
		progressByRequestId: {},
	});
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
				progressByRequestId: holdMessage(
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

	async function populate(requestId) {
		if (!requestId) return;
		const [history, connection] = await Promise.all([
			api.GetWebSocketMessages(requestId),
			api.GetWebSocketConnection(requestId),
		]);

		update((state) => {
			const existing = state.messagesByRequestId[requestId] || [];
			const byId = new Map();
			for (const m of history || []) byId.set(m.ID, m);
			for (const m of existing) byId.set(m.ID, m);
			const merged = Array.from(byId.values());
			const map = new Map();
			for (let i = 0; i < merged.length; i++) map.set(merged[i].ID, i);
			listIndexes.set(merged, map);

			return {
				...state,
				messagesByRequestId: {
					...state.messagesByRequestId,
					[requestId]: merged,
				},
				connectionsByRequestId: connection
					? {
							...state.connectionsByRequestId,
							[requestId]: connection,
						}
					: state.connectionsByRequestId,
			};
		});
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
			set({
				messagesByRequestId: {},
				connectionsByRequestId: {},
				interceptionsByRequestId: {},
				interceptionLoadingByRequestId: {},
				interceptionProcessingByRequestId: {},
				interceptionErrorsByRequestId: {},
				wsInterceptEnabled: false,
				progressByRequestId: {},
			});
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
				const enabled = await api.ToggleWSIntercept();
				update((state) => ({
					...state,
					wsInterceptEnabled: enabled,
				}));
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

		upsertMessage: (msg) => {
			if (!msg?.RequestID) return;
			update((state) => {
				const list = state.messagesByRequestId[msg.RequestID] || [];
				const next = mergeMessagesInto(list, [msg]);
				return {
					...state,
					messagesByRequestId: {
						...state.messagesByRequestId,
						[msg.RequestID]: next,
					},
					progressByRequestId: finishMessage(
						state.progressByRequestId,
						msg,
					),
				};
			});
		},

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
			update((state) => {
				if (
					!(requestId in state.messagesByRequestId) &&
					!(requestId in state.progressByRequestId) &&
					!(requestId in state.connectionsByRequestId)
				) {
					return state;
				}
				const { [requestId]: _m, ...messagesByRequestId } = state.messagesByRequestId;
				const { [requestId]: _p, ...progressByRequestId } = state.progressByRequestId;
				const { [requestId]: _c, ...connectionsByRequestId } = state.connectionsByRequestId;
				return {
					...state,
					messagesByRequestId,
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
			const current = get(store);
			let anyRelevant = false;
			for (let i = 0; i < events.length; i++) {
				const ev = events[i];
				const reqId = ev.message?.RequestID ?? ev.progress?.RequestID;
				if (reqId && (isOpen(reqId) || reqId in current.messagesByRequestId)) {
					anyRelevant = true;
					break;
				}
			}
			if (!anyRelevant) return;
			update((state) => {
				let messagesByRequestId = state.messagesByRequestId;
				let progressByRequestId = state.progressByRequestId;
				const byReq = new Map();
				const orderedEvents = [];
				for (let i = 0; i < events.length; i++) {
					const ev = events[i];
					const reqId = ev.message?.RequestID ?? ev.progress?.RequestID;
					if (!reqId || (!isOpen(reqId) && !(reqId in state.messagesByRequestId))) continue;
					if (ev.message) {
						let bucket = byReq.get(reqId);
						if (!bucket) {
							bucket = [];
							byReq.set(reqId, bucket);
						}
						bucket.push(ev.message);
					}
					orderedEvents.push(ev);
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
				for (let i = 0; i < orderedEvents.length; i++) {
					const ev = orderedEvents[i];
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

		upsertProgress: (record) => {
			if (!record?.RequestID) return;
			update((state) => ({
				...state,
				progressByRequestId: applyProgress(
					state.progressByRequestId,
					record,
					{
						messages: state.messagesByRequestId[record.RequestID],
						held: state.interceptionsByRequestId[record.RequestID],
						connection:
							state.connectionsByRequestId[record.RequestID],
					},
				),
			}));
		},

		populate,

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
						populate(requestId),
						rereadInterception(requestId),
					]),
				),
			]);
		},
	};
}

