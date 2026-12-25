export function sleep(ms) {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function connect(wsUrl, { onEvent } = {}) {
	const socket = new WebSocket(wsUrl);
	await new Promise((resolve, reject) => {
		socket.addEventListener("open", resolve, { once: true });
		socket.addEventListener("error", reject, { once: true });
	});

	let nextID = 1;
	const pending = new Map();
	socket.addEventListener("message", ({ data }) => {
		const message = JSON.parse(data);
		if (message.id) {
			const waiter = pending.get(message.id);
			if (!waiter) return;
			pending.delete(message.id);
			if (message.error) waiter.reject(new Error(message.error.message));
			else waiter.resolve(message.result);
			return;
		}
		onEvent?.(message);
	});

	function send(method, params = {}) {
		const id = nextID++;
		socket.send(JSON.stringify({ id, method, params }));
		return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
	}

	async function evaluate(expression, timeoutMs) {
		const call = send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
		let result;
		if (timeoutMs === undefined) {
			result = await call;
		} else {
			call.catch(() => {});
			let timer;
			try {
				result = await Promise.race([
					call,
					new Promise((_, reject) => {
						timer = setTimeout(() => reject(new Error("no answer from the page")), timeoutMs);
					}),
				]);
			} finally {
				clearTimeout(timer);
			}
		}
		if (result.exceptionDetails) {
			throw new Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text || JSON.stringify(result.exceptionDetails).slice(0, 400));
		}
		return result.result?.value;
	}

	return { socket, send, evaluate };
}
