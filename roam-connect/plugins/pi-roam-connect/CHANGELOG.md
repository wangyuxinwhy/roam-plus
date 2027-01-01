# Changes

## [0.3.0]

- **Breaking change for Code Mode:** replace the always-on `pi_roam_connect` namespace with `edic__roam__connect__tools` (no alias). The `edic.roam.connect.tools` AgentTools kind provides each action once, with separate `profiles`, `request`, `extend`, `status` and `manage` switches.
- Keep plugin ID `edic.roam.connect`, approvals, profiles and Node client 0.2.0 unchanged. Check old receipts with the new `status` and the original request ID; do not resubmit. See `edic.roam.connect:operations` before switching sources or rolling back.

## [0.2.0]

- Find delivered profiles in the originating session, inspect selected Share roles and request one additional role for an existing Person. A new owner decision is required for each extension.
- Check inherited roles before requesting additional access and again at approval. Recheck where each thing lives before granting access.
- Show delivery separately from the decision. A removed Person no longer appears ready while sign-in cleanup is pending. Existing v0.1.1 profiles need no migration.
- Distinguish client connection failures, intentional cancellation and unexpected watch termination. Test delivery to a specific subagent and offer an opt-in agent discovery trial.

## [0.1.1]

- Use Pi Roam Connect throughout. The plugin ID is `edic.roam.connect`, the docs entry point is `edic.roam.connect:bootstrap`, and the tool namespace is `pi_roam_connect`.
- Local profiles now use `PI_ROAM_CONNECT_PROFILE` and `~/.pi-roam-connect/`. Upgrading from 0.1.0 requires switching plugin sources and either a new approval or an explicit local migration. Old sign-ins are not revoked automatically.

## [0.1.0]

- Request a non-owner Person with Viewer or Participant on specific things, subject to owner approval in Pi's native Inbox.
- Look up the local profile by request; receive session and conversation addresses without reading the transcript.
- Read the bootstrap guide, native Chord patterns and runnable examples from Pi's docs tools.
