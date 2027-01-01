# Identity, consent and revocation

Approval creates a reusable non-owner Person or adds access to one already provisioned in this session. It is not an agent identity, a sandbox, approval of a script or a time-limited lease.

## Tool availability is not revocation

In **Settings → Agent tools**, the nearest applicable Roam Connect tools Thing controls `profiles`, `request`, `extend` and `status` independently. `manage` controls the agent's switch-management tools, not owner approval. If agents must not change the switches, restrict management too. Verify the effective settings in each session, including overrides.

Switching off a tool does not stop calls already running, cancel pending approvals, stop Node programs or revoke a Person, role or login. Review outstanding cards in the Inbox and decline unwanted requests. To remove existing access, use Share or **All people**.

## What is granted

The requesting session needs Work on This device. The Pi owner reviews 1–8 distinct things living in that session, not inherited things or entire workspaces. Only Viewer and Participant are supported. Native role semantics apply; a new Person can also access what Pi makes available to people in general.

| Thing | Viewer | Participant |
|---|---|---|
| Document | Read | Read and write |
| Agent | Read transcripts | Read transcripts, send, stop and archive subagents across the session |

There is no send-only, single-conversation grant. A target in code is not a permission boundary. The plugin does not grant Editor, Admin or Owner. The owner-only server operation rereads the stored request before creating the Person. A generic answer alone cannot grant access.

## Reuse and additional access

`profiles` walks the requesting session’s closed requests, not the filesystem. A delivered identity needs its original creation request, a non-owner Person, a matching live sign-in and private file metadata. Deleted requests or revoked sign-ins do not appear. `roles` reports the Person row shown by Share for the selected things. `none` means there is no role on that row or no row at all. Groups or other rules may still give access. Always verify the actual ticks. Never use display names as IDs.

`extend` takes the original request ID (`origin`), not a Person ID. Each approval changes exactly one role: None → Viewer, None → Participant or Viewer → Participant. If inherited access already meets or exceeds the requested role, use Share to review it, including any explicit blocks. No replacement login is issued. The server checks the originating session, live sign-in, Person, name, target and previous role again. Stale requests must be declined and reassessed. A change affects all programs and all logins of that Person. Use a separate Person for a separate trust boundary. Remove or reduce roles through Pi’s native Share controls, not this tool.

## Where the credential lives

A local profile is a name, not a bearer token. The server stores a plaintext device login in `~/.pi-roam-connect/` (0700 directory, 0600 file). All processes acting as that OS user, including agents with arbitrary code execution, can use it. Use a trusted single-user host. The local client connects to the stored IPv4 loopback port; verify Pi owns that port, especially after a restart or port change. Do not use a profile with an untrusted loopback listener. Remote profile delivery is not supported.

## Revoke or recover

Remove the Person in **All people** to remove roles and sign-ins. To keep the Person but end current access, end its sign-ins. Remove stale profile files separately. Stopping the program, deleting a file, uninstalling this plugin and revoking access are different actions.

`resolved` means a decision was recorded, not that provisioning succeeded. `ready` checks the non-owner Person, corresponding sign-in row and local file metadata, not current permissions, file contents or connectivity. Ordinary provisioning failures trigger best-effort cleanup. Request settlement, account creation and file publication are not atomic across crashes. If provisioning fails, review **All people** for partial grants before requesting a replacement.

A successful additional grant records only the two request IDs in a plugin table. If the process stops between a native role change and recording delivery, `unavailable` does not mean no permission was added. Check Share before retrying. The plugin serializes its own extensions for a Person; Pi’s native role write has no compare-and-swap against concurrent edits made elsewhere. Avoid simultaneous Share edits.
