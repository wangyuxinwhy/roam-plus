import { Button, IconButton, Input, Notice, Search, SegmentedControl } from "@earendil-works/elanor-react";
import { type Context, defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { MyPreferences, readPreferenceValue } from "@earendil-works/pi-roam/v1/preferences";
import {
	AddIcon,
	ArrowBackIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	CheckIcon,
	CloseSmallIcon,
	ConfirmPopover,
	ErrorLine,
	PluginTexts,
	pageHold,
	RowList,
	RowNote,
	SheetFrame,
	SwitchRow,
	UndoIcon,
	useAction,
	useHeld,
	useMe,
	useMessages,
	useSheet,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { messages as chromeMessages } from "@earendil-works/pi-roam/v1/web/chrome";
import { type PreferenceControlProps, preferenceView } from "@earendil-works/pi-roam/v1/web/preferences";
import { type ClipboardEvent, type CSSProperties, type KeyboardEvent, useLayoutEffect, useRef, useState } from "react";
import { Fonts, heights, inherit, type Options, Previous, sizes, spacings } from "./contract.ts";
import {
	addFallbacks,
	bundled,
	fallback,
	fallbackSuggestions,
	family,
	moveFallback,
	type Role,
	removeFallback,
	resolve,
	roleOrder,
	sameOptions,
	secondaryPreviewName,
	setPrimary,
	suggestions,
	systemFamily,
	variables,
} from "./fonts.ts";
import { messages } from "./messages.ts";
import { snapshot } from "./snapshot.ts";
import "./typography.css";

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(PluginTexts, [
		{
			locale: "zh-Hans",
			plugins: {
				"local.typography": {
					title: "字体排版",
					description: "自定义字体和间距。",
				},
			},
		},
		{
			locale: "zh-Hant",
			plugins: {
				"local.typography": {
					title: "字體排版",
					description: "自訂字體與間距。",
				},
			},
		},
	]);
	pageHold(self, FontHold);
	preferenceView(self, {
		preference: Fonts,
		// Preferences merges groups by translated heading. Use the exact catalog entry used by Theme.
		group: chromeMessages.message("appearance"),
		title: messages.message("title"),
		component: Editor,
	});
});

// Don't confuse a not-yet-loaded preference with a missing one and save over a person's other choices.
const current = ["current"] as const;
const SHEET = "fonts-studio";

function useOptions() {
	const me = useMe();
	const fonts = useHeld(MyPreferences, me?.kind === "person" ? { key: Fonts.name } : undefined, current);
	const saved = fonts.kind === "ready" ? readPreferenceValue(Fonts, fonts.held.data.current) : undefined;
	const previous = useHeld(MyPreferences, saved === null ? { key: Previous.name } : undefined, current);
	if (fonts.kind !== "ready" || me?.kind !== "person" || saved === undefined) return;
	if (saved === null && previous.kind !== "ready") return;
	const old =
		saved === null && previous.kind === "ready" ? readPreferenceValue(Previous, previous.held.data.current) : null;
	const options = resolve(saved, old, me.owner, snapshot !== null);
	const set = (value: Options | null, ctx: Context) => fonts.held.plain.set({ version: Fonts.version, value }, ctx);
	return {
		options,
		saved,
		old,
		held: fonts.held,
		set,
		ambiguous: old?.code === "mdx" && !snapshot,
		empty: saved === null && !old,
	};
}

type ReadyState = NonNullable<ReturnType<typeof useOptions>>;
type View =
	| { readonly kind: "overview" }
	| { readonly kind: "role"; readonly role: Role }
	| { readonly kind: "layout" };
type StageMode = "chat" | "docs";
const useText = () => useMessages(messages).t;
type Translator = ReturnType<typeof useText>;

function FontHold() {
	const options = useOptions()?.options;
	useLayoutEffect(() => {
		if (!options?.enabled) return;
		const props = variables(options);
		const keys = Object.keys(props);
		if (!keys.length) return;
		const root = document.documentElement;
		for (const [key, value] of Object.entries(props)) root.style.setProperty(`--lt-${key}`, value);
		root.dataset.ltActive = keys.join(" ");
		return () => {
			delete root.dataset.ltActive;
			for (const key of keys) root.style.removeProperty(`--lt-${key}`);
		};
	}, [options]);
	return null;
}

function fontLabel(name: string, t: Translator): string {
	const generic = systemFamily(name);
	return generic ? t(generic) : name || t("native");
}

