// Files can reply after the panel leaves. A later layout mount must not revive its old requests.
export function panelLifetime() {
	let current: symbol | undefined;
	return {
		mount() {
			current = Symbol();
			return () => {
				current = undefined;
			};
		},
		async deliver<T>(request: Promise<T>, apply: (value: T) => void, signal?: AbortSignal) {
			const owner = current;
			const value = await request;
			if (owner && owner === current && !signal?.aborted) apply(value);
		},
	};
}
