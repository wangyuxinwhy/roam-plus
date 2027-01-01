// Settings and Override Make form for `ExaConnectionKind` (`edic.exa.connection`).
//
// Security & UX principles:
// - The API key is never read back or echoed; saving clears the password draft immediately.
// - "Test connection" only runs on explicit user click (opening Settings never calls Exa).
// - Overriding in a sub-workspace prefills non-secret defaults (`baseUrl`, `defaultMaxCharacters`, `timeoutMs`)
//   without copying or touching the parent workspace's API key.

import { Button, Chip, Notice, Stack } from "@earendil-works/elanor-react";
import type { ThingId } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	InputRow,
	type MakeProps,
	RowHeading,
	RowList,
	RowNote,
	type ThingSettingsProps,
	useAction,
	useMakeState,
	useMessages,
	useOverriddenStart,
	ValueRow,
} from "@earendil-works/pi-roam/v1/web";
import { useEffect, useRef, useState } from "react";
import {
	DEFAULT_CONNECTION_CONFIG,
	type ExaConnectionConfig,
	type ExaConnectionInput,
	ExaConnectionKind,
	type ExaTestResult,
	MAX_MAX_CHARACTERS,
	MAX_TIMEOUT_MS,
	MIN_MAX_CHARACTERS,
	MIN_TIMEOUT_MS,
	normalizeBaseUrl,
	validateApiKey,
} from "./contract.ts";
import { messages } from "./messages.ts";

/** State members watched by `ExaConnectionSettings`. */
export const SETTINGS_READ = ["configured", "baseUrl", "defaultMaxCharacters", "timeoutMs"] as const;

/** State members watched by `ExaConnectionStatus`. */
export const STATUS_READ = ["configured"] as const;

const MAKE_READ = ["baseUrl", "defaultMaxCharacters", "timeoutMs"] as const;

/** One-line status shown under the Exa connection name in Settings. */
export function ExaConnectionStatus({ held }: ThingSettingsProps<typeof ExaConnectionKind, typeof STATUS_READ>) {
	const { t } = useMessages(messages);
	return held.data.configured ? t("connectionStatusConfigured") : t("connectionStatusNotConfigured");
}

type MakeFormProps = MakeProps<ExaConnectionInput>;

/** Make form for creating an `ExaConnectionKind` override in a workspace. */
export function ExaConnectionMake({ overrides, ...props }: MakeFormProps) {
	return overrides === undefined ? (
		<MakeFormFields {...props} start={DEFAULT_CONNECTION_CONFIG} />
	) : (
		<MakeFormFromThing {...props} thing={overrides} />
	);
}

function MakeFormFromThing({ thing, ...props }: MakeFormProps & { readonly thing: ThingId }) {
	const { start } = useOverriddenStart(
		ExaConnectionKind,
		props.workspace,
		thing,
		MAKE_READ,
		({ baseUrl, defaultMaxCharacters, timeoutMs }) => ({ baseUrl, defaultMaxCharacters, timeoutMs }),
		DEFAULT_CONNECTION_CONFIG,
	);
	return start === undefined ? null : <MakeFormFields {...props} start={start} />;
}

function MakeFormFields({ blocked, onState, start, prefill }: MakeFormProps & { readonly start: ExaConnectionConfig }) {
	const { t } = useMessages(messages);
	const [baseUrl, setBaseUrl] = useState(() => prefill?.baseUrl ?? start.baseUrl);
	const [maxCharsText, setMaxCharsText] = useState(() =>
		String(prefill?.defaultMaxCharacters ?? start.defaultMaxCharacters),
	);
	const [timeoutText, setTimeoutText] = useState(() => String(prefill?.timeoutMs ?? start.timeoutMs));

	useMakeState(onState, () => {
		const parsed = parseDefaultsDraft(baseUrl, maxCharsText, timeoutText, t);
		return parsed.ok ? { kind: "ready", input: parsed.value } : { kind: "missing", line: parsed.error };
	}, [baseUrl, maxCharsText, timeoutText, t]);

	return (
		<Stack data-exa-connection-make="" gap="small">
			<RowNote>{t("connectionNote")}</RowNote>
			<RowList>
				<InputRow
					data={{ "data-exa-make-base-url": "" }}
					description={t("baseUrlDescription")}
					label={t("baseUrlLabel")}
					onChange={blocked ? () => undefined : setBaseUrl}
					value={baseUrl}
				/>
				<InputRow
					data={{ "data-exa-make-max-chars": "" }}
					description={t("defaultMaxCharactersDescription")}
					label={t("defaultMaxCharactersLabel")}
					onChange={blocked ? () => undefined : setMaxCharsText}
					value={maxCharsText}
				/>
				<InputRow
					data={{ "data-exa-make-timeout-ms": "" }}
					description={t("timeoutMsDescription")}
					label={t("timeoutMsLabel")}
					onChange={blocked ? () => undefined : setTimeoutText}
					value={timeoutText}
				/>
			</RowList>
		</Stack>
	);
}