function formatLayoutSummary(options: Options, t: Translator): string | undefined {
	const parts: string[] = [];
	if (options.size !== null) parts.push(t("sizeShort", options.size));
	if (options.leading !== null) parts.push(t("leadingShort", options.leading));
	if (options.spacing !== null) parts.push(t("spacingShort", options.spacing));
	if (!parts.length && options.block) parts.push(t("blockShort", options.block.size, options.block.leading));
	return parts.length ? parts.join(" · ") : undefined;
}

function formatEntrySummary(state: ReadyState, t: Translator): string {
	const { options, ambiguous } = state;
	if (!options.enabled) return t("inactive");
	if (ambiguous) return t("needsChoice");
	const customized = Object.keys(variables(options)).length > 0;
	if (!customized) return t("native");
	const changedRoles = roleOrder.filter((role) => options[role].length > 0);
	if (changedRoles.length === 1) {
		const role = changedRoles[0];
		return `${t(role)} · ${fontLabel(options[role][0], t)}`;
	}
	if (changedRoles.length > 1) {
		const primaries = [...new Set(changedRoles.map((role) => fontLabel(options[role][0], t)))];
		if (primaries.length === 1) return primaries[0];
		if (primaries.length === 2) return `${primaries[0]} · ${primaries[1]}`;
		return `${primaries[0]} · ${primaries[1]}…`;
	}
	return formatLayoutSummary(options, t) ?? t("native");
}

function proseStyle(options: Options, mode: StageMode, overrideNames?: readonly string[]): CSSProperties {
	const names = overrideNames ?? options[mode];
	const resolved =
		family(names, mode) ?? (mode === "chat" ? (family(options.ui, "ui") ?? fallback.ui) : fallback.docs);
	return {
		fontFamily: resolved,
		fontSize: options.size !== null ? `${options.size / 16}rem` : undefined,
		lineHeight: options.leading ?? undefined,
		letterSpacing: options.spacing !== null ? `${options.spacing}em` : undefined,
	};
}

function codeStyle(options: Options, overrideNames?: readonly string[]): CSSProperties {
	const names = overrideNames ?? options.code;
	return {
		fontFamily: family(names, "code") ?? fallback.code,
		fontSize: options.block ? `${options.block.size / 16}rem` : undefined,
		lineHeight: options.block ? options.block.leading : undefined,
		letterSpacing: options.block ? "normal" : undefined,
	};
}

function Editor({ label }: PreferenceControlProps) {
	const state = useOptions();
	const { t } = useMessages(messages);
	const sheet = useSheet();
	if (!state) return <ValueRow data={{ "data-lt": "fonts" }} label={label} value={t("waiting")} />;
	const summary = formatEntrySummary(state, t);
	return (
		<>
			<ValueRow
				data={{ "data-lt": "fonts" }}
				label={label}
				onChoose={() => sheet.open(SHEET)}
				value={<span className="lt-entry-value">{summary}</span>}
			/>
			{sheet.isOpen(SHEET) ? (
				<SheetFrame onClose={sheet.close} title={t("title")}>
					<TypographyStudio state={state} />
				</SheetFrame>
			) : null}
		</>
	);
}

function AmbiguousNotice({ onChooseCode }: { readonly onChooseCode?: () => void }) {
	const { t } = useMessages(messages);
	return (
		<Notice.Root className="lt-notice" data-lt-notice="ambiguous" live={false} semantic="warning">
			<Notice.Icon />
			<Notice.Title>{t("ambiguous")}</Notice.Title>
			{onChooseCode ? (
				<Notice.Actions>
					<Notice.Action data-lt="resolve-code" onClick={onChooseCode}>
						{t("chooseCode")}
					</Notice.Action>
				</Notice.Actions>
			) : null}
		</Notice.Root>
	);
}

