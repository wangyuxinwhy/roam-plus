// roam-test: server test/fake-antigravity.ts
import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { AntigravityProvider } from "../contract.ts";
import { ProviderSettings, READ } from "../settings.tsx";

async function shown(as: "owner" | "editor") {
	const page = await componentPage({
		as,
		builtIns: ["things", "preferences", "environments", "mentions", "sessions", "transcript", "providers"],
	});
	const thing = await page.make(AntigravityProvider, { name: "Test provider", input: {} });
	function View() {
		const state = useHeld(AntigravityProvider.contract, { workspace: page.team, thing }, READ);
		if (state.kind !== "ready") return null;
		const props = { held: state.held, workspace: page.team, thing, readOnly: false };
		return <ProviderSettings {...(props as unknown as Parameters<typeof ProviderSettings>[0])} />;
	}
	page.render(<View />);
	await page.screen.findByLabelText("Local HTTP proxy port");
	await page.loaded();
	return page;
}
it("saves a port and budgets; refresh checks discovery with the saved policy", async () => {
	const page = await shown("owner");
	const { screen, user } = page;
	const port = screen.getByLabelText("Local HTTP proxy port");
	await user.type(port, "8123");
	await user.type(screen.getByLabelText("Default token limit"), "262144");
	await user.type(await screen.findByLabelText("Neon"), "393216");
	await user.click(screen.getByRole("button", { name: "Save settings" }));
	await screen.findByText(/http:\/\/127\.0\.0\.1:8123/);
	await screen.findByText(/Effective 393216/);
	await screen.findByText(/Effective 262144/);
	await user.click(screen.getByRole("button", { name: "Refresh models" }));
	await waitFor(() => assert.ok(page.calls.log.some((c) => c.method === "probe")));
	await screen.findByText(/Latest discovery succeeded/);
});
it("leaves settings read only for a non-owner", async () => {
	const { screen } = await shown("editor");
	assert.equal((screen.getByLabelText("Local HTTP proxy port") as HTMLInputElement).disabled, true);
	assert.ok(screen.getByRole("switch", { name: /Search the web/ }).matches(":disabled,[aria-disabled=true]"));
	assert.ok(!screen.queryByRole("button", { name: "Save settings" }));
});

it("starts with native tools off and saves independent selections", async () => {
	const { screen, user, calls } = await shown("owner");
	await screen.findByText(/Latest discovery succeeded/);
	const toggle = (name: RegExp) => screen.getByRole("switch", { name });
	const chosen = () => screen.getAllByRole("switch", { checked: true }).length;
	assert.equal(chosen(), 2); // sandbox and telemetry protection only
	await user.click(toggle(/Search the web/));
	await user.click(toggle(/Read files/));
	await user.click(toggle(/Search the web/));
	const save = () => screen.getByRole("button", { name: "Save settings" });
	await user.click(save());
	await waitFor(() =>
		assert.equal(
			(
				calls.log.find((c) => c.method === "savePolicy")?.args[0] as { policy: { nativeTools: string[] } }
			)?.policy.nativeTools.join(","),
			"read_file",
		),
	);
	await waitFor(() => assert.equal(toggle(/Read files/).getAttribute("aria-checked"), "true"));
	assert.equal(chosen(), 3);
});
