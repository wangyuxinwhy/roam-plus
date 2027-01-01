import type { Stats } from "node:fs";

// This predicate ships with both artifacts. Neither check follows a final symlink.
export function privateEntry(st: Stats, kind: "directory" | "profile") {
	return (
		typeof process.getuid === "function" &&
		st.uid === process.getuid() &&
		(st.mode & 0o077) === 0 &&
		(kind === "directory"
			? st.isDirectory() && (st.mode & 0o500) === 0o500
			: st.isFile() && (st.mode & 0o400) !== 0 && st.size > 0 && st.size <= 4096)
	);
}