function PreviewStage({
	options,
	mode,
	onModeChange,
}: {
	readonly options: Options;
	readonly mode: StageMode;
	readonly onModeChange: (mode: StageMode) => void;
}) {
	const { t } = useMessages(messages);
	const uiFont = family(options.ui, "ui") ?? fallback.ui;
	const inlineCodeFont = family(options.code, "code") ?? fallback.code;
	return (
		<section aria-label={t("stageChrome")} className="lt-stage" data-lt-stage="">
			<div className="lt-stage-bar" style={{ fontFamily: uiFont }}>
				<div className="lt-stage-title-wrap">
					<span className="lt-stage-dot" aria-hidden="true" />
					<span className="lt-stage-title" data-sample="ui">
						{t("stageChrome")}
					</span>
				</div>
				<div className="lt-stage-bar-end">
					<SegmentedControl.Root
						aria-label={t("stageChrome")}
						className="lt-stage-switch"
						density="compact"
						onValueChange={(next) => {
							const picked = next[0];
							if (picked === "chat" || picked === "docs") onModeChange(picked);
						}}
						value={[mode]}
					>
						<SegmentedControl.Item data-lt="stage-chat" value="chat">
							{t("stageChat")}
						</SegmentedControl.Item>
						<SegmentedControl.Item data-lt="stage-docs" value="docs">
							{t("stageDocs")}
						</SegmentedControl.Item>
					</SegmentedControl.Root>
				</div>
			</div>
			{!options.enabled ? (
				<div className="lt-stage-paused" data-lt-paused="">
					{t("pausedBadge")}
				</div>
			) : null}
			<div className="lt-stage-body">
				<div className="lt-stage-prose" data-sample={mode} style={proseStyle(options, mode)}>
					{mode === "docs" ? <div className="lt-stage-heading">{t("stageDocsTitle")}</div> : null}
					<p className="lt-stage-paragraph">
						{t(mode === "chat" ? "stageChatBefore" : "stageDocsBefore")}
						<code
							className="lt-inline-code"
							style={{ fontFamily: inlineCodeFont, letterSpacing: options.block ? "normal" : undefined }}
						>
							{t(mode === "chat" ? "stageChatCode" : "stageDocsCode")}
						</code>
						{t(mode === "chat" ? "stageChatAfter" : "stageDocsAfter")}
					</p>
				</div>
				<pre className="lt-stage-code" data-sample="code" style={codeStyle(options)}>
					<code className="lt-code-text">{t("sampleCodeLine1")}</code>
				</pre>
			</div>
		</section>
	);
}