/** Settings part for `ExaConnectionKind`. */
export function ExaConnectionSettings({
	held,
	readOnly,
}: ThingSettingsProps<typeof ExaConnectionKind, typeof SETTINGS_READ>) {
	const { t } = useMessages(messages);
	const { configured, baseUrl, defaultMaxCharacters, timeoutMs } = held.data;
	const edit = readOnly ? undefined : held.can.edit;

	const keyAction = useAction(held);
	const testAction = useAction(held);
	const defaultsAction = useAction(held);

	const [apiKeyDraft, setApiKeyDraft] = useState("");
	const [keyValidationError, setKeyValidationError] = useState<string | undefined>();
	const [keyNotice, setKeyNotice] = useState<string | undefined>();
	const [testResult, setTestResult] = useState<ExaTestResult | undefined>();

	const [baseUrlDraft, setBaseUrlDraft] = useState(baseUrl);
	const [maxCharsDraft, setMaxCharsDraft] = useState(String(defaultMaxCharacters));
	const [timeoutDraft, setTimeoutDraft] = useState(String(timeoutMs));
	const [defaultsValidationError, setDefaultsValidationError] = useState<string | undefined>();
	const [defaultsNotice, setDefaultsNotice] = useState<string | undefined>();

	const editable = edit !== undefined;
	const syncedRef = useRef({ baseUrl, defaultMaxCharacters, timeoutMs });
	useEffect(() => {
		const prev = syncedRef.current;
		// A draft typed for one endpoint must not follow a live change to another.
		if (!editable || prev.baseUrl !== baseUrl) {
			setApiKeyDraft("");
			setKeyValidationError(undefined);
			setKeyNotice(undefined);
			setTestResult(undefined);
		}
		if (configured || baseUrlDraft === prev.baseUrl) setBaseUrlDraft(baseUrl);
		if (maxCharsDraft === String(prev.defaultMaxCharacters)) setMaxCharsDraft(String(defaultMaxCharacters));
		if (timeoutDraft === String(prev.timeoutMs)) setTimeoutDraft(String(timeoutMs));
		syncedRef.current = { baseUrl, defaultMaxCharacters, timeoutMs };
	}, [baseUrl, defaultMaxCharacters, timeoutMs, baseUrlDraft, maxCharsDraft, timeoutDraft, configured, editable]);

	const defaultsUrl = configured ? baseUrl : baseUrlDraft;
	const urlDirty = defaultsUrl.trim() !== baseUrl;
	const busy = keyAction.pending || testAction.pending || defaultsAction.pending;
	const defaultsDirty =
		urlDirty || maxCharsDraft.trim() !== String(defaultMaxCharacters) || timeoutDraft.trim() !== String(timeoutMs);

	const handleSaveKey = async () => {
		if (edit === undefined || urlDirty || busy) return;
		setKeyNotice(undefined);
		setTestResult(undefined);
		if (apiKeyDraft.trim().length === 0) {
			setKeyValidationError(t("keyEmptyError"));
			return;
		}
		try {
			validateApiKey(apiKeyDraft);
		} catch (error) {
			setKeyValidationError(error instanceof Error ? error.message : String(error));
			return;
		}
		setKeyValidationError(undefined);
		const answer = await keyAction.run((ctx) => edit.setApiKey({ apiKey: apiKeyDraft }, ctx));
		if (answer.kind === "done") {
			setApiKeyDraft("");
			setKeyNotice(t("keySavedNotice"));
		}
	};

	const handleClearKey = async () => {
		if (edit === undefined) return;
		setKeyValidationError(undefined);
		setKeyNotice(undefined);
		setTestResult(undefined);
		const answer = await keyAction.run((ctx) => edit.clearApiKey(ctx));
		if (answer.kind === "done") {
			setApiKeyDraft("");
			setKeyNotice(t("keyClearedNotice"));
		}
	};

	const handleTestConnection = async () => {
		if (edit === undefined) return;
		setKeyNotice(undefined);
		setTestResult(undefined);
		const answer = await testAction.run((ctx) => edit.testConnection(ctx));
		if (answer.kind === "done") {
			setTestResult(answer.value);
		}
	};

	const handleSaveDefaults = async () => {
		if (edit === undefined || !defaultsDirty || busy) return;
		setDefaultsNotice(undefined);
		const parsed = parseDefaultsDraft(defaultsUrl, maxCharsDraft, timeoutDraft, t);
		if (!parsed.ok) {
			setDefaultsValidationError(parsed.error);
			return;
		}
		setDefaultsValidationError(undefined);
		const answer = await defaultsAction.run((ctx) => edit.configure(parsed.value, ctx));
		if (answer.kind === "done") {
			setBaseUrlDraft(parsed.value.baseUrl);
			setMaxCharsDraft(String(parsed.value.defaultMaxCharacters));
			setTimeoutDraft(String(parsed.value.timeoutMs));
			setDefaultsNotice(t("settingsSavedNotice"));
		}
	};

	return (
		<Stack data-exa-connection-settings="" gap="medium">
			<RowNote>{t("connectionNote")}</RowNote>

			<Stack gap="small">
				<RowHeading>{t("keyHeading")}</RowHeading>
				<RowList>
					<ValueRow
						data={{ "data-exa-key-status": configured ? "configured" : "empty" }}
						label={t("keyStatusLabel")}
						value={
							<Chip.Root density="compact" semantic={configured ? "positive" : "warning"} variant="soft">
								<Chip.Label>
									{configured ? t("connectionStatusConfigured") : t("connectionStatusNotConfigured")}
								</Chip.Label>
							</Chip.Root>
						}
					/>
					{edit !== undefined ? (
						<InputRow
							data={{ "data-exa-key-input": "" }}
							description={urlDirty ? t("keyUnsavedUrl") : t("keyDestination", baseUrl)}
							label={t("keyInputLabel")}
							onChange={(value) => {
								setApiKeyDraft(value);
								setKeyValidationError(undefined);
							}}
							onSubmit={() => void handleSaveKey()}
							placeholder={configured ? t("keyInputPlaceholderReplace") : t("keyInputPlaceholder")}
							secret
							value={apiKeyDraft}
						/>
					) : null}
				</RowList>

				{edit !== undefined ? (
					<Stack direction="row" gap="small" wrap="wrap">
						<Button
							data-exa-save-key=""
							disabled={apiKeyDraft.trim().length === 0 || urlDirty || busy}
							hierarchy="primary"
							onClick={() => void handleSaveKey()}
							pending={keyAction.pending}
						>
							{t("keySave")}
						</Button>
						<Button
							data-exa-test-connection=""
							disabled={!configured || busy}
							hierarchy="secondary"
							onClick={() => void handleTestConnection()}
							pending={testAction.pending}
						>
							{t("keyTest")}
						</Button>
						{configured ? (
							<Button
								data-exa-clear-key=""
								disabled={busy}
								hierarchy="secondary"
								onClick={() => void handleClearKey()}
								semantic="negative"
							>
								{t("keyClear")}
							</Button>
						) : null}
					</Stack>
				) : null}

				{keyValidationError !== undefined ? <ErrorLine text={keyValidationError} /> : null}
				<ErrorLine text={keyAction.error} />
				<ErrorLine text={testAction.error} />
				{keyNotice !== undefined ? (
					<Notice.Root data-exa-key-notice="" semantic="information">
						<Notice.Icon />
						<Notice.Title>{keyNotice}</Notice.Title>
					</Notice.Root>
				) : null}
				{testResult !== undefined ? (
					<Notice.Root
						data-exa-test-result={testResult.ok ? "ok" : "error"}
						semantic={testResult.ok ? "information" : "negative"}
					>
						<Notice.Icon />
						<Notice.Title>
							{testResult.ok
								? t("keyTestOk", testResult.resolvedSearchType ?? "")
								: t("keyTestFailed", testResult.error ?? "Unknown error")}
						</Notice.Title>
					</Notice.Root>
				) : null}
			</Stack>

			<Stack gap="small">
				<RowHeading>{t("settingsHeading")}</RowHeading>
				{edit !== undefined ? (
					<>
						<RowList>
							{configured ? (
								<ValueRow
									data={{ "data-exa-readonly-base-url": baseUrl }}
									description={t("baseUrlLocked")}
									label={t("baseUrlLabel")}
									value={baseUrl}
								/>
							) : (
								<InputRow
									data={{ "data-exa-base-url": "" }}
									description={t("baseUrlDescription")}
									label={t("baseUrlLabel")}
									onChange={(value) => {
										setBaseUrlDraft(value);
										setDefaultsValidationError(undefined);
										setDefaultsNotice(undefined);
									}}
									onSubmit={() => void handleSaveDefaults()}
									value={baseUrlDraft}
								/>
							)}
							<InputRow
								data={{ "data-exa-max-chars": "" }}
								description={t("defaultMaxCharactersDescription")}
								label={t("defaultMaxCharactersLabel")}
								onChange={(value) => {
									setMaxCharsDraft(value);
									setDefaultsValidationError(undefined);
									setDefaultsNotice(undefined);
								}}
								onSubmit={() => void handleSaveDefaults()}
								value={maxCharsDraft}
							/>
							<InputRow
								data={{ "data-exa-timeout-ms": "" }}
								description={t("timeoutMsDescription")}
								label={t("timeoutMsLabel")}
								onChange={(value) => {
									setTimeoutDraft(value);
									setDefaultsValidationError(undefined);
									setDefaultsNotice(undefined);
								}}
								onSubmit={() => void handleSaveDefaults()}
								value={timeoutDraft}
							/>
						</RowList>
						<Stack direction="row" gap="small">
							<Button
								data-exa-save-defaults=""
								disabled={!defaultsDirty || busy}
								hierarchy="secondary"
								onClick={() => void handleSaveDefaults()}
								pending={defaultsAction.pending}
							>
								{t("settingsSave")}
							</Button>
						</Stack>
						{defaultsValidationError !== undefined ? <ErrorLine text={defaultsValidationError} /> : null}
						<ErrorLine text={defaultsAction.error} />
						{defaultsNotice !== undefined ? (
							<Notice.Root data-exa-defaults-notice="" semantic="information">
								<Notice.Icon />
								<Notice.Title>{defaultsNotice}</Notice.Title>
							</Notice.Root>
						) : null}
					</>
				) : (
					<RowList>
						<ValueRow
							data={{ "data-exa-readonly-base-url": baseUrl }}
							label={t("baseUrlLabel")}
							value={baseUrl}
						/>
						<ValueRow
							data={{ "data-exa-readonly-max-chars": String(defaultMaxCharacters) }}
							label={t("defaultMaxCharactersLabel")}
							value={String(defaultMaxCharacters)}
						/>
						<ValueRow
							data={{ "data-exa-readonly-timeout-ms": String(timeoutMs) }}
							label={t("timeoutMsLabel")}
							value={String(timeoutMs)}
						/>
					</RowList>
				)}
			</Stack>
		</Stack>
	);
}

