import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { BACKGROUND_CONTEXT as base, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	CheckRow,
	KeyIcon,
	PluginTexts,
	type RequestFormProps,
	requestForm,
	useHost,
	useMe,
	useTargetNames,
} from "@earendil-works/pi-roam/v1/web";
import { switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { useEffect, useMemo, useState } from "react";
import {
	Access,
	AccessRequest,
	CONNECT_SWITCHES,
	CONNECT_TITLE,
	ConnectToolsKind,
	type Input,
	p,
	type Upgrade,
	UpgradeRequest,
} from "./contract.ts";

// An accepted request disappears from the open Inbox before file publication finishes.
// Keep a failure visible even if React has already unmounted the form.
function deliveryWarning(message: string) {
	const dialog = document.createElement("dialog");
	dialog.setAttribute("aria-label", "Roam Connect");
	dialog.dataset.piRoamConnectWarning = "";
	dialog.style.cssText =
		"max-width:min(24rem,85vw);border:1px solid #8886;border-radius:14px;padding:20px;color:CanvasText;background:Canvas;overflow-wrap:anywhere";
	const title = document.createElement("strong");
	title.textContent = "Access not confirmed";
	const detail = document.createElement("p");
	detail.textContent = message;
	const dismiss = document.createElement("button");
	dismiss.textContent = "Dismiss";
	dismiss.onclick = () => dialog.close();
	dialog.onclose = () => dialog.remove();
	dialog.append(title, detail, dismiss);
	document.body.append(dialog);
	dialog.showModal();
}

type Form = RequestFormProps<Input | Upgrade, Record<string, never>>;
function Delivery({ request, upgrade }: Pick<Form, "request"> & { upgrade: boolean }) {
	const host = useHost();
	const [label, setLabel] = useState("Checking delivery…");
	useEffect(() => {
		let active = true,
			timer: ReturnType<typeof setTimeout> | undefined;
		const check = async (left: number) => {
			try {
				const result = await host.root(async (c) => (await c.get(Access, {})).status({ request }, c), base);
				if (!active) return;
				if (result.status === "provisioning" && left > 0) {
					timer = setTimeout(() => void check(left - 1), 500);
					return;
				}
				if (result.status === "provisioning") setLabel("Delivery pending · reopen to check.");
				else if (result.status === "ready")
					setLabel(
						upgrade
							? "Additional access recorded · verify in Share."
							: "Profile delivered · verify current access before use.",
					);
				else setLabel(upgrade ? "Access not confirmed · check Share." : "Delivery unavailable · check All people.");
			} catch {
				if (active) setLabel("Delivery could not be verified.");
			}
		};
		void check(10);
		return () => {
			active = false;
			clearTimeout(timer);
		};
	}, [host, request, upgrade]);
	return <Text>{label}</Text>;
}
function Approval(form: Form) {
	const host = useHost();
	const me = useMe();
	const [busy, setBusy] = useState(false);
	const upgrade = "origin" in form.input ? form.input : undefined;
	const permissions = useMemo(
		() => ("permissions" in form.input ? form.input.permissions : [form.input]),
		[form.input],
	);
	const things = useMemo(() => permissions.map((p) => p.thing), [permissions]);
	const names = useTargetNames({ things, at: form.workspace });
	if (form.status === "resolved")
		return me?.kind === "person" && me.owner ? <Delivery request={form.request} upgrade={!!upgrade} /> : null;
	if (!form.canAnswer) return null;
	const missing = things.some((id) => names.things.get(id)?.workspace !== form.workspace);
	const unknown = permissions.some(
		({ thing, role }) =>
			role === "participant" &&
			!["pi.sessions.agent", "pi.markdown-documents.document"].includes(names.things.get(thing)?.kind ?? ""),
	);
	const grantsAgent = permissions.find(({ thing }) => names.things.get(thing)?.kind === "pi.sessions.agent");
	const disabled = busy || form.pending || form.refreshing;
	const approve = async () => {
		setBusy(true);
		try {
			await host.root(async (c) => (await c.get(Access, {})).approve({ request: form.request }, c), base);
		} catch {
			const result = await host
				.root(async (c) => (await c.get(Access, {})).status({ request: form.request }, c), base)
				.catch(() => null);
			if (result?.status === "open")
				deliveryWarning(
					"The request is still open. Check the identity and review roles in Share. Decline the request if it is out of date.",
				);
			else if (result?.status !== "ready")
				deliveryWarning(
					upgrade
						? `Check ${upgrade.name} in Share before requesting more access. The role may already have changed.`
						: `Check ${form.input.name} in All people before requesting a new profile.`,
				);
		} finally {
			setBusy(false);
		}
	};
	return (
		<Stack align="stretch" gap="small">
			{upgrade && (
				<Text>
					Existing Person · <bdi title={upgrade.person}>{upgrade.person.slice(-8)}</bdi>
				</Text>
			)}
			{permissions.map(({ thing, role }) => (
				<div
					key={thing}
					style={{
						display: "flex",
						justifyContent: "space-between",
						gap: 12,
						overflowWrap: "anywhere",
					}}
				>
					<span title={`${names.things.get(thing)?.kind.split(".").at(-1)} · ${thing}`}>
						<bdi>{names.things.get(thing)?.name || thing}</bdi>
						<small
							style={{
								display: "block",
								opacity: 0.74,
								textTransform: "capitalize",
							}}
						>
							{names.things.get(thing)?.kind.split(".").at(-1)} · {thing.slice(-8)}
						</small>
					</span>
					<span>
						{upgrade && `Share row: ${upgrade.previous === "none" ? "None" : "Viewer"} → `}
						{role === "viewer" ? "Viewer" : "Participant"}
					</span>
				</div>
			))}
			{unknown && !missing && <Text>Participant actions depend on the plugin. Check Share before approving.</Text>}
			{grantsAgent && (
				<Text>
					{grantsAgent.role === "participant"
						? "Agent access covers all conversations here: read transcripts, send messages, stop runs and archive subagents."
						: "Agent access includes reading transcripts across this session."}
				</Text>
			)}
			<Text>
				{upgrade
					? "All programs using this Person gain the additional access."
					: "Any process running under this OS account can reuse the login."}
			</Text>
			{missing && !names.loading && <Text>One or more things are unavailable here.</Text>}
			{form.failed && <Text>Decline failed. Check the request.</Text>}
			<Stack direction="row" align="center" gap="small">
				<Button
					data-pi-roam-connect-decline=""
					hierarchy="tertiary"
					disabled={disabled}
					onClick={() => void form.decline()}
				>
					Decline
				</Button>
				<Button
					data-pi-roam-connect-approve=""
					pending={busy}
					disabled={disabled || missing}
					onClick={() => void approve()}
				>
					Approve
				</Button>
			</Stack>
		</Stack>
	);
}
const messages = p.messages({
	en: {
		title: CONNECT_TITLE,
		note: "Control how agents request and check access here and below. Turning tools off does not cancel requests or revoke existing sign-ins.",
		hidden: "Roam Connect tools disabled here. To revoke existing access, use Share or All people.",
		profiles: "Find identities created in this session",
		request: "Ask the owner for a new identity",
		extend: "Ask the owner for one additional role",
		status: "Check a request’s delivery status",
	},
});
export default defineFacet((_, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PluginTexts, [
		{ locale: "zh-Hans", plugins: { [p.name]: { description: "授权外部程序访问 Pi Roam。" } } },
		{ locale: "zh-Hant", plugins: { [p.name]: { description: "授權外部程式存取 Pi Roam。" } } },
	]);
	switchesPage(self, ConnectToolsKind, {
		makeRow: CheckRow,
		icon: KeyIcon,
		switches: CONNECT_SWITCHES,
		title: messages.message("title"),
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
		labels: {
			profiles: { label: messages.message("profiles") },
			request: { label: messages.message("request") },
			extend: { label: messages.message("extend") },
			status: { label: messages.message("status") },
		},
	});
	const options = { icon: KeyIcon, keepDraft: true };
	requestForm(self, AccessRequest, Approval, options);
	requestForm(self, UpgradeRequest, Approval, options);
});