function TypographyStudio({ state }: { readonly state: ReadyState }) {
	const { t } = useMessages(messages);
	const action = useAction(state.held);
	const [view, setView] = useState<View>({ kind: "overview" });
	const [stageMode, setStageMode] = useState<StageMode>("chat");
	const [initial] = useState(() => ({
		saved: state.saved,
		old: state.old,
		ambiguous: state.ambiguous,
		options: state.options,
	}));
	const [hasSaved, setHasSaved] = useState(false);
	const [optimistic, setOptimistic] = useState<Options>();

	// Track latest committed/in-flight options so rapid consecutive edits compose safely,
	// while still syncing with external changes when idle.
	const latestRef = useRef<Options>(state.options);
	if (!action.pending) latestRef.current = state.options;
	const options = action.pending && optimistic ? optimistic : state.options;

	async function writeOptions(next: Options | null) {
		const previous = latestRef.current;
		if (next !== null) {
			latestRef.current = next;
			setOptimistic(next);
		}
		const result = await action.overlap((ctx) => state.set(next, ctx));
		if (result.kind === "done") {
			setHasSaved(true);
		} else {
			latestRef.current = previous;
		}
		return result;
	}

	function patchOptions(updater: (current: Options) => Options) {
		const next = updater(latestRef.current);
		return writeOptions(next);
	}

	async function handleReset(ctx: Context) {
		const previous = latestRef.current;
		latestRef.current = inherit;
		setOptimistic(inherit);
		try {
			await state.set(inherit, ctx);
			setHasSaved(true);
		} catch (error) {
			latestRef.current = previous;
			setOptimistic(undefined);
			throw error;
		}
	}

	function handleUndo() {
		if (initial.saved !== null) return void writeOptions(initial.saved);
		if (initial.old === null) return void writeOptions(inherit);
		if (initial.ambiguous) return void writeOptions(null);
		return void writeOptions(initial.options);
	}

	const { old, ambiguous, empty } = state;
	const customized = Object.keys(variables(options)).length > 0;
	const canUndo = hasSaved && !sameOptions(options, initial.options);

	if (view.kind === "role") {
		return (
			<RoleStudioView
				ambiguous={ambiguous}
				error={action.error}
				onBack={() => setView({ kind: "overview" })}
				onJumpCode={() => setView({ kind: "role", role: "code" })}
				onPatch={patchOptions}
				options={options}
				pending={action.pending}
				role={view.role}
			/>
		);
	}

	if (view.kind === "layout") {
		return (
			<LayoutStudioView
				ambiguous={ambiguous}
				error={action.error}
				mode={stageMode}
				onBack={() => setView({ kind: "overview" })}
				onJumpCode={() => setView({ kind: "role", role: "code" })}
				onPatch={patchOptions}
				options={options}
				pending={action.pending}
			/>
		);
	}

	const layoutSummary = formatLayoutSummary(options, t);

	return (
		<div className="lt-studio" data-lt-studio="overview">
			{empty && snapshot ? (
				<Notice.Root className="lt-notice" data-lt-notice="import" live={false} semantic="information">
					<Notice.Icon />
					<Notice.Title>{t("offer")}</Notice.Title>
					<Notice.Actions>
						<Notice.Action
							data-lt="import"
							disabled={action.pending}
							onClick={() => void writeOptions(resolve(null, snapshot, false, true))}
						>
							{t("import")}
						</Notice.Action>
					</Notice.Actions>
				</Notice.Root>
			) : null}

			{ambiguous ? <AmbiguousNotice onChooseCode={() => setView({ kind: "role", role: "code" })} /> : null}

			<PreviewStage mode={stageMode} onModeChange={setStageMode} options={options} />

			<div className="lt-section">
				<RowList data={{ "data-lt-roles": "" }}>
					{roleOrder.map((role) => {
						const stack = options[role];
						const primary = stack[0];
						const secondary = secondaryPreviewName(stack);
						const isAmbiguousCode = ambiguous && role === "code";
						return (
							<ValueRow
								data={{ "data-lt": `role-${role}` }}
								key={role}
								label={t(role)}
								onChoose={() => setView({ kind: "role", role })}
								value={
									isAmbiguousCode ? (
										<span className="lt-value-warning" data-lt-value={role}>
											{t("needsChoice")}
										</span>
									) : primary ? (
										<span className="lt-role-value" data-lt-value={role}>
											<span
												className="lt-role-primary"
												style={{ fontFamily: family(stack, role) ?? fallback[role] }}
											>
												{fontLabel(primary, t)}
											</span>
											{secondary ? (
												<span className="lt-role-secondary">
													<span aria-hidden="true" className="lt-role-sep">
														·{" "}
													</span>
													+{secondary}
												</span>
											) : null}
										</span>
									) : (
										<span className="lt-value-muted" data-lt-value={role}>
											{t("native")}
										</span>
									)
								}
							/>
						);
					})}
				</RowList>
			</div>

			<div className="lt-section">
				<RowList>
					<ValueRow
						data={{ "data-lt": "layout" }}
						label={t("layout")}
						onChoose={() => setView({ kind: "layout" })}
						value={
							layoutSummary ? (
								<span className="lt-layout-value">{layoutSummary}</span>
							) : (
								<span className="lt-value-muted">{t("native")}</span>
							)
						}
					/>
					{customized || !options.enabled || old ? (
						<SwitchRow
							checked={options.enabled}
							data={{ "data-lt": "toggle" }}
							description={!options.enabled ? t("pausedNote") : undefined}
							disabled={ambiguous}
							label={t("enable")}
							onChange={(checked) => void patchOptions((cur) => ({ ...cur, enabled: checked }))}
						/>
					) : null}
				</RowList>
			</div>

			{old && !ambiguous ? (
				<RowNote data={{ "data-lt-legacy": "" }}>
					{t(snapshot ? "verified" : "legacy")}
					{old.mode === "auto" ? ` ${t("auto")}` : ""}
				</RowNote>
			) : null}

			<div className="lt-footer">
				<ErrorLine text={action.error} />
				<div className="lt-footer-actions">
					<div className="lt-footer-start">
						{canUndo ? (
							<Button
								data-lt="undo"
								density="compact"
								disabled={action.pending}
								hierarchy="tertiary"
								iconStart={<UndoIcon />}
								onClick={handleUndo}
							>
								{t("undo")}
							</Button>
						) : null}
					</div>
					<ConfirmPopover
						act={t("resetConfirm")}
						data={{ "data-lt-confirm": "reset" }}
						onConfirm={handleReset}
						text={t("resetText")}
						title={t("resetTitle")}
						trigger={
							<Button
								data-lt="reset"
								density="compact"
								disabled={action.pending || (!customized && !old)}
								hierarchy="tertiary"
							>
								{t("reset")}
							</Button>
						}
					/>
				</div>
			</div>
		</div>
	);
}

const roleTitleKey = {
	code: "roleTitle_code",
	chat: "roleTitle_chat",
	docs: "roleTitle_docs",
	ui: "roleTitle_ui",
} as const;

