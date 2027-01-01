// Browser component tests (`componentPage`) for `ExaConnectionKind` Settings UI and `ExaToolsKind` switches:
// - Admin sees "Not configured", Test connection disabled, Remove key hidden; never auto-tests on open.
// - Saving a key clears the password input immediately, flips status to "API key saved", and enables Test connection.
// - Clicking Test connection calls `testConnection` only on click and renders the outcome notice.
// - Saving defaults validates and persists `baseUrl`, `defaultMaxCharacters`, and `timeoutMs`.
// - Downgrading role to Viewer hides the API key input and buttons while showing read-only defaults.
// - `ExaToolsKind` switches page renders and toggles `search`, `contents`, and `find_similar`.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { ExaConnectionKind, ExaToolsKind } from "../contract.ts";

it("lets an Admin save/clear an API key, run manual testConnection, edit defaults, and restricts Viewers to read-only", async () => {
	const page = await componentPage({ as: "admin" });
	const conn = await page.make(ExaConnectionKind, { name: "Team Exa", input: { baseUrl: "http://127.0.0.1:1" } });
	page.show(conn);
	await page.loaded();

	// Initial state: not configured, test disabled, clear hidden, zero testConnection calls on mount.
	await waitFor(() => assert.ok(document.querySelector('[data-exa-key-status="empty"]')));
	const testBtn = document.querySelector<HTMLButtonElement>("[data-exa-test-connection]");
	assert.ok(testBtn, "Test connection button should render for Admin");
	assert.equal(testBtn.disabled, true, "Test connection should be disabled until a key is saved");
	assert.equal(document.querySelector("[data-exa-clear-key]"), null, "Remove key should be hidden when unconfigured");
	assert.equal(
		page.calls.log.filter((c) => c.contract === ExaConnectionKind.name && c.method === "testConnection").length,
		0,
		"Opening Settings must never call testConnection automatically",
	);

	// Enter an API key and save it -> clears password field immediately and flips status chip.
	const keyInput = document.querySelector<HTMLInputElement>("input[data-exa-key-input], [data-exa-key-input] input");
	assert.ok(keyInput, "API key password input should render");
	assert.equal(keyInput.type, "password", "API key input must be masked");
	await page.user.type(keyInput, "exa_ui_test_key_123");
	const saveKeyBtn = document.querySelector<HTMLButtonElement>("[data-exa-save-key]");
	assert.ok(saveKeyBtn);
	await page.user.click(saveKeyBtn);

	await waitFor(() => assert.ok(document.querySelector('[data-exa-key-status="configured"]')));
	await waitFor(() => assert.equal(keyInput.value, "", "Password draft must clear immediately after saving"));
	assert.ok(document.querySelector("[data-exa-key-notice]"), "Saved notice should appear");
	assert.equal(testBtn.disabled, false, "Test connection should now be enabled");
	assert.ok(document.querySelector("[data-exa-clear-key]"), "Remove key button should now appear");

	// Clicking Test connection calls `testConnection` (mock refused/error or stubbed response is rendered).
	page.calls.refuse(ExaConnectionKind, "testConnection", new Error("Simulated upstream unreachable"));
	await page.user.click(testBtn);
	await waitFor(() =>
		assert.match(document.querySelector("[data-error-line]")?.textContent ?? "", /Simulated upstream unreachable/),
	);

	// Update request defaults and save -> persists new values.
	const maxCharsInput = document.querySelector<HTMLInputElement>(
		"input[data-exa-max-chars], [data-exa-max-chars] input",
	);
	assert.ok(maxCharsInput);
	await page.user.clear(maxCharsInput);
	await page.user.type(maxCharsInput, "18000");
	const saveDefaultsBtn = document.querySelector<HTMLButtonElement>("[data-exa-save-defaults]");
	assert.ok(saveDefaultsBtn);
	await page.user.click(saveDefaultsBtn);
	await waitFor(() => assert.ok(document.querySelector("[data-exa-defaults-notice]")));

	// Remove key -> flips back to "Not configured".
	const clearBtn = document.querySelector<HTMLButtonElement>("[data-exa-clear-key]");
	assert.ok(clearBtn);
	await page.user.click(clearBtn);
	await waitFor(() => assert.ok(document.querySelector('[data-exa-key-status="empty"]')));
	assert.ok(document.querySelector("[data-exa-base-url]"), "The URL is editable again after removing the key");

	// Live role downgrade to Viewer -> hides API key input and buttons, shows read-only defaults.
	await page.setRole("viewer");
	await waitFor(() => assert.equal(document.querySelector("[data-exa-key-input]"), null));
	assert.equal(document.querySelector("[data-exa-save-key]"), null);
	assert.equal(
		document.querySelector("[data-exa-readonly-max-chars]")?.getAttribute("data-exa-readonly-max-chars"),
		"18000",
	);
});

