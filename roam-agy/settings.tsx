import {
	ErrorLine,
	RowList,
	SwitchRow,
	type ThingSettingsProps,
	useAction,
	useMessages,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { AntigravityProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import { type Dashboard, NATIVE_TOOLS, type Stored, validPolicy } from "./policy.ts";
import styles from "./settings.module.css";

export const READ = ["dashboard"] as const;
export function ProviderSettings({ held, readOnly }: ThingSettingsProps<typeof AntigravityProvider, typeof READ>) {
	const action = useAction(held);
	const access = held.can.preferences;
	const view = held.data.dashboard;
	if (!view) return null;
	return (
		<>
			<SettingsForm
				view={view}
				locked={readOnly || !access}
				busy={action.pending}
				onSave={async (input) =>
					!!access && (await action.run((ctx) => access.savePolicy(input, ctx))).kind === "done"
				}
				onProbe={() => {
					if (access) void action.run((ctx) => access.probe({}, ctx));
				}}
			/>
			<ErrorLine text={action.error} />
		</>
	);
}

const healthLabels = {
	ready: "stateReady",
	loading: "stateLoading",
	migration: "stateMigration",
	network: "stateNetwork",
	login: "signInAgain",
	failed: "notListed",
	changed: "stateChanged",
} as const;
type FormProps = {
	view: Dashboard;
	locked: boolean;
	busy: boolean;
	onSave: (input: Stored) => Promise<boolean>;
	onProbe: () => void;
};

export function SettingsForm({ view, locked, busy, onSave, onProbe }: FormProps) {
	const { t } = useMessages(messages);
	const [draft, setDraft] = useState<Stored | null>(null);
	const current = draft ?? view.settings;
	const { policy } = current;
	const conflict = current.revision !== view.settings.revision;
	const editable = view.owner && !locked;
	const disabled = !editable || busy || conflict;
	const change = (patch: Partial<Stored["policy"]>) => setDraft({ ...current, policy: { ...policy, ...patch } });
	const valid = validPolicy(policy);
	const absent = policy.overrides
		.filter((o) => !view.models.some((m) => m.id === o.id))
		.map((o) => ({ id: o.id, name: o.id, native: 0, effective: 0 }));
	const number = (
		name: string,
		value: number | null,
		set: (n: number | null) => void,
		placeholder = "",
		hint = "",
		fixed = false,
	) => (
		<label className={styles.row} key={name}>
			<span>
				{name}
				{hint && <small className={styles.muted}>{hint}</small>}
			</span>
			<input
				type="text"
				inputMode="numeric"
				aria-label={name}
				placeholder={placeholder}
				disabled={disabled || fixed}
				value={value ?? ""}
				onChange={(e) => {
					const v = e.currentTarget.value;
					if (/^\d{0,16}$/.test(v)) set(v === "" ? null : Number(v));
				}}
			/>
		</label>
	);
	return (
		<div className={styles.panel}>
			<div className={styles.row}>
				<span>
					<strong>{t("status")}</strong>
					<small className={styles.muted}>
						AGY {view.agentVersion || t("unset")} · {view.models.length} {t("counts")}
						{view.checkedAt > 0 ? ` · ${new Date(view.checkedAt).toLocaleString()}` : ""}
					</small>
				</span>
				{editable && (
					<button
						type="button"
						disabled={busy || !!draft || !current.revision || view.networkInvalid}
						onClick={onProbe}
					>
						{t("probe")}
					</button>
				)}
			</div>
			<output className={view.health === "ready" ? styles.muted : styles.warn}>
				{t(healthLabels[view.health])} {view.health !== "ready" && view.models.length > 0 ? t("stale") : ""}
			</output>
			<section className={styles.block}>
				<strong>{t("networkTitle")}</strong>
				{number(
					t("port"),
					(view.networkManaged ? view.effectivePort : policy.proxyPort) || null,
					(n) => change({ proxyPort: n ?? 0 }),
					t("inherit"),
					view.networkManaged ? t("managed") : t("networkHint"),
					view.networkManaged,
				)}
				<small className={styles.muted}>
					{t("effective")}:{" "}
					{view.networkInvalid
						? t("unset")
						: view.effectivePort
							? `http://127.0.0.1:${view.effectivePort}`
							: t("inherit")}
				</small>
			</section>
			<section className={styles.block}>
				<strong>{t("models")}</strong>
				<small className={styles.muted}>{t("note")}</small>
				{number(t("window"), policy.maxContextWindow, (n) => change({ maxContextWindow: n }), t("native"))}
				{[...view.models, ...absent].map((m) => {
					const entry = policy.overrides.find((o) => o.id === m.id);
					return (
						<div key={m.id}>
							{number(
								m.name,
								entry?.window ?? null,
								(n) =>
									change({
										overrides: [
											...policy.overrides.filter((o) => o.id !== m.id),
											...(n === null ? [] : [{ id: m.id, window: n }]),
										],
									}),
								t("inherit"),
								m.native
									? `${m.id} · ${t("native")} ${m.native} → ${t("effective")} ${m.effective}`
									: t("offline"),
							)}
						</div>
					);
				})}
			</section>
			<section className={styles.block}>
				<strong>{t("nativeTools")}</strong>
				<small className={styles.muted}>{t("nativeNote")}</small>
				<RowList>
					{NATIVE_TOOLS.map((id) => (
						<SwitchRow
							key={id}
							label={t(id)}
							description={id}
							disabled={disabled}
							checked={policy.nativeTools.includes(id)}
							onChange={(enabled) =>
								change({
									nativeTools: NATIVE_TOOLS.filter((tool) =>
										tool === id ? enabled : policy.nativeTools.includes(tool),
									),
								})
							}
						/>
					))}
				</RowList>
			</section>
			<section className={styles.block}>
				<strong>{t("runtime")}</strong>
				<RowList>
					<SwitchRow
						label={t("sandbox")}
						checked={policy.sandbox}
						disabled={disabled}
						onChange={(v) => change({ sandbox: v })}
					/>
					<SwitchRow
						label={t("telemetry")}
						checked={policy.disableTelemetry}
						disabled={disabled}
						onChange={(v) => change({ disableTelemetry: v })}
					/>
				</RowList>
				{number(t("idle"), policy.idleMinutes || null, (n) => change({ idleMinutes: n ?? 0 }))}
				{number(t("wait"), policy.waitSeconds || null, (n) => change({ waitSeconds: n ?? 0 }))}
			</section>
			<small className={styles.muted}>{t("applyNote")}</small>
			{!editable ? (
				<small>{t("ownerRequired")}</small>
			) : (
				<>
					{(!valid || conflict) && (
						<span role="alert" className={styles.warn}>
							{t(conflict ? "conflict" : "invalidPolicy")}
						</span>
					)}
					<div className={styles.actions}>
						<button type="button" disabled={!draft || busy} onClick={() => setDraft(null)}>
							{t("reload")}
						</button>
						<button
							type="button"
							disabled={disabled || !valid || (!draft && current.revision > 0)}
							onClick={async () => {
								if (await onSave(current)) setDraft(null);
							}}
						>
							{t("save")}
						</button>
					</div>
				</>
			)}
		</div>
	);
}