function RoleStudioView({
	role,
	options,
	ambiguous,
	pending,
	error,
	onBack,
	onJumpCode,
	onPatch,
}: {
	readonly role: Role;
	readonly options: Options;
	readonly ambiguous: boolean;
	readonly pending: boolean;
	readonly error: string | undefined;
	readonly onBack: () => void;
	readonly onJumpCode: () => void;
	readonly onPatch: (updater: (current: Options) => Options) => Promise<unknown>;
}) {
	const { t } = useMessages(messages);
	const [query, setQuery] = useState("");
	const [activeIndex, setActiveIndex] = useState(-1);
	const [hoveredFont, setHoveredFont] = useState<string | null>(null);
	const [fallbackInput, setFallbackInput] = useState("");
	const [fallbackError, setFallbackError] = useState<string>();
	const itemRefs = useRef<(HTMLButtonElement | null)[]>([]);

	const locked = ambiguous && role !== "code";
	const stack = options[role];
	const primary = stack[0] ?? "";
	const fallbacks = stack.slice(1);

	const label = (name: string) => fontLabel(name, t);
	const { found, custom } = suggestions(options, role, primary, snapshot !== null, query, label);
	const clampedActive =
		found.length === 0 ? -1 : activeIndex >= 0 ? Math.min(activeIndex, found.length - 1) : query.trim() ? 0 : -1;

	const previewStack = hoveredFont === null ? stack : setPrimary(stack, hoveredFont);
	const showPreviewTag = hoveredFont !== null && hoveredFont !== primary;
	const quickAdd = fallbackSuggestions(options, role, snapshot !== null).slice(0, 6);

	function commitPrimary(name: string) {
		if (locked) return;
		setHoveredFont(null);
		setQuery("");
		setActiveIndex(-1);
		void onPatch((cur) => ({ ...cur, [role]: setPrimary(cur[role], name) }));
	}

	function handleSearchKeyDown(event: KeyboardEvent<HTMLInputElement>) {
		if (event.key === "ArrowDown") {
			if (!found.length) return;
			event.preventDefault();
			const next = clampedActive < found.length - 1 ? clampedActive + 1 : 0;
			setActiveIndex(next);
			setHoveredFont(found[next]);
			itemRefs.current[next]?.scrollIntoView({ block: "nearest" });
		} else if (event.key === "ArrowUp") {
			if (!found.length) return;
			event.preventDefault();
			const next = clampedActive > 0 ? clampedActive - 1 : found.length - 1;
			setActiveIndex(next);
			setHoveredFont(found[next]);
			itemRefs.current[next]?.scrollIntoView({ block: "nearest" });
		} else if (event.key === "Enter") {
			if (!found.length || locked) return;
			event.preventDefault();
			const pick = found[clampedActive >= 0 ? clampedActive : 0];
			if (pick !== undefined) commitPrimary(pick);
		} else if (event.key === "Escape" && query) {
			event.preventDefault();
			event.stopPropagation();
			setQuery("");
			setActiveIndex(-1);
			setHoveredFont(null);
		}
	}

	function submitFallback(raw: string) {
		if (locked || !raw.trim()) return;
		const next = addFallbacks(stack, raw);
		if (!next) {
			setFallbackError(t("invalid"));
			return;
		}
		setFallbackError(undefined);
		setFallbackInput("");
		void onPatch((cur) => ({ ...cur, [role]: addFallbacks(cur[role], raw) ?? cur[role] }));
	}

	function handleFallbackPaste(event: ClipboardEvent<HTMLInputElement>) {
		const pasted = event.clipboardData.getData("text");
		if (!/[\r\n]/.test(pasted)) return;
		event.preventDefault();
		const normalized = pasted
			.split(/\r?\n/)
			.map((line) => line.trim())
			.filter(Boolean)
			.join(", ");
		setFallbackError(undefined);
		setFallbackInput((prev) => (prev.trim() ? `${prev.trim()}, ${normalized}` : normalized));
	}

	const canUseDefault = !locked && (stack.length > 0 || (ambiguous && role === "code"));
	const sampleText = role === "code" ? "0O 1Il {}" : "你好 Aa 01";

	return (
		<div className="lt-studio" data-lt-studio={`role-${role}`}>
			<div className="lt-subhead">
				<Button
					className="lt-back-button"
					data-lt="back"
					density="compact"
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={onBack}
				>
					{t("title")}
				</Button>
				<h3 className="lt-subhead-title">{t(roleTitleKey[role])}</h3>
				<Button
					data-lt="role-default"
					density="compact"
					disabled={pending || !canUseDefault}
					hierarchy="tertiary"
					onClick={() => commitPrimary("")}
				>
					{t("useDefault")}
				</Button>
			</div>

			{locked ? <AmbiguousNotice onChooseCode={onJumpCode} /> : null}

			<div className="lt-focus-preview" data-lt-focus-preview={role}>
				{showPreviewTag ? (
					<span className="lt-preview-pill" data-lt-preview-pill="">
						{t("previewing", label(hoveredFont))}
					</span>
				) : null}
				{role === "code" ? (
					<pre className="lt-focus-code lt-preview" data-sample="code" style={codeStyle(options, previewStack)}>
						<code className="lt-code-text">{`${t("sampleCodeLine1")}\n${t("sampleCodeLine2")}`}</code>
					</pre>
				) : role === "ui" ? (
					<div
						className="lt-focus-ui lt-preview"
						data-sample="ui"
						style={{ fontFamily: family(previewStack, "ui") ?? fallback.ui }}
					>
						<div className="lt-ui-mock-row">
							<div className="lt-ui-mock-text">
								<span className="lt-ui-mock-title">{t("uiSampleTitle")}</span>
								<span className="lt-ui-mock-sub">{t("uiSampleSub")}</span>
							</div>
							<span className="lt-ui-mock-tag">{t("uiSampleTag")}</span>
							<span className="lt-ui-mock-btn">{t("uiSampleAction")}</span>
						</div>
					</div>
				) : (
					<div
						className="lt-focus-prose lt-preview"
						data-sample={role}
						style={proseStyle(options, role, previewStack)}
					>
						{role === "docs" ? <div className="lt-stage-heading">{t("stageDocsTitle")}</div> : null}
						<p className="lt-stage-paragraph">
							{t(role === "chat" ? "stageChatBefore" : "stageDocsBefore")}
							<code
								className="lt-inline-code"
								style={{
									fontFamily: family(options.code, "code") ?? fallback.code,
									letterSpacing: options.block ? "normal" : undefined,
								}}
							>
								{t(role === "chat" ? "stageChatCode" : "stageDocsCode")}
							</code>
							{t(role === "chat" ? "stageChatAfter" : "stageDocsAfter")}
						</p>
					</div>
				)}
			</div>

			<section className="lt-card-section" aria-label={t("primary")}>
				<div className="lt-section-head">
					<h4 className="lt-section-title">{t("primary")}</h4>
					<span className="lt-section-meta" data-lt={`current-${role}`}>
						{ambiguous && role === "code" ? t("needsChoice") : label(primary)}
					</span>
				</div>

				<div className="lt-picker-box">
					<Search
						aria-activedescendant={clampedActive >= 0 ? `lt-opt-${role}-${clampedActive}` : undefined}
						aria-controls={`lt-listbox-${role}`}
						aria-label={t("search")}
						autoCapitalize="none"
						data-lt={`search-${role}`}
						density="compact"
						disabled={locked}
						endAdornment={
							query ? (
								<IconButton
									aria-label={t("clearSearch")}
									density="compact"
									hierarchy="tertiary"
									onClick={() => {
										setQuery("");
										setActiveIndex(-1);
										setHoveredFont(null);
									}}
								>
									<CloseSmallIcon />
								</IconButton>
							) : undefined
						}
						onChange={(event) => {
							const next = event.currentTarget.value;
							setQuery(next);
							setActiveIndex(next.trim() ? 0 : -1);
							setHoveredFont(null);
						}}
						onKeyDown={handleSearchKeyDown}
						placeholder={t("search")}
						spellCheck={false}
						value={query}
					/>

					<div
						aria-label={t(role)}
						className="lt-listbox"
						id={`lt-listbox-${role}`}
						onMouseLeave={() => setHoveredFont(null)}
						role="listbox"
					>
						{found.length === 0 ? (
							<output className="lt-listbox-empty">{t("invalidSingle")}</output>
						) : (
							found.map((name, index) => {
								const kind = !name ? "default" : name === custom ? "custom" : "name";
								const source =
									kind === "custom"
										? "custom"
										: systemFamily(name)
											? "system"
											: snapshot && bundled.includes(name)
												? "included"
												: "saved";
								const selected = name === primary && !(ambiguous && role === "code");
								const highlighted = index === clampedActive;
								return (
									<button
										aria-selected={selected}
										className="lt-option"
										data-family={name}
										data-highlighted={highlighted ? "" : undefined}
										data-lt-option={kind}
										disabled={locked}
										id={`lt-opt-${role}-${index}`}
										key={name || "__default__"}
										onClick={() => commitPrimary(name)}
										onMouseEnter={() => {
											setActiveIndex(index);
											setHoveredFont(name);
										}}
										ref={(element) => {
											itemRefs.current[index] = element;
										}}
										role="option"
										type="button"
									>
										<span className="lt-option-main">
											<span className="lt-option-name">
												{kind === "custom" ? t("useCustom", name) : label(name)}
											</span>
											{name ? <span className="lt-option-tag">{t(source)}</span> : null}
										</span>
										<span
											aria-hidden="true"
											className="lt-option-sample"
											style={{ fontFamily: family(name ? [name] : [], role) ?? fallback[role] }}
										>
											{sampleText}
										</span>
										<span aria-hidden="true" className="lt-option-check">
											{selected ? <CheckIcon /> : null}
										</span>
									</button>
								);
							})
						)}
					</div>
				</div>
			</section>

			<section className="lt-card-section" aria-label={t("fallbacks")}>
				<div className="lt-section-head">
					<h4 className="lt-section-title">{t("fallbacks")}</h4>
					{stack.length > 0 ? (
						<span className="lt-section-meta" data-lt-fallback-count={role}>
							{fallbacks.length}/11
						</span>
					) : null}
				</div>
				<p className="lt-section-desc">{t("fallbackHint")}</p>

				{stack.length === 0 ? (
					<div className="lt-fallback-empty" data-lt-fallback-empty={role}>
						{t("fallbackNeedPrimary")}
					</div>
				) : (
					<>
						{fallbacks.length > 0 ? (
							<ol className="lt-fallback-list" data-lt={`fallbacks-${role}`}>
								{fallbacks.map((name, index) => {
									const stackIndex = index + 1;
									const displayName = label(name);
									return (
										<li className="lt-fallback-item" data-fallback-name={name} key={`${stackIndex}:${name}`}>
											<span className="lt-fallback-rank">{stackIndex + 1}</span>
											<span className="lt-fallback-name">{displayName}</span>
											<span
												aria-hidden="true"
												className="lt-fallback-sample"
												style={{ fontFamily: family([name], role) ?? fallback[role] }}
											>
												{role === "code" ? "0O 你好" : "你好 Aa"}
											</span>
											<div className="lt-fallback-controls">
												<IconButton
													aria-label={t("moveUp", displayName)}
													data-lt="fallback-up"
													density="compact"
													disabled={locked || pending || index === 0}
													hierarchy="tertiary"
													onClick={() =>
														void onPatch((cur) => ({
															...cur,
															[role]: moveFallback(cur[role], stackIndex, -1),
														}))
													}
												>
													<ArrowUpwardIcon />
												</IconButton>
												<IconButton
													aria-label={t("moveDown", displayName)}
													data-lt="fallback-down"
													density="compact"
													disabled={locked || pending || index === fallbacks.length - 1}
													hierarchy="tertiary"
													onClick={() =>
														void onPatch((cur) => ({
															...cur,
															[role]: moveFallback(cur[role], stackIndex, 1),
														}))
													}
												>
													<ArrowDownwardIcon />
												</IconButton>
												<IconButton
													aria-label={t("removeFallback", displayName)}
													data-lt="fallback-remove"
													density="compact"
													disabled={locked || pending}
													hierarchy="tertiary"
													onClick={() =>
														void onPatch((cur) => ({
															...cur,
															[role]: removeFallback(cur[role], stackIndex),
														}))
													}
												>
													<CloseSmallIcon />
												</IconButton>
											</div>
										</li>
									);
								})}
							</ol>
						) : null}

						{stack.length >= 12 ? (
							<p className="lt-section-desc">{t("fallbackLimit")}</p>
						) : (
							<div className="lt-fallback-add-wrap">
								<div className="lt-fallback-add-row">
									<Input
										aria-label={t("addFallbackLabel")}
										autoCapitalize="none"
										className="lt-fallback-input"
										data-lt={`add-fallback-${role}`}
										disabled={locked}
										onChange={(event) => {
											setFallbackInput(event.currentTarget.value);
											if (fallbackError) setFallbackError(undefined);
										}}
										onKeyDown={(event) => {
											if (event.key === "Enter") {
												event.preventDefault();
												submitFallback(fallbackInput);
											}
										}}
										onPaste={handleFallbackPaste}
										placeholder={t("addFallbackPlaceholder")}
										spellCheck={false}
										value={fallbackInput}
									/>
									<Button
										data-lt="fallback-add"
										disabled={locked || !fallbackInput.trim()}
										hierarchy="secondary"
										iconStart={<AddIcon />}
										onClick={() => submitFallback(fallbackInput)}
									>
										{t("add")}
									</Button>
								</div>
								<ErrorLine text={fallbackError} />
								{quickAdd.length > 0 ? (
									<fieldset aria-label={t("quickAdd")} className="lt-quick-chips">
										{quickAdd.map((name) => (
											<button
												className="lt-chip"
												data-lt-quick={name}
												disabled={locked}
												key={name}
												onClick={() => submitFallback(name)}
												type="button"
											>
												+{label(name)}
											</button>
										))}
									</fieldset>
								) : null}
							</div>
						)}
					</>
				)}
			</section>

			<ErrorLine text={error} />
		</div>
	);
}