it("blocks key submission for an unsaved URL, discards the old draft on change and locks the saved endpoint", async () => {
	const page = await componentPage({ as: "admin" });
	const initialUrl = "http://127.0.0.1:1";
	const nextUrl = `${initialUrl}/mock`;
	const conn = await page.make(ExaConnectionKind, { name: "Connection", input: { baseUrl: initialUrl } });
	page.show(conn);
	await page.loaded();

	const url = document.querySelector<HTMLInputElement>("input[data-exa-base-url]");
	const key = document.querySelector<HTMLInputElement>("input[data-exa-key-input]");
	const save = document.querySelector<HTMLButtonElement>("[data-exa-save-key]");
	const defaults = document.querySelector<HTMLButtonElement>("[data-exa-save-defaults]");
	assert.ok(url && key && save && defaults);
	const keyCalls = () =>
		page.calls.log.filter((c) => c.contract === ExaConnectionKind.name && c.method === "setApiKey");
	await page.user.click(url);
	await page.user.clear(url);
	assert.equal(url.value, "");
	await page.user.type(url, `${nextUrl}/`);
	assert.equal(url.value, `${nextUrl}/`);
	await page.user.type(key, "draft-for-old-address");
	assert.equal(save.disabled, true);
	await page.screen.findByText(/Save or revert the API base URL/);
	await page.user.keyboard("{Enter}");
	assert.equal(keyCalls().length, 0);

	await page.user.click(defaults);
	await page.loaded();
	page.screen.getByText(`Save a key only if you trust this endpoint: ${nextUrl}`);
	await waitFor(() => assert.equal(key.value, ""));
	assert.equal(url.value, nextUrl);
	await page.user.type(key, "new-test-key");
	await page.user.keyboard("{Enter}");
	await page.loaded();
	page.screen.getByText(/Remove the saved key before changing the API base URL/);
	assert.equal(keyCalls().length, 1);
	assert.equal(document.querySelector("input[data-exa-base-url]"), null);
	assert.equal(
		document.querySelector("[data-exa-readonly-base-url]")?.getAttribute("data-exa-readonly-base-url"),
		nextUrl,
	);
	await page.user.type(key, "replacement-test-key");
	await page.user.click(save);
	await waitFor(() => assert.equal(key.value, ""));
	assert.equal(keyCalls().length, 2);
});

it("renders ExaToolsKind switches in Settings and toggles individual tools", async () => {
	const page = await componentPage({ as: "admin" });
	const toolsThing = await page.make(ExaToolsKind, { name: "Team Exa tools", input: { disabled: [] } });
	page.show(toolsThing);
	await page.loaded();

	await page.screen.findByText("Search the web");
	await page.screen.findByText("Fetch page contents");
	await page.screen.findByText("Find similar pages");

	const simRow = document.querySelector<HTMLElement>('[data-switch="find_similar"]');
	assert.ok(simRow, "find_similar switch row should render");
	const toggle = simRow.matches('[role="switch"]')
		? simRow
		: (simRow.querySelector<HTMLElement>('[role="switch"]') ??
			simRow.querySelector<HTMLInputElement>('input[type="checkbox"]'));
	assert.ok(toggle, "find_similar switch control should render");
	const isOn = () =>
		toggle instanceof HTMLInputElement ? toggle.checked : toggle.getAttribute("aria-checked") === "true";
	assert.equal(isOn(), true);

	await page.user.click(toggle);
	await waitFor(() => assert.equal(isOn(), false));
});