type ParseResult =
	| { readonly ok: true; readonly value: ExaConnectionConfig }
	| { readonly ok: false; readonly error: string };

function parseDefaultsDraft(
	baseUrlRaw: string,
	maxCharsRaw: string,
	timeoutRaw: string,
	t: (key: "invalidMaxCharacters" | "invalidTimeoutMs") => string,
): ParseResult {
	let baseUrl: string;
	try {
		baseUrl = normalizeBaseUrl(baseUrlRaw);
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message : String(error) };
	}

	const maxChars = parseStrictInt(maxCharsRaw);
	if (maxChars === undefined || maxChars < MIN_MAX_CHARACTERS || maxChars > MAX_MAX_CHARACTERS) {
		return { ok: false, error: t("invalidMaxCharacters") };
	}

	const timeoutMs = parseStrictInt(timeoutRaw);
	if (timeoutMs === undefined || timeoutMs < MIN_TIMEOUT_MS || timeoutMs > MAX_TIMEOUT_MS) {
		return { ok: false, error: t("invalidTimeoutMs") };
	}

	return {
		ok: true,
		value: {
			baseUrl,
			defaultMaxCharacters: maxChars,
			timeoutMs,
		},
	};
}

function parseStrictInt(raw: string): number | undefined {
	const trimmed = raw.trim();
	if (!/^\d+$/.test(trimmed)) return undefined;
	const n = Number.parseInt(trimmed, 10);
	return Number.isSafeInteger(n) ? n : undefined;
}