function LayoutStudioView({
	options,
	mode,
	ambiguous,
	pending,
	error,
	onBack,
	onJumpCode,
	onPatch,
}: {
	readonly options: Options;
	readonly mode: StageMode;
	readonly ambiguous: boolean;
	readonly pending: boolean;
	readonly error: string | undefined;
	readonly onBack: () => void;
	readonly onJumpCode: () => void;
	readonly onPatch: (updater: (current: Options) => Options) => Promise<unknown>;
}) {
	const { t } = useMessages(messages);
	const hasBodyMetrics = options.size !== null || options.leading !== null || options.spacing !== null;

	function renderMetric<K extends "size" | "leading" | "spacing">(
		key: K,
		label: string,
		values: readonly NonNullable<Options[K]>[],
		format: (n: NonNullable<Options[K]>) => string,
	) {
		const value = options[key];
		return (
			<section className="lt-metric" data-lt-metric={key}>
				<div className="lt-metric-head">
					<span className="lt-metric-label">{label}</span>
					<div className="lt-metric-right">
						<span className="lt-metric-readout" data-lt-readout={key}>
							{value === null ? t("defaultChip") : format(value)}
						</span>
						{value !== null ? (
							<Button
								data-lt={`${key}-default`}
								density="compact"
								disabled={ambiguous || pending}
								hierarchy="tertiary"
								onClick={() => void onPatch((cur) => ({ ...cur, [key]: null }))}
							>
								{t("defaultChip")}
							</Button>
						) : null}
					</div>
				</div>
				<div className="lt-metric-grid">
					{values.map((item) => {
						const active = value === item;
						return (
							<button
								aria-pressed={active}
								className="lt-step-chip"
								data-active={active ? "" : undefined}
								data-lt={`${key}-${item}`}
								disabled={ambiguous}
								key={item}
								onClick={() => void onPatch((cur) => ({ ...cur, [key]: item }))}
								type="button"
							>
								{item}
							</button>
						);
					})}
				</div>
			</section>
		);
	}

	return (
		<div className="lt-studio" data-lt-studio="layout">
			<div className="lt-subhead">
				<Button
					className="lt-back-button"
					data-lt="back"
					density="compact"
					hierarchy="tertiary"
					iconStart={<ArrowBackIcon />}
					onClick={onBack}
				>
					{t("title")}
				</Button>
				<h3 className="lt-subhead-title">{t("layout")}</h3>
				<Button
					data-lt="layout-reset"
					density="compact"
					disabled={ambiguous || pending || !hasBodyMetrics}
					hierarchy="tertiary"
					onClick={() => void onPatch((cur) => ({ ...cur, size: null, leading: null, spacing: null }))}
				>
					{t("layoutReset")}
				</Button>
			</div>

			{ambiguous ? <AmbiguousNotice onChooseCode={onJumpCode} /> : null}

			<div className="lt-focus-preview" data-lt-focus-preview="layout">
				<div className="lt-stage-prose" data-sample={mode} style={proseStyle(options, mode)}>
					<p className="lt-stage-paragraph">
						{t(mode === "chat" ? "stageChatBefore" : "stageDocsBefore")}
						<code
							className="lt-inline-code"
							style={{
								fontFamily: family(options.code, "code") ?? fallback.code,
								letterSpacing: options.block ? "normal" : undefined,
							}}
						>
							{t(mode === "chat" ? "stageChatCode" : "stageDocsCode")}
						</code>
						{t(mode === "chat" ? "stageChatAfter" : "stageDocsAfter")}
					</p>
				</div>
				<pre className="lt-stage-code" data-sample="code" style={codeStyle(options)}>
					<code className="lt-code-text">{t("sampleCodeLine1")}</code>
				</pre>
			</div>

			<div className="lt-metrics-stack">
				{renderMetric("size", t("size"), sizes, (n) => `${n} px`)}
				{renderMetric("leading", t("leading"), heights, (n) => String(n))}
				{renderMetric("spacing", t("spacing"), spacings, (n) => `${n} em`)}
			</div>

			{options.block ? (
				<div className="lt-block-row" data-lt="legacy-block">
					<span className="lt-block-text">
						{t("block")} · {options.block.size} px / {options.block.leading}
					</span>
					<Button
						data-lt="clear-block"
						density="compact"
						disabled={ambiguous || pending}
						hierarchy="tertiary"
						onClick={() => void onPatch((cur) => ({ ...cur, block: null }))}
					>
						{t("clear")}
					</Button>
				</div>
			) : null}

			<ErrorLine text={error} />
		</div>
	);
}
